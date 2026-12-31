import {
  B13Item,
  BudgetExpenditure,
  ChatMessage,
  DocumentItem,
  FieldMission,
  GalleryItem,
  GalleryPhotoItem,
  MeetingSession,
  MilestoneType,
  MissionTeam,
  MonthlyActivityReport,
  PeriodicReportPeriodicity,
  PeriodicReportRecord,
  Training,
  UserProfile,
  WeeklyActivity,
  WorkPlanActivity,
} from '@/types';
import { detectDocumentFileType } from './document-storage';
import { generateMonthlyActivityReportPdfBlob } from './monthly-report-export';

export type DocumentSourceModule =
  | 'GED'
  | 'B13'
  | 'SEANCES'
  | 'MISSIONS'
  | 'RAPPORTS'
  | 'RAPPORTS_EQUIPE'
  | 'PLANNING'
  | 'BUDGET'
  | 'CHAT';

export interface GeneratedMissionReportSpec {
  kind: 'MISSION_TEAM_REPORT';
  mission: FieldMission;
  team?: MissionTeam;
  users: UserProfile[];
}

export interface GeneratedMonthlyReportSpec {
  kind: 'MONTHLY_ACTIVITY_REPORT';
  report: MonthlyActivityReport;
  expert?: UserProfile;
}

export type GeneratedDocumentPdfSpec =
  | GeneratedMissionReportSpec
  | GeneratedMonthlyReportSpec;

export interface UnifiedDocumentItem extends DocumentItem {
  source_module: DocumentSourceModule;
  source_label: string;
  source_href: string;
  source_folder: string;
  source_entity_id?: string;
  work_plan_code?: string;
  is_auto_indexed: boolean;
  /** Sous-étiquette lisible (ex: "Rapport d'équipe", "TDR", "PV officiel") */
  doc_badge?: string;
  /** Document PDF généré dynamiquement à la demande (ex: rapport d'équipe de mission ou rapport mensuel) */
  generated_pdf?: GeneratedDocumentPdfSpec;
}

export type GallerySourceModule =
  | 'GALERIE'
  | 'MISSIONS'
  | 'SEANCES'
  | 'FORMATIONS'
  | 'PLANNING';

export interface UnifiedGalleryPhoto extends GalleryPhotoItem {
  chunk_ids?: string[];
  is_compressed?: boolean;
  mime_type?: string;
}

export interface UnifiedGalleryItem extends Omit<GalleryItem, 'photos'> {
  photos: UnifiedGalleryPhoto[];
  source_module: GallerySourceModule;
  source_label: string;
  source_href: string;
  is_auto_synced: boolean;
}

export const DOCUMENT_SOURCE_META: Record<
  DocumentSourceModule,
  { label: string; shortLabel: string; href: string; badge: string }
> = {
  GED: {
    label: 'Documentation & GED',
    shortLabel: 'GED Directe',
    href: '/documentation',
    badge: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  B13: {
    label: 'Suivi B13 (POA & Livrables)',
    shortLabel: 'POA & B13',
    href: '/b13',
    badge: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  SEANCES: {
    label: 'Séances & Réunions',
    shortLabel: 'Séances',
    href: '/seances',
    badge: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  MISSIONS: {
    label: 'Missions de Terrain',
    shortLabel: 'Missions',
    href: '/missions',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  RAPPORTS: {
    label: 'Rapports Périodiques',
    shortLabel: 'Rapports',
    href: '/rapports',
    badge: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  RAPPORTS_EQUIPE: {
    label: "Rapports d'Équipe",
    shortLabel: "Rapports Équipe",
    href: '/timesheets',
    badge: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  PLANNING: {
    label: 'Planning Hebdomadaire',
    shortLabel: 'Planning Hebdo',
    href: '/planning-hebdo',
    badge: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  BUDGET: {
    label: 'Budget & Finances',
    shortLabel: 'Budget',
    href: '/budget',
    badge: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  CHAT: {
    label: "Pièces jointes Chat",
    shortLabel: "Chat Équipe",
    href: '/chat',
    badge: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

export const GALLERY_SOURCE_META: Record<
  GallerySourceModule,
  { label: string; shortLabel: string; href: string; badge: string }
> = {
  GALERIE: {
    label: 'Album Galerie',
    shortLabel: 'Galerie',
    href: '/galerie',
    badge: 'bg-teal-600 text-white',
  },
  MISSIONS: {
    label: 'Mission de Terrain',
    shortLabel: 'Missions',
    href: '/missions',
    badge: 'bg-emerald-600 text-white',
  },
  SEANCES: {
    label: 'Séance & Réunion',
    shortLabel: 'Séances',
    href: '/seances',
    badge: 'bg-indigo-600 text-white',
  },
  FORMATIONS: {
    label: 'Formation',
    shortLabel: 'Formations',
    href: '/formations',
    badge: 'bg-amber-600 text-white',
  },
  PLANNING: {
    label: 'Planning Hebdo',
    shortLabel: 'Planning',
    href: '/planning-hebdo',
    badge: 'bg-sky-600 text-white',
  },
};

const PERIODICITY_LABELS: Record<PeriodicReportPeriodicity, string> = {
  MENSUEL: 'Mensuel',
  TRIMESTRIEL: 'Trimestriel',
  SEMESTRIEL: 'Semestriel',
  ANNUEL: 'Annuel',
};

export function normalizeMilestone(raw?: string, wpCode?: string): MilestoneType {
  const upper = (raw || '').toUpperCase().trim();
  if (upper === 'B09' || upper.startsWith('B09')) return 'B09';
  if (upper === 'B13' || upper.startsWith('B13')) return 'B13';
  if (upper === 'TRANSVERSAL' || upper.startsWith('TR')) return 'TRANSVERSAL';
  const code = (wpCode || '').toUpperCase().trim();
  if (code.startsWith('B09')) return 'B09';
  if (code.startsWith('B13')) return 'B13';
  return 'TRANSVERSAL';
}

function estimateSizeKbFromDataUrl(dataUrl?: string, fallbackKb = 0): number {
  if (fallbackKb && fallbackKb > 0) return fallbackKb;
  if (!dataUrl || !dataUrl.startsWith('data:')) return 0;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const b64Len = dataUrl.length - commaIdx - 1;
  return Math.max(1, Math.round((b64Len * 3) / 4 / 1024));
}

function normalizeDateStr(raw?: string): string {
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.substring(0, 10);
  return raw;
}

function findUser(users: UserProfile[], id?: string): UserProfile | undefined {
  if (!id) return undefined;
  return users.find((u) => u && u.id === id);
}

function inferDepartment(raw?: string): string {
  if (!raw || !raw.trim()) return 'National';
  const lower = raw.toLowerCase();
  if (lower.includes('atacora')) return 'Atacora';
  if (lower.includes('donga')) return 'Donga';
  if (lower.includes('mono')) return 'Mono';
  if (lower.includes('plateau')) return 'Plateau';
  if (lower.includes('alibori')) return 'Alibori';
  return 'National';
}

function hasFileSource(url?: string, chunkIds?: string[]): boolean {
  return Boolean((chunkIds && chunkIds.length > 0) || (url && url.trim().length > 0));
}

export interface BuildUnifiedDocumentsInput {
  documents: DocumentItem[];
  b13Items?: B13Item[];
  meetings: MeetingSession[];
  missions: FieldMission[];
  periodicReports: PeriodicReportRecord[];
  monthlyReports?: MonthlyActivityReport[];
  weeklyActivities: WeeklyActivity[];
  budgetExpenditures: BudgetExpenditure[];
  chatMessages?: ChatMessage[];
  currentUserId?: string;
  users: UserProfile[];
}

/**
 * Agrège en temps réel TOUS les documents déposés sur la plateforme
 * (GED directe, Suivi B13 / POA des 9 zones, Séances, Missions & Rapports d'équipes,
 * Rapports Périodiques, Rapports Mensuels d'équipe, Planning Hebdo, Budget, Chat d'équipe)
 * avec classement automatique par dossier, jalon, catégorie et métadonnées.
 */
export function buildUnifiedDocuments(input: BuildUnifiedDocumentsInput): UnifiedDocumentItem[] {
  const {
    documents = [],
    b13Items = [],
    meetings = [],
    missions = [],
    periodicReports = [],
    monthlyReports = [],
    weeklyActivities = [],
    budgetExpenditures = [],
    chatMessages = [],
    currentUserId,
    users = [],
  } = input;

  const result: UnifiedDocumentItem[] = [];

  // 1. Documents déposés directement dans Documentation & GED
  for (const doc of documents) {
    if (!doc) continue;
    result.push({
      ...doc,
      source_module: 'GED',
      source_label: DOCUMENT_SOURCE_META.GED.label,
      source_href: '/documentation',
      source_folder: `GED Directe • Jalon ${doc.milestone}`,
      source_entity_id: doc.id,
      is_auto_indexed: false,
    });
  }

  // 2. Pièces jointes des Séances & Réunions
  for (const m of meetings) {
    if (!m) continue;
    const ms = normalizeMilestone(m.milestone, m.work_plan_code);
    const dept = inferDepartment(m.location);
    const folder = `Séance • ${m.title}${m.session_date ? ` (${m.session_date})` : ''}`;
    const date = normalizeDateStr(m.session_date || m.created_at);
    const author = m.organizer_name || 'Équipe SaniNova';

    if (m.agenda_attachment_name && (hasFileSource(m.agenda_attachment_url, m.agenda_attachment_chunk_ids) || m.agenda_attachment_size_kb)) {
      result.push({
        id: `auto-seance-${m.id}-agenda`,
        title: `Ordre du jour — ${m.title}`,
        description: m.objectives || `Pièce d'ordre du jour rattachée à la séance du ${date}.`,
        file_name: m.agenda_attachment_name,
        file_type: detectDocumentFileType(m.agenda_attachment_name, m.agenda_attachment_mime),
        mime_type: m.agenda_attachment_mime,
        file_size_kb: estimateSizeKbFromDataUrl(m.agenda_attachment_url, m.agenda_attachment_size_kb || 0),
        original_size_kb: m.agenda_attachment_original_size_kb,
        is_compressed: m.agenda_attachment_compressed,
        storage_mode: m.agenda_attachment_chunk_ids?.length ? 'chunks' : 'inline',
        chunk_ids: m.agenda_attachment_chunk_ids,
        file_url: m.agenda_attachment_url,
        milestone: ms,
        department: dept,
        uploaded_by: author,
        uploaded_by_id: m.organizer_id,
        upload_date: date,
        category: 'AUTRE',
        source_module: 'SEANCES',
        source_label: DOCUMENT_SOURCE_META.SEANCES.label,
        source_href: '/seances',
        source_folder: folder,
        source_entity_id: m.id,
        work_plan_code: m.work_plan_code,
        is_auto_indexed: true,
        doc_badge: 'Ordre du jour',
      });
    }

    if (m.report_attachment_name && (hasFileSource(m.report_attachment_url, m.report_attachment_chunk_ids) || m.report_attachment_size_kb)) {
      result.push({
        id: `auto-seance-${m.id}-report`,
        title: `Rapport de séance — ${m.title}`,
        description: m.summary_report || `Rapport complet déposé sur la séance du ${date}.`,
        file_name: m.report_attachment_name,
        file_type: detectDocumentFileType(m.report_attachment_name, m.report_attachment_mime),
        mime_type: m.report_attachment_mime,
        file_size_kb: estimateSizeKbFromDataUrl(m.report_attachment_url, m.report_attachment_size_kb || 0),
        original_size_kb: m.report_attachment_original_size_kb,
        is_compressed: m.report_attachment_compressed,
        storage_mode: m.report_attachment_chunk_ids?.length ? 'chunks' : 'inline',
        chunk_ids: m.report_attachment_chunk_ids,
        file_url: m.report_attachment_url,
        milestone: ms,
        department: dept,
        uploaded_by: author,
        uploaded_by_id: m.organizer_id,
        upload_date: date,
        category: 'RAPPORT_MISSION',
        source_module: 'SEANCES',
        source_label: DOCUMENT_SOURCE_META.SEANCES.label,
        source_href: '/seances',
        source_folder: folder,
        source_entity_id: m.id,
        work_plan_code: m.work_plan_code,
        is_auto_indexed: true,
        doc_badge: 'Rapport de séance',
      });
    }

    if (m.pv_attachment_name && (hasFileSource(m.pv_attachment_url, m.pv_attachment_chunk_ids) || m.pv_attachment_size_kb)) {
      result.push({
        id: `auto-seance-${m.id}-pv`,
        title: `PV officiel signé — ${m.title}`,
        description: `Procès-verbal signé de la séance (${m.meeting_type}) du ${date}.`,
        file_name: m.pv_attachment_name,
        file_type: detectDocumentFileType(m.pv_attachment_name, m.pv_attachment_mime),
        mime_type: m.pv_attachment_mime,
        file_size_kb: estimateSizeKbFromDataUrl(m.pv_attachment_url, m.pv_attachment_size_kb || 0),
        original_size_kb: m.pv_attachment_original_size_kb,
        is_compressed: m.pv_attachment_compressed,
        storage_mode: m.pv_attachment_chunk_ids?.length ? 'chunks' : 'inline',
        chunk_ids: m.pv_attachment_chunk_ids,
        file_url: m.pv_attachment_url,
        milestone: ms,
        department: dept,
        uploaded_by: author,
        uploaded_by_id: m.organizer_id,
        upload_date: date,
        category: 'PREUVE_VERIFICATION',
        source_module: 'SEANCES',
        source_label: DOCUMENT_SOURCE_META.SEANCES.label,
        source_href: '/seances',
        source_folder: folder,
        source_entity_id: m.id,
        work_plan_code: m.work_plan_code,
        is_auto_indexed: true,
        doc_badge: 'PV officiel',
      });
    }

    if (m.attendance_sheet_name && (hasFileSource(m.attendance_sheet_url, m.attendance_sheet_chunk_ids) || m.attendance_sheet_size_kb)) {
      result.push({
        id: `auto-seance-${m.id}-attendance`,
        title: `Liste d'émargement — ${m.title}`,
        description: `Feuille de présence émargée de la séance du ${date}.`,
        file_name: m.attendance_sheet_name,
        file_type: detectDocumentFileType(m.attendance_sheet_name, m.attendance_sheet_mime),
        mime_type: m.attendance_sheet_mime,
        file_size_kb: estimateSizeKbFromDataUrl(m.attendance_sheet_url, m.attendance_sheet_size_kb || 0),
        original_size_kb: m.attendance_sheet_original_size_kb,
        is_compressed: m.attendance_sheet_compressed,
        storage_mode: m.attendance_sheet_chunk_ids?.length ? 'chunks' : 'inline',
        chunk_ids: m.attendance_sheet_chunk_ids,
        file_url: m.attendance_sheet_url,
        milestone: ms,
        department: dept,
        uploaded_by: author,
        uploaded_by_id: m.organizer_id,
        upload_date: normalizeDateStr(m.attendance_sheet_uploaded_at || date),
        category: 'LISTE_PRESENCE',
        source_module: 'SEANCES',
        source_label: DOCUMENT_SOURCE_META.SEANCES.label,
        source_href: '/seances',
        source_folder: folder,
        source_entity_id: m.id,
        work_plan_code: m.work_plan_code,
        is_auto_indexed: true,
        doc_badge: "Liste d'émargement",
      });
    }

    for (const att of m.extra_attachments || []) {
      if (!att || (!hasFileSource(att.file_url, att.chunk_ids) && !att.file_name)) continue;
      result.push({
        id: `auto-seance-${m.id}-extra-${att.id}`,
        title: att.label ? `${att.label} — ${m.title}` : `${att.file_name.replace(/\.[^/.]+$/, '')} — ${m.title}`,
        description: `Pièce justificative / annexe jointe à la séance du ${date}.`,
        file_name: att.file_name,
        file_type: att.file_type || detectDocumentFileType(att.file_name, att.mime_type),
        mime_type: att.mime_type,
        file_size_kb: estimateSizeKbFromDataUrl(att.file_url, att.file_size_kb || 0),
        original_size_kb: att.original_size_kb,
        is_compressed: att.is_compressed,
        storage_mode: att.chunk_ids?.length ? 'chunks' : 'inline',
        chunk_ids: att.chunk_ids,
        file_url: att.file_url,
        milestone: ms,
        department: dept,
        uploaded_by: author,
        uploaded_by_id: m.organizer_id,
        upload_date: normalizeDateStr(att.uploaded_at || date),
        category: 'PREUVE_VERIFICATION',
        source_module: 'SEANCES',
        source_label: DOCUMENT_SOURCE_META.SEANCES.label,
        source_href: '/seances',
        source_folder: folder,
        source_entity_id: m.id,
        work_plan_code: m.work_plan_code,
        is_auto_indexed: true,
        doc_badge: 'Pièce jointe',
      });
    }
  }

  // 3. Documents des Missions de Terrain (Rapports d'équipes, TDR, Ordres de mission, IOV Documents)
  const REPORT_STATUS_LABELS: Record<string, string> = {
    BROUILLON: 'Brouillon',
    SOUMIS: 'Soumis',
    VALIDE: 'Validé',
  };

  for (const mission of missions) {
    if (!mission) continue;
    const ms = normalizeMilestone(mission.milestone, mission.work_plan_code);
    const dept = inferDepartment(mission.department || mission.departments?.[0]);
    const codePrefix = mission.code ? `[${mission.code}] ` : '';
    const folder = `Mission • ${codePrefix}${mission.title}`;
    const leadUser = findUser(users, mission.lead_expert_id);
    const authorName = leadUser?.full_name || mission.report_author_name || 'Équipe Terrain';
    const baseDate = normalizeDateStr(mission.departure_date);
    const cleanCodeSlug = (mission.code || mission.id).replace(/[^a-zA-Z0-9_-]/g, '_');

    // 3a. Rapports d'équipes de la mission (générés en PDF officiel consultable & téléchargeable)
    const missionTeams = mission.teams || [];
    let emittedTeamReports = 0;
    if (missionTeams.length > 0) {
      for (const team of missionTeams) {
        if (!team) continue;
        const tr = team.report;
        const useSingleTeamLegacy = missionTeams.length === 1 && !tr?.mission_report_summary?.trim();
        const summaryText = (tr?.mission_report_summary || (useSingleTeamLegacy ? mission.mission_report_summary : '') || '').trim();
        const findingsText = (tr?.key_findings || (useSingleTeamLegacy ? mission.key_findings : '') || '').trim();
        const methodText = (tr?.methodology || (useSingleTeamLegacy ? mission.methodology : '') || '').trim();
        const difficultiesText = (tr?.difficulties_encountered || (useSingleTeamLegacy ? mission.difficulties_encountered : '') || '').trim();
        const nextStepsText = (tr?.next_steps || (useSingleTeamLegacy ? mission.next_steps : '') || '').trim();
        const hasRecs = Boolean((tr?.recommendations?.length || 0) > 0 || (useSingleTeamLegacy && (mission.recommendations?.length || 0) > 0));
        const hasTeamReport = Boolean(
          summaryText ||
            findingsText ||
            methodText ||
            difficultiesText ||
            nextStepsText ||
            hasRecs ||
            (tr?.report_status && tr.report_status !== 'NON_REMPLI')
        );
        if (!hasTeamReport) continue;

        emittedTeamReports += 1;
        const teamLead = findUser(users, team.lead_expert_id);
        const teamAuthor = tr?.report_author_name || teamLead?.full_name || authorName;
        const teamDate = normalizeDateStr(tr?.report_date || tr?.updated_at || mission.report_date || mission.return_date || baseDate);
        const teamDept = inferDepartment(team.departments?.[0] || mission.department);
        const statusLabel = REPORT_STATUS_LABELS[tr?.report_status || mission.report_status || ''] || 'Rédigé';
        const teamSlug = team.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'Equipe';
        const approxChars = summaryText.length + findingsText.length + methodText.length + difficultiesText.length + nextStepsText.length;
        const estKb = Math.max(24, Math.min(250, Math.round(28 + approxChars / 120)));

        result.push({
          id: `auto-mission-${mission.id}-team-report-${team.id}`,
          title: `Rapport de mission — ${team.name}`,
          description: [
            `Statut : ${statusLabel}`,
            team.zones_sanitaires?.length ? `Zones : ${team.zones_sanitaires.join(', ')}` : '',
            summaryText ? summaryText.slice(0, 140) : '',
          ]
            .filter(Boolean)
            .join(' • '),
          file_name: `Rapport_Mission_${cleanCodeSlug}_${teamSlug}.pdf`,
          file_type: 'PDF',
          mime_type: 'application/pdf',
          file_size_kb: estKb,
          storage_mode: 'inline',
          milestone: ms,
          department: teamDept,
          uploaded_by: teamAuthor,
          uploaded_by_id: tr?.report_author_id || team.lead_expert_id || mission.lead_expert_id,
          upload_date: teamDate,
          category: 'RAPPORT_MISSION',
          source_module: 'MISSIONS',
          source_label: DOCUMENT_SOURCE_META.MISSIONS.label,
          source_href: '/missions',
          source_folder: folder,
          source_entity_id: mission.id,
          work_plan_code: mission.work_plan_code,
          is_auto_indexed: true,
          doc_badge: `Rapport d'équipe (${statusLabel})`,
          generated_pdf: {
            kind: 'MISSION_TEAM_REPORT',
            mission,
            team,
            users,
          },
        });
      }
    }

    // 3b. Rapport global (missions sans sous-équipes ou rapport global legacy non encore ventilé par équipe)
    if (
      emittedTeamReports === 0 &&
      (mission.mission_report_summary?.trim() ||
        mission.key_findings?.trim() ||
        mission.methodology?.trim() ||
        mission.difficulties_encountered?.trim() ||
        mission.next_steps?.trim() ||
        (mission.report_status && mission.report_status !== 'NON_REMPLI'))
    ) {
      const statusLabel = REPORT_STATUS_LABELS[mission.report_status || ''] || 'Rédigé';
      const repDate = normalizeDateStr(mission.report_date || mission.return_date || baseDate);
      result.push({
        id: `auto-mission-${mission.id}-report-global`,
        title: `Rapport de mission — ${codePrefix}${mission.title}`,
        description: `Statut : ${statusLabel}${mission.mission_report_summary ? ` • ${mission.mission_report_summary.slice(0, 140)}` : ''}`,
        file_name: `Rapport_Mission_${cleanCodeSlug}.pdf`,
        file_type: 'PDF',
        mime_type: 'application/pdf',
        file_size_kb: 42,
        storage_mode: 'inline',
        milestone: ms,
        department: dept,
        uploaded_by: mission.report_author_name || authorName,
        uploaded_by_id: mission.report_author_id || mission.lead_expert_id,
        upload_date: repDate,
        category: 'RAPPORT_MISSION',
        source_module: 'MISSIONS',
        source_label: DOCUMENT_SOURCE_META.MISSIONS.label,
        source_href: '/missions',
        source_folder: folder,
        source_entity_id: mission.id,
        work_plan_code: mission.work_plan_code,
        is_auto_indexed: true,
        doc_badge: `Rapport (${statusLabel})`,
        generated_pdf: {
          kind: 'MISSION_TEAM_REPORT',
          mission,
          users,
        },
      });
    }

    // TDR (résout le binaire depuis tdr_file ou fallback iov-tdr, sans doublon)
    const tdrIovFallback = (mission.iov_items || []).find(
      (i) => i && (i.id === 'iov-tdr' || i.id.startsWith('iov-tdr-') || i.category === 'TDR') && i.data_url
    );
    const resolvedTdrDataUrl = mission.tdr_file?.data_url || tdrIovFallback?.data_url;
    let emittedTdr = false;
    if (mission.tdr_file?.name) {
      emittedTdr = true;
      result.push({
        id: `auto-mission-${mission.id}-tdr`,
        title: `TDR — ${codePrefix}${mission.title}`,
        description: `Termes de Référence de la mission (${mission.department}${mission.zone_sanitaire ? ` / ${mission.zone_sanitaire}` : ''}).`,
        file_name: mission.tdr_file.name,
        file_type: detectDocumentFileType(mission.tdr_file.name),
        file_size_kb: estimateSizeKbFromDataUrl(resolvedTdrDataUrl, mission.tdr_file.size_kb || 0),
        storage_mode: 'inline',
        file_url: resolvedTdrDataUrl,
        milestone: ms,
        department: dept,
        uploaded_by: authorName,
        uploaded_by_id: mission.lead_expert_id,
        upload_date: normalizeDateStr(mission.tdr_file.uploaded_at || baseDate),
        category: 'RAPPORT_MISSION',
        source_module: 'MISSIONS',
        source_label: DOCUMENT_SOURCE_META.MISSIONS.label,
        source_href: '/missions',
        source_folder: folder,
        source_entity_id: mission.id,
        work_plan_code: mission.work_plan_code,
        is_auto_indexed: true,
        doc_badge: 'TDR',
      });
    }

    // Ordres de mission (globaux + par équipe, priorité à ceux qui portent data_url, dédupliqués)
    const allOrdersRaw = [
      ...(mission.teams || []).flatMap((t) => t?.person_orders || []),
      ...(mission.person_orders || []),
    ];
    const orderMap = new Map<string, (typeof allOrdersRaw)[number]>();
    for (const po of allOrdersRaw) {
      if (!po || !po.file_name) continue;
      const sig = `${(po.person_name || '').toLowerCase()}|${po.file_name.toLowerCase()}`;
      const prev = orderMap.get(sig);
      if (!prev || (!prev.data_url && po.data_url)) {
        orderMap.set(sig, po);
      }
    }
    const emittedOrderIds = new Set<string>();
    const emittedOrderNames = new Set<string>();
    for (const po of Array.from(orderMap.values())) {
      const iovOmFallback = (mission.iov_items || []).find(
        (i) => i && (i.id === `iov-om-${po.id}` || (i.category === 'ORDRE_MISSION' && i.file_name === po.file_name)) && i.data_url
      );
      const resolvedOmUrl = po.data_url || iovOmFallback?.data_url;
      emittedOrderIds.add(po.id);
      emittedOrderNames.add(po.file_name.toLowerCase());

      result.push({
        id: `auto-mission-${mission.id}-om-${po.id}`,
        title: `Ordre de mission (${po.person_name}) — ${codePrefix}${mission.title}`,
        description: po.reference ? `Réf. ${po.reference} — Mission ${mission.department}` : `Ordre de mission de ${po.person_name}`,
        file_name: po.file_name,
        file_type: detectDocumentFileType(po.file_name),
        file_size_kb: estimateSizeKbFromDataUrl(resolvedOmUrl, po.file_size_kb || 0),
        storage_mode: 'inline',
        file_url: resolvedOmUrl,
        milestone: ms,
        department: dept,
        uploaded_by: po.person_name || authorName,
        uploaded_by_id: po.expert_id || mission.lead_expert_id,
        upload_date: normalizeDateStr(po.uploaded_at || baseDate),
        category: 'PREUVE_VERIFICATION',
        source_module: 'MISSIONS',
        source_label: DOCUMENT_SOURCE_META.MISSIONS.label,
        source_href: '/missions',
        source_folder: folder,
        source_entity_id: mission.id,
        work_plan_code: mission.work_plan_code,
        is_auto_indexed: true,
        doc_badge: 'Ordre de mission',
      });
    }

    // Pièces jointes de rapports d'équipes & documents IOV (tout document hors PHOTO)
    const IOV_BADGE_LABELS: Record<string, string> = {
      RAPPORT_SIGNE: 'Rapport signé',
      PRESENCE: 'Liste de présence',
      FICHE_SUPERVISION: 'Fiche supervision',
      ORDRE_MISSION: 'Ordre de mission',
      TDR: 'TDR',
      AUTRE: 'Pièce jointe',
    };
    for (const iov of mission.iov_items || []) {
      if (!iov || iov.type === 'PHOTO') continue;
      if (!iov.file_name && !iov.title && !iov.data_url) continue;

      // Éviter le doublon avec les copies canoniques TDR / Ordres de mission déjà indexées ci-dessus
      const idStr = String(iov.id || '');
      if (emittedTdr && (idStr === 'iov-tdr' || idStr.startsWith('iov-tdr-') || iov.category === 'TDR')) {
        continue;
      }
      if (
        idStr.startsWith('iov-om-') &&
        (emittedOrderIds.has(idStr.slice('iov-om-'.length)) ||
          (iov.file_name && emittedOrderNames.has(iov.file_name.toLowerCase())))
      ) {
        continue;
      }

      const mappedCat: DocumentItem['category'] =
        iov.category === 'PRESENCE'
          ? 'LISTE_PRESENCE'
          : iov.category === 'RAPPORT_SIGNE' || iov.category === 'TDR'
          ? 'RAPPORT_MISSION'
          : 'PREUVE_VERIFICATION';
      const baseBadge = IOV_BADGE_LABELS[iov.category || 'AUTRE'] || 'Pièce jointe';
      const badgeLabel = iov.team_name ? `${baseBadge} • ${iov.team_name}` : baseBadge;
      const chunkIds = (iov as { chunk_ids?: string[] }).chunk_ids;
      const fileName = iov.file_name || `${iov.title || 'Piece_jointe'}.pdf`;

      result.push({
        id: `auto-mission-${mission.id}-iov-${iov.id}`,
        title: `${iov.title || fileName}${iov.team_name ? ` (${iov.team_name})` : ''}`,
        description: [iov.team_name, iov.description, `${codePrefix}${mission.title}`].filter(Boolean).join(' • '),
        file_name: fileName,
        file_type: detectDocumentFileType(fileName),
        file_size_kb: estimateSizeKbFromDataUrl(iov.data_url, iov.file_size_kb || 0),
        storage_mode: chunkIds?.length ? 'chunks' : 'inline',
        chunk_ids: chunkIds,
        file_url: iov.data_url,
        milestone: ms,
        department: dept,
        uploaded_by: iov.uploaded_by || authorName,
        uploaded_by_id: mission.lead_expert_id,
        upload_date: normalizeDateStr(iov.uploaded_at || baseDate),
        category: mappedCat,
        source_module: 'MISSIONS',
        source_label: DOCUMENT_SOURCE_META.MISSIONS.label,
        source_href: '/missions',
        source_folder: folder,
        source_entity_id: mission.id,
        work_plan_code: mission.work_plan_code,
        is_auto_indexed: true,
        doc_badge: badgeLabel,
      });
    }
  }

  // 4. Rapports Périodiques & Pièces justificatives (Module Rapports & Exports)
  for (const rep of periodicReports) {
    if (!rep) continue;
    const perLabel = PERIODICITY_LABELS[rep.periodicity] || rep.periodicity;
    const folder = `Rapport ${perLabel} • ${rep.period_label} — ${rep.title}`;
    const date = normalizeDateStr(rep.upload_date);

    if (rep.main_report && hasFileSource(rep.main_report.file_url, rep.main_report.chunk_ids)) {
      result.push({
        id: `auto-rapport-${rep.id}-main`,
        title: `[${perLabel}] ${rep.period_label} — ${rep.title}`,
        description: rep.summary || `Rapport ${perLabel.toLowerCase()} officiel (${rep.fiscal_year}).`,
        file_name: rep.main_report.file_name,
        file_type: rep.main_report.file_type || detectDocumentFileType(rep.main_report.file_name, rep.main_report.mime_type),
        mime_type: rep.main_report.mime_type,
        file_size_kb: estimateSizeKbFromDataUrl(rep.main_report.file_url, rep.main_report.file_size_kb || 0),
        original_size_kb: rep.main_report.original_size_kb,
        is_compressed: rep.main_report.is_compressed,
        storage_mode: rep.main_report.chunk_ids?.length ? 'chunks' : 'inline',
        chunk_ids: rep.main_report.chunk_ids,
        file_url: rep.main_report.file_url,
        milestone: rep.milestone || 'TRANSVERSAL',
        department: 'National',
        uploaded_by: rep.uploaded_by || 'Équipe SaniNova',
        uploaded_by_id: rep.uploaded_by_id,
        upload_date: date,
        category: 'RAPPORT_MISSION',
        source_module: 'RAPPORTS',
        source_label: DOCUMENT_SOURCE_META.RAPPORTS.label,
        source_href: '/rapports',
        source_folder: folder,
        source_entity_id: rep.id,
        is_auto_indexed: true,
        doc_badge: `Rapport ${perLabel.toLowerCase()}`,
      });
    }

    for (const att of rep.attachments || []) {
      if (!att || (!hasFileSource(att.file_url, att.chunk_ids) && !att.file_name)) continue;
      result.push({
        id: `auto-rapport-${rep.id}-att-${att.id}`,
        title: `${att.label || att.file_name.replace(/\.[^/.]+$/, '')} — ${rep.period_label}`,
        description: `Pièce justificative rattachée au rapport ${perLabel.toLowerCase()} « ${rep.title} ».`,
        file_name: att.file_name,
        file_type: att.file_type || detectDocumentFileType(att.file_name, att.mime_type),
        mime_type: att.mime_type,
        file_size_kb: estimateSizeKbFromDataUrl(att.file_url, att.file_size_kb || 0),
        original_size_kb: att.original_size_kb,
        is_compressed: att.is_compressed,
        storage_mode: att.chunk_ids?.length ? 'chunks' : 'inline',
        chunk_ids: att.chunk_ids,
        file_url: att.file_url,
        milestone: rep.milestone || 'TRANSVERSAL',
        department: 'National',
        uploaded_by: rep.uploaded_by || 'Équipe SaniNova',
        uploaded_by_id: rep.uploaded_by_id,
        upload_date: normalizeDateStr(att.uploaded_at || date),
        category: 'PREUVE_VERIFICATION',
        source_module: 'RAPPORTS',
        source_label: DOCUMENT_SOURCE_META.RAPPORTS.label,
        source_href: '/rapports',
        source_folder: folder,
        source_entity_id: rep.id,
        is_auto_indexed: true,
        doc_badge: 'Pièce jointe',
      });
    }
  }

  // 4b. Rapports Mensuels Individuels d'Équipe (Module Timesheet & Rapport)
  const MONTHLY_STATUS_LABELS: Record<string, string> = {
    BROUILLON: 'Brouillon',
    SOUMIS: 'Soumis',
    VALIDE: 'Validé',
    REJETE: 'À réviser',
  };
  for (const mrep of monthlyReports) {
    if (!mrep) continue;
    const hasContent = Boolean(
      (mrep.highlights && mrep.highlights.trim()) ||
        (mrep.activities && mrep.activities.some((a) => a && (a.activity?.trim() || a.result_output?.trim()))) ||
        (mrep.b09_a7_rows && mrep.b09_a7_rows.length > 0) ||
        (mrep.b13_deliverable_rows && mrep.b13_deliverable_rows.length > 0) ||
        (mrep.difficulties && mrep.difficulties.some((d) => d && d.difficulty?.trim())) ||
        mrep.status === 'SOUMIS' ||
        mrep.status === 'VALIDE'
    );
    if (!hasContent) continue;

    const expert = findUser(users, mrep.expert_id);
    const authorName = expert?.full_name || mrep.expert_name || 'Agent SaniNova';
    const safeName = authorName.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const safePeriod = `${mrep.period_year}-${String(mrep.period_month).padStart(2, '0')}`;
    const periodLabel = mrep.month_name || safePeriod;
    const statusLabel = MONTHLY_STATUS_LABELS[mrep.status] || mrep.status;

    const hasB09 =
      (mrep.b09_a7_rows?.length || 0) > 0 ||
      (mrep.activities || []).some((a) => (a.code_pta || '').toUpperCase().startsWith('B09'));
    const hasB13 =
      (mrep.b13_deliverable_rows?.length || 0) > 0 ||
      (mrep.activities || []).some((a) => (a.code_pta || '').toUpperCase().startsWith('B13'));
    const inferredMs: MilestoneType = hasB09 && !hasB13 ? 'B09' : hasB13 && !hasB09 ? 'B13' : 'TRANSVERSAL';

    result.push({
      id: `auto-monthly-report-${mrep.id}`,
      title: `Rapport mensuel — ${authorName}`,
      description: [
        `Statut : ${statusLabel}`,
        mrep.activities?.length ? `${mrep.activities.length} activité(s)` : '',
        mrep.highlights ? mrep.highlights.trim().slice(0, 130) : '',
      ]
        .filter(Boolean)
        .join(' • '),
      file_name: `Rapport_Mensuel_${safePeriod}_${safeName}.pdf`,
      file_type: 'PDF',
      mime_type: 'application/pdf',
      file_size_kb: 48,
      storage_mode: 'inline',
      milestone: inferredMs,
      department: inferDepartment(mrep.zone_or_department || expert?.base_location),
      uploaded_by: authorName,
      uploaded_by_id: mrep.expert_id,
      upload_date: normalizeDateStr(mrep.validation_date || mrep.submission_date || mrep.updated_at || mrep.created_at),
      category: 'RAPPORT_MISSION',
      source_module: 'RAPPORTS_EQUIPE',
      source_label: DOCUMENT_SOURCE_META.RAPPORTS_EQUIPE.label,
      source_href: '/timesheets',
      source_folder: `Rapports d'Équipe • ${periodLabel}`,
      source_entity_id: mrep.id,
      is_auto_indexed: true,
      doc_badge: `Rapport mensuel (${statusLabel})`,
      generated_pdf: {
        kind: 'MONTHLY_ACTIVITY_REPORT',
        report: mrep,
        expert,
      },
    });
  }

  // 5. Livrables / Rapports d'activités du Planning Hebdomadaire
  for (const act of weeklyActivities) {
    if (!act || (!act.report_file && !act.report_name)) continue;
    const ms = normalizeMilestone(act.milestone, act.work_plan_code);
    const expert = findUser(users, act.expert_id);
    const author = act.expert_name || expert?.full_name || 'Agent SaniNova';
    const fileName = act.report_name || `Rapport_S${act.week_number}_${act.id}.pdf`;
    result.push({
      id: `auto-planning-${act.id}`,
      title: `Livrable S${act.week_number} — ${act.title}`,
      description: act.execution_notes || act.expected_output || `Activité hebdomadaire (${act.week_label}).`,
      file_name: fileName,
      file_type: detectDocumentFileType(fileName),
      file_size_kb: estimateSizeKbFromDataUrl(act.report_file, act.report_size_kb || 0),
      storage_mode: 'inline',
      file_url: act.report_file,
      milestone: ms,
      department: inferDepartment(act.location),
      uploaded_by: author,
      uploaded_by_id: act.expert_id,
      upload_date: normalizeDateStr(act.end_date || act.start_date || act.created_at),
      category: 'PREUVE_VERIFICATION',
      source_module: 'PLANNING',
      source_label: DOCUMENT_SOURCE_META.PLANNING.label,
      source_href: '/planning-hebdo',
      source_folder: `Planning Hebdo • ${act.week_label || `Semaine ${act.week_number}`}`,
      source_entity_id: act.id,
      work_plan_code: act.work_plan_code,
      is_auto_indexed: true,
      doc_badge: 'Livrable hebdo',
    });
  }

  // 6. Justificatifs comptables & reçus du Budget & Finances
  for (const exp of budgetExpenditures) {
    if (!exp || (!exp.receipt_file_url && !exp.receipt_file_name)) continue;
    const fileName = exp.receipt_file_name || `Justificatif_${exp.expense_code}.pdf`;
    result.push({
      id: `auto-budget-${exp.id}`,
      title: `Justificatif ${exp.expense_code} — ${exp.description}`,
      description: `Bénéficiaire : ${exp.beneficiary} • Rubrique ${exp.category_code} (${exp.quarter}) • ${exp.amount_fcfa.toLocaleString('fr-FR')} FCFA`,
      file_name: fileName,
      file_type: detectDocumentFileType(fileName),
      file_size_kb: estimateSizeKbFromDataUrl(exp.receipt_file_url, exp.receipt_file_size_kb || 0),
      storage_mode: 'inline',
      file_url: exp.receipt_file_url,
      milestone: normalizeMilestone(exp.milestone, exp.activity_code),
      department: 'National',
      uploaded_by: exp.recorded_by_name || 'Service Finances',
      uploaded_by_id: exp.recorded_by_id,
      upload_date: normalizeDateStr(exp.date || exp.created_at),
      category: 'PREUVE_VERIFICATION',
      source_module: 'BUDGET',
      source_label: DOCUMENT_SOURCE_META.BUDGET.label,
      source_href: '/budget',
      source_folder: `Budget & Finances • ${exp.quarter} (${exp.category_name || `Rubrique ${exp.category_code}`})`,
      source_entity_id: exp.id,
      work_plan_code: exp.activity_code,
      is_auto_indexed: true,
      doc_badge: 'Justificatif comptable',
    });
  }

  // 7. Pièces jointes partagées dans le Chat d'Équipe
  for (const msg of chatMessages) {
    if (!msg || !msg.attachments || msg.attachments.length === 0) continue;
    const isVisible =
      msg.recipient_id === 'ALL' ||
      !currentUserId ||
      msg.sender_id === currentUserId ||
      msg.recipient_id === currentUserId;
    if (!isVisible) continue;

    const msgDate = normalizeDateStr(msg.created_at);
    const channelFolder =
      msg.recipient_id === 'ALL'
        ? 'Chat Équipe • Canal Général'
        : `Chat Équipe • Échanges directs (${msg.sender_name || 'Équipe'})`;

    msg.attachments.forEach((att, idx) => {
      if (!att || (!att.url && !att.name)) return;
      const fileName = att.name || `Piece_jointe_chat_${idx + 1}`;
      result.push({
        id: `auto-chat-${msg.id}-${idx}`,
        title: fileName.replace(/\.[^/.]+$/, ''),
        description: msg.content?.trim()
          ? `Partagé par ${msg.sender_name || 'Équipe'} : « ${msg.content.trim().slice(0, 120)} »`
          : `Pièce jointe partagée dans le Chat d'équipe par ${msg.sender_name || 'Équipe'}.`,
        file_name: fileName,
        file_type: detectDocumentFileType(fileName, att.type),
        mime_type: att.type,
        file_size_kb: estimateSizeKbFromDataUrl(att.url, att.size_kb || 0),
        storage_mode: 'inline',
        file_url: att.url,
        milestone: 'TRANSVERSAL',
        department: 'National',
        uploaded_by: msg.sender_name || 'Équipe SaniNova',
        uploaded_by_id: msg.sender_id,
        upload_date: msgDate,
        category: 'AUTRE',
        source_module: 'CHAT',
        source_label: DOCUMENT_SOURCE_META.CHAT.label,
        source_href: '/chat',
        source_folder: channelFolder,
        source_entity_id: msg.id,
        is_auto_indexed: true,
        doc_badge: 'Pièce jointe Chat',
      });
    });
  }

  // 1B. Documents POA des 9 zones sanitaires & Notes de service MCZS (Module Suivi B13)
  for (const item of b13Items) {
    if (!item || !Array.isArray(item.poa_zone_submissions) || item.poa_zone_submissions.length === 0) {
      continue;
    }
    const semShort = item.semester === 'S2_2026_2027' ? 'S2' : 'S1';
    const folderTitle = `POA B13 (${semShort}) • ${item.title}`;

    for (const zSub of item.poa_zone_submissions) {
      if (!zSub) continue;
      const zoneSlug = (zSub.zone_name || 'zone').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();

      if (zSub.poa_doc && hasFileSource(zSub.poa_doc.file_url, zSub.poa_doc.chunk_ids)) {
        const doc = zSub.poa_doc;
        result.push({
          id: `auto-b13-poa-${item.id}-${zoneSlug}`,
          title: `POA ${semShort} — ${zSub.zone_name}`,
          description: `Plan Opérationnel Annuel (${semShort}) de la zone sanitaire ${zSub.zone_name} (${zSub.department}) • ${item.title}`,
          file_name: doc.file_name,
          file_type: doc.file_type || detectDocumentFileType(doc.file_name, doc.mime_type),
          mime_type: doc.mime_type,
          file_size_kb: estimateSizeKbFromDataUrl(doc.file_url, doc.file_size_kb || 0),
          original_size_kb: doc.original_size_kb,
          is_compressed: doc.is_compressed,
          storage_mode: doc.storage_mode || (doc.chunk_ids?.length ? 'chunks' : 'inline'),
          chunk_ids: doc.chunk_ids,
          file_url: doc.file_url,
          milestone: 'B13',
          department: zSub.department || inferDepartment(zSub.zone_name),
          uploaded_by: doc.uploaded_by || zSub.submitted_by_name || 'RSCO SaniNova',
          uploaded_by_id: zSub.submitted_by_id,
          upload_date: normalizeDateStr(doc.uploaded_at || zSub.submitted_at),
          category: 'FICHE_POA',
          source_module: 'B13',
          source_label: DOCUMENT_SOURCE_META.B13.label,
          source_href: '/b13',
          source_folder: folderTitle,
          source_entity_id: item.id,
          work_plan_code: 'B13.7',
          is_auto_indexed: true,
          doc_badge: 'POA Zone Sanitaire',
        });
      }

      if (zSub.service_note_doc && hasFileSource(zSub.service_note_doc.file_url, zSub.service_note_doc.chunk_ids)) {
        const doc = zSub.service_note_doc;
        result.push({
          id: `auto-b13-note-${item.id}-${zoneSlug}`,
          title: `Note de service MCZS (${semShort}) — ${zSub.zone_name}`,
          description: `Note de service du Médecin Coordonnateur de la zone sanitaire ${zSub.zone_name} (${zSub.department}) accompagnant le POA ${semShort}.`,
          file_name: doc.file_name,
          file_type: doc.file_type || detectDocumentFileType(doc.file_name, doc.mime_type),
          mime_type: doc.mime_type,
          file_size_kb: estimateSizeKbFromDataUrl(doc.file_url, doc.file_size_kb || 0),
          original_size_kb: doc.original_size_kb,
          is_compressed: doc.is_compressed,
          storage_mode: doc.storage_mode || (doc.chunk_ids?.length ? 'chunks' : 'inline'),
          chunk_ids: doc.chunk_ids,
          file_url: doc.file_url,
          milestone: 'B13',
          department: zSub.department || inferDepartment(zSub.zone_name),
          uploaded_by: doc.uploaded_by || zSub.submitted_by_name || 'RSCO SaniNova',
          uploaded_by_id: zSub.submitted_by_id,
          upload_date: normalizeDateStr(doc.uploaded_at || zSub.submitted_at),
          category: 'PREUVE_VERIFICATION',
          source_module: 'B13',
          source_label: DOCUMENT_SOURCE_META.B13.label,
          source_href: '/b13',
          source_folder: folderTitle,
          source_entity_id: item.id,
          work_plan_code: 'B13.7',
          is_auto_indexed: true,
          doc_badge: 'Note de service MCZS',
        });
      }
    }
  }

  // 1C. Preuves mensuelles (Drafts) & trimestrielles (Versions finales) QAT (12 mois Oct 2026 – Sept 2027, B13.3)
  for (const item of b13Items) {
    if (
      !item ||
      !Array.isArray(item.qat_monthly_submissions) ||
      item.qat_monthly_submissions.length === 0
    ) {
      continue;
    }
    const folderTitle = `Suivi QAT (B13.3) • ${item.title}`;
    for (const mSub of item.qat_monthly_submissions) {
      if (!mSub) continue;

      // 1) Drafts mensuels
      if (Array.isArray(mSub.files) && mSub.files.length > 0) {
        mSub.files.forEach((doc, idx) => {
          if (!doc || !hasFileSource(doc.file_url, doc.chunk_ids)) return;
          const baseTitle = doc.file_name.replace(/\.[^/.]+$/, '');
          result.push({
            id: `auto-b13-qat-draft-${item.id}-${mSub.month_key}-${doc.id || idx}`,
            title: `Draft QAT ${mSub.month_label} — ${baseTitle}`,
            description: `Preuve de soumission du draft mensuel QAT pour ${mSub.month_label} (${mSub.quarter}) • ${item.title}`,
            file_name: doc.file_name,
            file_type: doc.file_type || detectDocumentFileType(doc.file_name, doc.mime_type),
            mime_type: doc.mime_type,
            file_size_kb: estimateSizeKbFromDataUrl(doc.file_url, doc.file_size_kb || 0),
            original_size_kb: doc.original_size_kb,
            is_compressed: doc.is_compressed,
            storage_mode: doc.storage_mode || (doc.chunk_ids?.length ? 'chunks' : 'inline'),
            chunk_ids: doc.chunk_ids,
            file_url: doc.file_url,
            milestone: 'B13',
            department: 'National',
            uploaded_by: doc.uploaded_by || mSub.submitted_by_name || 'Dr Abadji T. Edith DANHIN (ADAHIN)',
            uploaded_by_id: mSub.submitted_by_id,
            upload_date: normalizeDateStr(doc.uploaded_at || mSub.submitted_at || item.last_updated_at),
            category: 'FICHIER_QAT',
            source_module: 'B13',
            source_label: DOCUMENT_SOURCE_META.B13.label,
            source_href: '/b13',
            source_folder: folderTitle,
            source_entity_id: item.id,
            work_plan_code: 'B13.3',
            is_auto_indexed: true,
            doc_badge: `Draft QAT • ${mSub.month_label}`,
          });
        });
      }

      // 2) Versions finales trimestrielles (T1 Déc, T2 Mar, T3 Juin, T4 Sept)
      if (Array.isArray(mSub.quarter_final_files) && mSub.quarter_final_files.length > 0) {
        mSub.quarter_final_files.forEach((doc, idx) => {
          if (!doc || !hasFileSource(doc.file_url, doc.chunk_ids)) return;
          const baseTitle = doc.file_name.replace(/\.[^/.]+$/, '');
          result.push({
            id: `auto-b13-qat-final-${item.id}-${mSub.month_key}-${doc.id || idx}`,
            title: `Version finale QAT ${mSub.quarter} (${mSub.month_label}) — ${baseTitle}`,
            description: `Preuve de soumission de la version finale trimestrielle QAT ${mSub.quarter} (${mSub.month_label}) • ${item.title}`,
            file_name: doc.file_name,
            file_type: doc.file_type || detectDocumentFileType(doc.file_name, doc.mime_type),
            mime_type: doc.mime_type,
            file_size_kb: estimateSizeKbFromDataUrl(doc.file_url, doc.file_size_kb || 0),
            original_size_kb: doc.original_size_kb,
            is_compressed: doc.is_compressed,
            storage_mode: doc.storage_mode || (doc.chunk_ids?.length ? 'chunks' : 'inline'),
            chunk_ids: doc.chunk_ids,
            file_url: doc.file_url,
            milestone: 'B13',
            department: 'National',
            uploaded_by: doc.uploaded_by || mSub.submitted_by_name || 'Dr Abadji T. Edith DANHIN (ADAHIN)',
            uploaded_by_id: mSub.submitted_by_id,
            upload_date: normalizeDateStr(doc.uploaded_at || mSub.submitted_at || item.last_updated_at),
            category: 'FICHIER_QAT',
            source_module: 'B13',
            source_label: DOCUMENT_SOURCE_META.B13.label,
            source_href: '/b13',
            source_folder: folderTitle,
            source_entity_id: item.id,
            work_plan_code: 'B13.3',
            is_auto_indexed: true,
            doc_badge: `Version finale QAT • ${mSub.quarter}`,
          });
        });
      }
    }
  }

  // 1C-bis. Preuves trimestrielles des Réunions GTT (T1 à T4, B13.4)
  for (const item of b13Items) {
    if (
      !item ||
      !Array.isArray(item.gtt_quarterly_submissions) ||
      item.gtt_quarterly_submissions.length === 0
    ) {
      continue;
    }
    const folderTitle = `Réunions GTT (B13.4) • ${item.title}`;
    for (const qSub of item.gtt_quarterly_submissions) {
      if (!qSub || !Array.isArray(qSub.files) || qSub.files.length === 0) continue;
      qSub.files.forEach((doc, idx) => {
        if (!doc || !hasFileSource(doc.file_url, doc.chunk_ids)) return;
        const baseTitle = doc.file_name.replace(/\.[^/.]+$/, '');
        result.push({
          id: `auto-b13-gtt-${item.id}-${qSub.quarter}-${doc.id || idx}`,
          title: `Preuve GTT ${qSub.quarter} — ${baseTitle}`,
          description: `Preuve de la réunion trimestrielle GTT ${qSub.label}${qSub.linked_meeting_title ? ` (${qSub.linked_meeting_title})` : ''} • ${item.title}`,
          file_name: doc.file_name,
          file_type: doc.file_type || detectDocumentFileType(doc.file_name, doc.mime_type),
          mime_type: doc.mime_type,
          file_size_kb: estimateSizeKbFromDataUrl(doc.file_url, doc.file_size_kb || 0),
          original_size_kb: doc.original_size_kb,
          is_compressed: doc.is_compressed,
          storage_mode: doc.storage_mode || (doc.chunk_ids?.length ? 'chunks' : 'inline'),
          chunk_ids: doc.chunk_ids,
          file_url: doc.file_url,
          milestone: 'B13',
          department: 'National',
          uploaded_by: doc.uploaded_by || qSub.validated_by_name || 'Dr Abadji T. Edith DANHIN (ADAHIN)',
          uploaded_by_id: qSub.validated_by_id,
          upload_date: normalizeDateStr(doc.uploaded_at || qSub.validated_at || item.last_updated_at),
          category: 'PREUVE_VERIFICATION',
          source_module: 'B13',
          source_label: DOCUMENT_SOURCE_META.B13.label,
          source_href: '/b13',
          source_folder: folderTitle,
          source_entity_id: item.id,
          work_plan_code: 'B13.4',
          is_auto_indexed: true,
          doc_badge: `Preuve GTT • ${qSub.quarter}`,
        });
      });
    }
  }

  // 1D. Preuves de soumission & fichiers justificatifs génériques des activités B13
  for (const item of b13Items) {
    if (!item || !Array.isArray(item.evidence_files) || item.evidence_files.length === 0) {
      continue;
    }
    const isQat =
      item.category === 'QAT_TRACKING' ||
      /\bB13\.3\b/i.test(item.title || '') ||
      /\bQAT\b/i.test(item.title || '');
    const wpMatch = (item.title || '').match(/\b(B(?:09|13)\.\d+)\b/i);
    const wpCode = wpMatch ? wpMatch[1].toUpperCase() : isQat ? 'B13.3' : 'B13';
    const folderTitle = isQat
      ? `Suivi QAT (${wpCode}) • ${item.title}`
      : `Preuves B13 (${wpCode}) • ${item.title}`;

    item.evidence_files.forEach((doc, idx) => {
      if (!doc || !hasFileSource(doc.file_url, doc.chunk_ids)) return;
      const kindLabel =
        doc.submission_kind === 'VERSION_TRIMESTRIELLE'
          ? 'Version finale trimestrielle QAT'
          : doc.submission_kind === 'DRAFT_MENSUEL'
            ? 'Draft mensuel QAT'
            : isQat
              ? 'Preuve QAT'
              : 'Preuve B13';
      const periodSuffix = doc.submission_period ? ` — ${doc.submission_period}` : '';
      const baseTitle = doc.file_name.replace(/\.[^/.]+$/, '');

      result.push({
        id: `auto-b13-ev-${item.id}-${doc.id || idx}`,
        title: isQat ? `${kindLabel}${periodSuffix} (${baseTitle})` : `${baseTitle}${periodSuffix}`,
        description: `${kindLabel}${periodSuffix} déposée pour « ${item.title} ».`,
        file_name: doc.file_name,
        file_type: doc.file_type || detectDocumentFileType(doc.file_name, doc.mime_type),
        mime_type: doc.mime_type,
        file_size_kb: estimateSizeKbFromDataUrl(doc.file_url, doc.file_size_kb || 0),
        original_size_kb: doc.original_size_kb,
        is_compressed: doc.is_compressed,
        storage_mode: doc.storage_mode || (doc.chunk_ids?.length ? 'chunks' : 'inline'),
        chunk_ids: doc.chunk_ids,
        file_url: doc.file_url,
        milestone: 'B13',
        department: 'National',
        uploaded_by: doc.uploaded_by || 'Équipe SaniNova',
        upload_date: normalizeDateStr(doc.uploaded_at || item.last_updated_at),
        category: isQat ? 'FICHIER_QAT' : 'PREUVE_VERIFICATION',
        source_module: 'B13',
        source_label: DOCUMENT_SOURCE_META.B13.label,
        source_href: '/b13',
        source_folder: folderTitle,
        source_entity_id: item.id,
        work_plan_code: wpCode,
        is_auto_indexed: true,
        doc_badge: kindLabel,
      });
    });
  }

  // Tri chronologique décroissant (les plus récents en tête)
  return result.sort((a, b) => (b.upload_date || '').localeCompare(a.upload_date || ''));
}

export interface BuildUnifiedGalleryInput {
  galleryItems: GalleryItem[];
  missions: FieldMission[];
  meetings: MeetingSession[];
  trainings: Training[];
  weeklyActivities: WeeklyActivity[];
  activities: WorkPlanActivity[];
  users: UserProfile[];
}

/**
 * Agrège en temps réel TOUS les albums photographiques de la plateforme :
 * Albums directs de la Galerie + dossiers automatiquement générés dès qu'une
 * photo est chargée dans Missions, Séances, Formations ou Planning Hebdo.
 */
export function buildUnifiedGalleryAlbums(input: BuildUnifiedGalleryInput): UnifiedGalleryItem[] {
  const {
    galleryItems = [],
    missions = [],
    meetings = [],
    trainings = [],
    weeklyActivities = [],
    activities = [],
    users = [],
  } = input;

  const albums: UnifiedGalleryItem[] = [];

  const resolveActivityTitle = (wpCode?: string, fallback?: string): { id?: string; code?: string; title: string } => {
    const cleanCode = (wpCode || '').trim();
    if (cleanCode) {
      const found = activities.find((a) => a && a.code === cleanCode);
      if (found) {
        return { id: found.id, code: found.code, title: `${found.code} — ${found.title}` };
      }
      return { code: cleanCode, title: fallback || `Activité ${cleanCode}` };
    }
    return { title: fallback || 'Activité de terrain' };
  };

  // 1. Albums créés directement dans la Galerie Photos
  for (const item of galleryItems) {
    if (!item) continue;
    albums.push({
      ...item,
      photos: (item.photos || []).map((p) => ({ ...p })),
      source_module: 'GALERIE',
      source_label: GALLERY_SOURCE_META.GALERIE.label,
      source_href: '/galerie',
      is_auto_synced: false,
    });
  }

  // 2. Photos des Missions de Terrain (IOV PHOTO + images jointes dans les rapports d'équipes)
  const isImageIov = (iov: any): boolean => {
    if (!iov) return false;
    if (iov.type === 'PHOTO') return true;
    const url = String(iov.data_url || '').toLowerCase();
    if (url.startsWith('data:image/')) return true;
    const name = String(iov.file_name || '').toLowerCase();
    return /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif|svg)$/.test(name);
  };

  for (const mission of missions) {
    if (!mission) continue;
    const photoIovs = (mission.iov_items || []).filter(
      (iov) =>
        isImageIov(iov) &&
        hasFileSource(iov.data_url, (iov as { chunk_ids?: string[] }).chunk_ids)
    );
    if (photoIovs.length === 0) continue;

    const ms = normalizeMilestone(mission.milestone, mission.work_plan_code);
    const actMeta = resolveActivityTitle(mission.work_plan_code, mission.work_plan_title || `Mission terrain (${ms})`);
    const leadUser = findUser(users, mission.lead_expert_id);
    const missionTeams = mission.teams || [];
    const codePrefix = mission.code ? `[${mission.code}] ` : '';

    const toGalleryPhotos = (items: typeof photoIovs, scopeKey: string): UnifiedGalleryPhoto[] =>
      items.map((iov, idx) => ({
        id: `auto-gal-mp-${mission.id}-${scopeKey}-${iov.id || idx}`,
        url: iov.data_url || '',
        caption: [iov.team_name, iov.title || iov.description || iov.file_name].filter(Boolean).join(' — '),
        file_name: iov.file_name,
        size_kb: estimateSizeKbFromDataUrl(iov.data_url, iov.file_size_kb || 0),
        uploaded_at: normalizeDateStr(iov.uploaded_at || mission.departure_date),
        chunk_ids: (iov as { chunk_ids?: string[] }).chunk_ids,
      }));

    if (missionTeams.length > 1) {
      // Ventiler les photos par équipe afin que chaque équipe (et son chef d'équipe) dispose de son dossier dédié dans la Galerie
      const groupedByTeam = new Map<string, typeof photoIovs>();
      const unassignedPhotos: typeof photoIovs = [];

      for (const iov of photoIovs) {
        let matchedTeam = iov.team_id
          ? missionTeams.find((t) => t && t.id === iov.team_id)
          : undefined;
        if (!matchedTeam && iov.team_name) {
          const targetName = iov.team_name.trim().toLowerCase();
          matchedTeam = missionTeams.find((t) => t && t.name.trim().toLowerCase() === targetName);
        }
        if (!matchedTeam && iov.uploaded_by) {
          const uploaderLower = iov.uploaded_by.trim().toLowerCase();
          matchedTeam = missionTeams.find((t) => {
            if (!t) return false;
            const tLead = findUser(users, t.lead_expert_id);
            if (tLead && tLead.full_name.trim().toLowerCase() === uploaderLower) return true;
            if (t.report?.report_author_name && t.report.report_author_name.trim().toLowerCase() === uploaderLower) return true;
            return (t.companion_expert_ids || []).some((cid) => {
              const cu = findUser(users, cid);
              return cu && cu.full_name.trim().toLowerCase() === uploaderLower;
            });
          });
        }

        if (matchedTeam) {
          const list = groupedByTeam.get(matchedTeam.id) || [];
          list.push(iov);
          groupedByTeam.set(matchedTeam.id, list);
        } else {
          unassignedPhotos.push(iov);
        }
      }

      for (const team of missionTeams) {
        if (!team) continue;
        const teamPhotos = groupedByTeam.get(team.id);
        if (!teamPhotos || teamPhotos.length === 0) continue;

        const teamLead = findUser(users, team.report?.report_author_id || team.lead_expert_id);
        const teamLoc =
          [team.departments?.join(', '), team.zones_sanitaires?.join(', ')].filter(Boolean).join(' — ') ||
          [mission.department, mission.zone_sanitaire].filter(Boolean).join(' — ') ||
          'Zone d’intervention';
        const teamDate = normalizeDateStr(
          team.report?.report_date || teamPhotos[0]?.uploaded_at || mission.departure_date
        );

        albums.push({
          id: `auto-gal-mission-${mission.id}-team-${team.id}`,
          title: `${codePrefix}${mission.title} — ${team.name}`,
          milestone: ms,
          activity_id: actMeta.id,
          activity_code: actMeta.code,
          activity_title: actMeta.title,
          location: teamLoc,
          date: teamDate,
          author_id: team.report?.report_author_id || team.lead_expert_id || mission.lead_expert_id || 'usr-dir',
          author_name:
            team.report?.report_author_name ||
            teamLead?.full_name ||
            teamPhotos[0]?.uploaded_by ||
            leadUser?.full_name ||
            'Équipe Terrain',
          author_role: teamLead?.title || `Chef d’équipe — ${team.name}`,
          photos: toGalleryPhotos(teamPhotos, team.id),
          created_at: teamDate,
          source_module: 'MISSIONS',
          source_label: GALLERY_SOURCE_META.MISSIONS.label,
          source_href: '/missions',
          is_auto_synced: true,
        });
      }

      if (unassignedPhotos.length > 0) {
        const loc = [mission.department, mission.zone_sanitaire].filter(Boolean).join(' — ') || 'Zone d’intervention';
        albums.push({
          id: `auto-gal-mission-${mission.id}`,
          title: `${codePrefix}${mission.title}`,
          milestone: ms,
          activity_id: actMeta.id,
          activity_code: actMeta.code,
          activity_title: actMeta.title,
          location: loc,
          date: normalizeDateStr(mission.departure_date),
          author_id: mission.lead_expert_id || 'usr-dir',
          author_name: leadUser?.full_name || mission.report_author_name || 'Équipe Terrain',
          author_role: leadUser?.title || 'Chef de mission',
          photos: toGalleryPhotos(unassignedPhotos, 'global'),
          created_at: normalizeDateStr(mission.departure_date),
          source_module: 'MISSIONS',
          source_label: GALLERY_SOURCE_META.MISSIONS.label,
          source_href: '/missions',
          is_auto_synced: true,
        });
      }
    } else {
      const singleTeam = missionTeams[0];
      const singleLead = findUser(users, singleTeam?.report?.report_author_id || singleTeam?.lead_expert_id || mission.lead_expert_id);
      const loc =
        [singleTeam?.departments?.join(', ') || mission.department, singleTeam?.zones_sanitaires?.join(', ') || mission.zone_sanitaire]
          .filter(Boolean)
          .join(' — ') || 'Zone d’intervention';

      albums.push({
        id: `auto-gal-mission-${mission.id}`,
        title: `${codePrefix}${mission.title}${singleTeam?.name ? ` — ${singleTeam.name}` : ''}`,
        milestone: ms,
        activity_id: actMeta.id,
        activity_code: actMeta.code,
        activity_title: actMeta.title,
        location: loc,
        date: normalizeDateStr(singleTeam?.report?.report_date || mission.departure_date),
        author_id: singleTeam?.report?.report_author_id || singleTeam?.lead_expert_id || mission.lead_expert_id || 'usr-dir',
        author_name:
          singleTeam?.report?.report_author_name ||
          singleLead?.full_name ||
          photoIovs[0]?.uploaded_by ||
          mission.report_author_name ||
          'Équipe Terrain',
        author_role: singleLead?.title || 'Chef de mission',
        photos: toGalleryPhotos(photoIovs, 'all'),
        created_at: normalizeDateStr(mission.departure_date),
        source_module: 'MISSIONS',
        source_label: GALLERY_SOURCE_META.MISSIONS.label,
        source_href: '/missions',
        is_auto_synced: true,
      });
    }
  }

  // 3. Photos des Séances & Réunions (photos[] + pièces jointes de type IMAGE via "+ Ajouter")
  for (const m of meetings) {
    if (!m) continue;
    const meetingPhotos: UnifiedGalleryPhoto[] = [];

    for (const p of m.photos || []) {
      if (!p || !p.url) continue;
      meetingPhotos.push({
        id: `auto-gal-sp-${m.id}-${p.id}`,
        url: p.url,
        caption: p.caption || `Cliché — ${m.title}`,
        uploaded_at: normalizeDateStr(p.taken_at || m.session_date),
      });
    }

    for (const att of m.extra_attachments || []) {
      if (!att || att.file_type !== 'IMAGE') continue;
      if (!hasFileSource(att.file_url, att.chunk_ids)) continue;
      meetingPhotos.push({
        id: `auto-gal-satt-${m.id}-${att.id}`,
        url: att.file_url || '',
        caption: att.label || att.file_name.replace(/\.[^/.]+$/, ''),
        file_name: att.file_name,
        size_kb: att.file_size_kb,
        uploaded_at: normalizeDateStr(att.uploaded_at || m.session_date),
        chunk_ids: att.chunk_ids,
        is_compressed: att.is_compressed,
        mime_type: att.mime_type,
      });
    }

    if (meetingPhotos.length === 0) continue;

    const ms = normalizeMilestone(m.milestone, m.work_plan_code);
    const actMeta = resolveActivityTitle(m.work_plan_code, `Séance ${m.meeting_type} (${ms})`);
    const orgUser = findUser(users, m.organizer_id);

    albums.push({
      id: `auto-gal-seance-${m.id}`,
      title: m.title,
      milestone: ms,
      activity_id: actMeta.id,
      activity_code: actMeta.code,
      activity_title: actMeta.title,
      location: m.location || (m.format === 'EN_LIGNE' ? 'En ligne (Visioconférence)' : 'National / Cotonou'),
      date: normalizeDateStr(m.session_date || m.created_at),
      author_id: m.organizer_id || 'usr-dir',
      author_name: m.organizer_name || orgUser?.full_name || 'Équipe SaniNova',
      author_role: orgUser?.title || 'Modérateur',
      photos: meetingPhotos,
      created_at: normalizeDateStr(m.created_at || m.session_date),
      source_module: 'SEANCES',
      source_label: GALLERY_SOURCE_META.SEANCES.label,
      source_href: '/seances',
      is_auto_synced: true,
    });
  }

  // 4. Photos des Formations
  for (const t of trainings) {
    if (!t) continue;
    const validPhotos = (t.photos || []).filter((p) => p && p.url);
    if (validPhotos.length === 0) continue;

    const ms = normalizeMilestone(t.milestone, t.work_plan_code);
    const actMeta = resolveActivityTitle(t.work_plan_code, t.activity_title || `Formation (${ms})`);
    const firstTrainer = findUser(users, t.trainer_ids?.[0]);
    const loc = [t.department, t.zone_sanitaire, t.location].filter(Boolean).join(' — ') || 'Centre de formation';

    albums.push({
      id: `auto-gal-training-${t.id}`,
      title: `${t.code ? `[${t.code}] ` : ''}${t.topic}`,
      milestone: ms,
      activity_id: t.activity_id || actMeta.id,
      activity_code: actMeta.code,
      activity_title: actMeta.title,
      location: loc,
      date: normalizeDateStr(t.start_date || t.training_date),
      author_id: firstTrainer?.id || 'usr-dir',
      author_name: firstTrainer?.full_name || 'Équipe Formation SaniNova',
      author_role: firstTrainer?.title || 'Formateur',
      photos: validPhotos.map((p, idx) => ({
        id: `auto-gal-tp-${t.id}-${p.id || idx}`,
        url: p.url,
        caption: p.caption || `Formation — ${t.topic}`,
        uploaded_at: normalizeDateStr(t.start_date || t.training_date),
      })),
      created_at: normalizeDateStr(t.created_at || t.start_date),
      source_module: 'FORMATIONS',
      source_label: GALLERY_SOURCE_META.FORMATIONS.label,
      source_href: '/formations',
      is_auto_synced: true,
    });
  }

  // 5. Photos des Activités du Planning Hebdomadaire
  for (const act of weeklyActivities) {
    if (!act) continue;
    const validPhotos = (act.photos || []).filter((p) => p && p.url);
    if (validPhotos.length === 0) continue;

    const ms = normalizeMilestone(act.milestone, act.work_plan_code);
    const actMeta = resolveActivityTitle(act.work_plan_code, `Planning Hebdo S${act.week_number}`);
    const expert = findUser(users, act.expert_id);

    albums.push({
      id: `auto-gal-planning-${act.id}`,
      title: `${act.title} (S${act.week_number})`,
      milestone: ms,
      activity_id: actMeta.id,
      activity_code: actMeta.code,
      activity_title: actMeta.title,
      location: act.location || 'Terrain',
      date: normalizeDateStr(act.end_date || act.start_date || act.created_at),
      author_id: act.expert_id || 'usr-dir',
      author_name: act.expert_name || expert?.full_name || 'Agent SaniNova',
      author_role: expert?.title || 'Expert',
      photos: validPhotos.map((p, idx) => ({
        id: `auto-gal-pp-${act.id}-${p.id || idx}`,
        url: p.url,
        caption: p.caption || `Cliché — ${act.title}`,
        file_name: p.filename,
        uploaded_at: normalizeDateStr(p.captured_at || act.end_date || act.start_date),
      })),
      created_at: normalizeDateStr(act.created_at || act.start_date),
      source_module: 'PLANNING',
      source_label: GALLERY_SOURCE_META.PLANNING.label,
      source_href: '/planning-hebdo',
      is_auto_synced: true,
    });
  }

  // Tri chronologique décroissant (albums les plus récents en premier)
  return albums.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

/**
 * Génère à la demande le PDF officiel d'un rapport d'équipe (ou rapport global) de mission
 * pour visualisation directe et téléchargement depuis Documentation & GED.
 */
export async function generateMissionReportPdfBlob(spec: GeneratedMissionReportSpec): Promise<Blob> {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const { mission, team, users } = spec;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const lookupName = (id?: string) =>
    users.find((u) => u && u.id === id)?.full_name || 'Non assigné';

  const useSingleTeamLegacy =
    Boolean(team) && (mission.teams?.length || 0) === 1 && !team?.report?.mission_report_summary?.trim();

  const summary = team
    ? (team.report?.mission_report_summary || (useSingleTeamLegacy ? mission.mission_report_summary : '') || '').trim()
    : (mission.mission_report_summary || '').trim();
  const methodology = team
    ? (team.report?.methodology || (useSingleTeamLegacy ? mission.methodology : '') || '').trim()
    : (mission.methodology || '').trim();
  const keyFindings = team
    ? (team.report?.key_findings || (useSingleTeamLegacy ? mission.key_findings : '') || '').trim()
    : (mission.key_findings || '').trim();
  const difficulties = team
    ? (team.report?.difficulties_encountered || (useSingleTeamLegacy ? mission.difficulties_encountered : '') || '').trim()
    : (mission.difficulties_encountered || '').trim();
  const nextSteps = team
    ? (team.report?.next_steps || (useSingleTeamLegacy ? mission.next_steps : '') || '').trim()
    : (mission.next_steps || '').trim();
  const recommendations = team
    ? (team.report?.recommendations?.length
        ? team.report.recommendations
        : useSingleTeamLegacy
        ? mission.recommendations || []
        : [])
    : mission.recommendations || [];

  const statusMap: Record<string, string> = {
    BROUILLON: 'Brouillon',
    SOUMIS: 'Soumis',
    VALIDE: 'Validé',
    NON_REMPLI: 'En cours',
  };
  const reportStatus = statusMap[team?.report?.report_status || mission.report_status || ''] || 'Rédigé';
  const progressPct = team?.report?.progress_pct ?? mission.progress_pct;
  const reportAuthor =
    team?.report?.report_author_name ||
    (team ? lookupName(team.lead_expert_id) : mission.report_author_name || lookupName(mission.lead_expert_id));
  const reportDate =
    team?.report?.report_date ||
    mission.report_date ||
    mission.return_date ||
    mission.departure_date ||
    new Date().toISOString().substring(0, 10);

  const departments = team?.departments?.length
    ? team.departments.join(', ')
    : mission.departments?.join(', ') || mission.department || '—';
  const zones = team?.zones_sanitaires?.length
    ? team.zones_sanitaires.join(', ')
    : mission.zones_sanitaires?.join(', ') || mission.zone_sanitaire || '—';
  const leadName = team ? lookupName(team.lead_expert_id) : lookupName(mission.lead_expert_id);
  const companions = (team ? team.companion_expert_ids : mission.companion_expert_ids || [])
    .map((id) => lookupName(id))
    .filter((n) => n !== 'Non assigné');
  const facilities = team?.visited_facilities?.length
    ? team.visited_facilities
    : mission.visited_facilities || [];

  // Bandeau d'en-tête officiel
  doc.setFillColor(15, 76, 72);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('SANINOVA PROJECT HUB — PROJET AFGHS / PSI BÉNIN', 14, 10.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    team
      ? `RAPPORT DE MISSION DE TERRAIN — ${team.name.toUpperCase()}`
      : 'RAPPORT OFFICIEL DE MISSION DE TERRAIN',
    14,
    18
  );
  doc.setFontSize(8);
  doc.setTextColor(204, 251, 241);
  doc.text(
    `Code : ${mission.code || mission.id}   •   Jalon : ${mission.milestone || 'TRANSVERSAL'}${
      mission.work_plan_code ? ` (${mission.work_plan_code})` : ''
    }   •   Statut : ${reportStatus}${progressPct !== undefined ? ` (${progressPct}%)` : ''}`,
    14,
    24
  );

  // Titre de la mission
  let y = 36;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const titleLines = doc.splitTextToSize(mission.title || 'Mission de terrain', 182);
  doc.text(titleLines, 14, y);
  y += titleLines.length * 5.5 + 3;

  // Cartouche signalétique
  const metaRows: [string, string][] = [
    ['Équipe concernée', team ? team.name : 'Équipe globale de mission'],
    ['Chef d’équipe / Lead', `${leadName}${companions.length > 0 ? ` • Accompagnateurs : ${companions.join(', ')}` : ''}`],
    ['Départements & Zones', `${departments} — ${zones}`],
    ['Période d’exécution', `Du ${mission.departure_date || '—'} au ${mission.return_date || '—'}`],
    ['Rédacteur & Date du rapport', `${reportAuthor} • ${reportDate}`],
  ];
  if (facilities.length > 0) {
    metaRows.push(['Structures / FOSA visitées', facilities.join(', ')]);
  }

  autoTable(doc, {
    startY: y,
    theme: 'grid',
    head: [['Rubrique', 'Informations de mission']],
    body: metaRows,
    headStyles: { fillColor: [15, 118, 110], textColor: [255, 255, 255], fontSize: 8.5, fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [30, 41, 59] },
    columnStyles: { 0: { cellWidth: 50, fontStyle: 'bold', fillColor: [248, 250, 252] } },
    margin: { left: 14, right: 14 },
  });

  y = ((doc as any).lastAutoTable?.finalY || y + 35) + 8;

  const ensureSpace = (needed = 22) => {
    if (y + needed > 275) {
      doc.addPage();
      y = 18;
    }
  };

  const renderSection = (num: number, heading: string, bodyText: string) => {
    if (!bodyText) return;
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 118, 110);
    doc.text(`${num}. ${heading}`, 14, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(bodyText, 182);
    for (const line of lines) {
      if (y > 278) {
        doc.addPage();
        y = 18;
      }
      doc.text(line, 14, y);
      y += 4.5;
    }
    y += 4;
  };

  let secIdx = 1;
  if (mission.objectives?.trim()) {
    renderSection(secIdx++, 'OBJECTIFS DE LA MISSION', mission.objectives.trim());
  }
  renderSection(
    secIdx++,
    'SYNTHÈSE EXÉCUTIVE & DÉROULEMENT',
    summary || 'Synthèse en cours de finalisation.'
  );
  if (methodology) {
    renderSection(secIdx++, 'MÉTHODOLOGIE ADOPTÉE', methodology);
  }
  if (keyFindings) {
    renderSection(secIdx++, 'CONSTATS CLÉS & ACTIVITÉS RÉALISÉES', keyFindings);
  }
  if (difficulties) {
    renderSection(secIdx++, 'DIFFICULTÉS RENCONTRÉES', difficulties);
  }
  if (nextSteps) {
    renderSection(secIdx++, 'PROCHAINES ÉTAPES & SUITES À DONNER', nextSteps);
  }

  if (recommendations.length > 0) {
    ensureSpace(30);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 118, 110);
    doc.text(`${secIdx++}. PLAN DE SUIVI DES RECOMMANDATIONS`, 14, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      head: [['#', 'Recommandation', 'Responsable / Entité', 'Échéance', 'Statut']],
      body: recommendations.map((r, i) => [
        String(i + 1),
        r.text || '—',
        r.target_entity || '—',
        r.deadline || '—',
        r.status || 'OUVERTE',
      ]),
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 2.2 },
      columnStyles: { 0: { cellWidth: 9 }, 2: { cellWidth: 38 }, 3: { cellWidth: 24 }, 4: { cellWidth: 22 } },
      margin: { left: 14, right: 14 },
    });
  }

  // Pied de page avec pagination
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `SaniNova Project Hub — Rapport de Mission (${mission.code || mission.id}) • Page ${p}/${totalPages}`,
      14,
      290
    );
  }

  return doc.output('blob');
}

/**
 * Génère à la demande le PDF officiel pour tout document synthétique indexé dans GED
 * (Rapport d'équipe de mission ou Rapport mensuel individuel d'équipe).
 */
export async function generateUnifiedPdfBlob(spec: GeneratedDocumentPdfSpec): Promise<Blob> {
  if (spec.kind === 'MONTHLY_ACTIVITY_REPORT') {
    return generateMonthlyActivityReportPdfBlob(spec.report, spec.expert);
  }
  return generateMissionReportPdfBlob(spec);
}

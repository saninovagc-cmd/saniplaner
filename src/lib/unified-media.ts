import {
  BudgetExpenditure,
  DocumentItem,
  FieldMission,
  GalleryItem,
  GalleryPhotoItem,
  MeetingSession,
  MilestoneType,
  PeriodicReportPeriodicity,
  PeriodicReportRecord,
  Training,
  UserProfile,
  WeeklyActivity,
  WorkPlanActivity,
} from '@/types';
import { detectDocumentFileType } from './document-storage';

export type DocumentSourceModule =
  | 'GED'
  | 'SEANCES'
  | 'MISSIONS'
  | 'RAPPORTS'
  | 'PLANNING'
  | 'BUDGET';

export interface UnifiedDocumentItem extends DocumentItem {
  source_module: DocumentSourceModule;
  source_label: string;
  source_href: string;
  source_folder: string;
  source_entity_id?: string;
  work_plan_code?: string;
  is_auto_indexed: boolean;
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
  meetings: MeetingSession[];
  missions: FieldMission[];
  periodicReports: PeriodicReportRecord[];
  weeklyActivities: WeeklyActivity[];
  budgetExpenditures: BudgetExpenditure[];
  users: UserProfile[];
}

/**
 * Agrège en temps réel TOUS les documents déposés sur la plateforme
 * (GED directe, Séances, Missions, Rapports Périodiques, Planning Hebdo, Budget)
 * avec classement automatique par dossier, jalon, catégorie et métadonnées.
 */
export function buildUnifiedDocuments(input: BuildUnifiedDocumentsInput): UnifiedDocumentItem[] {
  const {
    documents = [],
    meetings = [],
    missions = [],
    periodicReports = [],
    weeklyActivities = [],
    budgetExpenditures = [],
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

    if (m.agenda_attachment_name && hasFileSource(m.agenda_attachment_url, m.agenda_attachment_chunk_ids)) {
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
      });
    }

    if (m.report_attachment_name && hasFileSource(m.report_attachment_url, m.report_attachment_chunk_ids)) {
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
      });
    }

    if (m.pv_attachment_name && hasFileSource(m.pv_attachment_url, m.pv_attachment_chunk_ids)) {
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
      });
    }

    if (m.attendance_sheet_name && hasFileSource(m.attendance_sheet_url, m.attendance_sheet_chunk_ids)) {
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
      });
    }

    for (const att of m.extra_attachments || []) {
      if (!att || !hasFileSource(att.file_url, att.chunk_ids)) continue;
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
      });
    }
  }

  // 3. Documents des Missions de Terrain (TDR, Ordres de mission, IOV Documents)
  for (const mission of missions) {
    if (!mission) continue;
    const ms = normalizeMilestone(mission.milestone, mission.work_plan_code);
    const dept = inferDepartment(mission.department || mission.departments?.[0]);
    const codePrefix = mission.code ? `[${mission.code}] ` : '';
    const folder = `Mission • ${codePrefix}${mission.title}`;
    const leadUser = findUser(users, mission.lead_expert_id);
    const authorName = leadUser?.full_name || mission.report_author_name || 'Équipe Terrain';
    const baseDate = normalizeDateStr(mission.departure_date);

    // TDR
    if (mission.tdr_file?.name && mission.tdr_file.data_url) {
      result.push({
        id: `auto-mission-${mission.id}-tdr`,
        title: `TDR — ${codePrefix}${mission.title}`,
        description: `Termes de Référence de la mission (${mission.department}${mission.zone_sanitaire ? ` / ${mission.zone_sanitaire}` : ''}).`,
        file_name: mission.tdr_file.name,
        file_type: detectDocumentFileType(mission.tdr_file.name),
        file_size_kb: estimateSizeKbFromDataUrl(mission.tdr_file.data_url, mission.tdr_file.size_kb || 0),
        storage_mode: 'inline',
        file_url: mission.tdr_file.data_url,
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
      });
    }

    // Ordres de mission (globaux + par équipe, dédupliqués)
    const seenOrders = new Set<string>();
    const allOrders = [
      ...(mission.person_orders || []),
      ...(mission.teams || []).flatMap((t) => t?.person_orders || []),
    ];
    for (const po of allOrders) {
      if (!po || !po.file_name || !po.data_url) continue;
      const sig = `${po.person_name.toLowerCase()}|${po.file_name.toLowerCase()}`;
      if (seenOrders.has(sig)) continue;
      seenOrders.add(sig);

      result.push({
        id: `auto-mission-${mission.id}-om-${po.id}`,
        title: `Ordre de mission (${po.person_name}) — ${codePrefix}${mission.title}`,
        description: po.reference ? `Réf. ${po.reference} — Mission ${mission.department}` : `Ordre de mission de ${po.person_name}`,
        file_name: po.file_name,
        file_type: detectDocumentFileType(po.file_name),
        file_size_kb: estimateSizeKbFromDataUrl(po.data_url, po.file_size_kb || 0),
        storage_mode: 'inline',
        file_url: po.data_url,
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
      });
    }

    // Pièces justificatives IOV (type === 'DOCUMENT')
    for (const iov of mission.iov_items || []) {
      if (!iov || iov.type !== 'DOCUMENT' || !iov.data_url) continue;
      const mappedCat: DocumentItem['category'] =
        iov.category === 'PRESENCE'
          ? 'LISTE_PRESENCE'
          : iov.category === 'RAPPORT_SIGNE' || iov.category === 'TDR'
          ? 'RAPPORT_MISSION'
          : 'PREUVE_VERIFICATION';
      result.push({
        id: `auto-mission-${mission.id}-iov-${iov.id}`,
        title: `${iov.title || iov.file_name} — ${codePrefix}${mission.title}`,
        description: [iov.team_name, iov.description].filter(Boolean).join(' • ') || `Pièce justificative IOV (${iov.category})`,
        file_name: iov.file_name,
        file_type: detectDocumentFileType(iov.file_name),
        file_size_kb: estimateSizeKbFromDataUrl(iov.data_url, iov.file_size_kb || 0),
        storage_mode: 'inline',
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
      });
    }

    for (const att of rep.attachments || []) {
      if (!att || !hasFileSource(att.file_url, att.chunk_ids)) continue;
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
      });
    }
  }

  // 5. Livrables / Rapports d'activités du Planning Hebdomadaire
  for (const act of weeklyActivities) {
    if (!act || !act.report_file) continue;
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
    });
  }

  // 6. Justificatifs comptables & reçus du Budget & Finances
  for (const exp of budgetExpenditures) {
    if (!exp || !exp.receipt_file_url) continue;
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

  // 2. Photos des Missions de Terrain (IOV type === 'PHOTO')
  for (const mission of missions) {
    if (!mission) continue;
    const photoIovs = (mission.iov_items || []).filter(
      (iov) => iov && iov.type === 'PHOTO' && Boolean(iov.data_url)
    );
    if (photoIovs.length === 0) continue;

    const ms = normalizeMilestone(mission.milestone, mission.work_plan_code);
    const actMeta = resolveActivityTitle(mission.work_plan_code, mission.work_plan_title || `Mission terrain (${ms})`);
    const leadUser = findUser(users, mission.lead_expert_id);
    const loc = [mission.department, mission.zone_sanitaire].filter(Boolean).join(' — ') || 'Zone d’intervention';

    albums.push({
      id: `auto-gal-mission-${mission.id}`,
      title: `${mission.code ? `[${mission.code}] ` : ''}${mission.title}`,
      milestone: ms,
      activity_id: actMeta.id,
      activity_code: actMeta.code,
      activity_title: actMeta.title,
      location: loc,
      date: normalizeDateStr(mission.departure_date),
      author_id: mission.lead_expert_id || 'usr-dir',
      author_name: leadUser?.full_name || mission.report_author_name || 'Équipe Terrain',
      author_role: leadUser?.title || 'Chef de mission',
      photos: photoIovs.map((iov, idx) => ({
        id: `auto-gal-mp-${mission.id}-${iov.id || idx}`,
        url: iov.data_url!,
        caption: [iov.team_name, iov.title || iov.description || iov.file_name].filter(Boolean).join(' — '),
        file_name: iov.file_name,
        size_kb: estimateSizeKbFromDataUrl(iov.data_url, iov.file_size_kb || 0),
        uploaded_at: normalizeDateStr(iov.uploaded_at || mission.departure_date),
      })),
      created_at: normalizeDateStr(mission.departure_date),
      source_module: 'MISSIONS',
      source_label: GALLERY_SOURCE_META.MISSIONS.label,
      source_href: '/missions',
      is_auto_synced: true,
    });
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

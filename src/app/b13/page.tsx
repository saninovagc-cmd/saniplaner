'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { useApp } from '@/context/AppContext';
import {
  B13AttachedDoc,
  B13GttQuarterSubmission,
  B13Item,
  B13PoaZoneSubmission,
  B13QatMonthSubmission,
  MeetingSession,
  MeetingDecision,
  MeetingParticipant,
  isReadOnlyRole,
  isOperationalStaff,
} from '@/types';
import {
  uploadOptimizedDocument,
  fetchDocumentBlob,
  detectDocumentFileType,
  formatFileSize,
  StoredFileDescriptor,
} from '@/lib/document-storage';
import { exportToExcel, exportTableToPdf } from '@/lib/export-utils';
import ModuleGuard from '@/components/ModuleGuard';

// Helper de téléchargement / consultation d'une pièce jointe (blocs optimisés ou ancien DataURL)
const downloadStoredDescriptor = async (descriptor: StoredFileDescriptor | null, fallbackName = 'document.pdf') => {
  if (!descriptor) {
    alert(`Le document « ${fallbackName} » n’est pas encore joint ou est un fichier de référence officielle.`);
    return;
  }
  try {
    const blob = await fetchDocumentBlob(descriptor);
    if (!blob) {
      alert(`Le document « ${descriptor.file_name} » n’est pas disponible.`);
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = descriptor.file_name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err: any) {
    alert('Impossible de télécharger ce fichier : ' + (err?.message || err));
  }
};

const getMeetingSlotDescriptor = (
  meeting: MeetingSession,
  slot: 'report' | 'pv' | 'attendance'
): StoredFileDescriptor | null => {
  if (slot === 'report') {
    if (!meeting.report_attachment_name || (!meeting.report_attachment_url && !meeting.report_attachment_chunk_ids?.length)) return null;
    return {
      id: `${meeting.id}-report-${meeting.report_attachment_chunk_ids?.[0] || meeting.report_attachment_name}`,
      file_name: meeting.report_attachment_name,
      file_type: detectDocumentFileType(meeting.report_attachment_name, meeting.report_attachment_mime),
      mime_type: meeting.report_attachment_mime,
      is_compressed: meeting.report_attachment_compressed,
      chunk_ids: meeting.report_attachment_chunk_ids,
      file_url: meeting.report_attachment_url,
    };
  }
  if (slot === 'pv') {
    if (!meeting.pv_attachment_name || (!meeting.pv_attachment_url && !meeting.pv_attachment_chunk_ids?.length)) return null;
    return {
      id: `${meeting.id}-pv-${meeting.pv_attachment_chunk_ids?.[0] || meeting.pv_attachment_name}`,
      file_name: meeting.pv_attachment_name,
      file_type: detectDocumentFileType(meeting.pv_attachment_name, meeting.pv_attachment_mime),
      mime_type: meeting.pv_attachment_mime,
      is_compressed: meeting.pv_attachment_compressed,
      chunk_ids: meeting.pv_attachment_chunk_ids,
      file_url: meeting.pv_attachment_url,
    };
  }
  if (!meeting.attendance_sheet_name || (!meeting.attendance_sheet_url && !meeting.attendance_sheet_chunk_ids?.length)) return null;
  return {
    id: `${meeting.id}-attendance-${meeting.attendance_sheet_chunk_ids?.[0] || meeting.attendance_sheet_name}`,
    file_name: meeting.attendance_sheet_name,
    file_type: detectDocumentFileType(meeting.attendance_sheet_name, meeting.attendance_sheet_mime),
    mime_type: meeting.attendance_sheet_mime,
    is_compressed: meeting.attendance_sheet_compressed,
    chunk_ids: meeting.attendance_sheet_chunk_ids,
    file_url: meeting.attendance_sheet_url,
  };
};

const CATEGORY_META: Record<string, { label: string; icon: string; badge: string }> = {
  POA_MANAGEMENT: { label: 'Gestion des 9 POA', icon: '', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  QUANTIFICATION: { label: 'Rapport Quantification', icon: '', badge: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  ILP_VALIDATION: { label: 'Validation Données ILP', icon: '️', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  QAT_TRACKING: { label: 'Suivi QAT (Supply Plan)', icon: '', badge: 'bg-sky-50 text-sky-800 border-sky-200' },
  GTT_MEETING: { label: 'Réunions GTT', icon: '', badge: 'bg-purple-50 text-purple-800 border-purple-200' },
  CPS_CAMPAIGN: { label: 'Campagne CPS Alibori', icon: '', badge: 'bg-rose-50 text-rose-800 border-rose-200' },
  SUPPLY_PLAN: { label: 'Plan d’Approvisionnement', icon: '', badge: 'bg-teal-50 text-teal-800 border-teal-200' },
  DISTRIBUTION: { label: 'Plan de Distribution', icon: '', badge: 'bg-blue-50 text-blue-800 border-blue-200' },
};

const STATUS_META: Record<string, { label: string; badge: string; icon: string }> = {
  PLANIFIE: { label: 'Planifié', badge: 'bg-slate-100 text-slate-700 border-slate-300', icon: '⏳' },
  EN_COURS: { label: 'En cours', badge: 'bg-blue-100 text-blue-800 border-blue-300', icon: '' },
  TRANSMIS: { label: 'Transmis à PSI', badge: 'bg-purple-100 text-purple-800 border-purple-300', icon: '' },
  VALIDE: { label: 'Validé & Payé', badge: 'bg-emerald-100 text-emerald-800 border-emerald-300', icon: '' },
};

// Les 9 zones sanitaires contractuelles des 4 départements pour les POA (B13.7)
const OFFICIAL_9_POA_ZONES: { department: string; zone_name: string; short_label: string }[] = [
  { department: 'Atacora', zone_name: 'Kouandé-Péhunco-Kérou (2KP)', short_label: '2KP' },
  { department: 'Atacora', zone_name: 'Natitingou-Boukoumbé-Toucountouna (NBT)', short_label: 'NBT' },
  { department: 'Atacora', zone_name: 'Tanguiéta-Matéri-Cobly (TMC)', short_label: 'TMC' },
  { department: 'Donga', zone_name: 'Djougou-Copargo-Ouaké (DCO)', short_label: 'DCO' },
  { department: 'Donga', zone_name: 'Bassila', short_label: 'Bassila' },
  { department: 'Mono', zone_name: 'Lokossa-Athiémé (LA)', short_label: 'LA' },
  { department: 'Mono', zone_name: 'Comé-Grand-Popo-Bopa-Houéyogbé (CBGH)', short_label: 'CBGH' },
  { department: 'Plateau', zone_name: 'Pobè-Adja-Ouèrè-Kétou (PAK)', short_label: 'PAK' },
  { department: 'Plateau', zone_name: 'Sakété-Ifangni (SAKIF)', short_label: 'SAKIF' },
];

const POA_DEPARTMENTS = ['Atacora', 'Donga', 'Mono', 'Plateau'] as const;

const isPoa9ZonesItem = (item?: B13Item | null): boolean => {
  if (!item) return false;
  return (
    item.category === 'POA_MANAGEMENT' ||
    item.id === 'b13-unit-s1-1' ||
    item.id === 'b13-unit-s2-1' ||
    /POA.*9\s*zones/i.test(item.title || '')
  );
};

const isZonePoaComplete = (z?: B13PoaZoneSubmission | null): boolean =>
  Boolean(z && z.is_completed && z.poa_doc && z.service_note_doc);

const buildInitialPoaSubmissions = (
  existing?: B13PoaZoneSubmission[]
): B13PoaZoneSubmission[] => {
  const byZone = new Map<string, B13PoaZoneSubmission>();
  (existing || []).forEach((s) => {
    if (s && s.zone_name) byZone.set(s.zone_name, s);
  });
  return OFFICIAL_9_POA_ZONES.map((z) => {
    const found = byZone.get(z.zone_name);
    if (found) {
      return {
        ...found,
        department: found.department || z.department,
        zone_name: z.zone_name,
      };
    }
    return {
      zone_name: z.zone_name,
      department: z.department,
      is_completed: false,
    };
  });
};

const computePoa9ZonesProgress = (subs?: B13PoaZoneSubmission[]) => {
  const normalized = buildInitialPoaSubmissions(subs);
  const completedCount = normalized.filter(isZonePoaComplete).length;
  const partialCount = normalized.filter(
    (z) => !isZonePoaComplete(z) && Boolean(z.poa_doc || z.service_note_doc)
  ).length;
  const pct = completedCount >= 9 ? 100 : Math.round((completedCount / 9) * 100);
  return { completedCount, partialCount, total: 9, pct, zones: normalized };
};

const b13DocToDescriptor = (doc: B13AttachedDoc, id: string): StoredFileDescriptor => ({
  id,
  file_name: doc.file_name,
  file_type: doc.file_type || detectDocumentFileType(doc.file_name, doc.mime_type),
  mime_type: doc.mime_type,
  is_compressed: doc.is_compressed,
  chunk_ids: doc.chunk_ids,
  file_url: doc.file_url,
});

// Les 12 mois de l'année fiscale FY2026-2027 pour les soumissions QAT (B13.3 : Octobre 2026 – Septembre 2027)
const OFFICIAL_12_QAT_MONTHS: {
  month_key: string;
  month_label: string;
  short_label: string;
  quarter: 'T1' | 'T2' | 'T3' | 'T4';
  is_quarter_end?: boolean;
}[] = [
  { month_key: '2026-10', month_label: 'Octobre 2026', short_label: 'Oct 26', quarter: 'T1' },
  { month_key: '2026-11', month_label: 'Novembre 2026', short_label: 'Nov 26', quarter: 'T1' },
  { month_key: '2026-12', month_label: 'Décembre 2026', short_label: 'Déc 26', quarter: 'T1', is_quarter_end: true },
  { month_key: '2027-01', month_label: 'Janvier 2027', short_label: 'Jan 27', quarter: 'T2' },
  { month_key: '2027-02', month_label: 'Février 2027', short_label: 'Fév 27', quarter: 'T2' },
  { month_key: '2027-03', month_label: 'Mars 2027', short_label: 'Mar 27', quarter: 'T2', is_quarter_end: true },
  { month_key: '2027-04', month_label: 'Avril 2027', short_label: 'Avr 27', quarter: 'T3' },
  { month_key: '2027-05', month_label: 'Mai 2027', short_label: 'Mai 27', quarter: 'T3' },
  { month_key: '2027-06', month_label: 'Juin 2027', short_label: 'Juin 27', quarter: 'T3', is_quarter_end: true },
  { month_key: '2027-07', month_label: 'Juillet 2027', short_label: 'Juil 27', quarter: 'T4' },
  { month_key: '2027-08', month_label: 'Août 2027', short_label: 'Août 27', quarter: 'T4' },
  { month_key: '2027-09', month_label: 'Septembre 2027', short_label: 'Sept 27', quarter: 'T4', is_quarter_end: true },
];

const QAT_QUARTERS_META: { key: 'T1' | 'T2' | 'T3' | 'T4'; label: string }[] = [
  { key: 'T1', label: 'Trimestre 1 (Octobre – Décembre 2026)' },
  { key: 'T2', label: 'Trimestre 2 (Janvier – Mars 2027)' },
  { key: 'T3', label: 'Trimestre 3 (Avril – Juin 2027)' },
  { key: 'T4', label: 'Trimestre 4 (Juillet – Septembre 2027)' },
];

const isQatTrackingItem = (category?: string, title?: string): boolean =>
  category === 'QAT_TRACKING' ||
  /\bB13\.3\b/i.test(title || '') ||
  /\bQAT\b/i.test(title || '');

const isQatDraftAchieved = (m?: B13QatMonthSubmission | null): boolean =>
  Boolean(m && m.is_completed && Array.isArray(m.files) && m.files.length > 0);

const isQatQuarterFinalAchieved = (m?: B13QatMonthSubmission | null): boolean =>
  Boolean(
    m &&
      m.is_quarter_end &&
      m.is_completed &&
      Array.isArray(m.quarter_final_files) &&
      m.quarter_final_files.length > 0
  );

const isQatMonthAchieved = (m?: B13QatMonthSubmission | null): boolean => {
  if (!m) return false;
  if (m.is_quarter_end) {
    return isQatDraftAchieved(m) && isQatQuarterFinalAchieved(m);
  }
  return isQatDraftAchieved(m);
};

const buildInitialQatMonthlySubmissions = (
  existing?: B13QatMonthSubmission[]
): B13QatMonthSubmission[] => {
  const byKey = new Map<string, B13QatMonthSubmission>();
  (existing || []).forEach((s) => {
    if (s && s.month_key) byKey.set(s.month_key, s);
  });
  return OFFICIAL_12_QAT_MONTHS.map((m) => {
    const found = byKey.get(m.month_key);
    if (found) {
      return {
        ...found,
        month_key: m.month_key,
        month_label: m.month_label,
        short_label: m.short_label,
        quarter: m.quarter,
        is_quarter_end: m.is_quarter_end,
        files: Array.isArray(found.files) ? found.files : [],
        quarter_final_files: Array.isArray(found.quarter_final_files)
          ? found.quarter_final_files
          : [],
      };
    }
    return {
      month_key: m.month_key,
      month_label: m.month_label,
      short_label: m.short_label,
      quarter: m.quarter,
      is_quarter_end: m.is_quarter_end,
      is_completed: false,
      files: [],
      quarter_final_files: [],
    };
  });
};

const getQatMonthRatePct = (m?: B13QatMonthSubmission | null): number => {
  if (!m) return 0;
  const hasDraft = isQatDraftAchieved(m);
  if (m.is_quarter_end) {
    const hasFinal = isQatQuarterFinalAchieved(m);
    if (hasDraft && hasFinal) return 100;
    if (hasDraft || hasFinal) return 50;
    return 0;
  }
  return hasDraft ? 100 : 0;
};

const computeQat12MonthsProgress = (subs?: B13QatMonthSubmission[]) => {
  const months = buildInitialQatMonthlySubmissions(subs);
  const achievedDraftsCount = months.filter(isQatDraftAchieved).length;
  const achievedQuartersCount = months.filter(isQatQuarterFinalAchieved).length;
  const achievedCount = months.filter(isQatMonthAchieved).length;
  const pendingProofCount = months.filter(
    (m) => m.is_completed && !isQatMonthAchieved(m)
  ).length;
  const totalFiles = months.reduce(
    (sum, m) => sum + (m.files?.length || 0) + (m.quarter_final_files?.length || 0),
    0
  );
  // 12 mois = 100% annuel (chaque mois validé vaut 100% mensuel = 1/12 soit 8,33% de l'année)
  const monthlyUnitsSum = months.reduce((sum, m) => sum + getQatMonthRatePct(m) / 100, 0);
  const pct =
    achievedCount >= 12 ? 100 : Math.min(100, Math.round((monthlyUnitsSum / 12) * 100));
  return {
    achievedDraftsCount,
    achievedQuartersCount,
    achievedCount,
    pendingProofCount,
    totalFiles,
    total: 12,
    pct,
    months,
  };
};

// Les 4 trimestres officiels FY2026-2027 pour les Réunions GTT (B13.4 : 4 trimestres = 100%)
const OFFICIAL_4_GTT_QUARTERS: {
  quarter: 'T1' | 'T2' | 'T3' | 'T4';
  label: string;
  short_label: string;
}[] = [
  { quarter: 'T1', label: 'Trimestre 1 (Octobre – Décembre 2026)', short_label: 'T1 (Oct–Déc)' },
  { quarter: 'T2', label: 'Trimestre 2 (Janvier – Mars 2027)', short_label: 'T2 (Jan–Mar)' },
  { quarter: 'T3', label: 'Trimestre 3 (Avril – Juin 2027)', short_label: 'T3 (Avr–Juin)' },
  { quarter: 'T4', label: 'Trimestre 4 (Juillet – Septembre 2027)', short_label: 'T4 (Juil–Sept)' },
];

const isGttTrackingItem = (category?: string, title?: string): boolean =>
  category === 'GTT_MEETING' || /\bB13\.4\b/i.test(title || '');

// Distingue strictement les vraies Réunions GTT (B13.4) des ateliers de validation (ex. ILP B13.1, Quantification B13.2)
const isValidationWorkshopMeeting = (m?: MeetingSession | null): boolean => {
  if (!m) return false;
  const wp = (m.work_plan_code || '').toUpperCase().trim();
  const title = (m.title || '').toLowerCase();
  const mentionsGtt = /\bgtt\b|groupe\s+(?:de\s+)?travail\s+technique/i.test(title);
  if (
    ['B13.1', 'B13.2', 'B13.5', 'B13.6', 'B13.7', 'B13.9', 'B13.11'].includes(wp) &&
    !mentionsGtt
  ) {
    return true;
  }
  if (m.meeting_type === 'ATELIER' && !mentionsGtt) {
    return true;
  }
  if (/atelier.*validation|validation.*donn[eé]es.*ilp/i.test(title) && !mentionsGtt) {
    return true;
  }
  return false;
};

const isRealGttMeeting = (m?: MeetingSession | null): boolean => {
  if (!m || isValidationWorkshopMeeting(m)) return false;
  const wp = (m.work_plan_code || '').toUpperCase().trim();
  const title = (m.title || '').toLowerCase();
  return (
    m.meeting_type === 'GTT' ||
    wp === 'B13.4' ||
    /\bgtt\b|groupe\s+(?:de\s+)?travail\s+technique/i.test(title)
  );
};

const getQuarterFromSessionDate = (dateStr?: string): 'T1' | 'T2' | 'T3' | 'T4' | null => {
  if (!dateStr) return null;
  const match = dateStr.match(/^(\d{4})-(\d{2})/);
  if (!match) return null;
  const month = Number(match[2]);
  if (month >= 10 && month <= 12) return 'T1';
  if (month >= 1 && month <= 3) return 'T2';
  if (month >= 4 && month <= 6) return 'T3';
  if (month >= 7 && month <= 9) return 'T4';
  return null;
};

const buildInitialGttQuarterSubmissions = (
  existing?: B13GttQuarterSubmission[]
): B13GttQuarterSubmission[] => {
  const byQuarter = new Map<string, B13GttQuarterSubmission>();
  (existing || []).forEach((s) => {
    if (s && s.quarter) byQuarter.set(s.quarter, s);
  });
  return OFFICIAL_4_GTT_QUARTERS.map((q) => {
    const found = byQuarter.get(q.quarter);
    if (found) {
      return {
        ...found,
        quarter: q.quarter,
        label: q.label,
        short_label: q.short_label,
        files: Array.isArray(found.files) ? found.files : [],
      };
    }
    return {
      quarter: q.quarter,
      label: q.label,
      short_label: q.short_label,
      is_validated: false,
      files: [],
    };
  });
};

const isGttQuarterValidated = (qSub?: B13GttQuarterSubmission | null): boolean =>
  Boolean(
    qSub &&
      qSub.is_validated &&
      ((Array.isArray(qSub.files) && qSub.files.length > 0) || Boolean(qSub.linked_meeting_id))
  );

const computeGtt4QuartersProgress = (subs?: B13GttQuarterSubmission[]) => {
  const quarters = buildInitialGttQuarterSubmissions(subs);
  const validatedCount = quarters.filter(isGttQuarterValidated).length;
  const pendingCount = quarters.filter(
    (q) => q.is_validated && !isGttQuarterValidated(q)
  ).length;
  const totalFiles = quarters.reduce((sum, q) => sum + (q.files?.length || 0), 0);
  const linkedMeetingsCount = quarters.filter((q) => Boolean(q.linked_meeting_id)).length;
  // 4 trimestres = 100% annuel (chaque trimestre validé = 100% trimestriel = 25% annuel)
  const pct = validatedCount >= 4 ? 100 : validatedCount * 25;
  return {
    validatedCount,
    pendingCount,
    totalFiles,
    linkedMeetingsCount,
    total: 4,
    pct,
    quarters,
  };
};

export default function B13Page() {
  const { 
    b13Items, 
    updateB13Item, 
    addB13Item, 
    deleteB13Item, 
    meetings, 
    addMeeting, 
    updateMeeting, 
    deleteMeeting, 
    users, 
    currentUser 
  } = useApp();

  const isPartner = isReadOnlyRole(currentUser);

  // Navigation par onglets (avec onglet dédié aux réunions GTT & livrables)
  const [activeTab, setActiveTab] = useState<'DELIVERABLES' | 'OPERATIONAL' | 'GTT_MEETINGS' | 'TIMELINE' | 'GUIDE'>('DELIVERABLES');

  // Filtres
  const [selectedSemester, setSelectedSemester] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modales d'administration B13
  const [quickUpdateItem, setQuickUpdateItem] = useState<B13Item | null>(null);
  const [quickProgress, setQuickProgress] = useState<number>(0);
  const [quickStatus, setQuickStatus] = useState<B13Item['status']>('PLANIFIE');
  const [quickNotes, setQuickNotes] = useState<string>('');
  const [quickEvidence, setQuickEvidence] = useState<string>('');
  const [quickPoaZones, setQuickPoaZones] = useState<B13PoaZoneSubmission[]>([]);
  const [touchedPoaZones, setTouchedPoaZones] = useState<Set<string>>(new Set());
  const [poaUploadingSlot, setPoaUploadingSlot] = useState<string | null>(null);
  const [poaViewerItem, setPoaViewerItem] = useState<B13Item | null>(null);
  const [quickEvidenceFiles, setQuickEvidenceFiles] = useState<B13AttachedDoc[]>([]);
  const [quickUploadingFiles, setQuickUploadingFiles] = useState<boolean>(false);

  const [editModalItem, setEditModalItem] = useState<B13Item | null>(null);
  const [isNewModalOpen, setIsNewModalOpen] = useState<boolean>(false);
  const [formCategory, setFormCategory] = useState<B13Item['category']>('ILP_VALIDATION');
  const [formTitle, setFormTitle] = useState<string>('');
  const [formSemester, setFormSemester] = useState<'S1_2026_2027' | 'S2_2026_2027'>('S1_2026_2027');
  const [formIsPredefined, setFormIsPredefined] = useState<boolean>(false);
  const [formLeadExpertId, setFormLeadExpertId] = useState<string>('usr-cs');
  const [formExecutionDate, setFormExecutionDate] = useState<string>('');
  const [formStatus, setFormStatus] = useState<B13Item['status']>('PLANIFIE');
  const [formProgress, setFormProgress] = useState<number>(0);
  const [formNotes, setFormNotes] = useState<string>('');
  const [formEvidence, setFormEvidence] = useState<string>('');
  const [formDeliverableCode, setFormDeliverableCode] = useState<string>('');
  const [formEvidenceFiles, setFormEvidenceFiles] = useState<B13AttachedDoc[]>([]);
  const [formUploadingFiles, setFormUploadingFiles] = useState<boolean>(false);
  const [formQatMonths, setFormQatMonths] = useState<B13QatMonthSubmission[]>([]);
  const [qatUploadingMonth, setQatUploadingMonth] = useState<string | null>(null);
  const [qatViewerItem, setQatViewerItem] = useState<B13Item | null>(null);
  const [formGttQuarters, setFormGttQuarters] = useState<B13GttQuarterSubmission[]>([]);
  const [gttUploadingQuarter, setGttUploadingQuarter] = useState<string | null>(null);
  const [gttViewerItem, setGttViewerItem] = useState<B13Item | null>(null);

  const [deleteConfirmItem, setDeleteConfirmItem] = useState<B13Item | null>(null);

  // ====================================================
  // ÉTATS SPÉCIFIQUES : RÉUNIONS GTT & GESTION DES LIVRABLES
  // ====================================================
  // Uniquement les vraies réunions GTT (exclut les ateliers de validation ILP B13.1, etc.)
  const gttMeetings = useMemo(() => {
    return (meetings || []).filter((m) => isRealGttMeeting(m));
  }, [meetings]);

  // Modale de dépôt et gestion des livrables de la réunion GTT
  const [selectedGttMeeting, setSelectedGttMeeting] = useState<MeetingSession | null>(null);
  const [deliverablesForm, setDeliverablesForm] = useState<{
    report_attachment_name: string;
    report_attachment_url: string;
    report_attachment_size_kb: number;
    report_attachment_chunk_ids?: string[];
    report_attachment_compressed?: boolean;
    report_attachment_mime?: string;
    pv_attachment_name: string;
    pv_attachment_url: string;
    pv_attachment_size_kb?: number;
    pv_attachment_chunk_ids?: string[];
    pv_attachment_compressed?: boolean;
    pv_attachment_mime?: string;
    attendance_sheet_name: string;
    attendance_sheet_url: string;
    attendance_sheet_size_kb: number;
    attendance_sheet_chunk_ids?: string[];
    attendance_sheet_compressed?: boolean;
    attendance_sheet_mime?: string;
    summary_report: string;
    decisions: MeetingDecision[];
  }>({
    report_attachment_name: '',
    report_attachment_url: '',
    report_attachment_size_kb: 0,
    pv_attachment_name: '',
    pv_attachment_url: '',
    attendance_sheet_name: '',
    attendance_sheet_url: '',
    attendance_sheet_size_kb: 0,
    summary_report: '',
    decisions: [],
  });
  const [newDecisionDesc, setNewDecisionDesc] = useState('');
  const [newDecisionResp, setNewDecisionResp] = useState('');
  const [newDecisionDeadline, setNewDecisionDeadline] = useState('');

  // Modale de consultation complète d'une réunion GTT
  const [viewGttMeeting, setViewGttMeeting] = useState<MeetingSession | null>(null);

  // Modale pour organiser une nouvelle réunion GTT directement depuis B13
  const [createGttModalOpen, setCreateGttModalOpen] = useState(false);
  const [newGttForm, setNewGttForm] = useState({
    title: 'Session Mensuelle GTT — Analyse des Approvisionnements',
    session_date: new Date().toISOString().substring(0, 10),
    start_time: '09:00',
    end_time: '12:30',
    format: 'HYBRIDE' as const,
    location: 'Salle de réunion DPAS / Cotonou & En ligne',
    organizer_id: 'usr-cs',
    organizer_name: 'Dr Abadji T. Edith DANHIN (ADAHIN)',
    objectives: 'Examen des consommations eSIGL et validation du plan d’approvisionnement',
    agenda: '1. Revue des stocks SoBAPS et zones sanitaires.\n2. Analyse des consommations eSIGL.\n3. Recommandations et plan de distribution.',
    status: 'PLANIFIEE' as const,
  });

  // Séparation Unités Contractuelles (Paiement) vs Activités Opérationnelles
  const predefinedDeliverables = useMemo(() => {
    return b13Items.filter(i => i.is_predefined_deliverable);
  }, [b13Items]);

  const operationalItems = useMemo(() => {
    return b13Items.filter(i => !i.is_predefined_deliverable);
  }, [b13Items]);

  // Filtrage des activités opérationnelles
  const filteredOperational = useMemo(() => {
    return operationalItems.filter(item => {
      const matchesSemester = selectedSemester === 'ALL' || item.semester === selectedSemester;
      const matchesCat = selectedCategory === 'ALL' || item.category === selectedCategory;
      const matchesSearch = searchQuery.trim() === '' || 
        item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (item.notes && item.notes.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchesSemester && matchesCat && matchesSearch;
    });
  }, [operationalItems, selectedSemester, selectedCategory, searchQuery]);

  // Calculs KPI & Baromètre financier
  const stats = useMemo(() => {
    const s1Deliverables = predefinedDeliverables.filter(i => i.semester === 'S1_2026_2027');
    const s2Deliverables = predefinedDeliverables.filter(i => i.semester === 'S2_2026_2027');

    const s1Validated = s1Deliverables.filter(i => i.status === 'VALIDE' || i.status === 'TRANSMIS').length;
    const s2Validated = s2Deliverables.filter(i => i.status === 'VALIDE' || i.status === 'TRANSMIS').length;

    // Projection de paiement semestrielle : 2 unités = 100%, 1 unité = 50%, 0 unité = 0%
    const s1PayoutPct = s1Validated >= 2 ? 100 : s1Validated === 1 ? 50 : 0;
    const s2PayoutPct = s2Validated >= 2 ? 100 : s2Validated === 1 ? 50 : 0;

    // Moyenne d'avancement
    const totalItems = b13Items.length;
    const avgProgress = totalItems > 0
      ? Math.round(b13Items.reduce((acc, curr) => acc + (curr.progress_pct || 0), 0) / totalItems)
      : 0;

    // Échéance la plus proche (en excluant les items déjà validés/transmis et en comparant à fin de journée)
    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const pendingItems = [...b13Items]
      .filter(i => i.status !== 'VALIDE' && i.status !== 'TRANSMIS' && Boolean(i.execution_date))
      .sort((a, b) => new Date(`${a.execution_date}T23:59:59`).getTime() - new Date(`${b.execution_date}T23:59:59`).getTime());
    const upcomingNotPast = pendingItems.find(
      i => new Date(`${i.execution_date}T23:59:59`).getTime() >= todayMidnight
    );
    const nextItem = upcomingNotPast || pendingItems[0] || null;

    let daysToNext: number | null = null;
    if (nextItem) {
      const [yy, mm, dd] = nextItem.execution_date.split('-').map(Number);
      const targetMidnight = new Date(yy, (mm || 1) - 1, dd || 1).getTime();
      daysToNext = Math.round((targetMidnight - todayMidnight) / (1000 * 60 * 60 * 24));
    }

    return {
      s1Deliverables,
      s2Deliverables,
      s1Validated,
      s2Validated,
      s1PayoutPct,
      s2PayoutPct,
      avgProgress,
      nextItem,
      daysToNext,
      totalCount: totalItems,
      operationalCount: operationalItems.length,
    };
  }, [b13Items, predefinedDeliverables, operationalItems]);

  // Timeline : groupement chronologique par mois d'échéance
  const timelineGroups = useMemo(() => {
    const map = new Map<string, B13Item[]>();
    const sorted = [...b13Items].sort((a, b) => new Date(a.execution_date).getTime() - new Date(b.execution_date).getTime());
    sorted.forEach(item => {
      const date = new Date(item.execution_date);
      const monthYear = date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
      const capitalMonth = monthYear.charAt(0).toUpperCase() + monthYear.slice(1);
      if (!map.has(capitalMonth)) {
        map.set(capitalMonth, []);
      }
      map.get(capitalMonth)!.push(item);
    });
    return Array.from(map.entries());
  }, [b13Items]);

  // Ouverture modale mise à jour rapide
  const handleOpenQuickUpdate = (item: B13Item) => {
    setQuickUpdateItem(item);
    setQuickNotes(item.notes || '');
    setQuickEvidence(item.verification_evidence_url || '');
    setTouchedPoaZones(new Set());
    setPoaUploadingSlot(null);
    setQuickEvidenceFiles(item.evidence_files ? [...item.evidence_files] : []);
    setQuickUploadingFiles(false);

    if (isPoa9ZonesItem(item)) {
      const statsPoa = computePoa9ZonesProgress(item.poa_zone_submissions);
      setQuickPoaZones(statsPoa.zones);
      setQuickProgress(statsPoa.pct);
      if (statsPoa.completedCount >= 9) {
        setQuickStatus(item.status === 'VALIDE' ? 'VALIDE' : 'TRANSMIS');
      } else if (statsPoa.completedCount > 0 || statsPoa.partialCount > 0) {
        setQuickStatus('EN_COURS');
      } else {
        setQuickStatus(item.status === 'VALIDE' || item.status === 'TRANSMIS' ? 'EN_COURS' : item.status);
      }
    } else {
      setQuickPoaZones([]);
      setQuickProgress(item.progress_pct);
      setQuickStatus(item.status);
    }
  };

  // Bascule (cocher/décocher) d'une zone sanitaire dans le suivi POA 9 zones
  const handlePoaZoneToggle = (zoneName: string) => {
    setTouchedPoaZones((prev) => new Set(prev).add(zoneName));
    setQuickPoaZones((prev) => {
      const next = prev.map((z) => {
        if (z.zone_name !== zoneName) return z;
        const nextChecked = !z.is_completed;
        return {
          ...z,
          is_completed: nextChecked,
          submitted_by_id: nextChecked ? (z.submitted_by_id || currentUser?.id) : z.submitted_by_id,
          submitted_by_name: nextChecked ? (z.submitted_by_name || currentUser?.full_name) : z.submitted_by_name,
        };
      });
      const statsPoa = computePoa9ZonesProgress(next);
      setQuickProgress(statsPoa.pct);
      if (statsPoa.completedCount >= 9) {
        setQuickStatus((st) => (st === 'VALIDE' ? 'VALIDE' : 'TRANSMIS'));
      } else if (statsPoa.completedCount > 0 || statsPoa.partialCount > 0) {
        setQuickStatus('EN_COURS');
      } else {
        setQuickStatus('PLANIFIE');
      }
      return next;
    });
  };

  // Chargement d'un document POA ou d'une Note de service MCZS pour une zone sanitaire
  const handlePoaZoneFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    zoneName: string,
    slot: 'poa' | 'note'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const slotKey = `${zoneName}::${slot}`;
    setPoaUploadingSlot(slotKey);
    try {
      const uploaded = await uploadOptimizedDocument(file);
      const nowIso = new Date().toISOString();
      const attachedDoc: B13AttachedDoc = {
        file_name: uploaded.file_name,
        file_type: uploaded.file_type,
        mime_type: uploaded.mime_type,
        file_size_kb: uploaded.file_size_kb,
        original_size_kb: uploaded.original_size_kb,
        is_compressed: uploaded.is_compressed,
        storage_mode: uploaded.storage_mode,
        chunk_ids: uploaded.chunk_ids,
        file_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
        uploaded_at: nowIso,
        uploaded_by: currentUser?.full_name || 'RSCO SaniNova',
      };

      const nowFr = new Date().toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });

      setTouchedPoaZones((prev) => new Set(prev).add(zoneName));
      setQuickPoaZones((prev) => {
        const next = prev.map((z) => {
          if (z.zone_name !== zoneName) return z;
          return {
            ...z,
            is_completed: true,
            poa_doc: slot === 'poa' ? attachedDoc : z.poa_doc,
            service_note_doc: slot === 'note' ? attachedDoc : z.service_note_doc,
            submitted_by_id: currentUser?.id || z.submitted_by_id,
            submitted_by_name: currentUser?.full_name || z.submitted_by_name,
            submitted_at: nowFr,
          };
        });
        const statsPoa = computePoa9ZonesProgress(next);
        setQuickProgress(statsPoa.pct);
        if (statsPoa.completedCount >= 9) {
          setQuickStatus((st) => (st === 'VALIDE' ? 'VALIDE' : 'TRANSMIS'));
        } else if (statsPoa.completedCount > 0 || statsPoa.partialCount > 0) {
          setQuickStatus('EN_COURS');
        }
        return next;
      });
    } catch (err: any) {
      alert('Erreur lors du téléversement du fichier : ' + (err?.message || err));
    } finally {
      setPoaUploadingSlot(null);
      e.target.value = '';
    }
  };

  // Retrait d'une pièce jointe sur une zone POA
  const handleRemovePoaZoneDoc = (zoneName: string, slot: 'poa' | 'note') => {
    setTouchedPoaZones((prev) => new Set(prev).add(zoneName));
    setQuickPoaZones((prev) => {
      const next = prev.map((z) => {
        if (z.zone_name !== zoneName) return z;
        const nextPoa = slot === 'poa' ? undefined : z.poa_doc;
        const nextNote = slot === 'note' ? undefined : z.service_note_doc;
        return {
          ...z,
          poa_doc: nextPoa,
          service_note_doc: nextNote,
          is_completed: Boolean(nextPoa || nextNote) ? z.is_completed : false,
        };
      });
      const statsPoa = computePoa9ZonesProgress(next);
      setQuickProgress(statsPoa.pct);
      if (statsPoa.completedCount >= 9) {
        setQuickStatus((st) => (st === 'VALIDE' ? 'VALIDE' : 'TRANSMIS'));
      } else if (statsPoa.completedCount > 0 || statsPoa.partialCount > 0) {
        setQuickStatus('EN_COURS');
      } else {
        setQuickStatus('PLANIFIE');
      }
      return next;
    });
  };

  // Sauvegarde modale mise à jour rapide
  const handleSaveQuickUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickUpdateItem) return;

    const now = new Date();
    const timestamp = `${now.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })} à ${now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;

    if (isPoa9ZonesItem(quickUpdateItem)) {
      // Fusion anti-collision multi-RSCO : on conserve les dépôts récents d'autres RSCO sur les zones non modifiées localement
      const latestItem = b13Items.find((i) => i.id === quickUpdateItem.id) || quickUpdateItem;
      const latestByZone = new Map<string, B13PoaZoneSubmission>();
      buildInitialPoaSubmissions(latestItem.poa_zone_submissions).forEach((z) => {
        latestByZone.set(z.zone_name, z);
      });

      const mergedZones = quickPoaZones.map((localZone) => {
        if (touchedPoaZones.has(localZone.zone_name)) return localZone;
        return latestByZone.get(localZone.zone_name) || localZone;
      });

      const statsPoa = computePoa9ZonesProgress(mergedZones);
      const savedZones = mergedZones.filter(
        (z) => z.is_completed || Boolean(z.poa_doc) || Boolean(z.service_note_doc)
      );

      const finalStatus: B13Item['status'] =
        statsPoa.completedCount >= 9
          ? quickStatus === 'VALIDE'
            ? 'VALIDE'
            : 'TRANSMIS'
          : statsPoa.completedCount > 0 || statsPoa.partialCount > 0
            ? 'EN_COURS'
            : 'PLANIFIE';

      const autoEvidence =
        statsPoa.completedCount > 0 || statsPoa.partialCount > 0
          ? `${statsPoa.completedCount}/9 zones complètes (POA + Note de service MCZS)`
          : quickEvidence.trim() || undefined;

      const updated: B13Item = {
        ...latestItem,
        progress_pct: statsPoa.pct,
        status: finalStatus,
        notes: quickNotes.trim() || undefined,
        verification_evidence_url: autoEvidence,
        poa_zone_submissions: savedZones,
        last_updated_at: timestamp,
        last_updated_by: currentUser?.full_name || 'Équipe SaniNova',
      };

      updateB13Item(updated);
      setQuickUpdateItem(null);
      return;
    }

    const updated: B13Item = {
      ...quickUpdateItem,
      progress_pct: Number(quickProgress),
      status: quickStatus,
      notes: quickNotes.trim() || undefined,
      verification_evidence_url:
        quickEvidence.trim() ||
        (quickEvidenceFiles.length > 0
          ? `${quickEvidenceFiles.length} preuve(s) déposée(s)`
          : undefined),
      evidence_files: quickEvidenceFiles,
      last_updated_at: timestamp,
      last_updated_by: currentUser?.full_name || 'Équipe SaniNova',
    };

    updateB13Item(updated);
    setQuickUpdateItem(null);
  };

  // Téléversement multi-fichiers pour la modale rapide (livrables non-POA)
  const handleQuickEvidenceFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    if (fileList.length === 0) return;
    setQuickUploadingFiles(true);
    try {
      const uploadedDocs: B13AttachedDoc[] = [];
      for (const file of fileList) {
        const uploaded = await uploadOptimizedDocument(file);
        uploadedDocs.push({
          id: `b13-ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          file_name: uploaded.file_name,
          file_type: uploaded.file_type,
          mime_type: uploaded.mime_type,
          file_size_kb: uploaded.file_size_kb,
          original_size_kb: uploaded.original_size_kb,
          is_compressed: uploaded.is_compressed,
          storage_mode: uploaded.storage_mode,
          chunk_ids: uploaded.chunk_ids,
          file_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
          uploaded_at: new Date().toISOString(),
          uploaded_by: currentUser?.full_name || 'Équipe SaniNova',
        });
      }
      setQuickEvidenceFiles((prev) => {
        const next = [...prev, ...uploadedDocs];
        setQuickProgress((cur) => (cur === 0 ? 25 : cur));
        setQuickStatus((st) => (st === 'PLANIFIE' ? 'EN_COURS' : st));
        return next;
      });
    } catch (err: any) {
      alert('Erreur lors du téléversement : ' + (err?.message || err));
    } finally {
      setQuickUploadingFiles(false);
      e.target.value = '';
    }
  };

  const handleRemoveQuickEvidenceFile = (idx: number) => {
    setQuickEvidenceFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  // Bascule (cocher/décocher) d'un mois dans le suivi mensuel QAT (12 mois : Oct 2026 – Sept 2027)
  const handleToggleQatMonth = (monthKey: string) => {
    setFormQatMonths((prev) => {
      const next = prev.map((m) => {
        if (m.month_key !== monthKey) return m;
        const nextChecked = !m.is_completed;
        return {
          ...m,
          is_completed: nextChecked,
          submitted_by_id: nextChecked ? (m.submitted_by_id || currentUser?.id) : m.submitted_by_id,
          submitted_by_name: nextChecked ? (m.submitted_by_name || currentUser?.full_name) : m.submitted_by_name,
        };
      });
      const statsQat = computeQat12MonthsProgress(next);
      setFormProgress(statsQat.pct);
      if (statsQat.pct >= 100) {
        setFormStatus((st) => (st === 'VALIDE' ? 'VALIDE' : 'TRANSMIS'));
      } else if (statsQat.pct > 0 || statsQat.pendingProofCount > 0) {
        setFormStatus('EN_COURS');
      } else {
        setFormStatus('PLANIFIE');
      }
      return next;
    });
  };

  // Téléversement multi-fichiers de preuves QAT (slot = 'draft' mensuel OU 'quarter_final' version finale trimestrielle)
  const handleQatMonthFilesUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    monthKey: string,
    slot: 'draft' | 'quarter_final' = 'draft'
  ) => {
    const fileList = Array.from(e.target.files || []);
    if (fileList.length === 0) return;
    setQatUploadingMonth(`${monthKey}::${slot}`);
    try {
      const targetMonth = OFFICIAL_12_QAT_MONTHS.find((m) => m.month_key === monthKey);
      const uploadedDocs: B13AttachedDoc[] = [];
      for (const file of fileList) {
        const uploaded = await uploadOptimizedDocument(file);
        uploadedDocs.push({
          id: `b13-qat-${monthKey}-${slot}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          submission_kind: slot === 'quarter_final' ? 'VERSION_TRIMESTRIELLE' : 'DRAFT_MENSUEL',
          submission_period:
            slot === 'quarter_final' && targetMonth
              ? `${targetMonth.quarter} (${targetMonth.month_label})`
              : targetMonth?.month_label || monthKey,
          file_name: uploaded.file_name,
          file_type: uploaded.file_type,
          mime_type: uploaded.mime_type,
          file_size_kb: uploaded.file_size_kb,
          original_size_kb: uploaded.original_size_kb,
          is_compressed: uploaded.is_compressed,
          storage_mode: uploaded.storage_mode,
          chunk_ids: uploaded.chunk_ids,
          file_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
          uploaded_at: new Date().toISOString(),
          uploaded_by: currentUser?.full_name || 'Dr Abadji T. Edith DANHIN (ADAHIN)',
        });
      }

      const nowFr = new Date().toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });

      setFormQatMonths((prev) => {
        const next = prev.map((m) => {
          if (m.month_key !== monthKey) return m;
          return {
            ...m,
            is_completed: true,
            files: slot === 'draft' ? [...(m.files || []), ...uploadedDocs] : (m.files || []),
            quarter_final_files:
              slot === 'quarter_final'
                ? [...(m.quarter_final_files || []), ...uploadedDocs]
                : (m.quarter_final_files || []),
            submitted_by_id: currentUser?.id || m.submitted_by_id,
            submitted_by_name: currentUser?.full_name || m.submitted_by_name,
            submitted_at: nowFr,
          };
        });
        const statsQat = computeQat12MonthsProgress(next);
        setFormProgress(statsQat.pct);
        if (statsQat.pct >= 100) {
          setFormStatus((st) => (st === 'VALIDE' ? 'VALIDE' : 'TRANSMIS'));
        } else if (statsQat.pct > 0 || statsQat.pendingProofCount > 0) {
          setFormStatus('EN_COURS');
        }
        return next;
      });
    } catch (err: any) {
      alert('Erreur lors du téléversement du fichier : ' + (err?.message || err));
    } finally {
      setQatUploadingMonth(null);
      e.target.value = '';
    }
  };

  // Retrait d'une preuve sur un mois QAT (draft ou version finale trimestrielle)
  const handleRemoveQatMonthFile = (
    monthKey: string,
    fileIdx: number,
    slot: 'draft' | 'quarter_final' = 'draft'
  ) => {
    setFormQatMonths((prev) => {
      const next = prev.map((m) => {
        if (m.month_key !== monthKey) return m;
        const nextDrafts =
          slot === 'draft' ? (m.files || []).filter((_, i) => i !== fileIdx) : (m.files || []);
        const nextFinals =
          slot === 'quarter_final'
            ? (m.quarter_final_files || []).filter((_, i) => i !== fileIdx)
            : (m.quarter_final_files || []);
        return {
          ...m,
          files: nextDrafts,
          quarter_final_files: nextFinals,
          is_completed: nextDrafts.length > 0 || nextFinals.length > 0 ? m.is_completed : false,
        };
      });
      const statsQat = computeQat12MonthsProgress(next);
      setFormProgress(statsQat.pct);
      if (statsQat.pct >= 100) {
        setFormStatus((st) => (st === 'VALIDE' ? 'VALIDE' : 'TRANSMIS'));
      } else if (statsQat.pct > 0 || statsQat.pendingProofCount > 0) {
        setFormStatus('EN_COURS');
      } else {
        setFormStatus('PLANIFIE');
      }
      return next;
    });
  };

  // Recalcule automatiquement avancement & statut pour les autres activités B13 (hors QAT 12 mois)
  const applyAutoProgressFromEvidenceFiles = (
    files: B13AttachedDoc[],
    hadManualOnlyBefore = false
  ) => {
    if (files.length > 0) {
      setFormProgress((cur) => {
        if (cur === 0) return Math.min(100, Math.max(25, files.length * 25));
        if (hadManualOnlyBefore) return Math.min(100, Math.max(cur, files.length * 25));
        return cur;
      });
      setFormStatus((st) => (st === 'PLANIFIE' ? 'EN_COURS' : st));
    }
  };

  // Téléversement multi-fichiers générique (activités B13 hors QAT 12 mois)
  const handleFormEvidenceFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    if (fileList.length === 0) return;
    setFormUploadingFiles(true);
    try {
      const uploadedDocs: B13AttachedDoc[] = [];
      for (const file of fileList) {
        const uploaded = await uploadOptimizedDocument(file);
        uploadedDocs.push({
          id: `b13-ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          submission_kind: 'AUTRE',
          file_name: uploaded.file_name,
          file_type: uploaded.file_type,
          mime_type: uploaded.mime_type,
          file_size_kb: uploaded.file_size_kb,
          original_size_kb: uploaded.original_size_kb,
          is_compressed: uploaded.is_compressed,
          storage_mode: uploaded.storage_mode,
          chunk_ids: uploaded.chunk_ids,
          file_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
          uploaded_at: new Date().toISOString(),
          uploaded_by: currentUser?.full_name || 'Équipe SaniNova',
        });
      }

      setFormEvidenceFiles((prev) => {
        const next = [...prev, ...uploadedDocs];
        applyAutoProgressFromEvidenceFiles(next, prev.length === 0);
        return next;
      });
    } catch (err: any) {
      alert('Erreur lors du téléversement du fichier : ' + (err?.message || err));
    } finally {
      setFormUploadingFiles(false);
      e.target.value = '';
    }
  };

  const handleRemoveFormEvidenceFile = (idx: number) => {
    setFormEvidenceFiles((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      applyAutoProgressFromEvidenceFiles(next);
      return next;
    });
  };

  // ====================================================
  // GESTIONNAIRES TRIMESTRIELS RÉUNIONS GTT (T1 à T4)
  // ====================================================
  const handleToggleGttQuarter = (quarter: 'T1' | 'T2' | 'T3' | 'T4') => {
    setFormGttQuarters((prev) => {
      const next = prev.map((q) => {
        if (q.quarter !== quarter) return q;
        const nextChecked = !q.is_validated;
        return {
          ...q,
          is_validated: nextChecked,
          validated_by_id: nextChecked ? (q.validated_by_id || currentUser?.id) : q.validated_by_id,
          validated_by_name: nextChecked ? (q.validated_by_name || currentUser?.full_name) : q.validated_by_name,
        };
      });
      const statsGtt = computeGtt4QuartersProgress(next);
      setFormProgress(statsGtt.pct);
      if (statsGtt.pct >= 100) {
        setFormStatus((st) => (st === 'VALIDE' ? 'VALIDE' : 'TRANSMIS'));
      } else if (statsGtt.pct > 0 || statsGtt.pendingCount > 0) {
        setFormStatus('EN_COURS');
      } else {
        setFormStatus('PLANIFIE');
      }
      return next;
    });
  };

  const handleLinkGttMeetingToQuarter = (quarter: 'T1' | 'T2' | 'T3' | 'T4', meetingId: string) => {
    const selectedMeet = meetingId ? gttMeetings.find((m) => m.id === meetingId) : undefined;
    const nowFr = new Date().toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

    setFormGttQuarters((prev) => {
      const next = prev.map((q) => {
        if (q.quarter !== quarter) return q;
        if (!selectedMeet) {
          const hasFiles = Array.isArray(q.files) && q.files.length > 0;
          return {
            ...q,
            linked_meeting_id: undefined,
            linked_meeting_title: undefined,
            linked_meeting_date: undefined,
            is_validated: hasFiles ? q.is_validated : false,
          };
        }
        return {
          ...q,
          is_validated: true,
          linked_meeting_id: selectedMeet.id,
          linked_meeting_title: selectedMeet.title,
          linked_meeting_date: selectedMeet.session_date,
          validated_by_id: currentUser?.id || q.validated_by_id,
          validated_by_name: currentUser?.full_name || q.validated_by_name,
          validated_at: nowFr,
        };
      });
      const statsGtt = computeGtt4QuartersProgress(next);
      setFormProgress(statsGtt.pct);
      if (statsGtt.pct >= 100) {
        setFormStatus((st) => (st === 'VALIDE' ? 'VALIDE' : 'TRANSMIS'));
      } else if (statsGtt.pct > 0 || statsGtt.pendingCount > 0) {
        setFormStatus('EN_COURS');
      } else {
        setFormStatus('PLANIFIE');
      }
      return next;
    });
  };

  const handleGttQuarterFilesUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    quarter: 'T1' | 'T2' | 'T3' | 'T4'
  ) => {
    const fileList = Array.from(e.target.files || []);
    if (fileList.length === 0) return;
    setGttUploadingQuarter(quarter);
    try {
      const qMeta = OFFICIAL_4_GTT_QUARTERS.find((q) => q.quarter === quarter);
      const uploadedDocs: B13AttachedDoc[] = [];
      for (const file of fileList) {
        const uploaded = await uploadOptimizedDocument(file);
        uploadedDocs.push({
          id: `b13-gtt-${quarter}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          submission_kind: 'AUTRE',
          submission_period: qMeta?.label || quarter,
          file_name: uploaded.file_name,
          file_type: uploaded.file_type,
          mime_type: uploaded.mime_type,
          file_size_kb: uploaded.file_size_kb,
          original_size_kb: uploaded.original_size_kb,
          is_compressed: uploaded.is_compressed,
          storage_mode: uploaded.storage_mode,
          chunk_ids: uploaded.chunk_ids,
          file_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
          uploaded_at: new Date().toISOString(),
          uploaded_by: currentUser?.full_name || 'Dr Abadji T. Edith DANHIN (ADAHIN)',
        });
      }

      const nowFr = new Date().toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });

      setFormGttQuarters((prev) => {
        const next = prev.map((q) => {
          if (q.quarter !== quarter) return q;
          return {
            ...q,
            is_validated: true,
            files: [...(q.files || []), ...uploadedDocs],
            validated_by_id: currentUser?.id || q.validated_by_id,
            validated_by_name: currentUser?.full_name || q.validated_by_name,
            validated_at: nowFr,
          };
        });
        const statsGtt = computeGtt4QuartersProgress(next);
        setFormProgress(statsGtt.pct);
        if (statsGtt.pct >= 100) {
          setFormStatus((st) => (st === 'VALIDE' ? 'VALIDE' : 'TRANSMIS'));
        } else if (statsGtt.pct > 0) {
          setFormStatus('EN_COURS');
        }
        return next;
      });
    } catch (err: any) {
      alert('Erreur lors du téléversement du fichier : ' + (err?.message || err));
    } finally {
      setGttUploadingQuarter(null);
      e.target.value = '';
    }
  };

  const handleRemoveGttQuarterFile = (quarter: 'T1' | 'T2' | 'T3' | 'T4', fileIdx: number) => {
    setFormGttQuarters((prev) => {
      const next = prev.map((q) => {
        if (q.quarter !== quarter) return q;
        const nextFiles = (q.files || []).filter((_, i) => i !== fileIdx);
        return {
          ...q,
          files: nextFiles,
          is_validated: nextFiles.length > 0 || Boolean(q.linked_meeting_id) ? q.is_validated : false,
        };
      });
      const statsGtt = computeGtt4QuartersProgress(next);
      setFormProgress(statsGtt.pct);
      if (statsGtt.pct >= 100) {
        setFormStatus((st) => (st === 'VALIDE' ? 'VALIDE' : 'TRANSMIS'));
      } else if (statsGtt.pct > 0 || statsGtt.pendingCount > 0) {
        setFormStatus('EN_COURS');
      } else {
        setFormStatus('PLANIFIE');
      }
      return next;
    });
  };

  // Ouverture modale d'édition complète
  const handleOpenEdit = (item: B13Item) => {
    setEditModalItem(item);
    setFormCategory(item.category);
    setFormTitle(item.title);
    setFormSemester(item.semester);
    setFormIsPredefined(item.is_predefined_deliverable);
    setFormLeadExpertId(item.lead_expert_id);
    setFormExecutionDate(item.execution_date);
    setFormNotes(item.notes || '');
    setFormEvidence(item.verification_evidence_url || '');
    setFormDeliverableCode(item.deliverable_code || '');
    setFormEvidenceFiles(item.evidence_files ? [...item.evidence_files] : []);
    setFormUploadingFiles(false);
    setQatUploadingMonth(null);
    setGttUploadingQuarter(null);

    if (isQatTrackingItem(item.category, item.title)) {
      const qatStats = computeQat12MonthsProgress(item.qat_monthly_submissions);
      setFormQatMonths(qatStats.months);
      setFormGttQuarters([]);
      setFormProgress(
        (item.qat_monthly_submissions?.length || 0) > 0 ? qatStats.pct : item.progress_pct
      );
      setFormStatus(item.status);
    } else if (isGttTrackingItem(item.category, item.title)) {
      const gttStats = computeGtt4QuartersProgress(item.gtt_quarterly_submissions);
      setFormGttQuarters(gttStats.quarters);
      setFormQatMonths([]);
      setFormProgress(
        (item.gtt_quarterly_submissions?.length || 0) > 0 ? gttStats.pct : item.progress_pct
      );
      setFormStatus(item.status);
    } else {
      setFormQatMonths([]);
      setFormGttQuarters([]);
      setFormProgress(item.progress_pct);
      setFormStatus(item.status);
    }
    setIsNewModalOpen(false);
  };

  // Ouverture modale de création
  const handleOpenCreate = () => {
    setEditModalItem(null);
    setFormCategory('ILP_VALIDATION');
    setFormTitle('');
    setFormSemester('S1_2026_2027');
    setFormIsPredefined(false);
    setFormLeadExpertId(users.find(u => u.role === 'senior_advisor')?.id || users[0]?.id || 'usr-cs');
    setFormExecutionDate('');
    setFormStatus('PLANIFIE');
    setFormProgress(0);
    setFormNotes('');
    setFormEvidence('');
    setFormDeliverableCode('');
    setFormEvidenceFiles([]);
    setFormQatMonths(buildInitialQatMonthlySubmissions());
    setFormGttQuarters(buildInitialGttQuarterSubmissions());
    setFormUploadingFiles(false);
    setQatUploadingMonth(null);
    setGttUploadingQuarter(null);
    setIsNewModalOpen(true);
  };

  // Enregistrement création ou modification
  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      alert('Veuillez renseigner le titre de l’activité.');
      return;
    }

    const now = new Date();
    const timestamp = `${now.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })} à ${now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    const isQat = isQatTrackingItem(formCategory, formTitle);
    const isGtt = isGttTrackingItem(formCategory, formTitle);

    let finalProgress = Number(formProgress);
    let finalStatus = formStatus;
    let savedQatMonths: B13QatMonthSubmission[] | undefined = editModalItem?.qat_monthly_submissions;
    let savedGttQuarters: B13GttQuarterSubmission[] | undefined = editModalItem?.gtt_quarterly_submissions;
    let resolvedEvidenceUrl = formEvidence.trim() || undefined;

    if (isQat) {
      const qatStats = computeQat12MonthsProgress(formQatMonths);
      savedQatMonths = formQatMonths.filter(
        (m) =>
          m.is_completed ||
          (Array.isArray(m.files) && m.files.length > 0) ||
          (Array.isArray(m.quarter_final_files) && m.quarter_final_files.length > 0)
      );
      finalProgress = qatStats.pct;
      finalStatus =
        qatStats.pct >= 100
          ? formStatus === 'VALIDE'
            ? 'VALIDE'
            : 'TRANSMIS'
          : qatStats.pct > 0 || qatStats.pendingProofCount > 0
            ? 'EN_COURS'
            : 'PLANIFIE';
      resolvedEvidenceUrl =
        qatStats.totalFiles > 0
          ? `${qatStats.achievedDraftsCount}/12 drafts • ${qatStats.achievedQuartersCount}/4 finales trim. (${qatStats.totalFiles} preuve${qatStats.totalFiles > 1 ? 's' : ''})`
          : formEvidence.trim() || undefined;
    } else if (isGtt) {
      const gttStats = computeGtt4QuartersProgress(formGttQuarters);
      savedGttQuarters = formGttQuarters.filter(
        (q) => q.is_validated || Boolean(q.linked_meeting_id) || (Array.isArray(q.files) && q.files.length > 0)
      );
      finalProgress = gttStats.pct;
      finalStatus =
        gttStats.pct >= 100
          ? formStatus === 'VALIDE'
            ? 'VALIDE'
            : 'TRANSMIS'
          : gttStats.pct > 0 || gttStats.pendingCount > 0
            ? 'EN_COURS'
            : 'PLANIFIE';
      resolvedEvidenceUrl =
        gttStats.validatedCount > 0 || gttStats.totalFiles > 0
          ? `${gttStats.validatedCount}/4 trimestres GTT validés (${gttStats.totalFiles} preuve${gttStats.totalFiles > 1 ? 's' : ''}${gttStats.linkedMeetingsCount > 0 ? ` • ${gttStats.linkedMeetingsCount} séance${gttStats.linkedMeetingsCount > 1 ? 's' : ''} liée${gttStats.linkedMeetingsCount > 1 ? 's' : ''}` : ''})`
          : formEvidence.trim() || undefined;
    } else if (!resolvedEvidenceUrl && formEvidenceFiles.length > 0) {
      resolvedEvidenceUrl = `${formEvidenceFiles.length} preuve(s) de soumission jointe(s)`;
    }

    if (editModalItem) {
      const updated: B13Item = {
        ...editModalItem,
        category: formCategory,
        title: formTitle.trim(),
        semester: formSemester,
        is_predefined_deliverable: formIsPredefined,
        lead_expert_id: formLeadExpertId,
        execution_date: formExecutionDate,
        status: finalStatus,
        progress_pct: finalProgress,
        notes: formNotes.trim() || undefined,
        verification_evidence_url: resolvedEvidenceUrl,
        deliverable_code: formDeliverableCode.trim() || undefined,
        qat_monthly_submissions: isQat ? savedQatMonths : editModalItem.qat_monthly_submissions,
        gtt_quarterly_submissions: isGtt ? savedGttQuarters : editModalItem.gtt_quarterly_submissions,
        evidence_files: formEvidenceFiles,
        last_updated_at: timestamp,
        last_updated_by: currentUser?.full_name || 'Équipe SaniNova',
      };
      updateB13Item(updated);
      setEditModalItem(null);
    } else {
      const newItem: B13Item = {
        id: `b13-item-${Date.now()}`,
        category: formCategory,
        title: formTitle.trim(),
        semester: formSemester,
        is_predefined_deliverable: formIsPredefined,
        lead_expert_id: formLeadExpertId,
        execution_date: formExecutionDate,
        status: finalStatus,
        progress_pct: finalProgress,
        notes: formNotes.trim() || undefined,
        verification_evidence_url: resolvedEvidenceUrl,
        deliverable_code: formDeliverableCode.trim() || undefined,
        qat_monthly_submissions: isQat ? savedQatMonths : undefined,
        gtt_quarterly_submissions: isGtt ? savedGttQuarters : undefined,
        evidence_files: formEvidenceFiles,
        last_updated_at: timestamp,
        last_updated_by: currentUser?.full_name || 'Équipe SaniNova',
      };
      addB13Item(newItem);
      setIsNewModalOpen(false);
    }
  };

  // Suppression
  const handleConfirmDelete = () => {
    if (!deleteConfirmItem) return;
    deleteB13Item(deleteConfirmItem.id);
    setDeleteConfirmItem(null);
  };

  // ====================================================
  // GESTIONNAIRES DES RÉUNIONS GTT & LEURS LIVRABLES
  // ====================================================
  const handleOpenDeliverablesModal = (meeting: MeetingSession) => {
    setSelectedGttMeeting(meeting);
    setDeliverablesForm({
      report_attachment_name: meeting.report_attachment_name || '',
      report_attachment_url: meeting.report_attachment_url || '',
      report_attachment_size_kb: meeting.report_attachment_size_kb || 0,
      report_attachment_chunk_ids: meeting.report_attachment_chunk_ids,
      report_attachment_compressed: meeting.report_attachment_compressed,
      report_attachment_mime: meeting.report_attachment_mime,
      pv_attachment_name: meeting.pv_attachment_name || '',
      pv_attachment_url: meeting.pv_attachment_url || '',
      pv_attachment_size_kb: meeting.pv_attachment_size_kb,
      pv_attachment_chunk_ids: meeting.pv_attachment_chunk_ids,
      pv_attachment_compressed: meeting.pv_attachment_compressed,
      pv_attachment_mime: meeting.pv_attachment_mime,
      attendance_sheet_name: meeting.attendance_sheet_name || '',
      attendance_sheet_url: meeting.attendance_sheet_url || '',
      attendance_sheet_size_kb: meeting.attendance_sheet_size_kb || 0,
      attendance_sheet_chunk_ids: meeting.attendance_sheet_chunk_ids,
      attendance_sheet_compressed: meeting.attendance_sheet_compressed,
      attendance_sheet_mime: meeting.attendance_sheet_mime,
      summary_report: meeting.summary_report || '',
      decisions: meeting.decisions ? [...meeting.decisions] : [],
    });
    setNewDecisionDesc('');
    setNewDecisionResp('');
    setNewDecisionDeadline('');
  };

  const handleDeliverableFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'report' | 'pv' | 'attendance'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const uploaded = await uploadOptimizedDocument(file);
      if (type === 'report') {
        setDeliverablesForm(prev => ({
          ...prev,
          report_attachment_name: uploaded.file_name,
          report_attachment_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
          report_attachment_size_kb: uploaded.file_size_kb,
          report_attachment_chunk_ids: uploaded.chunk_ids,
          report_attachment_compressed: uploaded.is_compressed,
          report_attachment_mime: uploaded.mime_type,
        }));
      } else if (type === 'pv') {
        setDeliverablesForm(prev => ({
          ...prev,
          pv_attachment_name: uploaded.file_name,
          pv_attachment_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
          pv_attachment_size_kb: uploaded.file_size_kb,
          pv_attachment_chunk_ids: uploaded.chunk_ids,
          pv_attachment_compressed: uploaded.is_compressed,
          pv_attachment_mime: uploaded.mime_type,
        }));
      } else if (type === 'attendance') {
        setDeliverablesForm(prev => ({
          ...prev,
          attendance_sheet_name: uploaded.file_name,
          attendance_sheet_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
          attendance_sheet_size_kb: uploaded.file_size_kb,
          attendance_sheet_chunk_ids: uploaded.chunk_ids,
          attendance_sheet_compressed: uploaded.is_compressed,
          attendance_sheet_mime: uploaded.mime_type,
        }));
      }
    } catch (err: any) {
      alert('Erreur lors du téléversement du fichier : ' + (err?.message || err));
    } finally {
      e.target.value = '';
    }
  };

  const handleAddDecision = () => {
    if (!newDecisionDesc.trim()) return;
    const newDec: MeetingDecision = {
      id: `dec-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      description: newDecisionDesc.trim(),
      responsible: newDecisionResp.trim() || 'Équipe SaniNova / DPAS',
      deadline: newDecisionDeadline.trim() || 'À convenir',
      status: 'EN_COURS',
    };
    setDeliverablesForm(prev => ({
      ...prev,
      decisions: [...prev.decisions, newDec],
    }));
    setNewDecisionDesc('');
    setNewDecisionResp('');
    setNewDecisionDeadline('');
  };

  const handleRemoveDecision = (decId: string) => {
    setDeliverablesForm(prev => ({
      ...prev,
      decisions: prev.decisions.filter(d => d.id !== decId),
    }));
  };

  const handleToggleDecisionStatus = (decId: string) => {
    setDeliverablesForm(prev => ({
      ...prev,
      decisions: prev.decisions.map(d => 
        d.id === decId ? { ...d, status: d.status === 'FAIT' ? 'EN_COURS' : 'FAIT' } : d
      ),
    }));
  };

  const handleSaveGttDeliverables = () => {
    if (!selectedGttMeeting) return;
    const isCompleted = Boolean(
      deliverablesForm.report_attachment_name || 
      deliverablesForm.pv_attachment_name || 
      deliverablesForm.summary_report
    );

    const updatedMeeting: MeetingSession = {
      ...selectedGttMeeting,
      report_attachment_name: deliverablesForm.report_attachment_name || undefined,
      report_attachment_url: deliverablesForm.report_attachment_url || undefined,
      report_attachment_size_kb: deliverablesForm.report_attachment_size_kb || undefined,
      report_attachment_chunk_ids: deliverablesForm.report_attachment_chunk_ids,
      report_attachment_compressed: deliverablesForm.report_attachment_compressed,
      report_attachment_mime: deliverablesForm.report_attachment_mime,
      pv_attachment_name: deliverablesForm.pv_attachment_name || undefined,
      pv_attachment_url: deliverablesForm.pv_attachment_url || undefined,
      pv_attachment_size_kb: deliverablesForm.pv_attachment_size_kb,
      pv_attachment_chunk_ids: deliverablesForm.pv_attachment_chunk_ids,
      pv_attachment_compressed: deliverablesForm.pv_attachment_compressed,
      pv_attachment_mime: deliverablesForm.pv_attachment_mime,
      attendance_sheet_name: deliverablesForm.attendance_sheet_name || undefined,
      attendance_sheet_url: deliverablesForm.attendance_sheet_url || undefined,
      attendance_sheet_size_kb: deliverablesForm.attendance_sheet_size_kb || undefined,
      attendance_sheet_chunk_ids: deliverablesForm.attendance_sheet_chunk_ids,
      attendance_sheet_compressed: deliverablesForm.attendance_sheet_compressed,
      attendance_sheet_mime: deliverablesForm.attendance_sheet_mime,
      summary_report: deliverablesForm.summary_report.trim() || undefined,
      decisions: deliverablesForm.decisions,
      status: isCompleted ? 'TERMINEE' : selectedGttMeeting.status,
      updated_at: new Date().toISOString(),
    };

    updateMeeting(updatedMeeting);

    // Mettre à jour l'activité opérationnelle GTT dans B13
    const gttItem = b13Items.find(i => i.category === 'GTT_MEETING');
    if (gttItem) {
      const allMeetings = (meetings || []).map(m => m.id === updatedMeeting.id ? updatedMeeting : m);
      const gtts = allMeetings.filter(m => m.meeting_type === 'GTT' || m.milestone === 'B13' || m.work_plan_code?.startsWith('B13'));
      const completedGtt = gtts.filter(m => m.status === 'TERMINEE' || m.report_attachment_name).length;
      const progress = Math.min(100, Math.round((completedGtt / 4) * 100));

      updateB13Item({
        ...gttItem,
        progress_pct: progress,
        status: progress >= 100 ? 'VALIDE' : progress > 0 ? 'EN_COURS' : 'PLANIFIE',
        notes: `Indicateur opérationnel : ${completedGtt}/4 réunions GTT tenues avec livrables validés (Rapport, PV signé, Liste de présence).`,
        last_updated_at: new Date().toLocaleDateString('fr-FR'),
        last_updated_by: currentUser?.full_name || 'Équipe SaniNova',
      });
    }

    setSelectedGttMeeting(null);
  };

  const handleSaveNewGttMeeting = () => {
    if (!newGttForm.title.trim()) {
      alert('Veuillez renseigner le titre de la réunion GTT.');
      return;
    }

    const newMeeting: MeetingSession = {
      id: `meet-gtt-${Date.now()}`,
      title: newGttForm.title.trim(),
      meeting_type: 'GTT',
      format: newGttForm.format,
      location: newGttForm.location.trim() || 'Salle de réunion DPAS / Cotonou',
      session_date: newGttForm.session_date,
      start_time: newGttForm.start_time,
      end_time: newGttForm.end_time,
      milestone: 'B13',
      work_plan_code: 'B13.4',
      organization_type: 'INTERNAL',
      organizer_id: newGttForm.organizer_id,
      organizer_name: users.find(u => u.id === newGttForm.organizer_id)?.full_name || newGttForm.organizer_name,
      objectives: newGttForm.objectives.trim(),
      agenda: newGttForm.agenda.trim(),
      agenda_mode: 'TEXT',
      status: newGttForm.status,
      internal_participants_ids: ['usr-cs', 'usr-sis-1', 'usr-rsco-1', 'usr-rsco-2', 'usr-rsco-3'],
      external_participants: [],
      decisions: [],
      photos: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    addMeeting(newMeeting);

    // Mettre à jour l'indicateur opérationnel GTT dans B13
    const gttItem = b13Items.find(i => i.category === 'GTT_MEETING');
    if (gttItem) {
      const count = gttMeetings.length + 1;
      updateB13Item({
        ...gttItem,
        notes: `Indicateur opérationnel : ${count} réunion(s) GTT planifiée(s)/organisée(s) au calendrier.`,
        last_updated_at: new Date().toLocaleDateString('fr-FR'),
        last_updated_by: currentUser?.full_name || 'Équipe SaniNova',
      });
    }

    setCreateGttModalOpen(false);
  };

  // Exports Excel & PDF
  const handleExport = (format: 'pdf' | 'excel') => {
    if (format === 'excel') {
      const data = b13Items.map(item => ({
        Type: item.is_predefined_deliverable ? 'LIVRABLE CONTRACTUEL (UNITÉ DE PAIEMENT)' : 'ACTIVITÉ OPÉRATIONNELLE',
        Catégorie: CATEGORY_META[item.category]?.label || item.category,
        Titre: item.title,
        Semestre: item.semester === 'S1_2026_2027' ? 'Semestre 1 (Oct 26 - Mar 27)' : 'Semestre 2 (Avr 27 - Sep 27)',
        Responsable: users.find(u => u.id === item.lead_expert_id)?.full_name || 'Non assigné',
        Échéance: item.execution_date,
        Avancement: `${item.progress_pct}%`,
        Statut: STATUS_META[item.status]?.label || item.status,
        Preuve_IOV: item.verification_evidence_url || 'Non renseignée',
        Dernière_Actualisation: item.last_updated_at || '—',
        Observations: item.notes || '',
      }));
      exportToExcel(data, 'SANINOVA_Suivi_B13_Quantification_Appro');
    } else {
      const headers = ['Type', 'Catégorie', 'Intitulé / Composante', 'Semestre', 'Responsable', 'Avance.', 'Statut', 'Échéance'];
      const rows = b13Items.map(item => [
        item.is_predefined_deliverable ? 'UNITÉ PAIEMENT' : 'OPÉRATIONNEL',
        CATEGORY_META[item.category]?.label || item.category,
        item.title.substring(0, 42) + (item.title.length > 42 ? '...' : ''),
        item.semester === 'S1_2026_2027' ? 'Semestre 1' : 'Semestre 2',
        users.find(u => u.id === item.lead_expert_id)?.full_name || '—',
        `${item.progress_pct}%`,
        STATUS_META[item.status]?.label || item.status,
        item.execution_date,
      ]);
      exportTableToPdf(
        'Suivi du Milestone B13 : Quantification et Approvisionnements',
        headers,
        rows,
        'SANINOVA_B13_Quantification_Appro',
        'Synthèse des 4 Unités Contractuelles de Paiement et des Activités Opérationnelles B13'
      );
    }
  };

  return (
    <ModuleGuard moduleId="b13">
      <div className="space-y-6 font-sans pb-12">
        {/* En-tête Principal */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-teal-100 text-teal-800 border border-teal-200">
                Milestone 07
              </span>
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Suivi Spécifique B13
              </span>
              <span className="text-xs text-slate-400 font-medium">| AFGHS / PSI Fixed Amount Award</span>
            </div>
            <h1 className="text-xl md:text-2xl font-black text-slate-900 mt-1 tracking-tight flex items-center gap-2">
              <span>Quantification & Plans d’Approvisionnement (B13)</span>
            </h1>
            <p className="text-xs text-slate-600 mt-1 max-w-3xl">
              Pilotage simple et transparent : distinguez en 1 coup d’œil les <strong>4 Unités Contractuelles qui déclenchent les paiements</strong> du suivi technique continu (QAT, GTT, Ateliers ILP, 9 POA, Campagne CPS).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
            <button
              onClick={() => setActiveTab('GUIDE')}
              className="px-3 py-1.5 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-300 rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-2xs"
            >
              <span>Comprendre le B13</span>
            </button>
            <button
              onClick={() => handleExport('excel')}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-lg text-xs font-bold transition flex items-center gap-1 shadow-2xs"
            >
              <span></span>
              <span>Excel</span>
            </button>
            <button
              onClick={() => handleExport('pdf')}
              className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 shadow-2xs"
            >
              <span></span>
              <span>Synthèse PDF</span>
            </button>
            {isPartner && (
              <span className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200 flex items-center gap-1 shadow-2xs">
                <span>{currentUser?.role === 'conseil_admin' ? "👁️ Conseil d'Administration (Lecture seule)" : '👁️ Mode Consultation Seule (PSI / ABMS)'}</span>
              </span>
            )}
          </div>
        </div>

        {/* BAROMÈTRE FINANCIER & INDICATEURS CLÉS (KPI CARDS) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* S1 Payout Status */}
          <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs relative overflow-hidden">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Semestre 1 (Oct 26 - Mar 27)
              </span>
              <span className={`text-xs font-black px-2 py-0.5 rounded-full ${
                stats.s1PayoutPct === 100 ? 'bg-emerald-100 text-emerald-800' :
                stats.s1PayoutPct === 50 ? 'bg-amber-100 text-amber-800' :
                'bg-slate-100 text-slate-700'
              }`}>
                {stats.s1PayoutPct}% Paiement
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">{stats.s1Validated} / 2</span>
              <span className="text-xs font-semibold text-slate-500">Unités validées</span>
            </div>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden mt-3">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  stats.s1PayoutPct === 100 ? 'bg-emerald-600' : stats.s1PayoutPct === 50 ? 'bg-amber-500' : 'bg-slate-300'
                }`}
                style={{ width: `${(stats.s1Validated / 2) * 100}%` }}
              />
            </div>
            <span className="text-[10px] text-slate-500 mt-2 block">
              {stats.s1Validated === 2 ? ' 100% Décaissable sans réserve' : stats.s1Validated === 1 ? '️ 1 unité restante sous 30j' : 'En préparation'}
            </span>
          </div>

          {/* S2 Payout Status */}
          <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs relative overflow-hidden">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Semestre 2 (Avr 27 - Sep 27)
              </span>
              <span className={`text-xs font-black px-2 py-0.5 rounded-full ${
                stats.s2PayoutPct === 100 ? 'bg-emerald-100 text-emerald-800' :
                stats.s2PayoutPct === 50 ? 'bg-amber-100 text-amber-800' :
                'bg-slate-100 text-slate-700'
              }`}>
                {stats.s2PayoutPct}% Paiement
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">{stats.s2Validated} / 2</span>
              <span className="text-xs font-semibold text-slate-500">Unités validées</span>
            </div>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden mt-3">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  stats.s2PayoutPct === 100 ? 'bg-emerald-600' : stats.s2PayoutPct === 50 ? 'bg-amber-500' : 'bg-slate-300'
                }`}
                style={{ width: `${(stats.s2Validated / 2) * 100}%` }}
              />
            </div>
            <span className="text-[10px] text-slate-500 mt-2 block">
              {stats.s2Validated === 2 ? ' 100% Décaissable sans réserve' : stats.s2Validated === 1 ? '️ 1 unité restante sous 30j' : 'Échéance mi-2027'}
            </span>
          </div>

          {/* Avancement Global */}
          <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Avancement Moyen B13
              </span>
              <span className="text-xs font-black text-teal-800 bg-teal-50 px-2 py-0.5 rounded-full border border-teal-200">
                Global
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">{stats.avgProgress}%</span>
              <span className="text-xs font-semibold text-slate-500">sur {stats.totalCount} activités</span>
            </div>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden mt-3">
              <div
                className="h-full bg-teal-700 rounded-full transition-all duration-500"
                style={{ width: `${stats.avgProgress}%` }}
              />
            </div>
            <span className="text-[10px] text-slate-500 mt-2 block">
              4 Livrables Officiels + {stats.operationalCount} sous-activités
            </span>
          </div>

          {/* Prochaine Échéance */}
          <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Prochaine Échéance
              </span>
              <span className="text-xs font-bold text-slate-400">Compte à rebours</span>
            </div>
            {stats.nextItem ? (
              <div>
                <div className="flex items-baseline gap-2">
                  <span className={`text-2xl font-black ${
                    stats.daysToNext !== null && stats.daysToNext < 0 ? 'text-rose-600' :
                    stats.daysToNext !== null && stats.daysToNext < 15 ? 'text-amber-600' : 'text-teal-800'
                  }`}>
                    {stats.daysToNext !== null
                      ? stats.daysToNext > 0
                        ? `J-${stats.daysToNext}`
                        : stats.daysToNext === 0
                        ? "Aujourd'hui"
                        : 'Échu'
                      : '—'}
                  </span>
                  <span className="text-xs font-bold text-slate-700 font-mono">
                    {stats.nextItem.execution_date}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 line-clamp-1 mt-1 font-semibold" title={stats.nextItem.title}>
                  {stats.nextItem.title}
                </p>
                <span className="text-[10px] text-slate-400 block mt-1">
                  Responsable : {users.find(u => u.id === stats.nextItem?.lead_expert_id)?.full_name || '—'}
                </span>
              </div>
            ) : (
              <div className="text-xs text-slate-500 py-2">
                 Toutes les échéances actuelles sont clôturées.
              </div>
            )}
          </div>
        </div>

        {/* NAVIGATION PAR ONGLETS PRINCIPAUX */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="flex flex-wrap border-b border-slate-200 bg-slate-50/80 px-3 pt-2 gap-2">
            <button
              onClick={() => setActiveTab('DELIVERABLES')}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-lg transition flex items-center gap-2 border-t border-x ${
                activeTab === 'DELIVERABLES'
                  ? 'bg-white text-teal-900 border-slate-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 border-transparent hover:bg-slate-100'
              }`}
            >
              <span></span>
              <span>1. Les 4 Unités de Paiement (Livrables Officiels)</span>
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-teal-100 text-teal-900 font-black">
                {predefinedDeliverables.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('OPERATIONAL')}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-lg transition flex items-center gap-2 border-t border-x ${
                activeTab === 'OPERATIONAL'
                  ? 'bg-white text-teal-900 border-slate-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 border-transparent hover:bg-slate-100'
              }`}
            >
              <span>️</span>
              <span>2. Activités Opérationnelles (QAT, ILP, POA, CPS)</span>
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 text-slate-800 font-black">
                {operationalItems.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('GTT_MEETINGS')}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-lg transition flex items-center gap-2 border-t border-x ${
                activeTab === 'GTT_MEETINGS'
                  ? 'bg-white text-purple-900 border-slate-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 border-transparent hover:bg-slate-100'
              }`}
            >
              <span>🏛️</span>
              <span>3. Réunions GTT & Livrables Produits</span>
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-purple-100 text-purple-900 font-black">
                {gttMeetings.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('TIMELINE')}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-lg transition flex items-center gap-2 border-t border-x ${
                activeTab === 'TIMELINE'
                  ? 'bg-white text-teal-900 border-slate-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 border-transparent hover:bg-slate-100'
              }`}
            >
              <span>️</span>
              <span>4. Chronogramme & Calendrier d’Échéances</span>
            </button>

            <button
              onClick={() => setActiveTab('GUIDE')}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-lg transition flex items-center gap-2 border-t border-x ${
                activeTab === 'GUIDE'
                  ? 'bg-white text-teal-900 border-slate-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 border-transparent hover:bg-slate-100'
              }`}
            >
              <span></span>
              <span>5. Barèmes & Règles Contractuelles</span>
            </button>
          </div>

          <div className="p-5">
            {/* ============================================================== */}
            {/* ONGLET 1 : LES 4 LIVRABLES PREDEFINIS CONTRACTUELS (PAIEMENT) */}
            {/* ============================================================== */}
            {activeTab === 'DELIVERABLES' && (
              <div className="space-y-6">
                {[
                  {
                    key: 'S1',
                    title: 'Semestre 1 (Octobre 2026 – Mars 2027)',
                    badgeClass: 'bg-blue-100 text-blue-900 border-blue-200',
                    fallbackCode: 'UNITÉ OFFICIELLE S1',
                    fallbackNote: 'Livrable contractuel prioritaire du semestre.',
                    items: stats.s1Deliverables,
                  },
                  {
                    key: 'S2',
                    title: 'Semestre 2 (Avril 2027 – Septembre 2027)',
                    badgeClass: 'bg-purple-100 text-purple-900 border-purple-200',
                    fallbackCode: 'UNITÉ OFFICIELLE S2',
                    fallbackNote: 'Livrable contractuel prioritaire du second semestre.',
                    items: stats.s2Deliverables,
                  },
                ].map((semGroup) => (
                  <div key={semGroup.key}>
                    <div className="flex items-center justify-between mb-3 pb-1 border-b border-slate-200">
                      <div className="flex items-center gap-2">
                        <span className={`px-2.5 py-0.5 text-xs font-black rounded-md border uppercase ${semGroup.badgeClass}`}>
                          {semGroup.title}
                        </span>
                        <span className="text-xs text-slate-500 font-medium">2 Unités de paiement requises</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {semGroup.items.map(deliv => {
                        const lead = users.find(u => u.id === deliv.lead_expert_id);
                        const statusInfo = STATUS_META[deliv.status] || STATUS_META.PLANIFIE;
                        const isPoaItem = isPoa9ZonesItem(deliv);
                        const poaStats = isPoaItem ? computePoa9ZonesProgress(deliv.poa_zone_submissions) : null;
                        const displayedPct = isPoaItem && poaStats && (deliv.poa_zone_submissions?.length || 0) > 0
                          ? poaStats.pct
                          : deliv.progress_pct;
                        return (
                          <div
                            key={deliv.id}
                            className="bg-white rounded-xl p-4 border-2 border-slate-200 hover:border-teal-500 transition shadow-2xs flex flex-col justify-between"
                          >
                            <div>
                              <div className="flex justify-between items-start gap-2 mb-2">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 border border-slate-300 font-mono">
                                  {deliv.deliverable_code || semGroup.fallbackCode}
                                </span>
                                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border flex items-center gap-1 ${statusInfo.badge}`}>
                                  <span>{statusInfo.icon}</span>
                                  <span>{statusInfo.label}</span>
                                </span>
                              </div>

                              <h4 className="font-black text-sm text-slate-900 leading-snug">
                                {deliv.title}
                              </h4>

                              <p className="text-xs text-slate-600 mt-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200 leading-relaxed">
                                {deliv.notes || semGroup.fallbackNote}
                              </p>

                              {/* Grille de suivi des 9 zones sanitaires (POA + Note de service MCZS) */}
                              {isPoaItem && poaStats && (
                                <div className="mt-3 p-3 rounded-xl bg-teal-50/40 border border-teal-200/80 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-900">
                                      Dépôt POA par Zone Sanitaire ({poaStats.completedCount}/9)
                                    </span>
                                    {(poaStats.completedCount > 0 || poaStats.partialCount > 0) && (
                                      <button
                                        type="button"
                                        onClick={() => setPoaViewerItem(deliv)}
                                        className="text-[10px] font-bold text-teal-800 hover:text-teal-950 underline cursor-pointer"
                                      >
                                        Voir / Télécharger les pièces
                                      </button>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-3 gap-1.5">
                                    {OFFICIAL_9_POA_ZONES.map((oz) => {
                                      const zSub = poaStats.zones.find((s) => s.zone_name === oz.zone_name);
                                      const complete = isZonePoaComplete(zSub);
                                      const partial = !complete && Boolean(zSub?.poa_doc || zSub?.service_note_doc);
                                      return (
                                        <button
                                          key={oz.zone_name}
                                          type="button"
                                          onClick={() =>
                                            isPartner ? setPoaViewerItem(deliv) : handleOpenQuickUpdate(deliv)
                                          }
                                          title={`${oz.zone_name} (${oz.department}) — ${
                                            complete
                                              ? 'POA + Note de service déposés'
                                              : partial
                                                ? 'Pièce manquante (1/2)'
                                                : 'En attente de dépôt'
                                          }`}
                                          className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center justify-between gap-1 transition cursor-pointer ${
                                            complete
                                              ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                              : partial
                                                ? 'bg-amber-50 text-amber-900 border-amber-300'
                                                : 'bg-white text-slate-500 border-slate-200 hover:border-teal-300'
                                          }`}
                                        >
                                          <span className="truncate">{oz.short_label}</span>
                                          <span className="shrink-0">
                                            {complete ? '✓' : partial ? '1/2' : '○'}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="mt-4 pt-3 border-t border-slate-100 space-y-3">
                              <div className="grid grid-cols-2 gap-2 text-xs">
                                <div>
                                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Responsable</span>
                                  <span className="font-bold text-slate-800">{lead?.full_name || 'Non assigné'}</span>
                                </div>
                                <div className="text-right">
                                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Échéance Dépôt</span>
                                  <span className="font-mono font-black text-slate-900">{deliv.execution_date}</span>
                                </div>
                              </div>

                              {/* Progress bar */}
                              <div>
                                <div className="flex justify-between text-xs mb-1">
                                  <span className="text-slate-500 font-medium">
                                    {isPoaItem && poaStats
                                      ? `Avancement POA (${poaStats.completedCount}/9 zones) :`
                                      : 'Avancement technique :'}
                                  </span>
                                  <span className="font-black text-teal-800 font-mono">{displayedPct}%</span>
                                </div>
                                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden border border-slate-200">
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${
                                      displayedPct === 100 ? 'bg-emerald-600' :
                                      displayedPct > 50 ? 'bg-teal-700' :
                                      displayedPct > 0 ? 'bg-amber-500' : 'bg-slate-300'
                                    }`}
                                    style={{ width: `${displayedPct}%` }}
                                  />
                                </div>
                              </div>

                              {deliv.last_updated_at && (
                                <div className="text-[10px] text-slate-400 flex items-center justify-between">
                                  <span>Dernière MàJ : {deliv.last_updated_at}</span>
                                  {deliv.last_updated_by && <span>par {deliv.last_updated_by}</span>}
                                </div>
                              )}

                              {deliv.verification_evidence_url && (
                                <div className="text-[11px] bg-emerald-50 text-emerald-900 px-2.5 py-1 rounded border border-emerald-200 flex items-center gap-1.5 truncate">
                                  <span>Preuve :</span>
                                  <span className="truncate font-mono">{deliv.verification_evidence_url}</span>
                                </div>
                              )}

                              {/* Boutons d'action directs */}
                              <div className="flex items-center justify-between pt-1 gap-2">
                                {!isPartner ? (
                                  <button
                                    onClick={() => handleOpenQuickUpdate(deliv)}
                                    className="w-full py-1.5 px-3 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
                                  >
                                    <span>
                                      {isPoaItem && poaStats
                                        ? `Mettre à jour les POA (${poaStats.completedCount}/9 zones)`
                                        : 'Mettre à jour l’avancement'}
                                    </span>
                                  </button>
                                ) : isPoaItem ? (
                                  <button
                                    type="button"
                                    onClick={() => setPoaViewerItem(deliv)}
                                    className="w-full py-1.5 px-3 bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 rounded-lg text-xs font-bold transition cursor-pointer"
                                  >
                                    Consulter les POA ({poaStats?.completedCount || 0}/9)
                                  </button>
                                ) : null}
                                <Link
                                  href="/livrables"
                                  className="py-1.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold transition border border-slate-300 whitespace-nowrap"
                                  title="Ouvrir le circuit officiel des livrables"
                                >
                                  Circuit &rarr;
                                </Link>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* ============================================================== */}
            {/* ONGLET 2 : ACTIVITES OPERATIONNELLES (QAT, GTT, ILP, POA, CPS) */}
            {/* ============================================================== */}
            {activeTab === 'OPERATIONAL' && (
              <div className="space-y-4">
                {/* Barre de contrôle et filtres */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                    {/* Recherche */}
                    <div className="relative w-full sm:w-auto">
                      <input
                        type="text"
                        placeholder="Rechercher une activité..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="text-xs border border-slate-300 rounded-lg pl-8 pr-3 py-1.5 bg-white outline-none focus:border-teal-700 w-full sm:w-56 md:w-60 shadow-2xs font-medium"
                      />
                      <span className="absolute left-2.5 top-1.5 text-xs text-slate-400"></span>
                    </div>

                    {/* Semestre */}
                    <select
                      value={selectedSemester}
                      onChange={(e) => setSelectedSemester(e.target.value)}
                      className="w-full sm:w-auto text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white font-semibold outline-none focus:border-teal-700 shadow-2xs"
                    >
                      <option value="ALL">Tous les semestres</option>
                      <option value="S1_2026_2027">Semestre 1 (S1)</option>
                      <option value="S2_2026_2027">Semestre 2 (S2)</option>
                    </select>

                    {/* Catégorie */}
                    <select
                      value={selectedCategory}
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="w-full sm:w-auto text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white font-semibold outline-none focus:border-teal-700 shadow-2xs"
                    >
                      <option value="ALL">Toutes les sous-activités</option>
                      <option value="ILP_VALIDATION">Validation Données ILP</option>
                      <option value="QAT_TRACKING">Suivi QAT (12 drafts + 4 trim)</option>
                      <option value="GTT_MEETING">Réunions GTT (4 réunions)</option>
                      <option value="POA_MANAGEMENT">Gestion des 9 POA</option>
                      <option value="CPS_CAMPAIGN">Campagne CPS Alibori</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 font-semibold">
                      {filteredOperational.length} sous-activité{filteredOperational.length > 1 ? 's' : ''}
                    </span>
                    {!isPartner && (
                      <button
                        onClick={handleOpenCreate}
                        className="px-3.5 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-2xs"
                      >
                      <span></span>
                      <span>Ajouter une sous-activité</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Grille des sous-activités opérationnelles */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredOperational.map((item) => {
                    const lead = users.find(u => u.id === item.lead_expert_id);
                    const catInfo = CATEGORY_META[item.category] || { label: item.category, icon: '', badge: 'bg-slate-100 text-slate-800' };
                    const statusInfo = STATUS_META[item.status] || STATUS_META.PLANIFIE;
                    return (
                      <div
                        key={item.id}
                        className="bg-white rounded-xl p-4 border border-slate-200 hover:border-slate-400 transition shadow-2xs flex flex-col justify-between"
                      >
                        <div>
                          <div className="flex justify-between items-start gap-1 mb-2">
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border flex items-center gap-1 ${catInfo.badge}`}>
                              <span>{catInfo.icon}</span>
                              <span>{catInfo.label}</span>
                            </span>
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${statusInfo.badge}`}>
                              {statusInfo.label}
                            </span>
                          </div>

                          <h4 className="font-bold text-slate-900 text-xs mt-1 leading-snug">
                            {item.title}
                          </h4>

                          {item.notes && (
                            <p className="text-[11px] text-slate-600 mt-2 bg-slate-50 p-2 rounded-lg border border-slate-200 leading-relaxed">
                              {item.notes}
                            </p>
                          )}

                          {isGttTrackingItem(item.category, item.title) && (() => {
                            const gttStats = computeGtt4QuartersProgress(item.gtt_quarterly_submissions);
                            return (
                              <div className="mt-2.5 p-2.5 bg-purple-50/80 rounded-xl border border-purple-200 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-purple-950">
                                  <span>🏛️ Trimestres GTT : {gttStats.validatedCount}/4 validés</span>
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] bg-purple-100 text-purple-900 px-1.5 py-0.5 rounded font-mono font-bold border border-purple-200">
                                      {gttMeetings.length} séance{gttMeetings.length > 1 ? 's' : ''} GTT
                                    </span>
                                    {(gttStats.totalFiles > 0 || gttStats.linkedMeetingsCount > 0) && (
                                      <button
                                        type="button"
                                        onClick={() => setGttViewerItem(item)}
                                        className="text-[10px] font-bold text-purple-800 hover:text-purple-950 underline cursor-pointer"
                                      >
                                        Preuves ({gttStats.totalFiles + gttStats.linkedMeetingsCount})
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Grille des 4 trimestres (T1 à T4 = 100%) */}
                                <div className="grid grid-cols-4 gap-1">
                                  {gttStats.quarters.map((q) => {
                                    const validated = isGttQuarterValidated(q);
                                    const pending = q.is_validated && !validated;
                                    return (
                                      <button
                                        key={q.quarter}
                                        type="button"
                                        onClick={() =>
                                          isPartner ? setGttViewerItem(item) : handleOpenEdit(item)
                                        }
                                        title={`${q.label} — ${
                                          validated
                                            ? `Validé 100%${q.linked_meeting_title ? ` (${q.linked_meeting_title})` : ''}`
                                            : pending
                                              ? 'Coché — preuve ou séance GTT attendue'
                                              : 'En attente'
                                        }`}
                                        className={`px-1.5 py-1 rounded-md border text-[10px] font-bold flex items-center justify-between gap-0.5 transition cursor-pointer ${
                                          validated
                                            ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                            : pending
                                              ? 'bg-amber-50 text-amber-900 border-amber-300'
                                              : 'bg-white text-slate-600 border-purple-200/80 hover:border-purple-400'
                                        }`}
                                      >
                                        <span>{q.quarter}</span>
                                        <span>{validated ? '✓' : pending ? '◐' : '○'}</span>
                                      </button>
                                    );
                                  })}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setActiveTab('GTT_MEETINGS')}
                                  className="w-full px-2.5 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded-lg text-[11px] font-bold transition flex items-center justify-center gap-1 shadow-2xs cursor-pointer"
                                >
                                  <span>Voir l&apos;onglet Réunions GTT ({gttMeetings.length})</span>
                                  <span>→</span>
                                </button>
                              </div>
                            );
                          })()}

                          {item.category !== 'GTT_MEETING' && (() => {
                            const codeMatch = (item.title || '').match(/\b(B(?:09|13)\.\d+)\b/i);
                            if (!codeMatch) return null;
                            const code = codeMatch[1].toUpperCase();
                            const linkedSessions = (meetings || []).filter(
                              m => m && (m.work_plan_code || '').toUpperCase() === code
                            );
                            if (linkedSessions.length === 0) return null;
                            const reportsCount = linkedSessions.filter(
                              m => Boolean(m.report_attachment_name || m.pv_attachment_name || m.summary_report)
                            ).length;
                            const photosCount = linkedSessions.reduce(
                              (sum, m) => sum + ((m.photos || []).length),
                              0
                            );
                            return (
                              <div className="mt-2.5 p-2.5 bg-teal-50/80 rounded-lg border border-teal-200 space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] font-bold text-teal-900">
                                  <span>📅 {linkedSessions.length} Séance / Atelier lié ({code})</span>
                                  <span className="text-[10px] bg-teal-100 text-teal-900 px-1.5 py-0.2 rounded font-mono font-bold border border-teal-200">
                                    {reportsCount} PV &bull; {photosCount} photo{photosCount > 1 ? 's' : ''}
                                  </span>
                                </div>
                                <div className="space-y-0.5 text-[10px] text-teal-800">
                                  {linkedSessions.slice(0, 2).map(s => (
                                    <div key={s.id} className="truncate">
                                      &bull; <strong>{s.end_date && s.end_date !== s.session_date ? `Du ${s.session_date} au ${s.end_date}` : s.session_date}</strong> : {s.title}
                                    </div>
                                  ))}
                                </div>
                                <Link
                                  href="/seances"
                                  className="w-full mt-1 px-2.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded text-[11px] font-bold transition flex items-center justify-center gap-1 shadow-2xs"
                                >
                                  <span>Consulter rapport &amp; photos</span>
                                  <span>→</span>
                                </Link>
                              </div>
                            );
                          })()}

                          {/* Suivi mensuel QAT (12 mois : Octobre 2026 – Septembre 2027) */}
                          {isQatTrackingItem(item.category, item.title) && (() => {
                            const qatStats = computeQat12MonthsProgress(item.qat_monthly_submissions);
                            return (
                              <div className="mt-2.5 p-2.5 bg-sky-50/70 rounded-xl border border-sky-200 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-sky-950">
                                  <span>
                                    Drafts : {qatStats.achievedDraftsCount}/12 · Finales : {qatStats.achievedQuartersCount}/4
                                  </span>
                                  {qatStats.totalFiles > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setQatViewerItem(item)}
                                      className="text-[10px] font-bold text-teal-800 hover:text-teal-950 underline cursor-pointer"
                                    >
                                      Preuves ({qatStats.totalFiles})
                                    </button>
                                  )}
                                </div>

                                <div className="grid grid-cols-4 gap-1">
                                  {qatStats.months.map((m) => {
                                    const achieved = isQatMonthAchieved(m);
                                    const hasDraft = isQatDraftAchieved(m);
                                    const hasFinal = isQatQuarterFinalAchieved(m);
                                    const partial = !achieved && (m.is_completed || hasDraft || hasFinal);
                                    return (
                                      <button
                                        key={m.month_key}
                                        type="button"
                                        onClick={() =>
                                          isPartner ? setQatViewerItem(item) : handleOpenEdit(item)
                                        }
                                        title={`${m.month_label}${m.is_quarter_end ? ` (${m.quarter})` : ''} — ${
                                          achieved
                                            ? m.is_quarter_end
                                              ? `Objectif atteint (Draft + Version finale ${m.quarter})`
                                              : 'Objectif atteint (Draft mensuel)'
                                            : partial
                                              ? m.is_quarter_end
                                                ? `${hasDraft ? 'Draft ✓' : 'Draft attendu'} · ${hasFinal ? `Finale ${m.quarter} ✓` : `Finale ${m.quarter} attendue`}`
                                                : 'Coché — preuve draft attendue'
                                              : 'En attente'
                                        }`}
                                        className={`px-1.5 py-1 rounded-md border text-[9.5px] font-bold flex items-center justify-between gap-0.5 transition cursor-pointer ${
                                          achieved
                                            ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                            : partial
                                              ? 'bg-amber-50 text-amber-900 border-amber-300'
                                              : 'bg-white text-slate-500 border-slate-200 hover:border-sky-300'
                                        }`}
                                      >
                                        <span className="truncate">{m.short_label}</span>
                                        <span className="shrink-0">
                                          {achieved ? '✓' : partial ? '◐' : '○'}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}

                          {/* Preuves de soumission génériques (autres activités opérationnelles B13) */}
                          {!isQatTrackingItem(item.category, item.title) &&
                            item.evidence_files &&
                            item.evidence_files.length > 0 && (() => {
                            const files = item.evidence_files || [];
                            return (
                              <div className="mt-2.5 p-2.5 bg-sky-50/70 rounded-lg border border-sky-200 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-sky-950">
                                  <span>📎 Preuves déposées ({files.length})</span>
                                </div>
                                <div className="space-y-1">
                                  {files.slice(0, 3).map((doc, idx) => (
                                    <div
                                      key={doc.id || `${item.id}-ev-${idx}`}
                                      className="flex items-center justify-between gap-1.5 bg-white px-2 py-1 rounded border border-sky-200/80 text-[10px]"
                                    >
                                      <span className="font-semibold text-slate-800 truncate flex-1" title={doc.file_name}>
                                        {doc.file_name}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          downloadStoredDescriptor(
                                            b13DocToDescriptor(doc, doc.id || `${item.id}-ev-${idx}`),
                                            doc.file_name
                                          )
                                        }
                                        className="text-teal-800 hover:underline font-bold shrink-0 cursor-pointer"
                                      >
                                        Télécharger
                                      </button>
                                    </div>
                                  ))}
                                  {files.length > 3 && (
                                    <button
                                      type="button"
                                      onClick={() => !isPartner && handleOpenEdit(item)}
                                      className="text-[10px] font-bold text-sky-800 hover:underline"
                                    >
                                      + {files.length - 3} autre{files.length - 3 > 1 ? 's' : ''} fichier{files.length - 3 > 1 ? 's' : ''}
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        <div className="mt-4 pt-3 border-t border-slate-100 space-y-2.5">
                          <div className="flex justify-between text-xs">
                            <span className="text-[11px] text-slate-600 font-medium">{lead?.full_name || 'Non assigné'}</span>
                            <span className="font-mono text-[11px] text-slate-500 font-bold">{item.execution_date}</span>
                          </div>

                          {/* Progress */}
                          <div>
                            <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                              <span>Progression</span>
                              <span className="font-black text-teal-800 font-mono">{item.progress_pct}%</span>
                            </div>
                            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden border border-slate-200">
                              <div
                                className="h-full bg-teal-700 rounded-full transition-all duration-300"
                                style={{ width: `${item.progress_pct}%` }}
                              />
                            </div>
                          </div>

                          {item.last_updated_at && (
                            <div className="text-[9px] text-slate-400 truncate">
                              MàJ : {item.last_updated_at}
                            </div>
                          )}

                          {/* Boutons d'action */}
                          {!isPartner && (
                          <div className="flex items-center justify-between pt-1 gap-1 border-t border-slate-100">
                            <button
                              onClick={() => handleOpenEdit(item)}
                              className={`px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                                isGttTrackingItem(item.category, item.title)
                                  ? 'bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200'
                              }`}
                              title="Modifier l’activité, lier les preuves et mettre à jour l’avancement"
                            >
                              {isGttTrackingItem(item.category, item.title)
                                ? 'Valider / Preuves (T1–T4)'
                                : 'Modifier / Avancement'}
                            </button>
                            <button
                              onClick={() => setDeleteConfirmItem(item)}
                              className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded text-xs font-semibold transition cursor-pointer"
                              title="Supprimer"
                            >
                              Supprimer
                            </button>
                          </div>
                        )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {filteredOperational.length === 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-8 text-center text-slate-500">
                    <p className="font-semibold text-sm">Aucune activité opérationnelle trouvée avec ces critères.</p>
                    <button
                      onClick={() => { setSelectedSemester('ALL'); setSelectedCategory('ALL'); setSearchQuery(''); }}
                      className="mt-2 text-xs text-teal-800 font-bold hover:underline"
                    >
                      Réinitialiser les filtres
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* ============================================================== */}
            {/* ONGLET 3 : RÉUNIONS GTT & GESTION DES LIVRABLES (B13)          */}
            {/* ============================================================== */}
            {activeTab === 'GTT_MEETINGS' && (
              <div className="space-y-6">
                {/* Barre d'en-tête compacte des réunions GTT */}
                <div className="bg-gradient-to-r from-purple-900 to-indigo-950 p-4 rounded-xl text-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-black tracking-tight text-white">
                      Réunions GTT &amp; Traçabilité des Livrables Techniques
                    </h3>
                    <p className="text-[11px] text-purple-200/90 mt-0.5">
                      DPAS / PNLP / SoBAPS / USAID &bull; Rapports, PV signés, émargements et relevés de décisions
                    </p>
                  </div>

                  {!isPartner && (
                    <button
                      type="button"
                      onClick={() => setCreateGttModalOpen(true)}
                      className="px-3.5 py-2 bg-white hover:bg-purple-50 text-purple-900 rounded-xl text-xs font-black shadow-md transition flex items-center gap-1.5 shrink-0"
                    >
                      <span>+ Organiser une Réunion GTT</span>
                    </button>
                  )}
                </div>

                {/* Synthèse KPI des réunions GTT & Livrables */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Sessions Organisées</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-purple-50 text-purple-800 font-bold border border-purple-200">
                        Objectif : 4 / an
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-black text-slate-900">{gttMeetings.length} / 4</span>
                      <span className="text-xs text-slate-500 font-medium">réunions au calendrier</span>
                    </div>
                    <div className="w-full bg-slate-100 h-1.5 rounded-full mt-2.5 overflow-hidden">
                      <div
                        className="h-full bg-purple-700 rounded-full"
                        style={{ width: `${Math.min(100, (gttMeetings.length / 4) * 100)}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1.5 block">
                      {gttMeetings.filter(m => m.status === 'TERMINEE').length} réalisée(s) • {gttMeetings.filter(m => m.status === 'PLANIFIEE').length} planifiée(s)
                    </span>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Livrables Disponibles</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-bold border border-emerald-200">
                        Justificatifs
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-black text-emerald-700">
                        {gttMeetings.reduce((count, m) => {
                          let c = 0;
                          if (m.report_attachment_name) c++;
                          if (m.pv_attachment_name) c++;
                          if (m.attendance_sheet_name) c++;
                          return count + c;
                        }, 0)}
                      </span>
                      <span className="text-xs text-slate-500 font-medium">fichiers validés</span>
                    </div>
                    <span className="text-[10px] text-slate-500 mt-2 block">
                      Rapports, PV signés & Listes d’émargement
                    </span>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Plan d’Action & Décisions</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 font-bold border border-blue-200">
                        Suivi
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl font-black text-blue-800">
                        {gttMeetings.reduce((count, m) => count + (m.decisions?.length || 0), 0)}
                      </span>
                      <span className="text-xs text-slate-500 font-medium">recommandations arrêtées</span>
                    </div>
                    <span className="text-[10px] text-slate-500 mt-2 block">
                      Engagements DPAS, SoBAPS & SaniNova
                    </span>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Responsable B13 GTT</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 font-bold border border-teal-200">
                        FASP
                      </span>
                    </div>
                    <p className="font-bold text-xs text-slate-900 mt-1 line-clamp-1">
                      Dr Abadji T. Edith DANHIN
                    </p>
                    <span className="text-[10px] text-slate-500 block mt-0.5">
                      Spécialiste en Approvisionnement & Gestion des Stocks
                    </span>
                    <span className="text-[10px] text-teal-700 font-bold mt-1.5 block">
                      Coordination conjointe avec la DPAS
                    </span>
                  </div>
                </div>

                {/* Liste des réunions GTT avec affichage explicite de leurs livrables */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-black text-xs text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <span>🏛️</span>
                      <span>Sessions GTT Enregistrées</span>
                    </h4>
                    <span className="text-xs text-slate-500">
                      Consultez, téléchargez ou déposez les livrables de chaque session
                    </span>
                  </div>

                  {gttMeetings.length === 0 ? (
                    <div className="bg-slate-50 border border-dashed border-slate-300 rounded-2xl p-10 text-center space-y-2">
                      <span className="text-4xl block">🏛️</span>
                      <p className="font-bold text-sm text-slate-800">Aucune réunion de GTT n’est encore enregistrée.</p>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Utilisez le bouton « + Organiser une Réunion GTT » ci-dessus pour planifier ou enregistrer la première session.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {gttMeetings.map((meeting) => {
                        const hasReport = Boolean(meeting.report_attachment_name);
                        const hasPv = Boolean(meeting.pv_attachment_name);
                        const hasAttendance = Boolean(meeting.attendance_sheet_name);
                        const deliverablesCount = (hasReport ? 1 : 0) + (hasPv ? 1 : 0) + (hasAttendance ? 1 : 0);
                        const isDone = meeting.status === 'TERMINEE';

                        return (
                          <div
                            key={meeting.id}
                            className="bg-white rounded-2xl border border-slate-200 shadow-2xs hover:border-purple-300 transition overflow-hidden"
                          >
                            {/* En-tête de la séance GTT */}
                            <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/60 flex flex-col md:flex-row md:items-center justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-900 border border-purple-200">
                                    🏛️ Session GTT
                                  </span>
                                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                                    isDone 
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300' 
                                      : meeting.status === 'EN_COURS'
                                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                                      : 'bg-slate-100 text-slate-700 border-slate-300'
                                  }`}>
                                    {isDone ? ' Session Réalisée' : meeting.status === 'EN_COURS' ? '⏳ En cours' : ' Planifiée'}
                                  </span>
                                  <span className="text-xs font-mono font-bold text-slate-700">
                                    📅 {meeting.end_date && meeting.end_date !== meeting.session_date ? `Du ${meeting.session_date} au ${meeting.end_date}` : meeting.session_date} {meeting.start_time && `(${meeting.start_time} - ${meeting.end_time || ''})`}
                                  </span>
                                </div>
                                <h3 className="text-sm sm:text-base font-black text-slate-900 leading-snug">
                                  {meeting.title}
                                </h3>
                                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 pt-0.5">
                                  <span>👤 Animateur : <strong className="text-slate-700">{meeting.organizer_name}</strong></span>
                                  <span>•</span>
                                  <span>📍 Lieu / Format : <strong className="text-slate-700">{meeting.location || 'Salle DPAS / Cotonou'} ({meeting.format})</strong></span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleOpenDeliverablesModal(meeting)}
                                  className="px-3.5 py-2 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs"
                                  title="Déposer ou mettre à jour les livrables de cette réunion"
                                >
                                  <span>📤</span>
                                  <span>Déposer / Mettre à jour les Livrables</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setViewGttMeeting(meeting)}
                                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1"
                                  title="Consulter les détails complets de la réunion"
                                >
                                  <span>👁️</span>
                                  <span>Fiche</span>
                                </button>
                              </div>
                            </div>

                            {/* Corps : Objectifs & BLOC DES LIVRABLES OFFICIELS */}
                            <div className="p-4 sm:p-5 space-y-4">
                              {meeting.objectives && (
                                <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
                                  <strong className="text-slate-900 block font-semibold mb-0.5">Objectifs de la session :</strong>
                                  <p className="leading-relaxed">{meeting.objectives}</p>
                                </div>
                              )}

                              {/* SECTION LIVRABLES : APPARITION EXPLICITE DES 3 LIVRABLES TECHNIQUES */}
                              <div className="bg-purple-50/40 rounded-xl p-4 border border-purple-200 space-y-3">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2">
                                    <span className="text-base">📁</span>
                                    <h4 className="font-black text-xs text-purple-950 uppercase tracking-wide">
                                      Livrables Produits lors de cette Réunion GTT ({deliverablesCount}/3 disponibles)
                                    </h4>
                                  </div>
                                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                                    deliverablesCount === 3
                                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                      : deliverablesCount > 0
                                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                                      : 'bg-slate-100 text-slate-700 border-slate-300'
                                  }`}>
                                    {deliverablesCount === 3 ? 'Dossier Complet' : deliverablesCount > 0 ? 'Dossier Partiel' : 'En Attente de Dépôt'}
                                  </span>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                  {/* Livrable 1 : Rapport / Compte Rendu de Session */}
                                  <div className={`p-3 rounded-xl border flex flex-col justify-between transition ${
                                    hasReport ? 'bg-white border-emerald-300 shadow-2xs' : 'bg-white/70 border-dashed border-slate-300'
                                  }`}>
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                          <span>📄</span>
                                          <span>Rapport / Compte Rendu</span>
                                        </span>
                                        <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full ${
                                          hasReport ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                                        }`}>
                                          {hasReport ? 'Validé' : 'En attente'}
                                        </span>
                                      </div>
                                      {hasReport ? (
                                        <p className="text-[11px] font-semibold text-slate-900 truncate" title={meeting.report_attachment_name}>
                                          {meeting.report_attachment_name}
                                        </p>
                                      ) : (
                                        <p className="text-[11px] text-slate-400 italic">
                                          Rapport technique non encore joint
                                        </p>
                                      )}
                                      {meeting.report_attachment_size_kb && (
                                        <span className="text-[10px] text-slate-400 font-mono block">
                                          Taille : {formatFileSize(meeting.report_attachment_size_kb)}
                                        </span>
                                      )}
                                    </div>
                                    <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-end">
                                      {hasReport ? (
                                        <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-end">
                                          <button
                                            type="button"
                                            onClick={() => downloadStoredDescriptor(getMeetingSlotDescriptor(meeting, 'report'), meeting.report_attachment_name)}
                                            className="text-xs font-bold text-emerald-700 hover:text-emerald-900 hover:underline flex items-center gap-1"
                                          >
                                            <span>📥</span>
                                            <span>Télécharger</span>
                                          </button>
                                        </div>
                                      ) : (
                                        <p className="pt-2 mt-2 border-t border-slate-100 text-[10px] text-slate-400 text-right">
                                          En attente de dépôt
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  {/* Livrable 2 : Procès-Verbal Officiel Signé */}
                                  <div className={`p-3 rounded-xl border flex flex-col justify-between transition ${
                                    hasPv ? 'bg-white border-emerald-300 shadow-2xs' : 'bg-white/70 border-dashed border-slate-300'
                                  }`}>
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                          <span>📜</span>
                                          <span>Procès-Verbal Signé</span>
                                        </span>
                                        <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full ${
                                          hasPv ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                                        }`}>
                                          {hasPv ? 'Signé' : 'En attente'}
                                        </span>
                                      </div>
                                      {hasPv ? (
                                        <p className="text-[11px] font-semibold text-slate-900 truncate" title={meeting.pv_attachment_name}>
                                          {meeting.pv_attachment_name}
                                        </p>
                                      ) : (
                                        <p className="text-[11px] text-slate-400 italic">
                                          PV officiel non encore joint
                                        </p>
                                      )}
                                    </div>
                                    {hasPv ? (
                                      <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-end">
                                        <button
                                          type="button"
                                          onClick={() => downloadStoredDescriptor(getMeetingSlotDescriptor(meeting, 'pv'), meeting.pv_attachment_name)}
                                          className="text-xs font-bold text-emerald-700 hover:text-emerald-900 hover:underline flex items-center gap-1"
                                        >
                                          <span>📥</span>
                                          <span>Télécharger</span>
                                        </button>
                                      </div>
                                    ) : (
                                      <p className="pt-2 mt-2 border-t border-slate-100 text-[10px] text-slate-400 text-right">
                                        En attente de dépôt
                                      </p>
                                    )}
                                  </div>

                                  {/* Livrable 3 : Feuille d'Émargement / Liste de Présence Signée */}
                                  <div className={`p-3 rounded-xl border flex flex-col justify-between transition ${
                                    hasAttendance ? 'bg-white border-emerald-300 shadow-2xs' : 'bg-white/70 border-dashed border-slate-300'
                                  }`}>
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                          <span>📋</span>
                                          <span>Liste d’Émargement</span>
                                        </span>
                                        <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full ${
                                          hasAttendance ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                                        }`}>
                                          {hasAttendance ? 'Présence Signée' : 'En attente'}
                                        </span>
                                      </div>
                                      {hasAttendance ? (
                                        <p className="text-[11px] font-semibold text-slate-900 truncate" title={meeting.attendance_sheet_name}>
                                          {meeting.attendance_sheet_name}
                                        </p>
                                      ) : (
                                        <p className="text-[11px] text-slate-400 italic">
                                          Feuille de présence non encore jointe
                                        </p>
                                      )}
                                      {meeting.attendance_sheet_size_kb && (
                                        <span className="text-[10px] text-slate-400 font-mono block">
                                          Taille : {formatFileSize(meeting.attendance_sheet_size_kb)}
                                        </span>
                                      )}
                                    </div>
                                    {hasAttendance ? (
                                      <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-end">
                                        <button
                                          type="button"
                                          onClick={() => downloadStoredDescriptor(getMeetingSlotDescriptor(meeting, 'attendance'), meeting.attendance_sheet_name)}
                                          className="text-xs font-bold text-emerald-700 hover:text-emerald-900 hover:underline flex items-center gap-1"
                                        >
                                          <span>📥</span>
                                          <span>Télécharger</span>
                                        </button>
                                      </div>
                                    ) : (
                                      <p className="pt-2 mt-2 border-t border-slate-100 text-[10px] text-slate-400 text-right">
                                        En attente de dépôt
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {meeting.extra_attachments && meeting.extra_attachments.length > 0 && (
                                  <div className="pt-2 flex flex-wrap items-center gap-2">
                                    <span className="text-[10px] font-bold text-emerald-900 uppercase">
                                      📎 Autres pièces ({meeting.extra_attachments.length}) :
                                    </span>
                                    {meeting.extra_attachments.map(att => (
                                      <button
                                        key={att.id}
                                        type="button"
                                        onClick={() => downloadStoredDescriptor(att, att.file_name)}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-emerald-200 hover:border-emerald-400 text-[11px] font-semibold text-emerald-900 transition"
                                        title={`Télécharger ${att.file_name}`}
                                      >
                                        <span>📥</span>
                                        <span className="truncate max-w-[180px]">{att.label || att.file_name}</span>
                                        <span className="text-[9px] text-slate-400">({formatFileSize(att.file_size_kb)})</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {/* Relevé des Décisions & Actions */}
                              {meeting.decisions && meeting.decisions.length > 0 && (
                                <div className="space-y-2 pt-1">
                                  <h5 className="font-bold text-xs text-slate-800 flex items-center gap-2">
                                    <span>📌</span>
                                    <span>Recommandations & Plan d’Action issu du GTT ({meeting.decisions.length}) :</span>
                                  </h5>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {meeting.decisions.map((dec) => (
                                      <div key={dec.id} className="p-3 bg-white rounded-xl border border-slate-200 text-xs space-y-1">
                                        <div className="flex justify-between items-start gap-2">
                                          <p className="font-medium text-slate-900 leading-snug">{dec.description}</p>
                                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                            dec.status === 'FAIT'
                                              ? 'bg-emerald-100 text-emerald-800'
                                              : 'bg-blue-100 text-blue-800'
                                          }`}>
                                            {dec.status === 'FAIT' ? ' Exécuté' : ' En cours'}
                                          </span>
                                        </div>
                                        <div className="flex justify-between text-[10px] text-slate-500 pt-1 border-t border-slate-100">
                                          <span>Resp. : <strong className="text-slate-700">{dec.responsible}</strong></span>
                                          <span>Échéance : <strong>{dec.deadline}</strong></span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Synthèse textuelle */}
                              {meeting.summary_report && (
                                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700">
                                  <strong className="text-slate-900 block font-semibold mb-1 flex items-center gap-1.5">
                                    <span>📝</span>
                                    <span>Synthèse des Travaux & Conclusions :</span>
                                  </strong>
                                  <p className="leading-relaxed italic">{meeting.summary_report}</p>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* ONGLET 3 : CHRONOGRAMME & CALENDRIER PAR MOIS                 */}
            {/* ============================================================== */}
            {activeTab === 'TIMELINE' && (
              <div className="space-y-6">
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      Calendrier Prévisionnel des Échéances B13 (Mois par Mois)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Visualisez l’ensemble des jalons, livrables officiels et ateliers classés par date d’exécution.
                    </p>
                  </div>
                </div>

                <div className="space-y-6">
                  {timelineGroups.map(([monthLabel, items]) => (
                    <div key={monthLabel} className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
                      <div className="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex justify-between items-center">
                        <span className="font-black text-xs text-slate-900 uppercase tracking-wide flex items-center gap-2">
                          <span></span>
                          <span>{monthLabel}</span>
                        </span>
                        <span className="text-[11px] font-bold text-slate-500">
                          {items.length} activité{items.length > 1 ? 's' : ''}
                        </span>
                      </div>

                      <div className="divide-y divide-slate-100">
                        {items.map(it => {
                          const lead = users.find(u => u.id === it.lead_expert_id);
                          const isContractual = it.is_predefined_deliverable;
                          const statusInfo = STATUS_META[it.status] || STATUS_META.PLANIFIE;
                          return (
                            <div key={it.id} className="p-3.5 hover:bg-slate-50/80 transition flex flex-col md:flex-row md:items-center justify-between gap-3">
                              <div className="flex items-start gap-3 flex-1">
                                <span className={`text-xs px-2 py-1 rounded font-bold shrink-0 ${
                                  isContractual ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'bg-slate-100 text-slate-700'
                                }`}>
                                  {isContractual ? ' UNITÉ OFFICIELLE' : 'OPÉRATIONNEL'}
                                </span>
                                <div>
                                  <h4 className="font-bold text-xs text-slate-900">{it.title}</h4>
                                  <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">{it.notes}</p>
                                </div>
                              </div>

                              <div className="flex items-center gap-4 shrink-0 self-end md:self-auto">
                                <div className="text-right">
                                  <span className="text-[10px] text-slate-400 block font-bold uppercase">Échéance</span>
                                  <span className="text-xs font-mono font-bold text-slate-900">{it.execution_date}</span>
                                </div>
                                <div className="text-right">
                                  <span className="text-[10px] text-slate-400 block font-bold uppercase">Responsable</span>
                                  <span className="text-xs font-semibold text-slate-800">{lead?.full_name || 'Non assigné'}</span>
                                </div>
                                <div className="w-24">
                                  <div className="flex justify-between text-[10px] text-slate-500 mb-0.5">
                                    <span>Avance.</span>
                                    <span className="font-bold">{it.progress_pct}%</span>
                                  </div>
                                  <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                                    <div className="bg-teal-700 h-full rounded-full" style={{ width: `${it.progress_pct}%` }} />
                                  </div>
                                </div>
                                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${statusInfo.badge}`}>
                                  {statusInfo.label}
                                </span>
                                <button
                                  onClick={() => handleOpenQuickUpdate(it)}
                                  className="px-2 py-1 bg-teal-800 hover:bg-teal-900 text-white rounded text-[11px] font-bold"
                                >
                                   MàJ
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* ONGLET 4 : BAREMES, REGLES & LEXIQUE                          */}
            {/* ============================================================== */}
            {activeTab === 'GUIDE' && (
              <div className="space-y-6 max-w-4xl">
                {/* Guide Essentiel déplacé ici (source unique avec le barème) */}
                <div className="bg-gradient-to-r from-slate-900 via-teal-950 to-slate-900 text-white rounded-xl p-5 border border-teal-800/50 shadow-sm space-y-4">
                  <div>
                    <span className="text-[11px] font-bold text-teal-400 uppercase tracking-widest block">
                      Guide Essentiel du Jalon B13
                    </span>
                    <h3 className="text-base font-bold text-white">
                      Comment fonctionne le Milestone B13 pour SaniNova ?
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div className="bg-slate-800/90 p-3.5 rounded-lg border border-teal-700/30">
                      <div className="mb-1.5 text-teal-300 font-bold">1. Objectif Global</div>
                      <p className="text-slate-300 text-[11px] leading-relaxed">
                        Assurer la disponibilité permanente des produits antipaludiques dans les 9 zones sanitaires, éviter les ruptures et appuyer l’ABMeD, le PNLP et la SoBAPS dans l’analyse des besoins et l’ajustement des commandes.
                      </p>
                    </div>

                    <div className="bg-slate-800/90 p-3.5 rounded-lg border border-teal-700/30">
                      <div className="mb-1.5 text-emerald-300 font-bold">2. Règle des Paiements (Strictement 2 Unités / Semestre)</div>
                      <p className="text-slate-300 text-[11px] leading-relaxed">
                        Seuls les <strong>4 Livrables Officiels</strong> (2 au Semestre 1 et 2 au Semestre 2) déclenchent les décaissements de PSI/AFGHS. Les réunions GTT, soumissions QAT ou ateliers ILP sont des activités techniques de préparation.
                      </p>
                    </div>

                    <div className="bg-slate-800/90 p-3.5 rounded-lg border border-teal-700/30">
                      <div className="mb-1.5 text-amber-300 font-bold">3. Date Faisant Foi Juridique</div>
                      <p className="text-slate-300 text-[11px] leading-relaxed">
                        Un livrable est considéré transmis à temps dès lors que SaniNova le dépose auprès de PSI avec <strong>accusé de réception (courriel ou courrier formel)</strong> avant l’échéance contractuelle.
                      </p>
                    </div>
                  </div>

                  <div className="bg-slate-800/60 p-3 rounded-lg border border-slate-700 text-[11px]">
                    <span className="font-bold text-teal-300 uppercase block mb-1.5">
                      Le Cycle de Production d’un Livrable B13 :
                    </span>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-center text-slate-300 font-medium">
                      <div className="bg-slate-900/80 p-2 rounded border border-slate-700">
                        <span className="block text-slate-400 font-mono text-[10px]">Étape 1</span>
                        <span>Ateliers ILP &amp; Drafts QAT</span>
                      </div>
                      <div className="bg-slate-900/80 p-2 rounded border border-slate-700">
                        <span className="block text-slate-400 font-mono text-[10px]">Étape 2</span>
                        <span>Concertation GTT &amp; PNLP</span>
                      </div>
                      <div className="bg-slate-900/80 p-2 rounded border border-slate-700">
                        <span className="block text-slate-400 font-mono text-[10px]">Étape 3</span>
                        <span>Consolidation &amp; Visa SaniNova</span>
                      </div>
                      <div className="bg-slate-900/80 p-2 rounded border border-teal-700/60 text-teal-200">
                        <span className="block text-teal-400 font-mono text-[10px]">Étape 4 (Clé)</span>
                        <span>Dépôt formel PSI (Accusé)</span>
                      </div>
                      <div className="bg-slate-900/80 p-2 rounded border border-emerald-700/60 text-emerald-200">
                        <span className="block text-emerald-400 font-mono text-[10px]">Étape 5</span>
                        <span>Validation &amp; Paiement Débloqué</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Barème de performance */}
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                    <span>️</span>
                    <span>Barème de Performance & Déclenchement de Paiement (Milestone B13)</span>
                  </h3>
                  <p className="text-xs text-slate-600">
                    Sous l’accord Fixed Amount Award (SAQMMA26CA0351), le Milestone B13 comporte 2 Unités contractuelles par semestre. Le paiement s’opère selon la grille officielle :
                  </p>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <div className="bg-emerald-50/80 p-3.5 rounded-xl border border-emerald-300">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-black text-emerald-900 uppercase">Performance Excellente</span>
                        <span className="font-mono font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">2 Unités</span>
                      </div>
                      <p className="text-[11px] text-emerald-800 font-semibold mt-1">
                        100% du paiement prévu pour le semestre débloqué intégralement.
                      </p>
                    </div>

                    <div className="bg-amber-50/80 p-3.5 rounded-xl border border-amber-300">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-black text-amber-900 uppercase">Seuil Minimum</span>
                        <span className="font-mono font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">1 Unité</span>
                      </div>
                      <p className="text-[11px] text-amber-800 font-semibold mt-1">
                        Paiement partiel (50%) et obligation contractuelle de régularisation sous 30 jours.
                      </p>
                    </div>

                    <div className="bg-rose-50/80 p-3.5 rounded-xl border border-rose-300">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-black text-rose-900 uppercase">Insuffisant</span>
                        <span className="font-mono font-bold text-rose-800 bg-rose-100 px-2 py-0.5 rounded">0 Unité</span>
                      </div>
                      <p className="text-[11px] text-rose-800 font-semibold mt-1">
                        Aucun paiement déclenché pour le milestone B13 pour ce semestre.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Lexique des acronymes */}
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                    <span></span>
                    <span>Lexique des Sigles et Abréviations B13</span>
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <strong className="text-slate-900 block font-mono">QAT (Quantification Analytics Tool) :</strong>
                      <span className="text-slate-600 text-[11px]">Logiciel national d’élaboration des plans d’approvisionnement et de prévision des stocks.</span>
                    </div>
                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <strong className="text-slate-900 block font-mono">GTT (Groupe Technique de Travail) :</strong>
                      <span className="text-slate-600 text-[11px]">Comité trimestriel national réunissant ABMeD, PNLP, SoBAPS et partenaires logistiques.</span>
                    </div>
                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <strong className="text-slate-900 block font-mono">ILP (Informations Logistiques Préparatoires) :</strong>
                      <span className="text-slate-600 text-[11px]">Données de consommation et de stocks nettoyées lors des ateliers semestriels Sud et Nord.</span>
                    </div>
                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <strong className="text-slate-900 block font-mono">POA (Plans Opérationnels Annuels) :</strong>
                      <span className="text-slate-600 text-[11px]">Feuilles de route logistiques des 9 zones sanitaires élaborées au S1 et actualisées au S2.</span>
                    </div>
                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <strong className="text-slate-900 block font-mono">CPS (Chimio-Prévention du Paludisme Saisonnier) :</strong>
                      <span className="text-slate-600 text-[11px]">Campagne de distribution préventive des intrants SPAQ aux enfants dans le département de l’Alibori.</span>
                    </div>
                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <strong className="text-slate-900 block font-mono">IOV (Indicateur Objectivement Vérifiable) :</strong>
                      <span className="text-slate-600 text-[11px]">Preuve formelle déposée (rapport signé, accusé de réception, tableau de quantification validé).</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ============================================================== */}
        {/* MODALE 1 : MISE A JOUR RAPIDE DE L'AVANCEMENT & STATUT         */}
        {/* ============================================================== */}
        {quickUpdateItem && (() => {
          const isPoaModal = isPoa9ZonesItem(quickUpdateItem);
          const poaModalStats = isPoaModal ? computePoa9ZonesProgress(quickPoaZones) : null;
          const userAssignedZones = new Set(currentUser?.assigned_zones || []);
          const userAssignedDepts = new Set(currentUser?.assigned_departments || []);

          return (
            <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4 backdrop-blur-2xs animate-fadeIn">
              <div
                className={`bg-white rounded-2xl w-full p-6 shadow-xl border border-slate-200 space-y-4 max-h-[92vh] overflow-y-auto ${
                  isPoaModal ? 'max-w-3xl' : 'max-w-lg'
                }`}
              >
                <div className="flex justify-between items-start border-b border-slate-200 pb-3 gap-3">
                  <div>
                    <span className="text-[10px] font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded uppercase font-mono">
                      {isPoaModal
                        ? 'Dépôt POA par Zone Sanitaire (9 zones = 100%)'
                        : quickUpdateItem.is_predefined_deliverable
                          ? 'Livrable Contractuel B13'
                          : 'Sous-activité Opérationnelle'}
                    </span>
                    <h3 className="text-sm sm:text-base font-black text-slate-900 mt-1">
                      {isPoaModal
                        ? 'Ajouter les POA & Notes de service des 9 Zones Sanitaires'
                        : 'Mettre à jour l’avancement & le statut'}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickUpdateItem(null)}
                    className="text-slate-400 hover:text-slate-700 text-sm font-bold px-2 py-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-800 block">{quickUpdateItem.title}</span>
                    <span className="text-[11px] text-slate-500 font-mono">
                      Échéance : {quickUpdateItem.execution_date}
                    </span>
                  </div>
                  {isPoaModal && poaModalStats && (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-3 py-1 rounded-full text-xs font-black bg-teal-800 text-white font-mono">
                        {poaModalStats.completedCount} / 9 zones ({poaModalStats.pct}%)
                      </span>
                    </div>
                  )}
                </div>

                <form onSubmit={handleSaveQuickUpdate} className="space-y-4 text-xs">
                  {isPoaModal && poaModalStats ? (
                    <>
                      {/* Barre de progression automatique sur les 9 zones */}
                      <div className="p-3.5 rounded-xl bg-teal-50/60 border border-teal-200 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-teal-950">
                            Progression consolidée : {poaModalStats.completedCount} sur 9 zones complètes ({poaModalStats.pct}%)
                          </span>
                          <span className="text-[11px] text-teal-800">
                            Cochez une zone et joignez son <strong>POA</strong> + la <strong>Note de service du Médecin Coordonnateur</strong>
                          </span>
                        </div>
                        <div className="w-full bg-white h-2.5 rounded-full overflow-hidden border border-teal-200">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              poaModalStats.pct === 100
                                ? 'bg-emerald-600'
                                : poaModalStats.pct > 0
                                  ? 'bg-teal-700'
                                  : 'bg-slate-300'
                            }`}
                            style={{ width: `${poaModalStats.pct}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Vous pouvez déposer une ou plusieurs zones maintenant, enregistrer, puis revenir compléter les autres zones jusqu&apos;à atteindre les <strong>9/9 zones (100%)</strong>. Tous les documents chargés migrent automatiquement dans <strong>Documentation &amp; GED</strong>.
                        </p>
                      </div>

                      {/* Liste des 9 zones sanitaires groupées par département */}
                      <div className="space-y-4">
                        {POA_DEPARTMENTS.map((dept) => {
                          const deptZones = quickPoaZones.filter((z) => z.department === dept);
                          const deptCompleteCount = deptZones.filter(isZonePoaComplete).length;
                          const isUserDept = currentUser?.role === 'rsco' && userAssignedDepts.has(dept);

                          return (
                            <div
                              key={dept}
                              className={`rounded-xl border p-3.5 space-y-2.5 ${
                                isUserDept
                                  ? 'border-teal-300 bg-teal-50/20'
                                  : 'border-slate-200 bg-white'
                              }`}
                            >
                              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                                    Département : {dept}
                                  </span>
                                  {isUserDept && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-900 border border-teal-200">
                                      Votre département
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] font-bold text-slate-600 font-mono">
                                  {deptCompleteCount}/{deptZones.length} complète{deptCompleteCount > 1 ? 's' : ''}
                                </span>
                              </div>

                              <div className="space-y-2.5">
                                {deptZones.map((zoneSub) => {
                                  const complete = isZonePoaComplete(zoneSub);
                                  const partial =
                                    !complete &&
                                    Boolean(zoneSub.poa_doc || zoneSub.service_note_doc);
                                  const isExpanded =
                                    zoneSub.is_completed ||
                                    Boolean(zoneSub.poa_doc) ||
                                    Boolean(zoneSub.service_note_doc);
                                  const isMyZone =
                                    currentUser?.role === 'rsco' &&
                                    userAssignedZones.has(zoneSub.zone_name);
                                  const uploadingPoa =
                                    poaUploadingSlot === `${zoneSub.zone_name}::poa`;
                                  const uploadingNote =
                                    poaUploadingSlot === `${zoneSub.zone_name}::note`;

                                  return (
                                    <div
                                      key={zoneSub.zone_name}
                                      className={`rounded-xl border p-3 transition ${
                                        complete
                                          ? 'bg-emerald-50/50 border-emerald-300'
                                          : isExpanded
                                            ? 'bg-amber-50/30 border-amber-300'
                                            : 'bg-slate-50/60 border-slate-200 hover:border-slate-300'
                                      }`}
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <label className="flex items-center gap-2.5 cursor-pointer select-none min-w-0 flex-1">
                                          <input
                                            type="checkbox"
                                            checked={zoneSub.is_completed}
                                            onChange={() => handlePoaZoneToggle(zoneSub.zone_name)}
                                            className="h-4 w-4 rounded border-slate-300 text-teal-800 focus:ring-teal-700 cursor-pointer shrink-0"
                                          />
                                          <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <span className="font-bold text-slate-900 text-xs">
                                                {zoneSub.zone_name}
                                              </span>
                                              {isMyZone && (
                                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-teal-100 text-teal-800">
                                                  Assignée
                                                </span>
                                              )}
                                            </div>
                                            {zoneSub.submitted_by_name && (
                                              <span className="text-[10px] text-slate-500 block">
                                                Déposé par {zoneSub.submitted_by_name}
                                                {zoneSub.submitted_at ? ` le ${zoneSub.submitted_at}` : ''}
                                              </span>
                                            )}
                                          </div>
                                        </label>

                                        <span
                                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                                            complete
                                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                              : partial || zoneSub.is_completed
                                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                                : 'bg-white text-slate-500 border-slate-200'
                                          }`}
                                        >
                                          {complete
                                            ? '✓ Complet (2/2)'
                                            : partial
                                              ? 'Pièce manquante (1/2)'
                                              : zoneSub.is_completed
                                                ? 'Joindre 2 pièces (0/2)'
                                                : 'En attente'}
                                        </span>
                                      </div>

                                      {isExpanded && (
                                        <div className="mt-3 pt-3 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                          {/* Pièce 1 : Document POA de la zone */}
                                          <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                                            <div className="flex items-center justify-between gap-1">
                                              <span className="text-[11px] font-bold text-slate-800">
                                                1. Document POA de la zone *
                                              </span>
                                              {zoneSub.poa_doc && (
                                                <span className="text-[10px] font-bold text-emerald-700">
                                                  ✓ Chargé
                                                </span>
                                              )}
                                            </div>

                                            {zoneSub.poa_doc ? (
                                              <div className="space-y-1.5">
                                                <p
                                                  className="text-[11px] font-semibold text-slate-900 truncate bg-slate-50 px-2 py-1 rounded border border-slate-200"
                                                  title={zoneSub.poa_doc.file_name}
                                                >
                                                  {zoneSub.poa_doc.file_name}
                                                </p>
                                                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                                                  <span className="text-slate-400 font-mono">
                                                    {formatFileSize(zoneSub.poa_doc.file_size_kb)}
                                                  </span>
                                                  <div className="flex items-center gap-2">
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        downloadStoredDescriptor(
                                                          b13DocToDescriptor(
                                                            zoneSub.poa_doc!,
                                                            `${quickUpdateItem.id}-${zoneSub.zone_name}-poa`
                                                          ),
                                                          zoneSub.poa_doc!.file_name
                                                        )
                                                      }
                                                      className="font-bold text-teal-800 hover:underline cursor-pointer"
                                                    >
                                                      Télécharger
                                                    </button>
                                                    <label className="font-bold text-slate-600 hover:text-slate-900 hover:underline cursor-pointer">
                                                      Remplacer
                                                      <input
                                                        type="file"
                                                        className="hidden"
                                                        accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp"
                                                        onChange={(e) =>
                                                          handlePoaZoneFileUpload(e, zoneSub.zone_name, 'poa')
                                                        }
                                                      />
                                                    </label>
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        handleRemovePoaZoneDoc(zoneSub.zone_name, 'poa')
                                                      }
                                                      className="font-bold text-rose-600 hover:underline cursor-pointer"
                                                    >
                                                      Retirer
                                                    </button>
                                                  </div>
                                                </div>
                                              </div>
                                            ) : (
                                              <label className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-dashed border-teal-400 bg-teal-50/40 hover:bg-teal-50 text-teal-900 text-[11px] font-bold cursor-pointer transition">
                                                <span>
                                                  {uploadingPoa
                                                    ? 'Téléversement en cours...'
                                                    : '+ Charger le document POA'}
                                                </span>
                                                <input
                                                  type="file"
                                                  disabled={Boolean(poaUploadingSlot)}
                                                  className="hidden"
                                                  accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp"
                                                  onChange={(e) =>
                                                    handlePoaZoneFileUpload(e, zoneSub.zone_name, 'poa')
                                                  }
                                                />
                                              </label>
                                            )}
                                          </div>

                                          {/* Pièce 2 : Note de service du Médecin Coordonnateur */}
                                          <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                                            <div className="flex items-center justify-between gap-1">
                                              <span className="text-[11px] font-bold text-slate-800">
                                                2. Note de service du Médecin Coordonnateur *
                                              </span>
                                              {zoneSub.service_note_doc && (
                                                <span className="text-[10px] font-bold text-emerald-700">
                                                  ✓ Chargée
                                                </span>
                                              )}
                                            </div>

                                            {zoneSub.service_note_doc ? (
                                              <div className="space-y-1.5">
                                                <p
                                                  className="text-[11px] font-semibold text-slate-900 truncate bg-slate-50 px-2 py-1 rounded border border-slate-200"
                                                  title={zoneSub.service_note_doc.file_name}
                                                >
                                                  {zoneSub.service_note_doc.file_name}
                                                </p>
                                                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                                                  <span className="text-slate-400 font-mono">
                                                    {formatFileSize(zoneSub.service_note_doc.file_size_kb)}
                                                  </span>
                                                  <div className="flex items-center gap-2">
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        downloadStoredDescriptor(
                                                          b13DocToDescriptor(
                                                            zoneSub.service_note_doc!,
                                                            `${quickUpdateItem.id}-${zoneSub.zone_name}-note`
                                                          ),
                                                          zoneSub.service_note_doc!.file_name
                                                        )
                                                      }
                                                      className="font-bold text-teal-800 hover:underline cursor-pointer"
                                                    >
                                                      Télécharger
                                                    </button>
                                                    <label className="font-bold text-slate-600 hover:text-slate-900 hover:underline cursor-pointer">
                                                      Remplacer
                                                      <input
                                                        type="file"
                                                        className="hidden"
                                                        accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp"
                                                        onChange={(e) =>
                                                          handlePoaZoneFileUpload(e, zoneSub.zone_name, 'note')
                                                        }
                                                      />
                                                    </label>
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        handleRemovePoaZoneDoc(zoneSub.zone_name, 'note')
                                                      }
                                                      className="font-bold text-rose-600 hover:underline cursor-pointer"
                                                    >
                                                      Retirer
                                                    </button>
                                                  </div>
                                                </div>
                                              </div>
                                            ) : (
                                              <label className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-dashed border-indigo-400 bg-indigo-50/40 hover:bg-indigo-50 text-indigo-900 text-[11px] font-bold cursor-pointer transition">
                                                <span>
                                                  {uploadingNote
                                                    ? 'Téléversement en cours...'
                                                    : '+ Charger la note de service MCZS'}
                                                </span>
                                                <input
                                                  type="file"
                                                  disabled={Boolean(poaUploadingSlot)}
                                                  className="hidden"
                                                  accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp"
                                                  onChange={(e) =>
                                                    handlePoaZoneFileUpload(e, zoneSub.zone_name, 'note')
                                                  }
                                                />
                                              </label>
                                            )}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Statut de validation (débloqué lorsque 9/9 zones sont complètes) */}
                      {poaModalStats.completedCount >= 9 && (
                        <div>
                          <label className="block font-bold text-slate-800 mb-1">
                            Statut contractuel final (9/9 zones atteintes)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            {(['TRANSMIS', 'VALIDE'] as const).map((st) => {
                              const meta = STATUS_META[st];
                              const isSelected = quickStatus === st;
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => setQuickStatus(st)}
                                  className={`p-2 rounded-lg border text-xs font-bold transition cursor-pointer ${
                                    isSelected
                                      ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  {meta.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Notes et observations */}
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">
                          Observations générales (Optionnel)
                        </label>
                        <textarea
                          rows={2}
                          value={quickNotes}
                          onChange={(e) => setQuickNotes(e.target.value)}
                          placeholder="Précisions sur l'avancement des POA ou les zones en cours..."
                          className="w-full border border-slate-300 rounded-lg p-2.5 outline-none focus:border-teal-700 font-medium"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Niveau d'avancement avec slider et boutons rapides */}
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <label className="font-bold text-slate-800">
                            Niveau d’avancement : <span className="text-teal-800 text-sm font-black font-mono">{quickProgress}%</span>
                          </label>
                          <div className="flex gap-1">
                            {[0, 25, 50, 75, 100].map(val => (
                              <button
                                key={val}
                                type="button"
                                onClick={() => {
                                  setQuickProgress(val);
                                  if (val === 100) setQuickStatus('VALIDE');
                                  else if (val > 0) setQuickStatus('EN_COURS');
                                }}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition ${
                                  quickProgress === val ? 'bg-teal-800 text-white border-teal-800' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                              >
                                {val}%
                              </button>
                            ))}
                          </div>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="100"
                          step="5"
                          value={quickProgress}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setQuickProgress(v);
                            if (v === 100) setQuickStatus('VALIDE');
                            else if (v > 0 && quickStatus === 'PLANIFIE') setQuickStatus('EN_COURS');
                          }}
                          className="w-full accent-teal-800 cursor-pointer"
                        />
                      </div>

                      {/* Statut d'avancement */}
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">
                          Statut de validation *
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {(['PLANIFIE', 'EN_COURS', 'TRANSMIS', 'VALIDE'] as const).map(st => {
                            const meta = STATUS_META[st];
                            const isSelected = quickStatus === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setQuickStatus(st)}
                                className={`p-2 rounded-lg border text-xs font-bold flex flex-col items-center justify-center gap-1 transition ${
                                  isSelected
                                    ? 'bg-teal-800 text-white border-teal-900 shadow-xs'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                <span>{meta.icon}</span>
                                <span className="text-[11px]">{meta.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Notes et observations */}
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">
                          Observations & Faits marquants (Optionnel)
                        </label>
                        <textarea
                          rows={2}
                          value={quickNotes}
                          onChange={(e) => setQuickNotes(e.target.value)}
                          placeholder=""
                          className="w-full border border-slate-300 rounded-lg p-2.5 outline-none focus:border-teal-700 font-medium"
                        />
                      </div>

                      {/* Fichiers justificatifs / preuves de soumission */}
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="font-bold text-slate-800">
                            Fichiers de preuve ({quickEvidenceFiles.length})
                          </label>
                          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-[11px] font-bold cursor-pointer transition">
                            <span>
                              {quickUploadingFiles
                                ? 'Téléversement...'
                                : quickEvidenceFiles.length > 0
                                  ? '+ Ajouter plus de fichiers'
                                  : '+ Ajouter des fichiers'}
                            </span>
                            <input
                              type="file"
                              multiple
                              disabled={quickUploadingFiles}
                              className="hidden"
                              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.zip,.csv,.txt"
                              onChange={handleQuickEvidenceFilesUpload}
                            />
                          </label>
                        </div>

                        {quickEvidenceFiles.length > 0 && (
                          <div className="space-y-1.5 max-h-36 overflow-y-auto">
                            {quickEvidenceFiles.map((doc, idx) => (
                              <div
                                key={doc.id || `qev-${idx}`}
                                className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px]"
                              >
                                <span className="font-semibold text-slate-800 truncate" title={doc.file_name}>
                                  {doc.file_name}{' '}
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    ({formatFileSize(doc.file_size_kb)})
                                  </span>
                                </span>
                                <div className="flex items-center gap-2 shrink-0 text-[10px]">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      downloadStoredDescriptor(
                                        b13DocToDescriptor(doc, doc.id || `qev-${idx}`),
                                        doc.file_name
                                      )
                                    }
                                    className="font-bold text-teal-800 hover:underline cursor-pointer"
                                  >
                                    Télécharger
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveQuickEvidenceFile(idx)}
                                    className="font-bold text-rose-600 hover:underline cursor-pointer"
                                  >
                                    Retirer
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        <p className="text-[10px] text-slate-500">
                          Tous les fichiers joints apparaissent automatiquement dans <strong>Documentation &amp; GED</strong>.
                        </p>
                      </div>

                      {/* Preuve de vérification / Lien IOV */}
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">
                          Référence ou Lien IOV complémentaire (Optionnel)
                        </label>
                        <input
                          type="text"
                          value={quickEvidence}
                          onChange={(e) => setQuickEvidence(e.target.value)}
                          placeholder=""
                          className="w-full border border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 font-medium font-mono text-[11px]"
                        />
                      </div>
                    </>
                  )}

                  <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setQuickUpdateItem(null)}
                      className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 font-bold hover:bg-slate-100 transition cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={Boolean(poaUploadingSlot)}
                      className="px-5 py-2 bg-teal-800 hover:bg-teal-900 disabled:opacity-60 text-white rounded-lg font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>
                        {poaUploadingSlot
                          ? 'Téléversement en cours...'
                          : isPoaModal && poaModalStats
                            ? `Enregistrer (${poaModalStats.completedCount}/9 zones — ${poaModalStats.pct}%)`
                            : 'Enregistrer la mise à jour'}
                      </span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

        {/* ============================================================== */}
        {/* MODALE 1B : CONSULTATION / TÉLÉCHARGEMENT DES 9 DOSSIERS POA   */}
        {/* ============================================================== */}
        {poaViewerItem && (() => {
          const viewerStats = computePoa9ZonesProgress(poaViewerItem.poa_zone_submissions);
          return (
            <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4 backdrop-blur-2xs">
              <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-start border-b border-slate-200 pb-3 gap-3">
                  <div>
                    <span className="text-[10px] font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded uppercase font-mono">
                      Dossiers POA &amp; Notes de service MCZS ({viewerStats.completedCount}/9 — {viewerStats.pct}%)
                    </span>
                    <h3 className="text-sm sm:text-base font-black text-slate-900 mt-1">
                      {poaViewerItem.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPoaViewerItem(null)}
                    className="text-slate-400 hover:text-slate-700 text-sm font-bold px-2 py-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <div className="space-y-3">
                  {POA_DEPARTMENTS.map((dept) => {
                    const deptZones = viewerStats.zones.filter((z) => z.department === dept);
                    return (
                      <div key={dept} className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-1.5">
                          Département : {dept}
                        </h4>
                        <div className="space-y-2">
                          {deptZones.map((z) => {
                            const complete = isZonePoaComplete(z);
                            return (
                              <div
                                key={z.zone_name}
                                className={`p-3 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                                  complete
                                    ? 'bg-emerald-50/50 border-emerald-200'
                                    : z.poa_doc || z.service_note_doc
                                      ? 'bg-amber-50/40 border-amber-200'
                                      : 'bg-slate-50 border-slate-200'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900">{z.zone_name}</div>
                                  {z.submitted_by_name && (
                                    <div className="text-[10px] text-slate-500">
                                      Par {z.submitted_by_name}
                                      {z.submitted_at ? ` • ${z.submitted_at}` : ''}
                                    </div>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  {z.poa_doc ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        downloadStoredDescriptor(
                                          b13DocToDescriptor(
                                            z.poa_doc!,
                                            `${poaViewerItem.id}-${z.zone_name}-poa`
                                          ),
                                          z.poa_doc!.file_name
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-[11px] font-bold cursor-pointer"
                                    >
                                      Télécharger POA
                                    </button>
                                  ) : (
                                    <span className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-400 text-[10px] font-semibold">
                                      POA en attente
                                    </span>
                                  )}
                                  {z.service_note_doc ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        downloadStoredDescriptor(
                                          b13DocToDescriptor(
                                            z.service_note_doc!,
                                            `${poaViewerItem.id}-${z.zone_name}-note`
                                          ),
                                          z.service_note_doc!.file_name
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-bold cursor-pointer"
                                    >
                                      Télécharger Note MCZS
                                    </button>
                                  ) : (
                                    <span className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-400 text-[10px] font-semibold">
                                      Note MCZS en attente
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                  {!isPartner && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = poaViewerItem;
                        setPoaViewerItem(null);
                        handleOpenQuickUpdate(target);
                      }}
                      className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold cursor-pointer"
                    >
                      Ajouter / Modifier les POA
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPoaViewerItem(null)}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer"
                  >
                    Fermer
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ============================================================== */}
        {/* MODALE 2 : AJOUT / MODIFICATION COMPLETE D'UNE ACTIVITE B13    */}
        {/* ============================================================== */}
        {(isNewModalOpen || editModalItem) && (() => {
          const isQatForm = isQatTrackingItem(formCategory, formTitle);
          const isGttForm = isGttTrackingItem(formCategory, formTitle);
          const qatModalStats = isQatForm ? computeQat12MonthsProgress(formQatMonths) : null;
          const gttModalStats = isGttForm ? computeGtt4QuartersProgress(formGttQuarters) : null;
          return (
          <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4 backdrop-blur-2xs animate-fadeIn">
            <div
              className={`bg-white rounded-2xl w-full p-6 shadow-xl border border-slate-200 space-y-4 max-h-[92vh] overflow-y-auto ${
                isQatForm || isGttForm ? 'max-w-3xl' : 'max-w-xl'
              }`}
            >
              <div className="flex justify-between items-start border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    {editModalItem ? 'Modifier l’activité B13' : 'Ajouter une nouvelle activité B13'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isQatForm
                      ? 'Suivi mensuel QAT sur les 12 mois (Octobre 2026 – Septembre 2027) : cochez chaque mois et joignez ses preuves.'
                      : isGttForm
                        ? 'Validation trimestrielle des 4 Réunions GTT (T1 à T4) : liez une séance GTT existante ou déposez directement vos preuves.'
                        : 'Renseignez les informations de suivi technique ou contractuel du milestone.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setIsNewModalOpen(false); setEditModalItem(null); }}
                  className="text-slate-400 hover:text-slate-700 text-sm font-bold px-2 py-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSaveForm} className="space-y-4 text-xs">
                {/* Catégorie & Semestre */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">Catégorie B13 *</label>
                    <select
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value as B13Item['category'])}
                      className="w-full border border-slate-300 rounded-lg p-2 font-semibold outline-none focus:border-teal-700"
                    >
                      <option value="POA_MANAGEMENT"> Gestion des 9 POA</option>
                      <option value="QUANTIFICATION"> Rapport Quantification</option>
                      <option value="ILP_VALIDATION">️ Validation Données ILP</option>
                      <option value="QAT_TRACKING"> Suivi QAT (Supply Plan)</option>
                      <option value="GTT_MEETING"> Réunions GTT</option>
                      <option value="CPS_CAMPAIGN"> Campagne CPS Alibori</option>
                      <option value="SUPPLY_PLAN"> Plan d’Approvisionnement</option>
                      <option value="DISTRIBUTION"> Plan de Distribution</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">Semestre d’exécution *</label>
                    <select
                      value={formSemester}
                      onChange={(e) => setFormSemester(e.target.value as any)}
                      className="w-full border border-slate-300 rounded-lg p-2 font-semibold outline-none focus:border-teal-700"
                    >
                      <option value="S1_2026_2027">Semestre 1 (Octobre 2026 – Mars 2027)</option>
                      <option value="S2_2026_2027">Semestre 2 (Avril 2027 – Septembre 2027)</option>
                    </select>
                  </div>
                </div>

                {/* Titre */}
                <div>
                  <label className="block font-bold text-slate-800 mb-1">Intitulé de l’activité / Livrable *</label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder=""
                    className="w-full border border-slate-300 rounded-lg p-2.5 outline-none focus:border-teal-700 font-bold"
                  />
                </div>

                {/* Statut & Avancement */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">Responsable désigné (Lead) *</label>
                    <select
                      value={formLeadExpertId}
                      onChange={(e) => setFormLeadExpertId(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg p-2 font-semibold outline-none focus:border-teal-700"
                    >
                      {users.filter(u => isOperationalStaff(u)).map(u => (
                        <option key={u.id} value={u.id}>
                          {u.full_name} ({u.role.replace('_', ' ')})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">Date d’échéance prévue *</label>
                    <input
                      type="date"
                      required
                      value={formExecutionDate}
                      onChange={(e) => setFormExecutionDate(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg p-2 font-mono font-bold outline-none focus:border-teal-700"
                    >
                    </input>
                  </div>
                </div>

                {!isQatForm && !isGttForm && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-800 mb-1">Statut</label>
                      <select
                        value={formStatus}
                        onChange={(e) => setFormStatus(e.target.value as any)}
                        className="w-full border border-slate-300 rounded-lg p-2 font-bold outline-none focus:border-teal-700"
                      >
                        <option value="PLANIFIE">⏳ Planifié</option>
                        <option value="EN_COURS"> En cours</option>
                        <option value="TRANSMIS"> Transmis à PSI</option>
                        <option value="VALIDE"> Validé & Payé</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        Avancement : <span className="text-teal-800 font-mono font-bold">{formProgress}%</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={formProgress}
                        onChange={(e) => setFormProgress(Math.min(100, Math.max(0, Number(e.target.value))))}
                        className="w-full border border-slate-300 rounded-lg p-2 font-bold font-mono outline-none focus:border-teal-700"
                      />
                      <div className="flex items-center gap-1.5 mt-1.5">
                        {[0, 25, 50, 75, 100].map(pct => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => {
                              setFormProgress(pct);
                              if (pct === 0 && formStatus === 'VALIDE') setFormStatus('PLANIFIE');
                              else if (pct > 0 && pct < 100 && formStatus === 'PLANIFIE') setFormStatus('EN_COURS');
                              else if (pct === 100 && formStatus !== 'VALIDE') setFormStatus('TRANSMIS');
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border transition ${
                              formProgress === pct
                                ? 'bg-teal-800 text-white border-teal-800'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Notes */}
                <div>
                  <label className="block font-bold text-slate-800 mb-1">Notes, observations et livrables attendus</label>
                  <textarea
                    rows={2}
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder=""
                    className="w-full border border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 font-medium"
                  />
                </div>

                {/* Preuves de soumission & Suivi mensuel QAT (12 mois Oct 2026 – Sept 2027) */}
                {isQatForm && qatModalStats ? (
                  <div className="space-y-4">
                    {/* Barre de progression consolidée sur les 12 mois (calcul automatique) */}
                    <div className="p-3.5 rounded-xl bg-teal-50/60 border border-teal-200 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-black text-teal-950 block">
                            Avancement annuel automatique : {qatModalStats.achievedCount} / 12 mois validés
                          </span>
                          <span className="text-[10.5px] text-teal-800 font-medium">
                            Calcul automatique : chaque mois soumis = 100 % mensuel (1/12 = 8,33 % annuel) • {qatModalStats.achievedDraftsCount}/12 drafts · {qatModalStats.achievedQuartersCount}/4 finales trim.
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-teal-900 border border-teal-200">
                            {qatModalStats.pct >= 100 ? '✓ Validé' : qatModalStats.pct > 0 ? 'En cours' : 'Planifié'}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-teal-800 text-white font-mono">
                            {qatModalStats.pct}% annuel
                          </span>
                        </div>
                      </div>
                      <div className="w-full bg-white h-2.5 rounded-full overflow-hidden border border-teal-200">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            qatModalStats.pct === 100
                              ? 'bg-emerald-600'
                              : qatModalStats.pct > 0
                                ? 'bg-teal-700'
                                : 'bg-slate-300'
                          }`}
                          style={{ width: `${qatModalStats.pct}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-slate-600">
                        Chaque mois (d&apos;<strong>Octobre 2026 à Septembre 2027</strong>), cochez le mois et joignez les preuves du <strong>Draft mensuel</strong> ; en fin de trimestre (<strong>Déc, Mar, Juin, Sept</strong>), joignez également la <strong>Version finale trimestrielle</strong>. Dès le dépôt, le mois passe à <strong>100 % Validé</strong> et tous les documents sont visibles dans <strong>Documentation &amp; GED</strong>.
                      </p>
                    </div>

                    {/* Liste des 12 mois groupés par trimestre (T1 à T4) */}
                    <div className="space-y-3">
                      {QAT_QUARTERS_META.map((qMeta) => {
                        const qMonths = qatModalStats.months.filter((m) => m.quarter === qMeta.key);
                        const qDrafts = qMonths.filter(isQatDraftAchieved).length;
                        const qFinalDone = qMonths.some(isQatQuarterFinalAchieved);
                        return (
                          <div
                            key={qMeta.key}
                            className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                              <span className="text-[11px] font-black uppercase tracking-wider text-slate-900">
                                {qMeta.label}
                              </span>
                              <div className="flex items-center gap-1.5 text-[10px] font-bold font-mono">
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                  Drafts : {qDrafts}/3
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded ${
                                    qFinalDone
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-indigo-50 text-indigo-800'
                                  }`}
                                >
                                  Finale {qMeta.key} : {qFinalDone ? '✓ Déposée' : 'Attendue'}
                                </span>
                              </div>
                            </div>

                            <div className="space-y-2">
                              {qMonths.map((mSub) => {
                                const achieved = isQatMonthAchieved(mSub);
                                const hasDraft = isQatDraftAchieved(mSub);
                                const hasFinal = isQatQuarterFinalAchieved(mSub);
                                const draftFiles = mSub.files || [];
                                const finalFiles = mSub.quarter_final_files || [];
                                const isExpanded =
                                  mSub.is_completed || draftFiles.length > 0 || finalFiles.length > 0;
                                const isUploadingDraft = qatUploadingMonth === `${mSub.month_key}::draft`;
                                const isUploadingFinal = qatUploadingMonth === `${mSub.month_key}::quarter_final`;

                                return (
                                  <div
                                    key={mSub.month_key}
                                    className={`rounded-xl border p-3 transition ${
                                      achieved
                                        ? 'bg-emerald-50/50 border-emerald-300'
                                        : isExpanded
                                          ? 'bg-amber-50/35 border-amber-300'
                                          : 'bg-slate-50/60 border-slate-200 hover:border-slate-300'
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <label className="flex items-center gap-2.5 cursor-pointer select-none min-w-0 flex-1">
                                        <input
                                          type="checkbox"
                                          checked={mSub.is_completed}
                                          onChange={() => handleToggleQatMonth(mSub.month_key)}
                                          className="h-4 w-4 rounded border-slate-300 text-teal-800 focus:ring-teal-700 cursor-pointer shrink-0"
                                        />
                                        <div className="min-w-0">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="font-bold text-slate-900 text-xs">
                                              {mSub.month_label}
                                            </span>
                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
                                              Draft mensuel
                                            </span>
                                            {mSub.is_quarter_end && (
                                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                                                + Version finale {mSub.quarter}
                                              </span>
                                            )}
                                          </div>
                                          {mSub.submitted_by_name && (draftFiles.length > 0 || finalFiles.length > 0) && (
                                            <span className="text-[10px] text-slate-500 block">
                                              Déposé par {mSub.submitted_by_name}
                                              {mSub.submitted_at ? ` le ${mSub.submitted_at}` : ''}
                                            </span>
                                          )}
                                        </div>
                                      </label>

                                      <span
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                                          achieved
                                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                            : isExpanded
                                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                                              : 'bg-white text-slate-500 border-slate-200'
                                        }`}
                                      >
                                        {achieved
                                          ? '✓ Validé — 100% (mois)'
                                          : mSub.is_quarter_end && (hasDraft || hasFinal)
                                            ? hasDraft
                                              ? `50% (mois) • Draft ✓ / Finale ${mSub.quarter} attendue`
                                              : `50% (mois) • Finale ${mSub.quarter} ✓ / Draft attendu`
                                            : isExpanded
                                              ? '0% — Joindre les preuves'
                                              : '0% — En attente'}
                                      </span>
                                    </div>

                                    {isExpanded && (
                                      <div
                                        className={`mt-2.5 pt-2.5 border-t border-slate-200/80 grid gap-2.5 ${
                                          mSub.is_quarter_end ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
                                        }`}
                                      >
                                        {/* Emplacement 1 : Draft mensuel QAT */}
                                        <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                                          <div className="flex items-center justify-between gap-1">
                                            <span className="text-[11px] font-bold text-slate-800">
                                              Draft mensuel QAT — {mSub.month_label}
                                            </span>
                                            {hasDraft && (
                                              <span className="text-[10px] font-bold text-emerald-700">
                                                ✓ Déposé ({draftFiles.length})
                                              </span>
                                            )}
                                          </div>

                                          {draftFiles.length > 0 && (
                                            <div className="space-y-1">
                                              {draftFiles.map((doc, fileIdx) => (
                                                <div
                                                  key={doc.id || `${mSub.month_key}-d-${fileIdx}`}
                                                  className="flex items-center justify-between gap-2 bg-slate-50 px-2 py-1 rounded border border-slate-200 text-[10.5px]"
                                                >
                                                  <span className="font-semibold text-slate-800 truncate flex-1" title={doc.file_name}>
                                                    {doc.file_name}{' '}
                                                    <span className="text-[9.5px] text-slate-400 font-mono">
                                                      ({formatFileSize(doc.file_size_kb)})
                                                    </span>
                                                  </span>
                                                  <div className="flex items-center gap-2 shrink-0 text-[10px]">
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        downloadStoredDescriptor(
                                                          b13DocToDescriptor(
                                                            doc,
                                                            doc.id || `${mSub.month_key}-d-${fileIdx}`
                                                          ),
                                                          doc.file_name
                                                        )
                                                      }
                                                      className="font-bold text-teal-800 hover:underline cursor-pointer"
                                                    >
                                                      Télécharger
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        handleRemoveQatMonthFile(mSub.month_key, fileIdx, 'draft')
                                                      }
                                                      className="font-bold text-rose-600 hover:underline cursor-pointer"
                                                    >
                                                      Retirer
                                                    </button>
                                                  </div>
                                                </div>
                                              ))}
                                            </div>
                                          )}

                                          <label className="flex items-center justify-center gap-1.5 w-full px-2.5 py-1.5 rounded-lg border border-dashed border-teal-500 bg-teal-50/30 hover:bg-teal-50 text-teal-900 text-[11px] font-bold cursor-pointer transition">
                                            <span>
                                              {isUploadingDraft
                                                ? 'Téléversement...'
                                                : draftFiles.length > 0
                                                  ? '+ Ajouter plus de fichiers (Draft)'
                                                  : `+ Ajouter preuve du draft (${mSub.short_label})`}
                                            </span>
                                            <input
                                              type="file"
                                              multiple
                                              disabled={Boolean(qatUploadingMonth)}
                                              className="hidden"
                                              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.zip,.csv,.txt,.json,.xml"
                                              onChange={(e) =>
                                                handleQatMonthFilesUpload(e, mSub.month_key, 'draft')
                                              }
                                            />
                                          </label>
                                        </div>

                                        {/* Emplacement 2 (fin de trimestre uniquement) : Version finale trimestrielle QAT */}
                                        {mSub.is_quarter_end && (
                                          <div className="p-2.5 rounded-lg bg-white border border-indigo-200 space-y-2">
                                            <div className="flex items-center justify-between gap-1">
                                              <span className="text-[11px] font-bold text-indigo-950">
                                                Version finale trimestrielle QAT — {mSub.quarter}
                                              </span>
                                              {hasFinal && (
                                                <span className="text-[10px] font-bold text-emerald-700">
                                                  ✓ Déposée ({finalFiles.length})
                                                </span>
                                              )}
                                            </div>

                                            {finalFiles.length > 0 && (
                                              <div className="space-y-1">
                                                {finalFiles.map((doc, fileIdx) => (
                                                  <div
                                                    key={doc.id || `${mSub.month_key}-f-${fileIdx}`}
                                                    className="flex items-center justify-between gap-2 bg-indigo-50/40 px-2 py-1 rounded border border-indigo-200/80 text-[10.5px]"
                                                  >
                                                    <span className="font-semibold text-slate-800 truncate flex-1" title={doc.file_name}>
                                                      {doc.file_name}{' '}
                                                      <span className="text-[9.5px] text-slate-400 font-mono">
                                                        ({formatFileSize(doc.file_size_kb)})
                                                      </span>
                                                    </span>
                                                    <div className="flex items-center gap-2 shrink-0 text-[10px]">
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          downloadStoredDescriptor(
                                                            b13DocToDescriptor(
                                                              doc,
                                                              doc.id || `${mSub.month_key}-f-${fileIdx}`
                                                            ),
                                                            doc.file_name
                                                          )
                                                        }
                                                        className="font-bold text-indigo-800 hover:underline cursor-pointer"
                                                      >
                                                        Télécharger
                                                      </button>
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          handleRemoveQatMonthFile(mSub.month_key, fileIdx, 'quarter_final')
                                                        }
                                                        className="font-bold text-rose-600 hover:underline cursor-pointer"
                                                      >
                                                        Retirer
                                                      </button>
                                                    </div>
                                                  </div>
                                                ))}
                                              </div>
                                            )}

                                            <label className="flex items-center justify-center gap-1.5 w-full px-2.5 py-1.5 rounded-lg border border-dashed border-indigo-500 bg-indigo-50/30 hover:bg-indigo-50 text-indigo-900 text-[11px] font-bold cursor-pointer transition">
                                              <span>
                                                {isUploadingFinal
                                                  ? 'Téléversement...'
                                                  : finalFiles.length > 0
                                                    ? `+ Ajouter plus de fichiers (Finale ${mSub.quarter})`
                                                    : `+ Ajouter version finale ${mSub.quarter}`}
                                              </span>
                                              <input
                                                type="file"
                                                multiple
                                                disabled={Boolean(qatUploadingMonth)}
                                                className="hidden"
                                                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.zip,.csv,.txt,.json,.xml"
                                                onChange={(e) =>
                                                  handleQatMonthFilesUpload(e, mSub.month_key, 'quarter_final')
                                                }
                                              />
                                            </label>
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : isGttForm && gttModalStats ? (
                  <div className="space-y-4">
                    {/* Barre de progression automatique sur les 4 trimestres GTT */}
                    <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-black text-purple-950 block">
                            Validation trimestrielle GTT : {gttModalStats.validatedCount} / 4 trimestres validés
                          </span>
                          <span className="text-[10.5px] text-purple-800 font-medium">
                            Calcul automatique : 1 trimestre validé = 100 % trimestriel (25 % annuel) • 4 trimestres = 100 %
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-purple-900 border border-purple-200">
                            {gttModalStats.pct >= 100 ? '✓ Validé' : gttModalStats.pct > 0 ? 'En cours' : 'Planifié'}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-purple-800 text-white font-mono">
                            {gttModalStats.pct}% annuel
                          </span>
                        </div>
                      </div>
                      <div className="w-full bg-white h-2.5 rounded-full overflow-hidden border border-purple-200">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            gttModalStats.pct === 100
                              ? 'bg-emerald-600'
                              : gttModalStats.pct > 0
                                ? 'bg-purple-700'
                                : 'bg-slate-300'
                          }`}
                          style={{ width: `${gttModalStats.pct}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-slate-600">
                        Pour chaque trimestre (<strong>T1 à T4</strong>), vous pouvez soit <strong>lier une réunion GTT créée dans Séances &amp; Réunions</strong>, soit <strong>déposer directement vos preuves</strong> (Compte rendu, PV signé, Liste de présence) — ou les deux. Les ateliers de validation ILP sont exclus de cette liste. Tous les fichiers ajoutés migrent automatiquement dans <strong>Documentation &amp; GED</strong>.
                      </p>
                    </div>

                    {/* Liste des 4 trimestres (T1, T2, T3, T4) */}
                    <div className="space-y-3">
                      {gttModalStats.quarters.map((qSub) => {
                        const validated = isGttQuarterValidated(qSub);
                        const linkedMeeting = qSub.linked_meeting_id
                          ? (meetings || []).find((m) => m && m.id === qSub.linked_meeting_id)
                          : undefined;
                        const qFiles = qSub.files || [];
                        const isExpanded =
                          qSub.is_validated || Boolean(qSub.linked_meeting_id) || qFiles.length > 0;
                        const isUploadingThisQ = gttUploadingQuarter === qSub.quarter;

                        return (
                          <div
                            key={qSub.quarter}
                            className={`rounded-xl border p-3.5 transition ${
                              validated
                                ? 'bg-emerald-50/50 border-emerald-300'
                                : isExpanded
                                  ? 'bg-amber-50/35 border-amber-300'
                                  : 'bg-slate-50/60 border-slate-200 hover:border-purple-300'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="flex items-center gap-2.5 cursor-pointer select-none min-w-0 flex-1">
                                <input
                                  type="checkbox"
                                  checked={qSub.is_validated}
                                  onChange={() => handleToggleGttQuarter(qSub.quarter)}
                                  className="h-4 w-4 rounded border-slate-300 text-purple-800 focus:ring-purple-700 cursor-pointer shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-black font-mono bg-purple-100 text-purple-900 border border-purple-200">
                                      {qSub.quarter}
                                    </span>
                                    <span className="font-bold text-slate-900 text-xs">
                                      {qSub.label}
                                    </span>
                                  </div>
                                  {qSub.validated_by_name && validated && (
                                    <span className="text-[10px] text-slate-500 block mt-0.5">
                                      Validé par {qSub.validated_by_name}
                                      {qSub.validated_at ? ` le ${qSub.validated_at}` : ''}
                                    </span>
                                  )}
                                </div>
                              </label>

                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                                  validated
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    : isExpanded
                                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                                      : 'bg-white text-slate-500 border-slate-200'
                                }`}
                              >
                                {validated
                                  ? '✓ Validé — 100% (trimestre)'
                                  : isExpanded
                                    ? '0% — Lier séance ou joindre preuve'
                                    : '0% — En attente'}
                              </span>
                            </div>

                            {isExpanded && (
                              <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-3">
                                {/* 1. Liaison avec une réunion GTT du module Séances & Réunions */}
                                <div className="p-2.5 rounded-lg bg-white border border-purple-200 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <label className="text-[11px] font-bold text-purple-950">
                                      1. Lier une réunion GTT depuis Séances &amp; Réunions
                                    </label>
                                    {gttMeetings.length === 0 && (
                                      <span className="text-[10px] text-slate-400 italic">
                                        Aucune réunion GTT enregistrée dans Séances
                                      </span>
                                    )}
                                  </div>
                                  <select
                                    value={qSub.linked_meeting_id || ''}
                                    onChange={(e) =>
                                      handleLinkGttMeetingToQuarter(qSub.quarter, e.target.value)
                                    }
                                    className="w-full border border-slate-300 rounded-lg p-2 text-xs font-semibold outline-none focus:border-purple-700 bg-white"
                                  >
                                    <option value="">— Aucune séance GTT liée —</option>
                                    {gttMeetings.map((m) => {
                                      const mQuarter = getQuarterFromSessionDate(m.session_date);
                                      const isMatch = mQuarter === qSub.quarter;
                                      return (
                                        <option key={m.id} value={m.id}>
                                          {isMatch ? `★ [${qSub.quarter}] ` : mQuarter ? `[${mQuarter}] ` : ''}
                                          {m.session_date || 'Date non définie'} — {m.title} ({m.status})
                                        </option>
                                      );
                                    })}
                                  </select>

                                  {linkedMeeting && (
                                    <div className="p-2 rounded-lg bg-purple-50/70 border border-purple-200/80 text-[11px] space-y-1.5">
                                      <div className="flex flex-wrap items-center justify-between gap-1">
                                        <span className="font-bold text-purple-950">
                                          🏛️ {linkedMeeting.title}
                                        </span>
                                        <span className="text-[10px] font-mono text-purple-800">
                                          {linkedMeeting.session_date} • {linkedMeeting.status}
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap gap-1.5">
                                        {getMeetingSlotDescriptor(linkedMeeting, 'report') && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              downloadStoredDescriptor(
                                                getMeetingSlotDescriptor(linkedMeeting, 'report'),
                                                linkedMeeting.report_attachment_name
                                              )
                                            }
                                            className="px-2 py-0.5 rounded bg-white border border-purple-200 text-[10px] font-bold text-purple-900 hover:bg-purple-100 cursor-pointer"
                                          >
                                            📥 CR : {linkedMeeting.report_attachment_name}
                                          </button>
                                        )}
                                        {getMeetingSlotDescriptor(linkedMeeting, 'pv') && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              downloadStoredDescriptor(
                                                getMeetingSlotDescriptor(linkedMeeting, 'pv'),
                                                linkedMeeting.pv_attachment_name
                                              )
                                            }
                                            className="px-2 py-0.5 rounded bg-white border border-purple-200 text-[10px] font-bold text-purple-900 hover:bg-purple-100 cursor-pointer"
                                          >
                                            📥 PV : {linkedMeeting.pv_attachment_name}
                                          </button>
                                        )}
                                        {getMeetingSlotDescriptor(linkedMeeting, 'attendance') && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              downloadStoredDescriptor(
                                                getMeetingSlotDescriptor(linkedMeeting, 'attendance'),
                                                linkedMeeting.attendance_sheet_name
                                              )
                                            }
                                            className="px-2 py-0.5 rounded bg-white border border-purple-200 text-[10px] font-bold text-purple-900 hover:bg-purple-100 cursor-pointer"
                                          >
                                            📥 Présence : {linkedMeeting.attendance_sheet_name}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>

                                {/* 2. Ajout direct de preuves / fichiers pour ce trimestre */}
                                <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-[11px] font-bold text-slate-800">
                                      2. Preuves &amp; Justificatifs déposés pour {qSub.quarter} ({qFiles.length})
                                    </span>
                                    {qFiles.length > 0 && (
                                      <span className="text-[10px] font-bold text-emerald-700">
                                        ✓ {qFiles.length} fichier{qFiles.length > 1 ? 's' : ''}
                                      </span>
                                    )}
                                  </div>

                                  {qFiles.length > 0 && (
                                    <div className="space-y-1">
                                      {qFiles.map((doc, fileIdx) => (
                                        <div
                                          key={doc.id || `${qSub.quarter}-f-${fileIdx}`}
                                          className="flex items-center justify-between gap-2 bg-slate-50 px-2 py-1 rounded border border-slate-200 text-[10.5px]"
                                        >
                                          <span
                                            className="font-semibold text-slate-800 truncate flex-1"
                                            title={doc.file_name}
                                          >
                                            {doc.file_name}{' '}
                                            <span className="text-[9.5px] text-slate-400 font-mono">
                                              ({formatFileSize(doc.file_size_kb)})
                                            </span>
                                          </span>
                                          <div className="flex items-center gap-2 shrink-0 text-[10px]">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                downloadStoredDescriptor(
                                                  b13DocToDescriptor(
                                                    doc,
                                                    doc.id || `${qSub.quarter}-f-${fileIdx}`
                                                  ),
                                                  doc.file_name
                                                )
                                              }
                                              className="font-bold text-teal-800 hover:underline cursor-pointer"
                                            >
                                              Télécharger
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleRemoveGttQuarterFile(qSub.quarter, fileIdx)
                                              }
                                              className="font-bold text-rose-600 hover:underline cursor-pointer"
                                            >
                                              Retirer
                                            </button>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  <label className="flex items-center justify-center gap-1.5 w-full px-2.5 py-1.5 rounded-lg border border-dashed border-purple-500 bg-purple-50/30 hover:bg-purple-50 text-purple-900 text-[11px] font-bold cursor-pointer transition">
                                    <span>
                                      {isUploadingThisQ
                                        ? 'Téléversement en cours...'
                                        : qFiles.length > 0
                                          ? `+ Ajouter plus de fichiers pour ${qSub.quarter}`
                                          : `+ Ajouter des preuves pour ${qSub.quarter} (CR, PV, liste de présence...)`}
                                    </span>
                                    <input
                                      type="file"
                                      multiple
                                      disabled={Boolean(gttUploadingQuarter)}
                                      className="hidden"
                                      accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.zip,.csv,.txt"
                                      onChange={(e) => handleGttQuarterFilesUpload(e, qSub.quarter)}
                                    />
                                  </label>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-sky-50/50 border border-sky-200 space-y-3">
                    <div>
                      <span className="text-xs font-black text-slate-900 block">
                        📎 Preuves de soumission &amp; Fichiers justificatifs ({formEvidenceFiles.length})
                      </span>
                      <span className="text-[10.5px] text-slate-600">
                        Ajoutez un ou plusieurs fichiers justificatifs : l&apos;avancement s&apos;actualise et chaque document migre vers Documentation &amp; GED.
                      </span>
                    </div>

                    {formEvidenceFiles.length > 0 && (
                      <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                        {formEvidenceFiles.map((doc, idx) => (
                          <div
                            key={doc.id || `fev-${idx}`}
                            className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px]"
                          >
                            <span className="font-semibold text-slate-800 truncate flex-1" title={doc.file_name}>
                              {doc.file_name}{' '}
                              <span className="text-[10px] text-slate-400 font-mono">
                                ({formatFileSize(doc.file_size_kb)})
                              </span>
                            </span>
                            <div className="flex items-center gap-2 shrink-0 text-[10px]">
                              <button
                                type="button"
                                onClick={() =>
                                  downloadStoredDescriptor(
                                    b13DocToDescriptor(doc, doc.id || `fev-${idx}`),
                                    doc.file_name
                                  )
                                }
                                className="font-bold text-teal-800 hover:underline cursor-pointer"
                              >
                                Télécharger
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveFormEvidenceFile(idx)}
                                className="font-bold text-rose-600 hover:underline cursor-pointer"
                              >
                                Retirer
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <label className="flex items-center justify-center gap-2 w-full px-3.5 py-2.5 rounded-lg border-2 border-dashed border-teal-500 bg-white hover:bg-teal-50 text-teal-900 text-xs font-bold cursor-pointer transition">
                      <span>
                        {formUploadingFiles
                          ? 'Téléversement en cours...'
                          : formEvidenceFiles.length > 0
                            ? '+ Ajouter plus de fichiers / preuves'
                            : '+ Ajouter un ou plusieurs fichiers de preuve'}
                      </span>
                      <input
                        type="file"
                        multiple
                        disabled={formUploadingFiles}
                        className="hidden"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.zip,.csv,.txt,.json,.xml"
                        onChange={handleFormEvidenceFilesUpload}
                      />
                    </label>
                  </div>
                )}

                {/* Preuve IOV (lien / référence texte complémentaire) */}
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    Lien de preuve / Référence complémentaire (Optionnel)
                  </label>
                  <input
                    type="text"
                    value={formEvidence}
                    onChange={(e) => setFormEvidence(e.target.value)}
                    placeholder="Ex : URL QAT, référence accusé de soumission..."
                    className="w-full border border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 font-mono text-[11px]"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => { setIsNewModalOpen(false); setEditModalItem(null); }}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 font-bold hover:bg-slate-100 transition cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={formUploadingFiles || Boolean(qatUploadingMonth) || Boolean(gttUploadingQuarter)}
                    className="px-5 py-2 bg-teal-800 hover:bg-teal-900 disabled:opacity-60 text-white rounded-lg font-bold shadow-xs transition cursor-pointer"
                  >
                    {formUploadingFiles || qatUploadingMonth || gttUploadingQuarter
                      ? 'Téléversement en cours...'
                      : isQatForm && qatModalStats
                        ? `Enregistrer (${qatModalStats.achievedCount}/12 mois validés — ${qatModalStats.pct}% annuel)`
                        : isGttForm && gttModalStats
                          ? `Enregistrer (${gttModalStats.validatedCount}/4 trimestres — ${gttModalStats.pct}% annuel)`
                          : editModalItem
                            ? `Enregistrer (${formProgress}%)`
                            : 'Créer l’activité'}
                  </button>
                </div>
              </form>
            </div>
          </div>
          );
        })()}

        {/* ============================================================== */}
        {/* MODALE 2B : CONSULTATION / TÉLÉCHARGEMENT DES PREUVES QAT      */}
        {/* ============================================================== */}
        {qatViewerItem && (() => {
          const viewerStats = computeQat12MonthsProgress(qatViewerItem.qat_monthly_submissions);
          return (
            <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4 backdrop-blur-2xs">
              <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-start border-b border-slate-200 pb-3 gap-3">
                  <div>
                    <span className="text-[10px] font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded uppercase font-mono">
                      QAT : {viewerStats.achievedDraftsCount}/12 drafts · {viewerStats.achievedQuartersCount}/4 finales ({viewerStats.pct}%)
                    </span>
                    <h3 className="text-sm sm:text-base font-black text-slate-900 mt-1">
                      {qatViewerItem.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQatViewerItem(null)}
                    className="text-slate-400 hover:text-slate-700 text-sm font-bold px-2 py-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <div className="space-y-3">
                  {QAT_QUARTERS_META.map((qMeta) => {
                    const qMonths = viewerStats.months.filter((m) => m.quarter === qMeta.key);
                    return (
                      <div key={qMeta.key} className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 border-b border-slate-100 pb-1.5">
                          {qMeta.label}
                        </h4>
                        <div className="space-y-2">
                          {qMonths.map((m) => {
                            const achieved = isQatMonthAchieved(m);
                            return (
                              <div
                                key={m.month_key}
                                className={`p-3 rounded-lg border text-xs space-y-2 ${
                                  achieved
                                    ? 'bg-emerald-50/50 border-emerald-200'
                                    : 'bg-slate-50 border-slate-200'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-slate-900">
                                    {m.month_label}
                                    {m.is_quarter_end ? ` (${m.quarter})` : ''}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      achieved
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-white text-slate-500 border border-slate-200'
                                    }`}
                                  >
                                    {achieved ? '✓ Objectif atteint' : 'En attente'}
                                  </span>
                                </div>
                                {((m.files && m.files.length > 0) ||
                                  (m.quarter_final_files && m.quarter_final_files.length > 0)) && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {(m.files || []).map((doc, idx) => (
                                      <button
                                        key={doc.id || `${m.month_key}-vd-${idx}`}
                                        type="button"
                                        onClick={() =>
                                          downloadStoredDescriptor(
                                            b13DocToDescriptor(doc, doc.id || `${m.month_key}-vd-${idx}`),
                                            doc.file_name
                                          )
                                        }
                                        className="px-2.5 py-1 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        📥 Draft : {doc.file_name}
                                      </button>
                                    ))}
                                    {(m.quarter_final_files || []).map((doc, idx) => (
                                      <button
                                        key={doc.id || `${m.month_key}-vf-${idx}`}
                                        type="button"
                                        onClick={() =>
                                          downloadStoredDescriptor(
                                            b13DocToDescriptor(doc, doc.id || `${m.month_key}-vf-${idx}`),
                                            doc.file_name
                                          )
                                        }
                                        className="px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        📥 Finale {m.quarter} : {doc.file_name}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                  {!isPartner && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = qatViewerItem;
                        setQatViewerItem(null);
                        handleOpenEdit(target);
                      }}
                      className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold cursor-pointer"
                    >
                      Ajouter / Modifier les preuves
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQatViewerItem(null)}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer"
                  >
                    Fermer
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ============================================================== */}
        {/* MODALE 2C : CONSULTATION / TÉLÉCHARGEMENT DES PREUVES GTT      */}
        {/* ============================================================== */}
        {gttViewerItem && (() => {
          const viewerStats = computeGtt4QuartersProgress(gttViewerItem.gtt_quarterly_submissions);
          return (
            <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4 backdrop-blur-2xs">
              <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-start border-b border-slate-200 pb-3 gap-3">
                  <div>
                    <span className="text-[10px] font-bold text-purple-800 bg-purple-50 px-2 py-0.5 rounded uppercase font-mono">
                      Réunions GTT : {viewerStats.validatedCount}/4 trimestres validés ({viewerStats.pct}%)
                    </span>
                    <h3 className="text-sm sm:text-base font-black text-slate-900 mt-1">
                      {gttViewerItem.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setGttViewerItem(null)}
                    className="text-slate-400 hover:text-slate-700 text-sm font-bold px-2 py-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <div className="space-y-2.5">
                  {viewerStats.quarters.map((q) => {
                    const validated = isGttQuarterValidated(q);
                    const linkedMeeting = q.linked_meeting_id
                      ? (meetings || []).find((m) => m && m.id === q.linked_meeting_id)
                      : undefined;
                    return (
                      <div
                        key={q.quarter}
                        className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                          validated
                            ? 'bg-emerald-50/50 border-emerald-200'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-slate-900">{q.label}</span>
                            {linkedMeeting && (
                              <span className="block text-[10.5px] text-purple-800 font-semibold mt-0.5">
                                🏛️ Séance liée : {linkedMeeting.title} ({linkedMeeting.session_date})
                              </span>
                            )}
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              validated
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-white text-slate-500 border border-slate-200'
                            }`}
                          >
                            {validated ? '✓ Validé — 100%' : 'En attente'}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {(q.files || []).map((doc, idx) => (
                            <button
                              key={doc.id || `${q.quarter}-vf-${idx}`}
                              type="button"
                              onClick={() =>
                                downloadStoredDescriptor(
                                  b13DocToDescriptor(doc, doc.id || `${q.quarter}-vf-${idx}`),
                                  doc.file_name
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-purple-800 hover:bg-purple-900 text-white text-[11px] font-bold cursor-pointer"
                            >
                              📥 {doc.file_name}
                            </button>
                          ))}
                          {linkedMeeting && getMeetingSlotDescriptor(linkedMeeting, 'report') && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadStoredDescriptor(
                                  getMeetingSlotDescriptor(linkedMeeting, 'report'),
                                  linkedMeeting.report_attachment_name
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-[11px] font-bold cursor-pointer"
                            >
                              📥 CR : {linkedMeeting.report_attachment_name}
                            </button>
                          )}
                          {linkedMeeting && getMeetingSlotDescriptor(linkedMeeting, 'pv') && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadStoredDescriptor(
                                  getMeetingSlotDescriptor(linkedMeeting, 'pv'),
                                  linkedMeeting.pv_attachment_name
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-[11px] font-bold cursor-pointer"
                            >
                              📥 PV : {linkedMeeting.pv_attachment_name}
                            </button>
                          )}
                          {linkedMeeting && getMeetingSlotDescriptor(linkedMeeting, 'attendance') && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadStoredDescriptor(
                                  getMeetingSlotDescriptor(linkedMeeting, 'attendance'),
                                  linkedMeeting.attendance_sheet_name
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-[11px] font-bold cursor-pointer"
                            >
                              📥 Présence : {linkedMeeting.attendance_sheet_name}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                  {!isPartner && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = gttViewerItem;
                        setGttViewerItem(null);
                        handleOpenEdit(target);
                      }}
                      className="px-4 py-2 bg-purple-800 hover:bg-purple-900 text-white rounded-lg text-xs font-bold cursor-pointer"
                    >
                      Valider / Modifier les trimestres
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setGttViewerItem(null)}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer"
                  >
                    Fermer
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ============================================================== */}
        {/* MODALE 3 : CONFIRMATION DE SUPPRESSION                         */}
        {/* ============================================================== */}
        {deleteConfirmItem && (
          <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4 backdrop-blur-2xs animate-fadeIn">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
              <div className="flex items-center gap-3 text-rose-600">
                <span className="text-3xl">️</span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Confirmer la suppression</h3>
                  <p className="text-xs text-slate-500">Cette action est irréversible.</p>
                </div>
              </div>

              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                <span className="font-bold text-slate-800 block">{deleteConfirmItem.title}</span>
                <span className="text-[11px] text-slate-500">Catégorie : {CATEGORY_META[deleteConfirmItem.category]?.label || deleteConfirmItem.category}</span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmItem(null)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 font-bold hover:bg-slate-100 transition text-xs"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold transition text-xs shadow-2xs"
                >
                  Supprimer définitivement
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ModuleGuard>
  );
}

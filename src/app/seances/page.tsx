'use client';

import React, { useState, useMemo } from 'react';
import { useApp } from '@/context/AppContext';
import { 
  MeetingSession, 
  MeetingType, 
  MeetingFormat, 
  MeetingStatus, 
  MeetingParticipant, 
  MeetingDecision, 
  MeetingPhoto,
  MeetingAttachment,
  MilestoneType,
  isReadOnlyRole,
  isOperationalStaff,
} from '@/types';
import {
  uploadOptimizedDocument,
  fetchDocumentBlob,
  deleteDocumentStorage,
  formatFileSize,
  detectDocumentFileType,
  StoredFileDescriptor,
} from '@/lib/document-storage';
import { exportToExcel, exportTableToPdf } from '@/lib/export-utils';
import ModuleGuard from '@/components/ModuleGuard';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

// Helper pour compresser les photos sur canvas avant conversion en Base64 (évite l'explosion du quota localStorage)
const compressImageFile = (file: File, maxWidth = 960, quality = 0.65): Promise<string> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve((e.target?.result as string) || '');
      img.src = (e.target?.result as string) || '';
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
};

type ClassicAttachmentSlot = 'agenda' | 'report' | 'pv' | 'attendance';

const hasAttachmentSource = (url?: string, chunkIds?: string[]) =>
  Boolean(url || (chunkIds && chunkIds.length > 0));

const buildClassicDescriptor = (
  m: Partial<MeetingSession>,
  slot: ClassicAttachmentSlot
): StoredFileDescriptor | null => {
  const baseId = m.id || 'draft-meeting';
  if (slot === 'agenda') {
    if (!m.agenda_attachment_name || !hasAttachmentSource(m.agenda_attachment_url, m.agenda_attachment_chunk_ids)) return null;
    return {
      id: `${baseId}-agenda-${m.agenda_attachment_chunk_ids?.[0] || m.agenda_attachment_name}`,
      file_name: m.agenda_attachment_name,
      file_type: detectDocumentFileType(m.agenda_attachment_name, m.agenda_attachment_mime),
      mime_type: m.agenda_attachment_mime,
      is_compressed: m.agenda_attachment_compressed,
      chunk_ids: m.agenda_attachment_chunk_ids,
      file_url: m.agenda_attachment_url,
    };
  }
  if (slot === 'report') {
    if (!m.report_attachment_name || !hasAttachmentSource(m.report_attachment_url, m.report_attachment_chunk_ids)) return null;
    return {
      id: `${baseId}-report-${m.report_attachment_chunk_ids?.[0] || m.report_attachment_name}`,
      file_name: m.report_attachment_name,
      file_type: detectDocumentFileType(m.report_attachment_name, m.report_attachment_mime),
      mime_type: m.report_attachment_mime,
      is_compressed: m.report_attachment_compressed,
      chunk_ids: m.report_attachment_chunk_ids,
      file_url: m.report_attachment_url,
    };
  }
  if (slot === 'pv') {
    if (!m.pv_attachment_name || !hasAttachmentSource(m.pv_attachment_url, m.pv_attachment_chunk_ids)) return null;
    return {
      id: `${baseId}-pv-${m.pv_attachment_chunk_ids?.[0] || m.pv_attachment_name}`,
      file_name: m.pv_attachment_name,
      file_type: detectDocumentFileType(m.pv_attachment_name, m.pv_attachment_mime),
      mime_type: m.pv_attachment_mime,
      is_compressed: m.pv_attachment_compressed,
      chunk_ids: m.pv_attachment_chunk_ids,
      file_url: m.pv_attachment_url,
    };
  }
  if (!m.attendance_sheet_name || !hasAttachmentSource(m.attendance_sheet_url, m.attendance_sheet_chunk_ids)) return null;
  return {
    id: `${baseId}-attendance-${m.attendance_sheet_chunk_ids?.[0] || m.attendance_sheet_name}`,
    file_name: m.attendance_sheet_name,
    file_type: detectDocumentFileType(m.attendance_sheet_name, m.attendance_sheet_mime),
    mime_type: m.attendance_sheet_mime,
    is_compressed: m.attendance_sheet_compressed,
    chunk_ids: m.attendance_sheet_chunk_ids,
    file_url: m.attendance_sheet_url,
  };
};

const getSavingsPct = (sizeKb?: number, originalSizeKb?: number): number | null => {
  if (!sizeKb || !originalSizeKb || originalSizeKb <= sizeKb) return null;
  const pct = Math.round(((originalSizeKb - sizeKb) / originalSizeKb) * 100);
  return pct >= 5 ? pct : null;
};

const collectAllMeetingChunkIds = (m?: Partial<MeetingSession> | null): string[] => {
  if (!m) return [];
  const all: string[] = [];
  if (m.agenda_attachment_chunk_ids?.length) all.push(...m.agenda_attachment_chunk_ids);
  if (m.report_attachment_chunk_ids?.length) all.push(...m.report_attachment_chunk_ids);
  if (m.pv_attachment_chunk_ids?.length) all.push(...m.pv_attachment_chunk_ids);
  if (m.attendance_sheet_chunk_ids?.length) all.push(...m.attendance_sheet_chunk_ids);
  for (const att of m.extra_attachments || []) {
    if (att?.chunk_ids?.length) all.push(...att.chunk_ids);
  }
  return all;
};

const MEETING_TYPE_LABELS: Record<MeetingType, { label: string; badge: string; icon: string }> = {
  GTT: { label: 'GTT — Groupe Technique', badge: 'bg-indigo-100 text-indigo-800 border-indigo-200', icon: '' },
  COORDINATION: { label: 'Réunion de Coordination', badge: 'bg-teal-100 text-teal-800 border-teal-200', icon: '' },
  COMITE_PILOTAGE: { label: 'Comité de Pilotage', badge: 'bg-purple-100 text-purple-800 border-purple-200', icon: '️' },
  INSTITUTIONNELLE: { label: 'Rencontre Institutionnelle', badge: 'bg-blue-100 text-blue-800 border-blue-200', icon: '' },
  ATELIER: { label: 'Atelier / Revue Technique', badge: 'bg-amber-100 text-amber-800 border-amber-200', icon: '' },
  AUTRE: { label: 'Autre Séance de Travail', badge: 'bg-slate-100 text-slate-700 border-slate-200', icon: '' },
};

const FORMAT_LABELS: Record<MeetingFormat, { label: string; badge: string; icon: string }> = {
  PRESENTIEL: { label: 'Présentiel', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: '' },
  EN_LIGNE: { label: 'En ligne (Visio)', badge: 'bg-sky-50 text-sky-800 border-sky-200', icon: '' },
  HYBRIDE: { label: 'Hybride (Mixte)', badge: 'bg-purple-50 text-purple-800 border-purple-200', icon: '' },
};

const STATUS_LABELS: Record<MeetingStatus, { label: string; badge: string }> = {
  PLANIFIEE: { label: 'Planifiée', badge: 'bg-blue-100 text-blue-800 border-blue-200' },
  EN_COURS: { label: 'En cours', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  TERMINEE: { label: 'Terminée (PV dispo)', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  REPORTEE: { label: 'Reportée', badge: 'bg-orange-100 text-orange-800 border-orange-200' },
  ANNULEE: { label: 'Annulée', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
};

const isMeetingPeriod = (m: { date_mode?: string; session_date?: string; end_date?: string }) =>
  Boolean(m.end_date && m.session_date && m.end_date !== m.session_date && m.date_mode !== 'SINGLE_DAY');

const formatMeetingDate = (m: { date_mode?: string; session_date?: string; end_date?: string }) => {
  if (isMeetingPeriod(m)) {
    return `Du ${m.session_date} au ${m.end_date}`;
  }
  return m.session_date || '';
};

const getMeetingDurationDays = (start?: string, end?: string): number | null => {
  if (!start || !end) return null;
  const d1 = new Date(`${start}T00:00:00`);
  const d2 = new Date(`${end}T00:00:00`);
  if (isNaN(d1.getTime()) || isNaN(d2.getTime()) || d2 < d1) return null;
  return Math.round((d2.getTime() - d1.getTime()) / 86400000) + 1;
};

export default function SeancesPage() {
  const {
    meetings,
    addMeeting,
    updateMeeting,
    deleteMeeting,
    activities,
    updateActivity,
    b13Items,
    updateB13Item,
    users,
    currentUser,
  } = useApp();
  const isPartner = isReadOnlyRole(currentUser);

  // Navigation tab (Default: 'LISTE' to display all meetings immediately)
  const [activeTab, setActiveTab] = useState<'LISTE' | 'PHOTOS'>('LISTE');

  // View mode switcher: Table / Cards
  const [viewMode, setViewMode] = useState<'TABLE' | 'CARDS'>('TABLE');

  // Filters
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [selectedOrgType, setSelectedOrgType] = useState<string>('ALL');
  const [selectedFormat, setSelectedFormat] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedMilestone, setSelectedMilestone] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modals state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState<MeetingSession | null>(null);
  const [viewModalMeeting, setViewModalMeeting] = useState<MeetingSession | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<MeetingPhoto | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);

  // Progression téléversement / téléchargement optimisé des pièces jointes (sans limite de taille)
  const [uploadProgress, setUploadProgress] = useState<{
    slot: ClassicAttachmentSlot | 'extra';
    percent: number;
    stage: string;
    fileName: string;
  } | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [newExtraLabel, setNewExtraLabel] = useState<string>('');

  // Synchronisation automatique de l'avancement vers le Work Plan et le Suivi B13
  const [autoSyncProgress, setAutoSyncProgress] = useState<boolean>(true);
  const [targetProgressPct, setTargetProgressPct] = useState<number>(50);

  // Form states
  const [formData, setFormData] = useState<Partial<MeetingSession>>({
    title: '',
    meeting_type: 'GTT',
    format: 'PRESENTIEL',
    location: '',
    online_link: '',
    session_date: '',
    start_time: '',
    end_time: '',
    milestone: 'B13',
    work_plan_code: '',
    organization_type: 'INTERNAL',
    organizing_structure: '',
    organizer_id: currentUser?.id || 'usr-dir',
    organizer_name: currentUser?.full_name || 'Direction SaniNova',
    objectives: '',
    agenda: '',
    agenda_mode: 'TEXT',
    agenda_attachment_name: '',
    agenda_attachment_url: '',
    agenda_attachment_size_kb: undefined,
    agenda_attachment_original_size_kb: undefined,
    agenda_attachment_chunk_ids: undefined,
    agenda_attachment_compressed: undefined,
    agenda_attachment_mime: undefined,
    report_attachment_name: '',
    report_attachment_url: '',
    report_attachment_size_kb: undefined,
    report_attachment_original_size_kb: undefined,
    report_attachment_chunk_ids: undefined,
    report_attachment_compressed: undefined,
    report_attachment_mime: undefined,
    attendance_sheet_name: '',
    attendance_sheet_url: '',
    attendance_sheet_size_kb: undefined,
    attendance_sheet_original_size_kb: undefined,
    attendance_sheet_chunk_ids: undefined,
    attendance_sheet_compressed: undefined,
    attendance_sheet_mime: undefined,
    attendance_sheet_uploaded_at: '',
    status: 'PLANIFIEE',
    internal_participants_ids: currentUser?.id ? [currentUser.id] : ['usr-dir'],
    external_participants: [],
    summary_report: '',
    decisions: [],
    pv_attachment_name: '',
    pv_attachment_url: '',
    pv_attachment_size_kb: undefined,
    pv_attachment_original_size_kb: undefined,
    pv_attachment_chunk_ids: undefined,
    pv_attachment_compressed: undefined,
    pv_attachment_mime: undefined,
    extra_attachments: [],
    photos: [],
  });

  // External participant sub-form inside modal
  const [newExtPart, setNewExtPart] = useState<Partial<MeetingParticipant>>({
    name: '',
    organization: '',
    role_title: '',
    email: '',
    phone: '',
    present: true,
  });

  // Decision sub-form inside modal
  const [newDecision, setNewDecision] = useState<Partial<MeetingDecision>>({
    description: '',
    responsible: '',
    deadline: '',
    status: 'A_FAIRE',
  });

  // Photo sub-form inside modal
  const [newPhotoUrl, setNewPhotoUrl] = useState('');
  const [newPhotoCaption, setNewPhotoCaption] = useState('');

  // Filtered Meetings
  const filteredMeetings = useMemo(() => {
    return (meetings || []).filter(m => {
      if (!m) return false;

      // Select filters
      if (selectedType !== 'ALL' && m.meeting_type !== selectedType) return false;
      if (selectedOrgType === 'INTERNAL' && m.organization_type === 'EXTERNAL') return false;
      if (selectedOrgType === 'EXTERNAL' && m.organization_type !== 'EXTERNAL' && !m.organizing_structure) return false;
      if (selectedFormat !== 'ALL' && m.format !== selectedFormat) return false;
      if (selectedStatus !== 'ALL' && m.status !== selectedStatus) return false;
      if (selectedMilestone !== 'ALL' && m.milestone !== selectedMilestone) return false;

      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesTitle = (m.title || '').toLowerCase().includes(query);
        const matchesLocation = (m.location || '').toLowerCase().includes(query);
        const matchesOrganizer = (m.organizer_name || '').toLowerCase().includes(query);
        const matchesOrgStructure = (m.organizing_structure || '').toLowerCase().includes(query);
        const matchesAgenda = (m.agenda || '').toLowerCase().includes(query);
        const matchesExt = (m.external_participants || []).some(p => 
          (p?.name || '').toLowerCase().includes(query) || (p?.organization || '').toLowerCase().includes(query)
        );
        if (!matchesTitle && !matchesLocation && !matchesOrganizer && !matchesOrgStructure && !matchesAgenda && !matchesExt) return false;
      }

      return true;
    });
  }, [meetings, selectedType, selectedOrgType, selectedFormat, selectedStatus, selectedMilestone, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const list = meetings || [];
    const total = list.length;
    const completedCount = list.filter(m => m && m.status === 'TERMINEE').length;
    const plannedCount = list.filter(m => m && m.status !== 'TERMINEE' && m.status !== 'ANNULEE').length;
    const gttCount = list.filter(m => m && m.meeting_type === 'GTT').length;
    const coordCount = list.filter(m => m && m.meeting_type === 'COORDINATION').length;
    const presentielCount = list.filter(m => m && m.format === 'PRESENTIEL').length;
    const enLigneCount = list.filter(m => m && m.format === 'EN_LIGNE').length;
    const totalPhotos = list.reduce((sum, m) => sum + (m && m.photos ? m.photos.length : 0), 0);

    return { total, completedCount, plannedCount, gttCount, coordCount, presentielCount, enLigneCount, totalPhotos };
  }, [meetings]);

  // Recherche exacte de l'activité Work Plan et des fiches Suivi B13 rattachées au code sélectionné
  const findLinkedTargets = (wpCode?: string) => {
    const cleanCode = (wpCode || '').trim();
    if (!cleanCode) {
      return { wpActivity: undefined, matchingB13: [] as typeof b13Items };
    }
    const wpActivity = (activities || []).find(a => a && a.code === cleanCode);
    const escaped = cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const codeRegex = new RegExp(`(^|[^A-Z0-9.])${escaped}(?![0-9.])`, 'i');
    const matchingB13 = (b13Items || []).filter(item => item && codeRegex.test(item.title || ''));
    return { wpActivity, matchingB13 };
  };

  const computeSuggestedProgress = (wpCode?: string, status?: MeetingStatus): number => {
    const { wpActivity, matchingB13 } = findLinkedTargets(wpCode);
    const currentMax = Math.max(
      wpActivity?.progress_pct || 0,
      ...matchingB13.map(i => i.progress_pct || 0)
    );
    if (status === 'EN_COURS') {
      return Math.min(100, Math.max(currentMax, currentMax === 0 ? 25 : currentMax + 15));
    }
    // Statut TERMINEE : détection intelligente des activités en 2 phases/ateliers (ex: B13.1 Sud & Nord)
    const isTwoPhase = matchingB13.some(i =>
      /2 ateliers|phase sud.*phase nord|phase nord.*phase sud|semestre/i.test(`${i.title} ${i.notes || ''}`)
    );
    if (isTwoPhase) {
      if (currentMax < 50) return 50;
      return 100;
    }
    if (currentMax === 0) return 50;
    return Math.min(100, Math.max(currentMax, currentMax + 25));
  };

  const linkedTargets = useMemo(
    () => findLinkedTargets(formData.work_plan_code),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [formData.work_plan_code, activities, b13Items]
  );

  // Open creation modal
  const handleOpenCreateModal = () => {
    const currentUserId = currentUser?.id || 'usr-dir';
    const currentUserName = currentUser?.full_name || 'Direction SaniNova';
    setEditingMeeting(null);
    setAutoSyncProgress(true);
    setTargetProgressPct(50);
    setUploadProgress(null);
    setNewExtraLabel('');
    setFormData({
      title: '',
      meeting_type: 'GTT',
      format: 'PRESENTIEL',
      location: '',
      online_link: '',
      session_date: '',
      date_mode: 'SINGLE_DAY',
      end_date: '',
      start_time: '',
      end_time: '',
      milestone: 'B13',
      work_plan_code: '',
      organization_type: 'INTERNAL',
      organizing_structure: '',
      organizer_id: currentUserId,
      organizer_name: currentUserName,
      objectives: '',
      agenda: '',
      agenda_mode: 'TEXT',
      agenda_attachment_name: '',
      agenda_attachment_url: '',
      agenda_attachment_size_kb: undefined,
      agenda_attachment_original_size_kb: undefined,
      agenda_attachment_chunk_ids: undefined,
      agenda_attachment_compressed: undefined,
      agenda_attachment_mime: undefined,
      report_attachment_name: '',
      report_attachment_url: '',
      report_attachment_size_kb: undefined,
      report_attachment_original_size_kb: undefined,
      report_attachment_chunk_ids: undefined,
      report_attachment_compressed: undefined,
      report_attachment_mime: undefined,
      attendance_sheet_name: '',
      attendance_sheet_url: '',
      attendance_sheet_size_kb: undefined,
      attendance_sheet_original_size_kb: undefined,
      attendance_sheet_chunk_ids: undefined,
      attendance_sheet_compressed: undefined,
      attendance_sheet_mime: undefined,
      attendance_sheet_uploaded_at: '',
      status: 'PLANIFIEE',
      internal_participants_ids: [currentUserId],
      external_participants: [],
      summary_report: '',
      decisions: [],
      pv_attachment_name: '',
      pv_attachment_url: '',
      pv_attachment_size_kb: undefined,
      pv_attachment_original_size_kb: undefined,
      pv_attachment_chunk_ids: undefined,
      pv_attachment_compressed: undefined,
      pv_attachment_mime: undefined,
      extra_attachments: [],
      photos: [],
    });
    setFormModalOpen(true);
  };

  // Open edit modal
  const handleOpenEditModal = (meet: MeetingSession) => {
    setEditingMeeting(meet);
    setAutoSyncProgress(true);
    setTargetProgressPct(computeSuggestedProgress(meet.work_plan_code, meet.status));
    setUploadProgress(null);
    setNewExtraLabel('');
    setFormData({
      ...meet,
      date_mode: meet.date_mode || (meet.end_date && meet.end_date !== meet.session_date ? 'PERIOD' : 'SINGLE_DAY'),
      end_date: meet.end_date || '',
      organization_type: meet.organization_type || (meet.organizing_structure ? 'EXTERNAL' : 'INTERNAL'),
      organizing_structure: meet.organizing_structure || '',
      agenda_mode: meet.agenda_mode || (meet.agenda_attachment_name ? 'ATTACHMENT' : 'TEXT'),
      internal_participants_ids: meet.internal_participants_ids || [],
      external_participants: meet.external_participants || [],
      attendance_sheet_name: meet.attendance_sheet_name || '',
      attendance_sheet_url: meet.attendance_sheet_url || '',
      attendance_sheet_size_kb: meet.attendance_sheet_size_kb,
      attendance_sheet_uploaded_at: meet.attendance_sheet_uploaded_at || '',
      extra_attachments: meet.extra_attachments || [],
      decisions: meet.decisions || [],
      photos: meet.photos || [],
    });
    setFormModalOpen(true);
  };

  // Save meeting (create or update)
  const handleSaveMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (uploadProgress) {
      alert('Un fichier est encore en cours de transfert. Veuillez patienter quelques secondes avant d’enregistrer.');
      return;
    }
    try {
      if (!formData.title?.trim()) {
        alert('Veuillez renseigner le titre / objet de la séance.');
        return;
      }

      const isExternal = formData.organization_type === 'EXTERNAL';
      const organizingStructure = isExternal ? (formData.organizing_structure || '').trim() : '';

      if (isExternal && !organizingStructure) {
        alert('Veuillez renseigner le nom de la structure organisatrice de la séance.');
        return;
      }

      const organizerObj = (users && users.find(u => u.id === formData.organizer_id)) || currentUser || { id: 'usr-dir', full_name: 'Direction SaniNova' };
      const safeInternalIds = formData.internal_participants_ids && formData.internal_participants_ids.length > 0
        ? formData.internal_participants_ids
        : (currentUser?.id ? [currentUser.id] : ['usr-dir']);

      // Si l'agenda a une pièce jointe mais pas de texte rédigé, mettre une note automatique
      let finalAgenda = (formData.agenda || '').trim();
      if (!finalAgenda && formData.agenda_attachment_name) {
        finalAgenda = `[Document d’agenda joint : ${formData.agenda_attachment_name}]`;
      }

      const isPeriodMode = formData.date_mode === 'PERIOD';
      const resolvedStartDate = formData.session_date || new Date().toISOString().substring(0, 10);
      const resolvedEndDate = isPeriodMode ? (formData.end_date || '').trim() : '';

      if (isPeriodMode && !resolvedEndDate) {
        alert('Veuillez renseigner la date de fin de la période.');
        return;
      }
      if (isPeriodMode && resolvedEndDate < resolvedStartDate) {
        alert('La date de fin doit être postérieure ou égale à la date de début.');
        return;
      }

      const payload: MeetingSession = {
        id: editingMeeting ? editingMeeting.id : `meet-${Date.now()}`,
        title: formData.title.trim(),
        meeting_type: formData.meeting_type || 'GTT',
        format: formData.format || 'PRESENTIEL',
        location: formData.format !== 'EN_LIGNE' ? (formData.location || '').trim() : '',
        online_link: formData.format !== 'PRESENTIEL' ? (formData.online_link || '').trim() : '',
        session_date: resolvedStartDate,
        date_mode: isPeriodMode ? 'PERIOD' : 'SINGLE_DAY',
        end_date: isPeriodMode ? resolvedEndDate : undefined,
        start_time: formData.start_time || '09:00',
        end_time: formData.end_time || '12:00',
        milestone: formData.milestone,
        work_plan_code: formData.work_plan_code,
        organization_type: isExternal ? 'EXTERNAL' : 'INTERNAL',
        organizing_structure: organizingStructure,
        organizer_id: organizerObj.id,
        organizer_name: organizerObj.full_name,
        objectives: (formData.objectives || '').trim(),
        agenda: finalAgenda,
        agenda_mode: formData.agenda_mode || 'TEXT',
        agenda_attachment_name: formData.agenda_attachment_name,
        agenda_attachment_url: formData.agenda_attachment_url,
        agenda_attachment_size_kb: formData.agenda_attachment_size_kb,
        agenda_attachment_original_size_kb: formData.agenda_attachment_original_size_kb,
        agenda_attachment_chunk_ids: formData.agenda_attachment_chunk_ids,
        agenda_attachment_compressed: formData.agenda_attachment_compressed,
        agenda_attachment_mime: formData.agenda_attachment_mime,
        status: formData.status || 'PLANIFIEE',
        internal_participants_ids: safeInternalIds,
        external_participants: formData.external_participants || [],
        summary_report: (formData.summary_report || '').trim(),
        report_attachment_name: formData.report_attachment_name,
        report_attachment_url: formData.report_attachment_url,
        report_attachment_size_kb: formData.report_attachment_size_kb,
        report_attachment_original_size_kb: formData.report_attachment_original_size_kb,
        report_attachment_chunk_ids: formData.report_attachment_chunk_ids,
        report_attachment_compressed: formData.report_attachment_compressed,
        report_attachment_mime: formData.report_attachment_mime,
        // Feuille d'émargement / liste de présence
        attendance_sheet_name: (formData.attendance_sheet_name || '').trim(),
        attendance_sheet_url: formData.attendance_sheet_url,
        attendance_sheet_size_kb: formData.attendance_sheet_size_kb,
        attendance_sheet_original_size_kb: formData.attendance_sheet_original_size_kb,
        attendance_sheet_chunk_ids: formData.attendance_sheet_chunk_ids,
        attendance_sheet_compressed: formData.attendance_sheet_compressed,
        attendance_sheet_mime: formData.attendance_sheet_mime,
        attendance_sheet_uploaded_at: formData.attendance_sheet_uploaded_at || (formData.attendance_sheet_name ? new Date().toISOString().substring(0, 10) : ''),
        decisions: formData.decisions || [],
        pv_attachment_name: (formData.pv_attachment_name || '').trim(),
        pv_attachment_url: formData.pv_attachment_url,
        pv_attachment_size_kb: formData.pv_attachment_size_kb,
        pv_attachment_original_size_kb: formData.pv_attachment_original_size_kb,
        pv_attachment_chunk_ids: formData.pv_attachment_chunk_ids,
        pv_attachment_compressed: formData.pv_attachment_compressed,
        pv_attachment_mime: formData.pv_attachment_mime,
        extra_attachments: formData.extra_attachments || [],
        photos: formData.photos || [],
        created_at: editingMeeting ? editingMeeting.created_at : new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const serializedSize = JSON.stringify(payload).length;
      if (serializedSize > 12 * 1024 * 1024) {
        alert('Les photos intégrées directement dépassent 12 Mo. Utilisez plutôt la section « + Ajouter des pièces » pour joindre des photos HD ou gros fichiers sans limite de taille.');
        return;
      }

      setIsSaving(true);
      const ok = editingMeeting ? await updateMeeting(payload) : await addMeeting(payload);

      // Si modification : supprimer les blocs serveur des anciennes pièces retirées ou remplacées
      if (editingMeeting) {
        const nextChunkSet = new Set(collectAllMeetingChunkIds(payload));
        const removedChunks = collectAllMeetingChunkIds(editingMeeting).filter(cid => !nextChunkSet.has(cid));
        if (removedChunks.length > 0) {
          deleteDocumentStorage({ id: `cleanup-${editingMeeting.id}`, chunk_ids: removedChunks }).catch(() => {});
        }
      }

      // Synchronisation automatique de l'avancement vers le Work Plan et le Suivi B13
      const syncedModules: string[] = [];
      const shouldSyncProgress =
        autoSyncProgress &&
        Boolean(payload.work_plan_code) &&
        (payload.status === 'TERMINEE' || payload.status === 'EN_COURS');

      if (shouldSyncProgress) {
        const clampedPct = Math.max(0, Math.min(100, Math.round(targetProgressPct)));
        const { wpActivity, matchingB13 } = findLinkedTargets(payload.work_plan_code);
        const proofRef =
          payload.report_attachment_name ||
          payload.pv_attachment_name ||
          payload.attendance_sheet_name ||
          payload.extra_attachments?.[0]?.file_name ||
          `Séance : ${payload.title} (${formatMeetingDate(payload)})`;
        const stamp = `${new Date().toLocaleDateString('fr-FR')} par ${currentUser?.full_name || 'Équipe SaniNova'}`;

        if (wpActivity) {
          const nextWpStatus =
            clampedPct >= 100
              ? 'TERMINEE'
              : clampedPct > 0
              ? 'EN_COURS'
              : wpActivity.status;
          updateActivity({
            ...wpActivity,
            progress_pct: clampedPct,
            status: nextWpStatus,
          });
          syncedModules.push(`Work Plan [${wpActivity.code}]`);
        }

        if (matchingB13.length > 0) {
          matchingB13.forEach((b13Item) => {
            const nextB13Status =
              b13Item.status === 'VALIDE'
                ? 'VALIDE'
                : clampedPct >= 100
                ? 'TRANSMIS'
                : clampedPct > 0
                ? 'EN_COURS'
                : b13Item.status;
            const sessionNote = `[${formatMeetingDate(payload)}] ${payload.title}`;
            const existingNotes = (b13Item.notes || '').trim();
            const mergedNotes = existingNotes.includes(payload.title)
              ? existingNotes
              : existingNotes
              ? `${existingNotes}\n• ${sessionNote}`
              : sessionNote;

            updateB13Item({
              ...b13Item,
              progress_pct: clampedPct,
              status: nextB13Status,
              verification_evidence_url: proofRef || b13Item.verification_evidence_url,
              notes: mergedNotes,
              last_updated_at: stamp,
              last_updated_by: currentUser?.full_name || 'Équipe SaniNova',
            });
          });
          syncedModules.push('Suivi B13');
        }
      }

      // S'assurer que l'utilisateur voit immédiatement la séance enregistrée
      if (activeTab === 'PHOTOS') {
        setActiveTab('LISTE');
      }

      setFormModalOpen(false);
      if (ok) {
        const progressSuffix =
          syncedModules.length > 0
            ? ` Avancement mis à jour automatiquement à ${Math.max(0, Math.min(100, Math.round(targetProgressPct)))}% (${syncedModules.join(' & ')}).`
            : '';
        setSyncFeedback({
          type: 'success',
          text: `Séance enregistrée et synchronisée en temps réel pour tous les utilisateurs.${progressSuffix}`,
        });
        setTimeout(() => {
          setSyncFeedback(prev => (prev?.type === 'success' ? null : prev));
        }, 6000);
      } else {
        setSyncFeedback({
          type: 'warning',
          text: 'Enregistré sur ce poste, mais la synchronisation serveur a échoué (réseau). Nouvelle tentative automatique en cours.',
        });
      }
    } catch (err: any) {
      console.error('Erreur enregistrement séance:', err);
      alert('Une erreur est survenue lors de l’enregistrement de la séance : ' + (err?.message || err));
    } finally {
      setIsSaving(false);
    }
  };

  // Add external participant
  const handleAddExternalParticipant = () => {
    if (!newExtPart.name?.trim()) return;
    const trimmedName = newExtPart.name.trim();
    const trimmedOrg = (newExtPart.organization || 'Partenaire').trim();
    const exists = (formData.external_participants || []).some(
      p => p.name.trim().toLowerCase() === trimmedName.toLowerCase() &&
           (p.organization || '').trim().toLowerCase() === trimmedOrg.toLowerCase()
    );
    if (exists) {
      alert('Ce participant externe est déjà ajouté à la liste.');
      return;
    }

    const p: MeetingParticipant = {
      id: `ext-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: trimmedName,
      organization: trimmedOrg,
      role_title: (newExtPart.role_title || '').trim(),
      email: (newExtPart.email || '').trim(),
      phone: (newExtPart.phone || '').trim(),
      is_internal: false,
      present: newExtPart.present !== undefined ? newExtPart.present : true,
    };

    setFormData(prev => ({
      ...prev,
      external_participants: [...(prev.external_participants || []), p],
    }));

    setNewExtPart({ name: '', organization: '', role_title: '', email: '', phone: '', present: true });
  };

  // Remove external participant
  const handleRemoveExternalParticipant = (id: string) => {
    setFormData(prev => ({
      ...prev,
      external_participants: (prev.external_participants || []).filter(p => p.id !== id),
    }));
  };

  // Add decision
  const handleAddDecision = () => {
    if (!newDecision.description?.trim()) return;
    const trimmedDesc = newDecision.description.trim();
    const exists = (formData.decisions || []).some(
      d => d.description.trim().toLowerCase() === trimmedDesc.toLowerCase()
    );
    if (exists) {
      alert('Cette décision / action figure déjà dans la liste.');
      return;
    }

    const d: MeetingDecision = {
      id: `dec-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      description: trimmedDesc,
      responsible: (newDecision.responsible || 'Non assigné').trim(),
      deadline: newDecision.deadline || '',
      status: newDecision.status || 'A_FAIRE',
    };

    setFormData(prev => ({
      ...prev,
      decisions: [...(prev.decisions || []), d],
    }));

    setNewDecision({ description: '', responsible: '', deadline: '', status: 'A_FAIRE' });
  };

  // Remove decision
  const handleRemoveDecision = (id: string) => {
    setFormData(prev => ({
      ...prev,
      decisions: (prev.decisions || []).filter(d => d.id !== id),
    }));
  };

  // Add photo
  const handleAddPhoto = () => {
    if (!newPhotoUrl.trim()) return;
    const trimmedUrl = newPhotoUrl.trim();
    const exists = (formData.photos || []).some(p => p.url.trim().toLowerCase() === trimmedUrl.toLowerCase());
    if (exists) {
      alert('Cette photo est déjà ajoutée à la séance.');
      return;
    }

    const photo: MeetingPhoto = {
      id: `pho-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      url: trimmedUrl,
      caption: (newPhotoCaption || 'Photo de la séance').trim(),
      taken_at: formData.session_date || new Date().toISOString().substring(0, 10),
    };

    setFormData(prev => ({
      ...prev,
      photos: [...(prev.photos || []), photo],
    }));

    setNewPhotoUrl('');
    setNewPhotoCaption('');
  };

  // Remove photo
  const handleRemovePhoto = (id: string) => {
    setFormData(prev => ({
      ...prev,
      photos: (prev.photos || []).filter(p => p.id !== id),
    }));
  };

  // Handle file input for local photo loading with compression (Base64)
  const handlePhotoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const compressedDataUrl = await compressImageFile(file);
      if (compressedDataUrl) {
        const exists = (formData.photos || []).some(p => p.url === compressedDataUrl);
        if (exists) {
          alert('Cette image est déjà ajoutée à la séance.');
          return;
        }
        const photo: MeetingPhoto = {
          id: `pho-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          url: compressedDataUrl,
          caption: newPhotoCaption.trim() || file.name,
          taken_at: formData.session_date || new Date().toISOString().substring(0, 10),
        };
        setFormData(prev => ({
          ...prev,
          photos: [...(prev.photos || []), photo],
        }));
        setNewPhotoCaption('');
      }
    } catch (err) {
      console.error('Erreur compression photo:', err);
    }
  };

  // Ouverture (Visualiser) ou Téléchargement d'une pièce jointe (blocs optimisés ou ancien DataURL)
  const handleOpenStoredAttachment = async (
    descriptor: StoredFileDescriptor | null,
    mode: 'view' | 'download' = 'download'
  ) => {
    if (!descriptor) {
      alert('Fichier non disponible.');
      return;
    }
    const key = `${mode}:${descriptor.id}`;
    setDownloadingKey(key);
    try {
      const blob = await fetchDocumentBlob(descriptor);
      if (!blob) {
        alert('Impossible de récupérer ce fichier.');
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      const canPreviewInBrowser =
        mode === 'view' &&
        (descriptor.file_type === 'PDF' ||
          descriptor.file_type === 'IMAGE' ||
          descriptor.file_type === 'TEXT' ||
          descriptor.file_type === 'VIDEO' ||
          descriptor.file_type === 'AUDIO');

      if (canPreviewInBrowser) {
        const win = window.open(objectUrl, '_blank', 'noopener,noreferrer');
        if (!win) {
          const link = document.createElement('a');
          link.href = objectUrl;
          link.download = descriptor.file_name;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        }
        setTimeout(() => URL.revokeObjectURL(objectUrl), 120_000);
      } else {
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = descriptor.file_name;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      }
    } catch (err: any) {
      console.error('Erreur ouverture pièce jointe:', err);
      alert('Erreur lors de la récupération du fichier : ' + (err?.message || err));
    } finally {
      setDownloadingKey(null);
    }
  };

  // Nettoie immédiatement les blocs nouvellement téléversés s'ils n'appartenaient pas à la séance d'origine
  const cleanupDraftChunksIfUncommitted = (chunkIds?: string[], key = 'draft') => {
    if (!chunkIds || chunkIds.length === 0) return;
    const originalSet = new Set(collectAllMeetingChunkIds(editingMeeting));
    const draftOnly = chunkIds.filter(cid => !originalSet.has(cid));
    if (draftOnly.length > 0) {
      deleteDocumentStorage({ id: key, chunk_ids: draftOnly }).catch(() => {});
    }
  };

  // Retirer une pièce jointe classique (agenda / rapport / pv / émargement)
  const handleRemoveClassicSlot = (slot: ClassicAttachmentSlot) => {
    if (slot === 'agenda') {
      cleanupDraftChunksIfUncommitted(formData.agenda_attachment_chunk_ids, 'agenda');
      setFormData(prev => ({
        ...prev,
        agenda_attachment_name: '',
        agenda_attachment_url: '',
        agenda_attachment_size_kb: undefined,
        agenda_attachment_original_size_kb: undefined,
        agenda_attachment_chunk_ids: undefined,
        agenda_attachment_compressed: undefined,
        agenda_attachment_mime: undefined,
      }));
    } else if (slot === 'report') {
      cleanupDraftChunksIfUncommitted(formData.report_attachment_chunk_ids, 'report');
      setFormData(prev => ({
        ...prev,
        report_attachment_name: '',
        report_attachment_url: '',
        report_attachment_size_kb: undefined,
        report_attachment_original_size_kb: undefined,
        report_attachment_chunk_ids: undefined,
        report_attachment_compressed: undefined,
        report_attachment_mime: undefined,
      }));
    } else if (slot === 'pv') {
      cleanupDraftChunksIfUncommitted(formData.pv_attachment_chunk_ids, 'pv');
      setFormData(prev => ({
        ...prev,
        pv_attachment_name: '',
        pv_attachment_url: '',
        pv_attachment_size_kb: undefined,
        pv_attachment_original_size_kb: undefined,
        pv_attachment_chunk_ids: undefined,
        pv_attachment_compressed: undefined,
        pv_attachment_mime: undefined,
      }));
    } else {
      cleanupDraftChunksIfUncommitted(formData.attendance_sheet_chunk_ids, 'attendance');
      setFormData(prev => ({
        ...prev,
        attendance_sheet_name: '',
        attendance_sheet_url: '',
        attendance_sheet_size_kb: undefined,
        attendance_sheet_original_size_kb: undefined,
        attendance_sheet_chunk_ids: undefined,
        attendance_sheet_compressed: undefined,
        attendance_sheet_mime: undefined,
        attendance_sheet_uploaded_at: '',
      }));
    }
  };

  // Handle file input for Agenda attachment (optimisé, tous formats, sans limite de taille)
  const handleAgendaFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      cleanupDraftChunksIfUncommitted(formData.agenda_attachment_chunk_ids, 'agenda-replace');
      const uploaded = await uploadOptimizedDocument(file, (percent, stage) => {
        setUploadProgress({ slot: 'agenda', percent, stage, fileName: file.name });
      });
      setFormData(prev => ({
        ...prev,
        agenda_attachment_name: uploaded.file_name,
        agenda_attachment_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
        agenda_attachment_size_kb: uploaded.file_size_kb,
        agenda_attachment_original_size_kb: uploaded.original_size_kb,
        agenda_attachment_chunk_ids: uploaded.chunk_ids,
        agenda_attachment_compressed: uploaded.is_compressed,
        agenda_attachment_mime: uploaded.mime_type,
        agenda: prev.agenda?.trim() ? prev.agenda : `[Agenda joint : ${uploaded.file_name}]`,
      }));
    } catch (err: any) {
      console.error('Erreur chargement fichier agenda:', err);
      alert('Impossible de téléverser ce fichier : ' + (err?.message || err));
    } finally {
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  // Handle file input for Meeting Report attachment (optimisé, tous formats, sans limite de taille)
  const handleReportFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      cleanupDraftChunksIfUncommitted(formData.report_attachment_chunk_ids, 'report-replace');
      const uploaded = await uploadOptimizedDocument(file, (percent, stage) => {
        setUploadProgress({ slot: 'report', percent, stage, fileName: file.name });
      });
      setFormData(prev => ({
        ...prev,
        report_attachment_name: uploaded.file_name,
        report_attachment_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
        report_attachment_size_kb: uploaded.file_size_kb,
        report_attachment_original_size_kb: uploaded.original_size_kb,
        report_attachment_chunk_ids: uploaded.chunk_ids,
        report_attachment_compressed: uploaded.is_compressed,
        report_attachment_mime: uploaded.mime_type,
      }));
    } catch (err: any) {
      console.error('Erreur chargement rapport de séance:', err);
      alert('Impossible de téléverser ce fichier : ' + (err?.message || err));
    } finally {
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  // Handle file input for Official PV attachment (optimisé, tous formats, sans limite de taille)
  const handlePvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      cleanupDraftChunksIfUncommitted(formData.pv_attachment_chunk_ids, 'pv-replace');
      const uploaded = await uploadOptimizedDocument(file, (percent, stage) => {
        setUploadProgress({ slot: 'pv', percent, stage, fileName: file.name });
      });
      setFormData(prev => ({
        ...prev,
        pv_attachment_name: uploaded.file_name,
        pv_attachment_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
        pv_attachment_size_kb: uploaded.file_size_kb,
        pv_attachment_original_size_kb: uploaded.original_size_kb,
        pv_attachment_chunk_ids: uploaded.chunk_ids,
        pv_attachment_compressed: uploaded.is_compressed,
        pv_attachment_mime: uploaded.mime_type,
      }));
    } catch (err: any) {
      console.error('Erreur chargement PV:', err);
      alert('Impossible de téléverser ce fichier : ' + (err?.message || err));
    } finally {
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  // Handle file input for Attendance Sheet (optimisé, tous formats, sans limite de taille)
  const handleAttendanceFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      cleanupDraftChunksIfUncommitted(formData.attendance_sheet_chunk_ids, 'attendance-replace');
      const uploaded = await uploadOptimizedDocument(file, (percent, stage) => {
        setUploadProgress({ slot: 'attendance', percent, stage, fileName: file.name });
      });
      setFormData(prev => ({
        ...prev,
        attendance_sheet_name: uploaded.file_name,
        attendance_sheet_url: uploaded.storage_mode === 'chunks' ? '' : (uploaded.file_url || ''),
        attendance_sheet_size_kb: uploaded.file_size_kb,
        attendance_sheet_original_size_kb: uploaded.original_size_kb,
        attendance_sheet_chunk_ids: uploaded.chunk_ids,
        attendance_sheet_compressed: uploaded.is_compressed,
        attendance_sheet_mime: uploaded.mime_type,
        attendance_sheet_uploaded_at: new Date().toISOString().substring(0, 10),
      }));
    } catch (err: any) {
      console.error('Erreur chargement liste de présence:', err);
      alert('Impossible de téléverser ce fichier : ' + (err?.message || err));
    } finally {
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  // Ajout illimité de pièces jointes complémentaires (+ Ajouter des pièces)
  const handleExtraFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const customLabel = newExtraLabel.trim();
    const added: MeetingAttachment[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const prefix = files.length > 1 ? `[${i + 1}/${files.length}] ` : '';
        const uploaded = await uploadOptimizedDocument(file, (percent, stage) => {
          setUploadProgress({
            slot: 'extra',
            percent,
            stage: `${prefix}${stage}`,
            fileName: file.name,
          });
        });
        added.push({
          id: `att-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 6)}`,
          label: files.length === 1 && customLabel ? customLabel : undefined,
          file_name: uploaded.file_name,
          file_type: uploaded.file_type,
          mime_type: uploaded.mime_type,
          file_size_kb: uploaded.file_size_kb,
          original_size_kb: uploaded.original_size_kb,
          is_compressed: uploaded.is_compressed,
          storage_mode: uploaded.storage_mode,
          chunk_ids: uploaded.chunk_ids,
          file_url: uploaded.storage_mode === 'chunks' ? undefined : uploaded.file_url,
          uploaded_at: new Date().toISOString().substring(0, 10),
        });
      }

      if (added.length > 0) {
        setFormData(prev => ({
          ...prev,
          extra_attachments: [...(prev.extra_attachments || []), ...added],
        }));
        setNewExtraLabel('');
      }
    } catch (err: any) {
      console.error('Erreur ajout pièces complémentaires:', err);
      alert('Erreur lors du téléversement d’une pièce jointe : ' + (err?.message || err));
      if (added.length > 0) {
        setFormData(prev => ({
          ...prev,
          extra_attachments: [...(prev.extra_attachments || []), ...added],
        }));
      }
    } finally {
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  const handleRemoveExtraAttachment = (att: MeetingAttachment) => {
    cleanupDraftChunksIfUncommitted(att.chunk_ids, att.id);
    setFormData(prev => ({
      ...prev,
      extra_attachments: (prev.extra_attachments || []).filter(item => item.id !== att.id),
    }));
  };

  // Export meetings table to Excel
  const handleExportExcel = () => {
    const data = filteredMeetings.map(m => ({
      'Type de séance': MEETING_TYPE_LABELS[m.meeting_type]?.label || m.meeting_type,
      'Objet / Titre': m.title,
      Format: FORMAT_LABELS[m.format]?.label || m.format,
      Lieu: m.location || m.online_link || 'Non précisé',
      Date: formatMeetingDate(m),
      Horaires: `${m.start_time} - ${m.end_time}`,
      Jalon: m.milestone || 'N/A',
      'Activité Work Plan': m.work_plan_code || 'N/A',
      'Initiative / Organisation': m.organization_type === 'EXTERNAL' || m.organizing_structure ? 'Organisée par autre structure' : 'Organisée par SaniNova',
      'Structure Organisatrice': m.organizing_structure || 'SaniNova',
      'Modérateur / Point focal': m.organizer_name,
      'Participants Internes': (m.internal_participants_ids || []).map(id => users.find(u => u.id === id)?.full_name).filter(Boolean).join(', '),
      'Participants Externes': (m.external_participants || []).map(p => `${p.name} (${p.organization})`).join(', '),
      Statut: STATUS_LABELS[m.status]?.label || m.status,
      'Décisions / Actions': (m.decisions || []).map(d => `${d.description} [Resp: ${d.responsible}]`).join(' | '),
    }));

    exportToExcel(data, `SANINOVA_Registre_Seances_Reunions_${new Date().toISOString().substring(0, 10)}`);
  };

  // Export meeting summary to PDF
  const handleExportPdfList = () => {
    const headers = ['Type', 'Objet / Titre de la séance', 'Format', 'Lieu / Lien', 'Date & Heure', 'Organisateur', 'Statut'];
    const rows = filteredMeetings.map(m => [
      MEETING_TYPE_LABELS[m.meeting_type]?.label || m.meeting_type,
      m.title.length > 40 ? m.title.substring(0, 40) + '...' : m.title,
      FORMAT_LABELS[m.format]?.label || m.format,
      m.format === 'EN_LIGNE' ? 'Visio en ligne' : (m.location ? m.location.substring(0, 25) : '-'),
      `${formatMeetingDate(m)} (${m.start_time})`,
      m.organizer_name,
      STATUS_LABELS[m.status]?.label || m.status,
    ]);

    exportTableToPdf(
      'Registre Officiel des Séances & Réunions Techniques (GTT, Coordination, Partenaires)',
      headers,
      rows,
      `SANINOVA_Seances_Reunions_${new Date().toISOString().substring(0, 10)}`,
      `Total : ${filteredMeetings.length} séance(s) répertoriée(s) — Projet AFGHS PSI Bénin`
    );
  };

  // Export Single Meeting PV as official PDF document
  const handleExportSingleMeetingPdf = (m: MeetingSession) => {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    // En-tête officiel
    doc.setFillColor(15, 118, 110); // Teal 700
    doc.rect(0, 0, 210, 24, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text('SANINOVA PROJECT HUB — PROJET AFGHS-PSI BÉNIN', 14, 10);

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text('PROCÈS-VERBAL OFFICIEL & COMPTE-RENDU DE SÉANCE TECHNIQUE', 14, 17);

    // Titre de la séance
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text(m.title, 14, 34);

    // Cartouche d'informations
    autoTable(doc, {
      startY: 40,
      theme: 'grid',
      head: [['Paramètre', 'Détails de la séance']],
      body: [
        ['Type de séance', MEETING_TYPE_LABELS[m.meeting_type]?.label || m.meeting_type],
        ['Format & Modalité', `${FORMAT_LABELS[m.format]?.label || m.format} — ${m.format === 'EN_LIGNE' ? (m.online_link || 'Lien visio') : (m.location || 'Sur site')}`],
        ['Date & Horaires', `${formatMeetingDate(m)} de ${m.start_time} à ${m.end_time}`],
        ['Jalon & Activité Work Plan', `${m.milestone || 'N/A'} — ${m.work_plan_code || 'Activité transversale'}`],
        [
          'Initiateur & Modérateur',
          m.organization_type === 'EXTERNAL' || m.organizing_structure
            ? `Organisée par : ${m.organizing_structure || 'Structure externe'} (Point focal SaniNova : ${m.organizer_name})`
            : `Organisée par : SaniNova (Modérateur : ${m.organizer_name})`
        ],
        ['Statut officiel', STATUS_LABELS[m.status]?.label || m.status],
      ],
      headStyles: { fillColor: [15, 118, 110], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      columnStyles: { 0: { cellWidth: 50, fontStyle: 'bold' } },
    });

    let currentY = (doc as any).lastAutoTable.finalY + 8;

    // Ordre du jour
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 118, 110);
    doc.text('1. ORDRE DU JOUR & OBJECTIFS', 14, currentY);
    currentY += 5;

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const splitAgenda = doc.splitTextToSize(m.agenda || 'Aucun ordre du jour renseigné.', 180);
    doc.text(splitAgenda, 14, currentY);
    currentY += splitAgenda.length * 4.5 + 6;

    // Compte-rendu
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 118, 110);
    doc.text('2. COMPTE-RENDU DES DÉBATS & SYNTHÈSE', 14, currentY);
    currentY += 5;

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const splitSummary = doc.splitTextToSize(m.summary_report || 'Synthèse des travaux en cours de finalisation.', 180);
    doc.text(splitSummary, 14, currentY);
    currentY += splitSummary.length * 4.5 + 6;

    // Décisions & Recommandations
    if (m.decisions && m.decisions.length > 0) {
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 118, 110);
      doc.text('3. DÉCISIONS, RECOMMANDATIONS & PLAN D’ACTION', 14, currentY);
      currentY += 3;

      const decRows = m.decisions.map((d, i) => [
        `${i + 1}`,
        d.description,
        d.responsible,
        d.deadline || 'Immédiat',
        d.status === 'FAIT' ? 'Réalisé' : (d.status === 'EN_COURS' ? 'En cours' : 'À faire')
      ]);

      autoTable(doc, {
        startY: currentY,
        head: [['#', 'Action / Décision retenue', 'Responsable', 'Échéance', 'Statut']],
        body: decRows,
        theme: 'striped',
        headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
        styles: { fontSize: 8, cellPadding: 2 },
        columnStyles: { 0: { cellWidth: 8 }, 2: { cellWidth: 35 }, 3: { cellWidth: 25 }, 4: { cellWidth: 22 } },
      });

      currentY = (doc as any).lastAutoTable.finalY + 8;
    }

    // Participants (Émargement)
    const internalNames = (m.internal_participants_ids || [])
      .map(id => users.find(u => u.id === id)?.full_name)
      .filter((name): name is string => Boolean(name));
    const externalList = (m.external_participants || []).map(p => `${p.name} (${p.organization}${p.role_title ? ' - ' + p.role_title : ''})`);

    const participantsRows: string[][] = [
      ...internalNames.map(name => ['Équipe SaniNova', name, 'Présent(e)']),
      ...externalList.map(name => ['Partenaire Extérieur', name, 'Présent(e)']),
    ];

    if (currentY > 230) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 118, 110);
    doc.text('4. LISTE D’ÉMARGEMENT DES PARTICIPANTS', 14, currentY);
    currentY += 3;

    autoTable(doc, {
      startY: currentY,
      head: [['Catégorie', 'Nom & Titre / Institution', 'Émargement']],
      body: participantsRows.length > 0 ? participantsRows : [['-', 'Aucun participant enregistré', '-']],
      theme: 'grid',
      headStyles: { fillColor: [15, 118, 110], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2 },
    });

    // Signature footer
    const finalY = (doc as any).lastAutoTable.finalY + 12;
    if (finalY < 265) {
      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(30, 41, 59);
      doc.text('Le Modérateur / Organisateur de séance :', 14, finalY);
      doc.text('La Direction du Projet SaniNova :', 130, finalY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(m.organizer_name, 14, finalY + 6);
      doc.text('Dr Hope AKOHOUVI AMOU', 130, finalY + 6);
    }

    doc.save(`PV_Seance_${m.id}_${m.session_date}.pdf`);
  };

  return (
    <ModuleGuard moduleId="seances">
      <div className="space-y-6 font-sans">
        
        {/* EN-TÊTE PRINCIPAL */}
        <div className="bg-gradient-to-r from-teal-900 via-teal-800 to-slate-900 rounded-2xl p-6 text-white shadow-md">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center space-x-2">
                <span className="bg-teal-500/30 text-teal-200 border border-teal-400/30 text-xs px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wide">
                  Gouvernance & Coordination
                </span>
                <span className="bg-white/10 text-white/90 text-xs px-2.5 py-0.5 rounded-full font-medium">
                  GTT, Coordination, Comités & Ateliers
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-2">
                Séances & Réunions Officielles
              </h1>
              <p className="text-teal-100/90 text-sm mt-1 max-w-2xl leading-relaxed">
                Planification, traçabilité des participants, procès-verbaux (PV), gestion des ordres du jour, décisions clés et galerie photos des sessions en présentiel et en visio.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-lg border border-white/20 transition flex items-center space-x-1.5 shadow-xs"
              >
                <span></span>
                <span>Export Excel</span>
              </button>
              <button
                type="button"
                onClick={handleExportPdfList}
                className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-lg border border-white/20 transition flex items-center space-x-1.5 shadow-xs"
              >
                <span></span>
                <span>Registre PDF</span>
              </button>
              {!isPartner ? (
                <button
                  type="button"
                  onClick={handleOpenCreateModal}
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold rounded-lg shadow-sm transition flex items-center space-x-1.5"
                >
                  <span className="text-base font-bold">+</span>
                  <span>Planifier une Séance</span>
                </button>
              ) : (
                <span className="px-3.5 py-2 rounded-lg text-xs font-bold bg-blue-500/20 text-white border border-blue-300/40">
                  {currentUser?.role === 'conseil_admin' ? "👁️ Conseil d'Administration (Lecture seule)" : '👁️ Mode Consultation Seule (PSI / ABMS)'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* BANNIÈRE RETOUR SYNCHRONISATION CLOUD */}
        {syncFeedback && (
          <div
            className={`rounded-xl border-2 px-4 py-3 flex items-center justify-between gap-3 text-xs font-semibold shadow-2xs ${
              syncFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <div className="flex items-center space-x-2">
              <span>{syncFeedback.type === 'success' ? '✓' : '⚠'}</span>
              <span>{syncFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncFeedback(null)}
              className="px-2 py-0.5 rounded hover:bg-black/5 font-bold"
              aria-label="Fermer"
            >
              ✕
            </button>
          </div>
        )}

        {/* CARTES DE STATISTIQUES */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <button
            type="button"
            onClick={() => {
              setActiveTab('LISTE');
              setSelectedStatus(prev => prev === 'TERMINEE' ? 'ALL' : 'TERMINEE');
            }}
            className={`text-left bg-white rounded-xl border p-4 shadow-xs transition cursor-pointer ${
              selectedStatus === 'TERMINEE' && activeTab === 'LISTE'
                ? 'border-emerald-600 bg-emerald-50/40 ring-2 ring-emerald-500/30'
                : 'border-emerald-200 bg-emerald-50/20 hover:border-emerald-400'
            }`}
            title="Filtrer les séances terminées"
          >
            <span className="text-[11px] font-bold text-emerald-800 uppercase flex items-center space-x-1">
              <span>Déjà Réalisées</span>
            </span>
            <div className="text-2xl font-black text-emerald-900 mt-1">{stats.completedCount}</div>
            <span className="text-[10px] text-emerald-700 font-medium">PV & rapports validés</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('LISTE');
              setSelectedStatus(prev => prev === 'PLANIFIEE' ? 'ALL' : 'PLANIFIEE');
            }}
            className={`text-left bg-white rounded-xl border p-4 shadow-xs transition cursor-pointer ${
              selectedStatus === 'PLANIFIEE' && activeTab === 'LISTE'
                ? 'border-blue-600 bg-blue-50/40 ring-2 ring-blue-500/30'
                : 'border-blue-200 bg-blue-50/20 hover:border-blue-400'
            }`}
            title="Filtrer les séances planifiées"
          >
            <span className="text-[11px] font-bold text-blue-800 uppercase flex items-center space-x-1">
              <span>Planifiées</span>
            </span>
            <div className="text-2xl font-black text-blue-900 mt-1">{stats.plannedCount}</div>
            <span className="text-[10px] text-blue-700 font-medium">À venir / En cours</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('LISTE');
              setSelectedType(prev => prev === 'GTT' ? 'ALL' : 'GTT');
            }}
            className={`text-left bg-white rounded-xl border p-4 shadow-xs transition cursor-pointer ${
              selectedType === 'GTT' && activeTab === 'LISTE'
                ? 'border-indigo-600 bg-indigo-50/40 ring-2 ring-indigo-500/30'
                : 'border-indigo-200 bg-indigo-50/20 hover:border-indigo-400'
            }`}
            title="Filtrer les séances GTT"
          >
            <span className="text-[11px] font-bold text-indigo-800 uppercase">Groupes GTT</span>
            <div className="text-2xl font-black text-indigo-900 mt-1">{stats.gttCount}</div>
            <span className="text-[10px] text-indigo-700 font-medium">B13 Quantif & eSIGL</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('LISTE');
              setSelectedType(prev => prev === 'COORDINATION' ? 'ALL' : 'COORDINATION');
            }}
            className={`text-left bg-white rounded-xl border p-4 shadow-xs transition cursor-pointer ${
              selectedType === 'COORDINATION' && activeTab === 'LISTE'
                ? 'border-teal-600 bg-teal-50/40 ring-2 ring-teal-500/30'
                : 'border-teal-200 bg-teal-50/20 hover:border-teal-400'
            }`}
            title="Filtrer les réunions de coordination"
          >
            <span className="text-[11px] font-bold text-teal-800 uppercase">Coordination</span>
            <div className="text-2xl font-black text-teal-900 mt-1">{stats.coordCount}</div>
            <span className="text-[10px] text-teal-700 font-medium">Équipe SaniNova</span>
          </button>

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase">Présentiel / Visio</span>
            <div className="text-xl font-black text-slate-900 mt-1">
              {stats.presentielCount} <span className="text-xs text-slate-400 font-medium">site</span> / {stats.enLigneCount} <span className="text-xs text-slate-400 font-medium">visio</span>
            </div>
            <span className="text-[10px] text-teal-800 font-medium">Formats de réunion</span>
          </div>

          <div className="bg-white rounded-xl border border-amber-200 bg-amber-50/20 p-4 shadow-xs">
            <span className="text-[11px] font-bold text-amber-800 uppercase">Clichés Photos</span>
            <div className="text-2xl font-black text-amber-900 mt-1">{stats.totalPhotos}</div>
            <span className="text-[10px] text-amber-700 font-medium">Justificatifs visuels</span>
          </div>
        </div>

        {/* ONGLET DE NAVIGATION SECONDAIRE & COMMUTATEUR DE VUE */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-2 flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1 items-center">
            <button
              type="button"
              onClick={() => setActiveTab('LISTE')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
                activeTab === 'LISTE'
                  ? 'bg-teal-800 text-white shadow-2xs'
                  : 'text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300'
              }`}
            >
              <span>📂</span>
              <span>Séances &amp; Réunions ({meetings.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('PHOTOS')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
                activeTab === 'PHOTOS'
                  ? 'bg-amber-800 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>📸</span>
              <span>Galerie Photos ({stats.totalPhotos})</span>
            </button>
          </div>

          {/* Commutateur Mode Tableau / Cartes */}
          {activeTab === 'LISTE' && (
            <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-lg border border-slate-200 self-start md:self-auto">
              <button
                type="button"
                onClick={() => setViewMode('TABLE')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center space-x-1.5 ${
                  viewMode === 'TABLE'
                    ? 'bg-white text-teal-900 shadow-2xs font-extrabold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Vue Tableau fluide, compacte et rapide"
              >
                <span>Vue Tableau</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode('CARDS')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition flex items-center space-x-1.5 ${
                  viewMode === 'CARDS'
                    ? 'bg-white text-teal-900 shadow-2xs font-extrabold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Vue Cartes détaillées"
              >
                <span>Vue Cartes</span>
              </button>
            </div>
          )}
        </div>

        {/* FILTRES & RECHERCHE */}
        {activeTab === 'LISTE' && (
        <div className="bg-slate-50/90 rounded-xl border-2 border-slate-200/90 p-4 shadow-2xs space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Recherche mot-clé :</label>
              <input
                type="text"
                placeholder="Rechercher..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs border-2 border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 font-medium bg-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Type de réunion :</label>
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="w-full text-xs border-2 border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 font-medium bg-white"
              >
                <option value="ALL">Tous les types</option>
                <option value="GTT">GTT (Groupe Technique)</option>
                <option value="COORDINATION">Réunion de Coordination</option>
                <option value="COMITE_PILOTAGE">Comité de Pilotage</option>
                <option value="INSTITUTIONNELLE">Rencontre Institutionnelle</option>
                <option value="ATELIER">Atelier Technique</option>
                <option value="AUTRE">Autre séance</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Organisation :</label>
              <select
                value={selectedOrgType}
                onChange={(e) => setSelectedOrgType(e.target.value)}
                className="w-full text-xs border-2 border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 font-medium bg-white"
              >
                <option value="ALL">Tous les initiateurs</option>
                <option value="INTERNAL">️ Organisées par nous (SaniNova)</option>
                <option value="EXTERNAL"> Organisées par autre structure</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Format de séance :</label>
              <select
                value={selectedFormat}
                onChange={(e) => setSelectedFormat(e.target.value)}
                className="w-full text-xs border-2 border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 font-medium bg-white"
              >
                <option value="ALL">Tous les formats</option>
                <option value="PRESENTIEL"> Présentiel</option>
                <option value="EN_LIGNE"> En ligne (Visio)</option>
                <option value="HYBRIDE"> Hybride (Mixte)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Jalon du projet :</label>
              <select
                value={selectedMilestone}
                onChange={(e) => setSelectedMilestone(e.target.value)}
                className="w-full text-xs border-2 border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 font-medium bg-white"
              >
                <option value="ALL">Tous les jalons</option>
                <option value="B09">B09 - Promptitude eSIGL</option>
                <option value="B13">B13 - Quantification & Appro</option>
                <option value="TRANSVERSAL">Transversal / Coordination</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">Statut :</label>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="w-full text-xs border-2 border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 font-medium bg-white"
              >
                <option value="ALL">Tous les statuts</option>
                <option value="PLANIFIEE">Planifiée</option>
                <option value="EN_COURS">En cours</option>
                <option value="TERMINEE">Terminée (PV dispo)</option>
                <option value="REPORTEE">Reportée</option>
                <option value="ANNULEE">Annulée</option>
              </select>
            </div>
          </div>
        </div>
        )}

        {/* CONTENU PRINCIPAL : LISTE OU GALERIE PHOTOS */}
        {activeTab === 'PHOTOS' ? (
          /* VUE GALERIE PHOTOS */
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Galerie Photographique & Justificatifs des Séances
              </h2>
              <p className="text-xs text-slate-500">
                Photos des travaux en commission GTT, ateliers présentiels et captures de sessions de coordination en ligne.
              </p>
            </div>

            {stats.totalPhotos === 0 ? (
              <div className="text-center py-12 text-slate-400 text-sm">
                Aucune photo enregistrée pour le moment. Vous pouvez en ajouter lors de la création ou l’édition d’une séance.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {meetings.flatMap(m => (m.photos || []).map(p => ({ ...p, meetingTitle: m.title, meetingDate: formatMeetingDate(m) }))).map(photo => (
                  <div
                    key={photo.id}
                    onClick={() => setPreviewPhoto(photo)}
                    className="group relative bg-slate-100 rounded-xl overflow-hidden border border-slate-200 cursor-pointer shadow-2xs hover:shadow-md transition"
                  >
                    <div className="aspect-video w-full overflow-hidden bg-slate-200">
                      <img
                        src={photo.url}
                        alt={photo.caption}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        onError={(e) => {
                          // fallback
                          (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1542744173-8e7e53415bb0?q=80&w=800&auto=format&fit=crop';
                        }}
                      />
                    </div>
                    <div className="p-3 bg-white">
                      <p className="text-xs font-bold text-slate-900 line-clamp-1">{photo.caption}</p>
                      <p className="text-[10px] text-teal-800 font-medium mt-0.5 line-clamp-1">{photo.meetingTitle}</p>
                      <span className="text-[10px] text-slate-400 block mt-1">{photo.meetingDate}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* VUE LISTE DES SÉANCES */
          <div className="space-y-4">
            {/* Barre de contrôle du résumé des résultats */}
            <div className="flex items-center justify-between px-1 text-xs text-slate-500">
              <span className="font-bold text-slate-800">
                {filteredMeetings.length} séance{filteredMeetings.length > 1 ? 's' : ''} affichée{filteredMeetings.length > 1 ? 's' : ''}
              </span>
            </div>

            {filteredMeetings.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-500 space-y-3 shadow-xs">
                <span className="text-4xl"></span>
                <p className="text-sm font-semibold text-slate-700">Aucune séance ne correspond aux critères de recherche sélectionnés.</p>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Vérifiez le filtre par statut ou réinitialisez les filtres pour retrouver toutes les séances enregistrées.
                </p>
                <button
                  type="button"
                  onClick={() => { setSelectedType('ALL'); setSelectedOrgType('ALL'); setSelectedFormat('ALL'); setSelectedStatus('ALL'); setSelectedMilestone('ALL'); setSearchQuery(''); setActiveTab('LISTE'); }}
                  className="px-4 py-2 bg-teal-800 text-white rounded-lg text-xs font-bold hover:bg-teal-900 transition shadow-xs"
                >
                  Afficher toutes les séances
                </button>
              </div>
            ) : viewMode === 'TABLE' ? (
              /* VUE TABLEAU FLUIDE & COMPACTE AVEC BOUTONS EXPLICITES VOIR, MODIFIER, SUPPRIMER */
              <div className="bg-white rounded-xl border-2 border-slate-300 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 border-b-2 border-slate-300 text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">
                        <th className="py-3 px-4 whitespace-nowrap border-r border-slate-300">Date & Horaires</th>
                        <th className="py-3 px-4 min-w-[260px] border-r border-slate-300">Objet & Type de Séance</th>
                        <th className="py-3 px-4 min-w-[180px] border-r border-slate-300">Format & Lieu / Visio</th>
                        <th className="py-3 px-4 whitespace-nowrap border-r border-slate-300">Organisateur</th>
                        <th className="py-3 px-4 whitespace-nowrap border-r border-slate-300">Participants</th>
                        <th className="py-3 px-4 text-center whitespace-nowrap border-r border-slate-300">Statut / PV</th>
                        <th className="py-3 px-4 text-center whitespace-nowrap min-w-[270px]">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {filteredMeetings.map(m => {
                        const typeMeta = MEETING_TYPE_LABELS[m.meeting_type] || MEETING_TYPE_LABELS.AUTRE;
                        const formatMeta = FORMAT_LABELS[m.format] || FORMAT_LABELS.PRESENTIEL;
                        const statusMeta = STATUS_LABELS[m.status] || STATUS_LABELS.PLANIFIEE;
                        const internalNames = (m.internal_participants_ids || [])
                          .map(id => users.find(u => u.id === id)?.full_name)
                          .filter(Boolean);
                        const totalParticipants = internalNames.length + (m.external_participants || []).length;

                        return (
                          <tr key={m.id} className="hover:bg-teal-50/40 transition group even:bg-slate-50/50">
                            {/* Date & Heure */}
                            <td className="py-3 px-4 whitespace-nowrap align-top border-r border-slate-200">
                              <div className="font-bold text-slate-900 flex items-center space-x-1.5">
                                <span>{formatMeetingDate(m)}</span>
                              </div>
                              {isMeetingPeriod(m) && getMeetingDurationDays(m.session_date, m.end_date) && (
                                <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                                  {getMeetingDurationDays(m.session_date, m.end_date)} jours
                                </span>
                              )}
                              <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                                 {m.start_time} - {m.end_time}
                              </div>
                            </td>

                            {/* Objet & Type */}
                            <td className="py-3 px-4 align-top border-r border-slate-200">
                              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                <span className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${typeMeta.badge}`}>
                                  {typeMeta.icon} {typeMeta.label}
                                </span>
                                {m.milestone && (
                                  <span className="text-[9px] font-bold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded border border-slate-200">
                                    Jalon {m.milestone}
                                  </span>
                                )}
                              </div>
                              <p className="font-bold text-slate-900 leading-snug">
                                {m.title}
                              </p>
                              {m.objectives && (
                                <p className="text-[11px] text-slate-500 italic mt-0.5 line-clamp-1">
                                  &laquo; {m.objectives} &raquo;
                                </p>
                              )}
                              {m.decisions && m.decisions.length > 0 && (
                                <span className="inline-flex items-center space-x-1 text-[10px] text-emerald-700 font-bold mt-1 bg-emerald-50 px-1.5 py-0.5 rounded">
                                  <span></span>
                                  <span>{m.decisions.length} décision(s) actée(s)</span>
                                </span>
                              )}
                            </td>

                            {/* Format & Lieu / Visio */}
                            <td className="py-3 px-4 align-top border-r border-slate-200">
                              <div className="mb-1">
                                <span className={`inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${formatMeta.badge}`}>
                                  <span>{formatMeta.icon}</span>
                                  <span>{formatMeta.label}</span>
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-700 truncate max-w-xs font-medium">
                                {m.format === 'EN_LIGNE' ? (
                                  m.online_link ? (
                                    <a
                                      href={m.online_link}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-teal-800 hover:underline flex items-center space-x-1"
                                      title={m.online_link}
                                    >
                                      <span></span>
                                      <span className="truncate">Lien réunion en ligne</span>
                                    </a>
                                  ) : (
                                    <span className="text-slate-400 italic">Lien non défini</span>
                                  )
                                ) : (
                                  <span title={m.location}> {m.location || 'Sur site'}</span>
                                )}
                              </div>
                            </td>

                            {/* Organisateur */}
                            <td className="py-3 px-4 whitespace-nowrap align-top font-medium text-slate-800 border-r border-slate-200">
                              {m.organization_type === 'EXTERNAL' || m.organizing_structure ? (
                                <div>
                                  <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200">
                                    <span></span>
                                    <span>{m.organizing_structure || 'Autre structure'}</span>
                                  </span>
                                  <div className="text-[10px] text-slate-500 mt-1 flex items-center space-x-1">
                                    <span></span>
                                    <span>Point focal : {m.organizer_name}</span>
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <span className="inline-flex items-center space-x-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-teal-50 text-teal-900 border border-teal-200">
                                    <span>️</span>
                                    <span>SaniNova</span>
                                  </span>
                                  <div className="text-[10px] text-slate-500 mt-1 flex items-center space-x-1">
                                    <span></span>
                                    <span>{m.organizer_name}</span>
                                  </div>
                                </div>
                              )}
                            </td>

                            {/* Participants */}
                            <td className="py-3 px-4 whitespace-nowrap align-top border-r border-slate-200">
                              <div className="font-bold text-slate-800">
                                 {totalParticipants} participant{totalParticipants > 1 ? 's' : ''}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {internalNames.length} internes &bull; {(m.external_participants || []).length} partenaires
                              </div>
                            </td>

                            {/* Statut / Documents */}
                            <td className="py-3 px-4 text-center whitespace-nowrap align-top border-r border-slate-200">
                              <span className={`inline-block text-[10px] font-bold px-2.5 py-1 rounded-full border ${statusMeta.badge}`}>
                                {statusMeta.label}
                              </span>
                              <div className="flex flex-col items-center gap-0.5 mt-1">
                                {m.agenda_attachment_name && (
                                  <div className="text-[10px] text-teal-700 font-medium truncate max-w-[140px]" title={`Agenda : ${m.agenda_attachment_name}`}>
                                     Agenda joint
                                  </div>
                                )}
                                {m.report_attachment_name && (
                                  <div className="text-[10px] text-sky-700 font-medium truncate max-w-[140px]" title={`Rapport : ${m.report_attachment_name}`}>
                                     Rapport joint
                                  </div>
                                )}
                                {m.pv_attachment_name && (
                                  <div className="text-[10px] text-indigo-700 font-medium truncate max-w-[140px]" title={`PV : ${m.pv_attachment_name}`}>
                                     PV scanné
                                  </div>
                                )}
                                {m.attendance_sheet_name && (
                                  <div className="text-[10px] text-teal-800 font-bold truncate max-w-[140px] flex items-center justify-center space-x-1" title={`Liste de présence : ${m.attendance_sheet_name}`}>
                                    <span>📋</span>
                                    <span>Émargement</span>
                                  </div>
                                )}
                                {m.extra_attachments && m.extra_attachments.length > 0 && (
                                  <div className="text-[10px] text-emerald-800 font-bold truncate max-w-[140px]" title={m.extra_attachments.map(a => a.label || a.file_name).join(', ')}>
                                    📎 +{m.extra_attachments.length} pièce{m.extra_attachments.length > 1 ? 's' : ''}
                                  </div>
                                )}
                              </div>
                            </td>

                            {/* ACTIONS : VOIR, MODIFIER, SUPPRIMER, PDF */}
                            <td className="py-3 px-4 text-center whitespace-nowrap align-middle">
                              <div className="flex items-center justify-center space-x-1.5">
                                {/* Bouton VOIR */}
                                <button
                                  type="button"
                                  onClick={() => setViewModalMeeting(m)}
                                  className="px-2.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 rounded-lg text-xs font-bold border border-teal-300 transition inline-flex items-center space-x-1 shadow-2xs hover:shadow-xs"
                                  title="Voir le procès-verbal, la liste des participants et les décisions"
                                >
                                  <span>️</span>
                                  <span>Voir</span>
                                </button>

                                {/* Boutons MODIFIER & SUPPRIMER */}
                                {!isPartner && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditModal(m)}
                                      className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold border border-slate-300 transition inline-flex items-center space-x-1 shadow-2xs hover:shadow-xs"
                                      title="Modifier les détails de cette séance"
                                    >
                                      <span>️</span>
                                      <span>Modifier</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setDeleteConfirmId(m.id)}
                                      className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-bold border border-rose-300 transition inline-flex items-center space-x-1 shadow-2xs hover:shadow-xs"
                                      title="Supprimer cette séance"
                                    >
                                      <span>️</span>
                                      <span>Supprimer</span>
                                    </button>
                                  </>
                                )}

                                {/* Bouton PDF */}
                                <button
                                  type="button"
                                  onClick={() => handleExportSingleMeetingPdf(m)}
                                  className="px-2 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-semibold border border-blue-200 transition inline-flex items-center space-x-1 shadow-2xs hover:shadow-xs"
                                  title="Télécharger le PV officiel en PDF"
                                >
                                  <span></span>
                                  <span>PDF</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              /* VUE CARTES AVEC BOUTONS EXPLICITES VOIR, MODIFIER, SUPPRIMER */
              <div className="grid grid-cols-1 gap-4">
                {filteredMeetings.map(m => {
                  const typeMeta = MEETING_TYPE_LABELS[m.meeting_type] || MEETING_TYPE_LABELS.AUTRE;
                  const formatMeta = FORMAT_LABELS[m.format] || FORMAT_LABELS.PRESENTIEL;
                  const statusMeta = STATUS_LABELS[m.status] || STATUS_LABELS.PLANIFIEE;

                  const internalNames = (m.internal_participants_ids || [])
                    .map(id => users.find(u => u.id === id)?.full_name)
                    .filter(Boolean);

                  return (
                    <div
                      key={m.id}
                      className="bg-white rounded-xl border border-slate-200 hover:border-teal-600 transition shadow-xs hover:shadow-sm p-5 space-y-4"
                    >
                      {/* En-tête de la séance */}
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                        <div className="space-y-1.5 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full border ${typeMeta.badge}`}>
                              {typeMeta.icon} {typeMeta.label}
                            </span>
                            <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${formatMeta.badge}`}>
                              {formatMeta.icon} {formatMeta.label}
                            </span>
                            {m.milestone && (
                              <span className="text-[10px] font-bold bg-slate-100 text-slate-800 px-2 py-0.5 rounded border border-slate-200">
                                Jalon {m.milestone} {m.work_plan_code ? `(${m.work_plan_code})` : ''}
                              </span>
                            )}
                            <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${statusMeta.badge}`}>
                              {statusMeta.label}
                            </span>
                          </div>

                          <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                            {m.title}
                          </h3>

                          {m.objectives && (
                            <p className="text-xs text-slate-600 italic">
                              &laquo; {m.objectives} &raquo;
                            </p>
                          )}
                        </div>

                        {/* Actions boutons explicites */}
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-end md:self-start">
                          <button
                            type="button"
                            onClick={() => setViewModalMeeting(m)}
                            className="px-3 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 rounded-lg text-xs font-bold border border-teal-300 transition flex items-center space-x-1.5 shadow-2xs hover:shadow-xs"
                            title="Consulter le procès-verbal, les participants et les détails"
                          >
                            <span>️</span>
                            <span>Voir</span>
                          </button>

                          {!isPartner && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(m)}
                                className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold border border-slate-300 transition flex items-center space-x-1.5 shadow-2xs hover:shadow-xs"
                                title="Modifier cette séance"
                              >
                                <span>️</span>
                                <span>Modifier</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(m.id)}
                                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-bold border border-rose-300 transition flex items-center space-x-1.5 shadow-2xs hover:shadow-xs"
                                title="Supprimer cette séance"
                              >
                                <span>️</span>
                                <span>Supprimer</span>
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => handleExportSingleMeetingPdf(m)}
                            className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-semibold border border-blue-200 transition flex items-center space-x-1 shadow-2xs hover:shadow-xs"
                            title="Télécharger le PV officiel en PDF"
                          >
                            <span></span>
                            <span>PDF</span>
                          </button>
                        </div>
                      </div>

                      {/* Grille des caractéristiques */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-100 text-xs">
                        <div>
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Date & Horaires :</span>
                          <span className="font-semibold text-slate-800">
                             {formatMeetingDate(m)} &bull; {m.start_time} - {m.end_time}
                          </span>
                        </div>

                        <div>
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Lieu / Visioconférence :</span>
                          {m.format === 'EN_LIGNE' ? (
                            m.online_link ? (
                              <a
                                href={m.online_link}
                                target="_blank"
                                rel="noreferrer"
                                className="font-semibold text-teal-800 hover:underline flex items-center space-x-1 truncate"
                              >
                                <span> Lien Visio</span>
                                <span className="text-[10px] text-slate-400">(Ouvrir)</span>
                              </a>
                            ) : (
                              <span className="text-slate-500 italic">Lien non communiqué</span>
                            )
                          ) : (
                            <span className="font-semibold text-slate-800 truncate block">
                               {m.location || 'Sur site'}
                            </span>
                          )}
                        </div>

                        <div>
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">
                            {m.organization_type === 'EXTERNAL' || m.organizing_structure ? 'Structure organisatrice :' : 'Organisateur / Modérateur :'}
                          </span>
                          <span className="font-semibold text-slate-800">
                            {m.organization_type === 'EXTERNAL' || m.organizing_structure ? (
                              <span className="text-amber-900 font-bold block truncate" title={`Point focal : ${m.organizer_name}`}>
                                 {m.organizing_structure || 'Autre structure'} <span className="text-[10px] text-slate-500 font-normal">({m.organizer_name})</span>
                              </span>
                            ) : (
                              <span>️ SaniNova &bull;  {m.organizer_name}</span>
                            )}
                          </span>
                        </div>

                        <div>
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Participants Total :</span>
                          <span className="font-semibold text-slate-800">
                             {internalNames.length} internes &bull; {(m.external_participants || []).length} partenaires
                          </span>
                        </div>
                      </div>

                      {/* Équipe et partenaires badges */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[10px] font-bold text-slate-400 uppercase mr-1">Présents :</span>
                        {internalNames.slice(0, 4).map((name, i) => (
                          <span key={i} className="text-[11px] bg-teal-50 text-teal-900 border border-teal-200 px-2 py-0.5 rounded-full font-medium">
                            {name}
                          </span>
                        ))}
                        {internalNames.length > 4 && (
                          <span className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-medium">
                            +{internalNames.length - 4} autres
                          </span>
                        )}

                        {(m.external_participants || []).slice(0, 3).map((p) => (
                          <span key={p.id} className="text-[11px] bg-indigo-50 text-indigo-900 border border-indigo-200 px-2 py-0.5 rounded-full font-medium">
                            {p.name} ({p.organization})
                          </span>
                        ))}
                        {(m.external_participants || []).length > 3 && (
                          <span className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-medium">
                            +{(m.external_participants || []).length - 3} externes
                          </span>
                        )}
                      </div>

                      {/* Extrait des décisions et photos si disponibles */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-500">
                        <div className="flex flex-wrap items-center gap-3">
                          {m.decisions && m.decisions.length > 0 && (
                            <span className="flex items-center space-x-1 text-emerald-800 font-bold">
                              <span></span>
                              <span>{m.decisions.length} décision(s) actée(s)</span>
                            </span>
                          )}
                          {m.agenda_attachment_name && (
                            <span className="flex items-center space-x-1 text-teal-800 font-semibold" title={m.agenda_attachment_name}>
                              <span></span>
                              <span className="truncate max-w-[120px]">Agenda</span>
                            </span>
                          )}
                          {m.report_attachment_name && (
                            <span className="flex items-center space-x-1 text-sky-800 font-semibold" title={m.report_attachment_name}>
                              <span></span>
                              <span className="truncate max-w-[120px]">Rapport</span>
                            </span>
                          )}
                          {m.pv_attachment_name && (
                            <span className="flex items-center space-x-1 text-indigo-800 font-bold" title={m.pv_attachment_name}>
                              <span></span>
                              <span className="truncate max-w-[120px]">PV officiel</span>
                            </span>
                          )}
                          {m.attendance_sheet_name && (
                            <span className="flex items-center space-x-1 text-teal-800 font-bold text-xs" title={`Liste d'émargement : ${m.attendance_sheet_name}`}>
                              <span>📋</span>
                              <span className="truncate max-w-[120px]">Émargement dispo</span>
                            </span>
                          )}
                          {m.extra_attachments && m.extra_attachments.length > 0 && (
                            <span className="flex items-center space-x-1 text-emerald-800 font-bold text-xs bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full" title={m.extra_attachments.map(a => a.label || a.file_name).join(', ')}>
                              <span>📎</span>
                              <span>+{m.extra_attachments.length} pièce{m.extra_attachments.length > 1 ? 's' : ''}</span>
                            </span>
                          )}
                        </div>

                        {m.photos && m.photos.length > 0 && (
                          <div className="flex items-center space-x-1.5">
                            <span className="text-[11px] font-semibold text-slate-600">{m.photos.length} photo(s) :</span>
                            <div className="flex -space-x-2">
                              {m.photos.slice(0, 3).map((p, idx) => (
                                <img
                                  key={idx}
                                  src={p.url}
                                  alt={p.caption}
                                  onClick={() => setPreviewPhoto(p)}
                                  className="w-6 h-6 rounded-full object-cover border-2 border-white cursor-pointer hover:scale-110 transition shadow-2xs"
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* MODAL CRÉATION / MODIFICATION D'UNE SÉANCE */}
        {formModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full my-6 overflow-hidden border border-slate-200">
              
              {/* Entête Modal */}
              <div className="bg-gradient-to-r from-teal-900 to-slate-900 p-5 text-white flex justify-between items-center">
                <div>
                  <h3 className="text-lg font-bold">
                    {editingMeeting ? 'Modifier la Séance / Réunion' : 'Planifier / Enregistrer une Nouvelle Séance'}
                  </h3>
                  <p className="text-xs text-teal-200">
                    Renseignez les détails de la séance, les participants internes/externes, l’ordre du jour et les preuves.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white text-lg font-bold"
                >
                  &times;
                </button>
              </div>

              {/* Formulaire */}
              <form onSubmit={handleSaveMeeting} className="p-6 space-y-6 max-h-[80vh] overflow-y-auto text-xs">
                
                {/* 1. INFORMATIONS GÉNÉRALES */}
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-teal-900 uppercase tracking-wider border-b border-teal-100 pb-1">
                    1. Informations Générales & Typologie
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1">Objet / Titre précis de la réunion *</label>
                      <input
                        type="text"
                        required
                        placeholder=""
                        value={formData.title || ''}
                        onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                        className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-medium"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Type de réunion *</label>
                      <select
                        value={formData.meeting_type}
                        onChange={(e) => setFormData({ ...formData, meeting_type: e.target.value as MeetingType })}
                        className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-semibold bg-white"
                      >
                        <option value="GTT"> GTT (Groupe Technique)</option>
                        <option value="COORDINATION"> Réunion de Coordination</option>
                        <option value="COMITE_PILOTAGE">️ Comité de Pilotage</option>
                        <option value="INSTITUTIONNELLE"> Rencontre Institutionnelle</option>
                        <option value="ATELIER"> Atelier Technique</option>
                        <option value="AUTRE"> Autre séance</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Jalon associé</label>
                      <select
                        value={formData.milestone}
                        onChange={(e) => setFormData({ ...formData, milestone: e.target.value as MilestoneType })}
                        className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-medium bg-white"
                      >
                        <option value="B13">B13 - Quantification & Appro</option>
                        <option value="B09">B09 - Promptitude eSIGL</option>
                        <option value="TRANSVERSAL">Transversal / Coordination</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Activité liée du Work Plan</label>
                      <select
                        value={formData.work_plan_code || ''}
                        onChange={(e) => {
                          const nextCode = e.target.value;
                          setFormData({ ...formData, work_plan_code: nextCode });
                          if (nextCode) {
                            setTargetProgressPct(computeSuggestedProgress(nextCode, formData.status));
                          }
                        }}
                        className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-medium bg-white"
                      >
                        <option value="">-- Activité liée (Optionnel) --</option>
                        {activities
                          .filter(a => !formData.milestone || a.milestone === formData.milestone)
                          .map(a => (
                            <option key={a.id} value={a.code}>
                              [{a.code}] {a.title.substring(0, 50)}...
                            </option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Statut de la séance *</label>
                      <select
                        value={formData.status}
                        onChange={(e) => {
                          const nextStatus = e.target.value as MeetingStatus;
                          setFormData({ ...formData, status: nextStatus });
                          if (formData.work_plan_code && (nextStatus === 'TERMINEE' || nextStatus === 'EN_COURS')) {
                            setTargetProgressPct(computeSuggestedProgress(formData.work_plan_code, nextStatus));
                          }
                        }}
                        className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-semibold bg-white"
                      >
                        <option value="PLANIFIEE">Planifiée</option>
                        <option value="EN_COURS">En cours</option>
                        <option value="TERMINEE">Terminée (PV disponible)</option>
                        <option value="REPORTEE">Reportée</option>
                        <option value="ANNULEE">Annulée</option>
                      </select>
                    </div>
                  </div>

                  {/* SYNCHRONISATION AUTOMATIQUE DE L'AVANCEMENT (WORK PLAN & SUIVI B13) */}
                  {formData.work_plan_code && (formData.status === 'TERMINEE' || formData.status === 'EN_COURS') && (
                    <div className="p-3.5 rounded-xl border border-emerald-300 bg-emerald-50/70 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <label className="flex items-center space-x-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={autoSyncProgress}
                            onChange={(e) => setAutoSyncProgress(e.target.checked)}
                            className="rounded border-emerald-400 text-teal-800 focus:ring-teal-700 h-4 w-4"
                          />
                          <span className="font-bold text-emerald-950 text-xs">
                            Mettre à jour automatiquement l&apos;avancement de l&apos;activité [{formData.work_plan_code}]
                          </span>
                        </label>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-emerald-800 border border-emerald-200 self-start sm:self-auto">
                          Sync Work Plan{linkedTargets.matchingB13.length > 0 ? ' + Suivi B13' : ''}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-900/90">
                        {linkedTargets.wpActivity && (
                          <span className="px-2 py-0.5 rounded bg-white/90 border border-emerald-200">
                            Work Plan <strong>{linkedTargets.wpActivity.code}</strong> : actuellement{' '}
                            <strong className="font-mono">{linkedTargets.wpActivity.progress_pct}%</strong>
                          </span>
                        )}
                        {linkedTargets.matchingB13.map((bItem) => (
                          <span key={bItem.id} className="px-2 py-0.5 rounded bg-white/90 border border-emerald-200">
                            Suivi B13 : actuellement <strong className="font-mono">{bItem.progress_pct}%</strong>
                          </span>
                        ))}
                      </div>

                      {autoSyncProgress && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1.5 border-t border-emerald-200/80">
                          <div className="flex items-center space-x-2">
                            <span className="text-[11px] font-bold text-emerald-950">Nouvel avancement :</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={targetProgressPct}
                              onChange={(e) => setTargetProgressPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                              className="w-18 px-2 py-1 border border-emerald-300 rounded-lg bg-white text-xs font-mono font-bold text-teal-900 outline-none focus:border-teal-700"
                            />
                            <span className="text-xs font-bold text-emerald-900">%</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {[25, 50, 75, 100].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => setTargetProgressPct(pct)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-bold border transition cursor-pointer ${
                                  targetProgressPct === pct
                                    ? 'bg-teal-800 text-white border-teal-800 shadow-2xs'
                                    : 'bg-white text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                                }`}
                              >
                                {pct}%
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ORGANISATEUR : SÉANCE ORGANISÉE PAR NOUS VS PAR UNE AUTRE STRUCTURE */}
                  <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 uppercase tracking-wide mb-2">
                        Initiative & Structure Organisatrice de la Séance *
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label
                          className={`flex items-center space-x-3 p-3 rounded-lg border cursor-pointer select-none transition ${
                            (formData.organization_type || 'INTERNAL') === 'INTERNAL'
                              ? 'bg-teal-50 border-teal-600 text-teal-900 font-bold shadow-xs'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 font-medium'
                          }`}
                        >
                          <input
                            type="radio"
                            name="organization_type"
                            value="INTERNAL"
                            checked={(formData.organization_type || 'INTERNAL') === 'INTERNAL'}
                            onChange={() => setFormData({ ...formData, organization_type: 'INTERNAL', organizing_structure: '' })}
                            className="text-teal-700 focus:ring-teal-600 h-4 w-4"
                          />
                          <div>
                            <span className="block text-xs font-bold">Séance organisée par nous</span>
                            <span className="text-[10px] text-slate-500 font-normal">Initiative SaniNova / Équipe Projet AFGHS</span>
                          </div>
                        </label>

                        <label
                          className={`flex items-center space-x-3 p-3 rounded-lg border cursor-pointer select-none transition ${
                            formData.organization_type === 'EXTERNAL'
                              ? 'bg-amber-50 border-amber-600 text-amber-900 font-bold shadow-xs'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 font-medium'
                          }`}
                        >
                          <input
                            type="radio"
                            name="organization_type"
                            value="EXTERNAL"
                            checked={formData.organization_type === 'EXTERNAL'}
                            onChange={() => setFormData({ ...formData, organization_type: 'EXTERNAL' })}
                            className="text-amber-700 focus:ring-amber-600 h-4 w-4"
                          />
                          <div>
                            <span className="block text-xs font-bold">Organisée par une autre structure</span>
                            <span className="text-[10px] text-slate-500 font-normal">Nous participons en tant que partie prenante</span>
                          </div>
                        </label>
                      </div>
                    </div>

                    {formData.organization_type === 'EXTERNAL' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block font-semibold text-slate-700 text-xs mb-1">
                            Nom de la structure organisatrice *
                          </label>
                          <input
                            type="text"
                            required
                            value={formData.organizing_structure || ''}
                            onChange={(e) => setFormData({ ...formData, organizing_structure: e.target.value })}
                            placeholder=""
                            className="w-full text-xs border border-amber-300 rounded p-2 outline-none focus:border-amber-600 font-semibold bg-white"
                          />
                        </div>

                        <div>
                          <label className="block font-semibold text-slate-700 text-xs mb-1">
                            Point focal / Représentant SaniNova *
                          </label>
                          <select
                            value={formData.organizer_id}
                            onChange={(e) => {
                              const u = users.find(user => user.id === e.target.value);
                              setFormData({
                                ...formData,
                                organizer_id: e.target.value,
                                organizer_name: u?.full_name || currentUser?.full_name || 'Direction',
                              });
                            }}
                            className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-semibold bg-white"
                          >
                            {users.filter(u => isOperationalStaff(u)).map(u => (
                              <option key={u.id} value={u.id}>
                                {u.full_name} ({u.title})
                              </option>
                            ))}
                          </select>
                          <p className="text-[10px] text-slate-500 mt-1">
                            Membre de notre équipe qui pilote notre participation à cette réunion.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Organisateur / Modérateur interne principal *
                        </label>
                        <select
                          value={formData.organizer_id}
                          onChange={(e) => {
                            const u = users.find(user => user.id === e.target.value);
                            setFormData({
                              ...formData,
                              organizer_id: e.target.value,
                              organizer_name: u?.full_name || currentUser?.full_name || 'Direction',
                            });
                          }}
                          className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-semibold bg-white"
                        >
                          {users.filter(u => isOperationalStaff(u)).map(u => (
                            <option key={u.id} value={u.id}>
                              {u.full_name} ({u.title})
                            </option>
                          ))}
                        </select>
                        <p className="text-[10px] text-slate-500 mt-1">
                          Membre de notre équipe en charge de la préparation, animation et rédaction du PV.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* 2. MODALITÉ & HORAIRES : EN LIGNE VS PRÉSENTIEL */}
                <div className="space-y-3 p-4 bg-slate-50 rounded-xl border border-slate-200">
                  <h4 className="text-xs font-bold text-teal-900 uppercase tracking-wider border-b border-slate-200 pb-1">
                    2. Modalité de Déroulement (En Ligne ou Présentiel) & Horaires
                  </h4>

                  {/* CHOIX : UN SEUL JOUR OU PÉRIODE (PLUSIEURS JOURS) */}
                  <div className="space-y-2">
                    <label className="block font-bold text-slate-800 text-xs uppercase">
                      Durée de la séance (Jour ou Période) *
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label
                        className={`flex items-center space-x-3 p-3 rounded-lg border cursor-pointer select-none transition ${
                          (formData.date_mode || 'SINGLE_DAY') === 'SINGLE_DAY'
                            ? 'bg-teal-50 border-teal-600 text-teal-900 font-bold shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 font-medium'
                        }`}
                      >
                        <input
                          type="radio"
                          name="session_date_mode"
                          value="SINGLE_DAY"
                          checked={(formData.date_mode || 'SINGLE_DAY') === 'SINGLE_DAY'}
                          onChange={() => setFormData({ ...formData, date_mode: 'SINGLE_DAY', end_date: '' })}
                          className="text-teal-700 focus:ring-teal-600 h-4 w-4"
                        />
                        <div>
                          <span className="block text-xs font-bold">Jour (1 seule journée)</span>
                          <span className="text-[10px] text-slate-500 font-normal">Réunion ou séance sur une date précise</span>
                        </div>
                      </label>

                      <label
                        className={`flex items-center space-x-3 p-3 rounded-lg border cursor-pointer select-none transition ${
                          formData.date_mode === 'PERIOD'
                            ? 'bg-indigo-50 border-indigo-600 text-indigo-900 font-bold shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 font-medium'
                        }`}
                      >
                        <input
                          type="radio"
                          name="session_date_mode"
                          value="PERIOD"
                          checked={formData.date_mode === 'PERIOD'}
                          onChange={() =>
                            setFormData({
                              ...formData,
                              date_mode: 'PERIOD',
                              end_date: formData.end_date || formData.session_date || '',
                            })
                          }
                          className="text-indigo-700 focus:ring-indigo-600 h-4 w-4"
                        />
                        <div>
                          <span className="block text-xs font-bold">Période (Plusieurs jours)</span>
                          <span className="text-[10px] text-slate-500 font-normal">Atelier ou séminaire avec date de début et de fin</span>
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* Date(s) & Horaires */}
                  <div className={`grid grid-cols-1 gap-3 ${formData.date_mode === 'PERIOD' ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {formData.date_mode === 'PERIOD' ? 'Date de début *' : 'Date de la séance *'}
                      </label>
                      <input
                        type="date"
                        required
                        value={formData.session_date}
                        onChange={(e) => {
                          const nextStart = e.target.value;
                          setFormData({
                            ...formData,
                            session_date: nextStart,
                            end_date:
                              formData.date_mode === 'PERIOD' && (!formData.end_date || formData.end_date < nextStart)
                                ? nextStart
                                : formData.end_date,
                          });
                        }}
                        className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-medium bg-white"
                      />
                    </div>

                    {formData.date_mode === 'PERIOD' && (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1 flex items-center justify-between">
                          <span>Date de fin *</span>
                          {getMeetingDurationDays(formData.session_date, formData.end_date) && (
                            <span className="text-[10px] font-bold text-indigo-800 bg-indigo-100 px-1.5 py-0.2 rounded">
                              {getMeetingDurationDays(formData.session_date, formData.end_date)} jour(s)
                            </span>
                          )}
                        </label>
                        <input
                          type="date"
                          required
                          min={formData.session_date || undefined}
                          value={formData.end_date || ''}
                          onChange={(e) => setFormData({ ...formData, end_date: e.target.value })}
                          className="w-full text-xs border border-indigo-300 rounded p-2 outline-none focus:border-indigo-700 font-medium bg-white"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Heure de début {formData.date_mode === 'PERIOD' ? '(optionnel)' : '*'}
                      </label>
                      <input
                        type="time"
                        value={formData.start_time}
                        onChange={(e) => setFormData({ ...formData, start_time: e.target.value })}
                        className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-medium bg-white"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Heure de fin {formData.date_mode === 'PERIOD' ? '(optionnel)' : '*'}
                      </label>
                      <input
                        type="time"
                        value={formData.end_time}
                        onChange={(e) => setFormData({ ...formData, end_time: e.target.value })}
                        className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-medium bg-white"
                      />
                    </div>
                  </div>

                  {/* SÉLECTION DU MODE : EN PRÉSENTIEL OU EN LIGNE */}
                  <div className="pt-2">
                    <label className="block font-bold text-slate-800 text-xs mb-2 uppercase">
                      Modalité de déroulement *
                    </label>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, format: 'PRESENTIEL' })}
                        className={`p-3 rounded-xl border text-left transition flex items-center space-x-3 cursor-pointer ${
                          formData.format === 'PRESENTIEL'
                            ? 'bg-emerald-50 border-emerald-600 text-emerald-950 font-bold shadow-xs ring-2 ring-emerald-500/30'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className="text-2xl"></span>
                        <div>
                          <span className="block text-xs font-bold">En Présentiel</span>
                          <span className="text-[10px] text-slate-500 block font-normal">Sur site / Salle physique</span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, format: 'EN_LIGNE' })}
                        className={`p-3 rounded-xl border text-left transition flex items-center space-x-3 cursor-pointer ${
                          formData.format === 'EN_LIGNE'
                            ? 'bg-sky-50 border-sky-600 text-sky-950 font-bold shadow-xs ring-2 ring-sky-500/30'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className="text-2xl"></span>
                        <div>
                          <span className="block text-xs font-bold">En Ligne (Visio)</span>
                          <span className="text-[10px] text-slate-500 block font-normal">Google Meet, Teams, Zoom</span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, format: 'HYBRIDE' })}
                        className={`p-3 rounded-xl border text-left transition flex items-center space-x-3 cursor-pointer col-span-2 sm:col-span-1 ${
                          formData.format === 'HYBRIDE'
                            ? 'bg-purple-50 border-purple-600 text-purple-950 font-bold shadow-xs ring-2 ring-purple-500/30'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className="text-2xl"></span>
                        <div>
                          <span className="block text-xs font-bold">Hybride (Mixte)</span>
                          <span className="text-[10px] text-slate-500 block font-normal">Présentiel + Visioconférence</span>
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* SI EN PRÉSENTIEL : SAISIR LE NOM DU LIEU */}
                  {formData.format !== 'EN_LIGNE' && (
                    <div className="bg-emerald-50/60 p-3.5 rounded-xl border border-emerald-300 space-y-1.5 animate-fadeIn">
                      <label className="block font-bold text-emerald-950 text-xs">
                        Nom du Lieu / Salle de réunion (Présentiel) *
                      </label>
                      <input
                        type="text"
                        required={formData.format === 'PRESENTIEL'}
                        placeholder=""
                        value={formData.location || ''}
                        onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                        className="w-full text-xs border border-emerald-300 rounded p-2 outline-none focus:border-emerald-700 font-medium bg-white shadow-2xs"
                      />
                      <span className="text-[11px] text-emerald-800 block">
                        Renseignez l’adresse, le nom de la salle, du ministère, de la direction ou la ville d’accueil.
                      </span>
                    </div>
                  )}

                  {/* SI EN LIGNE : SAISIR LE LIEN DE VISIOCONFÉRENCE */}
                  {formData.format !== 'PRESENTIEL' && (
                    <div className="bg-sky-50/60 p-3.5 rounded-xl border border-sky-300 space-y-1.5 animate-fadeIn">
                      <label className="block font-bold text-sky-950 text-xs">
                        Lien de Visioconférence (En Ligne) *
                      </label>
                      <div className="flex space-x-2">
                        <input
                          type="url"
                          required={formData.format === 'EN_LIGNE'}
                          placeholder=""
                          value={formData.online_link || ''}
                          onChange={(e) => setFormData({ ...formData, online_link: e.target.value })}
                          className="w-full text-xs border border-sky-300 rounded p-2 outline-none focus:border-sky-700 font-medium bg-white font-mono shadow-2xs"
                        />
                        {formData.online_link && (
                          <a
                            href={formData.online_link}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded font-bold transition shrink-0 flex items-center space-x-1 shadow-2xs"
                          >
                            <span>Tester</span>
                            <span></span>
                          </a>
                        )}
                      </div>
                      <span className="text-[11px] text-sky-800 block">
                        Collez le lien direct Google Meet, Teams ou Zoom pour permettre aux participants de se connecter.
                      </span>
                    </div>
                  )}
                </div>

                {/* 3. PARTICIPANTS INTERNES ET EXTERNES */}
                <div className="space-y-4">
                  <h4 className="text-xs font-bold text-teal-900 uppercase tracking-wider border-b border-teal-100 pb-1">
                    3. Participants à la Séance
                  </h4>

                  {/* Membres internes */}
                  <div className="p-3 bg-teal-50/50 rounded-xl border border-teal-200 space-y-2">
                    <span className="font-bold text-teal-900 block">
                      A. Membres de l’Équipe SaniNova concernés :
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {users.map(u => {
                        const isChecked = (formData.internal_participants_ids || []).includes(u.id);
                        return (
                          <label
                            key={u.id}
                            className={`flex items-center space-x-2 p-2 rounded border cursor-pointer select-none transition ${
                              isChecked
                                ? 'bg-teal-800 text-white border-teal-800 font-bold shadow-2xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                const list = formData.internal_participants_ids || [];
                                const updated = list.includes(u.id)
                                  ? list.filter(id => id !== u.id)
                                  : [...list, u.id];
                                setFormData({ ...formData, internal_participants_ids: updated });
                              }}
                              className="rounded text-teal-800 focus:ring-teal-700"
                            />
                            <div className="truncate">
                              <span className="block text-xs">{u.full_name}</span>
                              <span className={`text-[10px] block truncate ${isChecked ? 'text-teal-200' : 'text-slate-400'}`}>
                                {u.title}
                              </span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Parties prenantes externes */}
                  <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-200 space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-indigo-900 block">
                        B. Participants Externes / Partenaires ({formData.external_participants?.length || 0}) :
                      </span>
                      <span className="text-[10px] text-indigo-700">Ministère, SoBAPS, ABMeD, PTF, etc.</span>
                    </div>

                    {/* Formulaire ajout participant externe */}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-white p-2.5 rounded-lg border border-indigo-100">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Nom &amp; Prénom *</label>
                        <input
                          type="text"
                          value={newExtPart.name || ''}
                          onChange={(e) => setNewExtPart({ ...newExtPart, name: e.target.value })}
                          className="w-full text-xs border border-slate-200 rounded p-1.5 outline-none focus:border-indigo-600 font-medium"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Organisation *</label>
                        <input
                          type="text"
                          value={newExtPart.organization || ''}
                          onChange={(e) => setNewExtPart({ ...newExtPart, organization: e.target.value })}
                          className="w-full text-xs border border-slate-200 rounded p-1.5 outline-none focus:border-indigo-600 font-medium"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Fonction</label>
                        <input
                          type="text"
                          value={newExtPart.role_title || ''}
                          onChange={(e) => setNewExtPart({ ...newExtPart, role_title: e.target.value })}
                          className="w-full text-xs border border-slate-200 rounded p-1.5 outline-none focus:border-indigo-600"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={handleAddExternalParticipant}
                          className="w-full py-1.5 bg-indigo-700 hover:bg-indigo-800 text-white rounded text-xs font-bold transition"
                        >
                          + Ajouter
                        </button>
                      </div>
                    </div>

                    {/* Liste des participants externes */}
                    {formData.external_participants && formData.external_participants.length > 0 && (
                      <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                        {formData.external_participants.map((p) => (
                          <div
                            key={p.id}
                            className="flex justify-between items-center p-2 rounded bg-white border border-indigo-100 text-xs"
                          >
                            <div>
                              <span className="font-bold text-slate-800">{p.name}</span>
                              <span className="text-indigo-800 font-semibold ml-2">[{p.organization}]</span>
                              {p.role_title && <span className="text-slate-500 ml-1.5">&bull; {p.role_title}</span>}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveExternalParticipant(p.id)}
                              className="text-rose-600 hover:text-rose-800 font-bold text-sm px-2"
                              title="Retirer"
                            >
                              &times;
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. ORDRE DU JOUR & RAPPORT DE SÉANCE */}
                <div className="space-y-4">
                  <h4 className="text-xs font-bold text-teal-900 uppercase tracking-wider border-b border-teal-100 pb-1">
                    4. Ordre du Jour, Objectifs & Compte-Rendu / Rapport
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Objectifs */}
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                         Objectifs poursuivis
                      </label>
                      <textarea
                        rows={4}
                        placeholder=""
                        value={formData.objectives || ''}
                        onChange={(e) => setFormData({ ...formData, objectives: e.target.value })}
                        className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-medium"
                      />
                    </div>

                    {/* Ordre du jour (Agenda) : Saisie manuelle OU Pièce jointe */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="block font-semibold text-slate-700">
                           Ordre du jour (Agenda)
                        </label>
                        {/* Sélecteur de mode */}
                        <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[10px] font-bold">
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, agenda_mode: 'TEXT' }))}
                            className={`px-2 py-0.5 rounded transition ${
                              formData.agenda_mode !== 'ATTACHMENT' ? 'bg-white text-teal-900 shadow-2xs font-extrabold' : 'text-slate-500 hover:text-slate-800'
                            }`}
                          >
                            ️ Saisie texte
                          </button>
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, agenda_mode: 'ATTACHMENT' }))}
                            className={`px-2 py-0.5 rounded transition ${
                              formData.agenda_mode === 'ATTACHMENT' ? 'bg-white text-teal-900 shadow-2xs font-extrabold' : 'text-slate-500 hover:text-slate-800'
                            }`}
                          >
                             Pièce jointe
                          </button>
                        </div>
                      </div>

                      {/* Zone de texte de l'agenda */}
                      {formData.agenda_mode !== 'ATTACHMENT' && (
                        <textarea
                          rows={formData.agenda_attachment_name ? 2 : 4}
                          placeholder=""
                          value={formData.agenda || ''}
                          onChange={(e) => setFormData({ ...formData, agenda: e.target.value })}
                          className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-medium"
                        />
                      )}

                      {/* Zone d'attachement de fichier Agenda */}
                      <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 space-y-2">
                        {uploadProgress?.slot === 'agenda' ? (
                          <div className="space-y-1.5 py-1">
                            <div className="flex justify-between text-[10px] font-bold text-teal-900">
                              <span className="truncate pr-2">{uploadProgress.fileName}</span>
                              <span>{uploadProgress.percent}%</span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                              <div className="h-full bg-teal-600 transition-all duration-200" style={{ width: `${uploadProgress.percent}%` }} />
                            </div>
                            <span className="text-[10px] text-slate-500 block">{uploadProgress.stage}</span>
                          </div>
                        ) : formData.agenda_attachment_name ? (
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 truncate">
                              <span className="text-base text-teal-700">📎</span>
                              <div className="truncate">
                                <span className="font-bold text-slate-800 truncate block">
                                  {formData.agenda_attachment_name}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {formData.agenda_attachment_size_kb ? formatFileSize(formData.agenda_attachment_size_kb) : ''}
                                  {getSavingsPct(formData.agenda_attachment_size_kb, formData.agenda_attachment_original_size_kb) && (
                                    <span className="ml-1 text-emerald-700 font-bold">
                                      • Optimisé -{getSavingsPct(formData.agenda_attachment_size_kb, formData.agenda_attachment_original_size_kb)}%
                                    </span>
                                  )}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {hasAttachmentSource(formData.agenda_attachment_url, formData.agenda_attachment_chunk_ids) && (
                                <button
                                  type="button"
                                  disabled={Boolean(downloadingKey)}
                                  onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(formData, 'agenda'), 'view')}
                                  className="px-2 py-1 bg-teal-50 text-teal-800 border border-teal-200 rounded text-[10px] font-bold hover:bg-teal-100 disabled:opacity-50"
                                >
                                  Voir
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemoveClassicSlot('agenda')}
                                className="px-2 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[10px] font-bold hover:bg-rose-100"
                              >
                                Retirer
                              </button>
                            </div>
                          </div>
                        ) : (
                          <label className="flex items-center justify-center gap-2 p-2 border-2 border-dashed border-slate-300 rounded-lg cursor-pointer hover:bg-white hover:border-teal-600 transition text-slate-600 hover:text-teal-800">
                            <span className="text-sm">📎</span>
                            <span className="text-xs font-semibold">
                              Joindre l’agenda (Tous formats • Sans limite de taille)
                            </span>
                            <input
                              type="file"
                              disabled={Boolean(uploadProgress)}
                              onChange={handleAgendaFileUpload}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Compte-rendu synthétique de la séance */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                       Compte-rendu synthétique de la séance / Débats & Conclusions
                    </label>
                    <textarea
                      rows={4}
                      placeholder=""
                      value={formData.summary_report || ''}
                      onChange={(e) => setFormData({ ...formData, summary_report: e.target.value })}
                      className="w-full text-xs border border-slate-300 rounded p-2 outline-none focus:border-teal-700 font-medium"
                    />
                  </div>

                  {/* PIECES JOINTES : RAPPORT, PV, LISTE DE PRÉSENCE & PIÈCES ILLIMITÉES (+) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    {/* RAPPORT DE LA SÉANCE */}
                    <div className="bg-sky-50/60 p-3 rounded-xl border border-sky-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="block font-bold text-sky-950 text-xs flex items-center gap-1.5">
                          <span>📄</span>
                          <span>Rapport Complet de la Séance (Optionnel)</span>
                        </label>
                        <span className="text-[10px] text-sky-700 font-semibold">Tous formats</span>
                      </div>

                      {uploadProgress?.slot === 'report' ? (
                        <div className="p-2.5 bg-white rounded-lg border border-sky-300 space-y-1.5">
                          <div className="flex justify-between text-[10px] font-bold text-sky-900">
                            <span className="truncate pr-2">{uploadProgress.fileName}</span>
                            <span>{uploadProgress.percent}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-sky-100 rounded-full overflow-hidden">
                            <div className="h-full bg-sky-600 transition-all duration-200" style={{ width: `${uploadProgress.percent}%` }} />
                          </div>
                          <span className="text-[10px] text-slate-500 block">{uploadProgress.stage}</span>
                        </div>
                      ) : formData.report_attachment_name ? (
                        <div className="flex items-center justify-between gap-2 p-2 bg-white rounded-lg border border-sky-300 text-xs">
                          <div className="flex items-center gap-2 truncate">
                            <span className="text-base text-sky-700">📄</span>
                            <div className="truncate">
                              <span className="font-bold text-sky-950 truncate block">
                                {formData.report_attachment_name}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {formData.report_attachment_size_kb ? formatFileSize(formData.report_attachment_size_kb) : ''}
                                {getSavingsPct(formData.report_attachment_size_kb, formData.report_attachment_original_size_kb) && (
                                  <span className="ml-1 text-emerald-700 font-bold">
                                    • Optimisé -{getSavingsPct(formData.report_attachment_size_kb, formData.report_attachment_original_size_kb)}%
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {hasAttachmentSource(formData.report_attachment_url, formData.report_attachment_chunk_ids) && (
                              <button
                                type="button"
                                disabled={Boolean(downloadingKey)}
                                onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(formData, 'report'), 'view')}
                                className="px-2 py-1 bg-sky-100 text-sky-900 border border-sky-300 rounded text-[10px] font-bold hover:bg-sky-200 disabled:opacity-50"
                              >
                                Voir
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveClassicSlot('report')}
                              className="px-2 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[10px] font-bold hover:bg-rose-100"
                            >
                              Retirer
                            </button>
                          </div>
                        </div>
                      ) : (
                        <label className="flex items-center justify-center gap-2 p-2.5 bg-white border-2 border-dashed border-sky-300 rounded-lg cursor-pointer hover:bg-sky-100/50 transition text-sky-800">
                          <span className="text-sm">📎</span>
                          <span className="text-xs font-bold">
                            Joindre le fichier du Rapport (Sans limite de taille)
                          </span>
                          <input
                            type="file"
                            disabled={Boolean(uploadProgress)}
                            onChange={handleReportFileUpload}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>

                    {/* PROCÈS-VERBAL (PV) OFFICIEL SIGNÉ */}
                    <div className="bg-indigo-50/60 p-3 rounded-xl border border-indigo-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="block font-bold text-indigo-950 text-xs flex items-center gap-1.5">
                          <span>📜</span>
                          <span>PV Officiel Signé / Scanné (Optionnel)</span>
                        </label>
                        <span className="text-[10px] text-indigo-700 font-semibold">Preuve formelle</span>
                      </div>

                      {uploadProgress?.slot === 'pv' ? (
                        <div className="p-2.5 bg-white rounded-lg border border-indigo-300 space-y-1.5">
                          <div className="flex justify-between text-[10px] font-bold text-indigo-900">
                            <span className="truncate pr-2">{uploadProgress.fileName}</span>
                            <span>{uploadProgress.percent}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-indigo-100 rounded-full overflow-hidden">
                            <div className="h-full bg-indigo-600 transition-all duration-200" style={{ width: `${uploadProgress.percent}%` }} />
                          </div>
                          <span className="text-[10px] text-slate-500 block">{uploadProgress.stage}</span>
                        </div>
                      ) : formData.pv_attachment_name ? (
                        <div className="flex items-center justify-between gap-2 p-2 bg-white rounded-lg border border-indigo-300 text-xs">
                          <div className="flex items-center gap-2 truncate">
                            <span className="text-base text-indigo-700">📜</span>
                            <div className="truncate">
                              <span className="font-bold text-indigo-950 truncate block">
                                {formData.pv_attachment_name}
                              </span>
                              {formData.pv_attachment_size_kb && (
                                <span className="text-[10px] text-slate-400">
                                  {formatFileSize(formData.pv_attachment_size_kb)}
                                  {getSavingsPct(formData.pv_attachment_size_kb, formData.pv_attachment_original_size_kb) && (
                                    <span className="ml-1 text-emerald-700 font-bold">
                                      • Optimisé -{getSavingsPct(formData.pv_attachment_size_kb, formData.pv_attachment_original_size_kb)}%
                                    </span>
                                  )}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {hasAttachmentSource(formData.pv_attachment_url, formData.pv_attachment_chunk_ids) && (
                              <button
                                type="button"
                                disabled={Boolean(downloadingKey)}
                                onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(formData, 'pv'), 'view')}
                                className="px-2 py-1 bg-indigo-100 text-indigo-900 border border-indigo-300 rounded text-[10px] font-bold hover:bg-indigo-200 disabled:opacity-50"
                              >
                                Voir
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveClassicSlot('pv')}
                              className="px-2 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[10px] font-bold hover:bg-rose-100"
                            >
                              Retirer
                            </button>
                          </div>
                        </div>
                      ) : (
                        <label className="flex items-center justify-center gap-2 p-2.5 bg-white border-2 border-dashed border-indigo-300 rounded-lg cursor-pointer hover:bg-indigo-100/50 transition text-indigo-800">
                          <span className="text-sm">📎</span>
                          <span className="text-xs font-bold">
                            Joindre le PV signé scanné (Sans limite de taille)
                          </span>
                          <input
                            type="file"
                            disabled={Boolean(uploadProgress)}
                            onChange={handlePvFileUpload}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>

                    {/* LISTE DE PRÉSENCE / FEUILLE D'ÉMARGEMENT SIGNÉE */}
                    <div className="bg-teal-50/70 p-3 rounded-xl border border-teal-300 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="block font-bold text-teal-950 text-xs flex items-center gap-1.5">
                          <span>📋</span>
                          <span>Liste de Présence / Feuille d’Émargement Signée (Recommandé)</span>
                        </label>
                        <span className="text-[10px] text-teal-800 font-bold bg-teal-100 px-2 py-0.5 rounded">
                          Preuve d'effectivité
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600">
                        Chargez la feuille de présence émargée ou la liste officielle des signatures des participants (PDF, Word, Excel, Image — sans limite de taille) :
                      </p>

                      {uploadProgress?.slot === 'attendance' ? (
                        <div className="p-2.5 bg-white rounded-lg border border-teal-300 space-y-1.5">
                          <div className="flex justify-between text-[10px] font-bold text-teal-900">
                            <span className="truncate pr-2">{uploadProgress.fileName}</span>
                            <span>{uploadProgress.percent}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-teal-100 rounded-full overflow-hidden">
                            <div className="h-full bg-teal-600 transition-all duration-200" style={{ width: `${uploadProgress.percent}%` }} />
                          </div>
                          <span className="text-[10px] text-slate-500 block">{uploadProgress.stage}</span>
                        </div>
                      ) : formData.attendance_sheet_name ? (
                        <div className="flex items-center justify-between gap-2 p-2.5 bg-white rounded-lg border border-teal-300 text-xs">
                          <div className="flex items-center gap-2 truncate">
                            <span className="text-lg text-teal-700">📋</span>
                            <div className="truncate">
                              <span className="font-bold text-teal-950 truncate block">
                                {formData.attendance_sheet_name}
                              </span>
                              <span className="text-[10px] text-slate-500">
                                {formData.attendance_sheet_size_kb ? formatFileSize(formData.attendance_sheet_size_kb) : ''}
                                {getSavingsPct(formData.attendance_sheet_size_kb, formData.attendance_sheet_original_size_kb) && (
                                  <span className="ml-1 text-emerald-700 font-bold">
                                    • Optimisé -{getSavingsPct(formData.attendance_sheet_size_kb, formData.attendance_sheet_original_size_kb)}%
                                  </span>
                                )}
                                {formData.attendance_sheet_uploaded_at ? ` • Téléversé le ${formData.attendance_sheet_uploaded_at}` : ''}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {hasAttachmentSource(formData.attendance_sheet_url, formData.attendance_sheet_chunk_ids) && (
                              <button
                                type="button"
                                disabled={Boolean(downloadingKey)}
                                onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(formData, 'attendance'), 'view')}
                                className="px-2 py-1 bg-teal-100 text-teal-900 border border-teal-300 rounded text-[10px] font-bold hover:bg-teal-200 disabled:opacity-50"
                              >
                                📥 Voir
                              </button>
                            )}
                            <label className="cursor-pointer px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded text-[10px] font-bold">
                              Remplacer
                              <input
                                type="file"
                                disabled={Boolean(uploadProgress)}
                                onChange={handleAttendanceFileUpload}
                                className="hidden"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => handleRemoveClassicSlot('attendance')}
                              className="px-2 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[10px] font-bold hover:bg-rose-100"
                            >
                              ✕ Retirer
                            </button>
                          </div>
                        </div>
                      ) : (
                        <label className="flex items-center justify-center gap-2 p-3 bg-white border-2 border-dashed border-teal-300 rounded-lg cursor-pointer hover:bg-teal-100/60 transition text-teal-800 shadow-2xs">
                          <span className="text-base">📎</span>
                          <span className="text-xs font-bold">
                            Joindre la Liste de Présence / Feuille d’Émargement Signée (Sans limite de taille)
                          </span>
                          <input
                            type="file"
                            disabled={Boolean(uploadProgress)}
                            onChange={handleAttendanceFileUpload}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>

                    {/* AUTRES PIÈCES JOINTES & ANNEXES ILLIMITÉES (+) */}
                    <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-300 space-y-2.5 flex flex-col justify-between">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block font-bold text-emerald-950 text-xs flex items-center gap-1.5">
                            <span>📎</span>
                            <span>Autres Pièces Justificatives & Annexes</span>
                          </label>
                          <span className="text-[10px] text-emerald-800 font-bold bg-emerald-100 px-2 py-0.5 rounded shrink-0">
                            Illimité • Sans limite de taille
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Cliquez sur <strong>+</strong> pour ajouter autant de pièces que nécessaire (TDR, présentations PPT, annexes PDF/Excel, scans, photos HD, etc.).
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="Libellé optionnel (ex: Présentation atelier, TDR...)"
                          value={newExtraLabel}
                          onChange={(e) => setNewExtraLabel(e.target.value)}
                          disabled={Boolean(uploadProgress)}
                          className="flex-1 text-xs bg-white border border-emerald-200 rounded-lg px-2.5 py-2 outline-none focus:border-emerald-600"
                        />
                        <label
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-extrabold shadow-xs transition shrink-0 ${
                            uploadProgress
                              ? 'bg-emerald-300 text-white cursor-wait'
                              : 'bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer'
                          }`}
                          title="Ajouter une ou plusieurs pièces jointes (tous formats, sans limite de taille)"
                        >
                          <span className="text-base leading-none font-black">+</span>
                          <span>Ajouter</span>
                          <input
                            type="file"
                            multiple
                            disabled={Boolean(uploadProgress)}
                            onChange={handleExtraFilesUpload}
                            className="hidden"
                          />
                        </label>
                      </div>

                      {uploadProgress?.slot === 'extra' && (
                        <div className="p-2.5 bg-white rounded-lg border border-emerald-300 space-y-1.5">
                          <div className="flex justify-between text-[10px] font-bold text-emerald-900">
                            <span className="truncate pr-2">{uploadProgress.fileName}</span>
                            <span>{uploadProgress.percent}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-emerald-100 rounded-full overflow-hidden">
                            <div className="h-full bg-emerald-600 transition-all duration-200" style={{ width: `${uploadProgress.percent}%` }} />
                          </div>
                          <span className="text-[10px] text-slate-500 block">{uploadProgress.stage}</span>
                        </div>
                      )}
                    </div>

                    {/* LISTE DES PIÈCES COMPLÉMENTAIRES AJOUTÉES (PLEINE LARGEUR) */}
                    {formData.extra_attachments && formData.extra_attachments.length > 0 && (
                      <div className="sm:col-span-2 bg-white rounded-xl border border-emerald-200 p-3 space-y-2">
                        <div className="flex items-center justify-between border-b border-emerald-100 pb-1.5">
                          <span className="text-[11px] font-extrabold text-emerald-900 uppercase tracking-wide">
                            📎 Pièces complémentaires jointes ({formData.extra_attachments.length})
                          </span>
                          <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-md text-[10px] font-extrabold cursor-pointer transition">
                            <span className="text-sm leading-none">+</span>
                            <span>Ajouter d&apos;autres pièces</span>
                            <input
                              type="file"
                              multiple
                              disabled={Boolean(uploadProgress)}
                              onChange={handleExtraFilesUpload}
                              className="hidden"
                            />
                          </label>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {formData.extra_attachments.map((att, idx) => {
                            const savings = getSavingsPct(att.file_size_kb, att.original_size_kb);
                            return (
                              <div
                                key={att.id}
                                className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-extrabold text-[9px] uppercase shrink-0">
                                    {att.file_type}
                                  </span>
                                  <div className="min-w-0">
                                    <span className="font-bold text-slate-800 truncate block" title={att.file_name}>
                                      {idx + 1}. {att.label ? `${att.label} — ` : ''}{att.file_name}
                                    </span>
                                    <span className="text-[10px] text-slate-500 block">
                                      {formatFileSize(att.file_size_kb)}
                                      {savings && (
                                        <span className="ml-1 text-emerald-700 font-bold">
                                          • Optimisé -{savings}%
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    disabled={Boolean(downloadingKey)}
                                    onClick={() => handleOpenStoredAttachment(att, 'view')}
                                    className="px-2 py-1 bg-teal-50 text-teal-800 border border-teal-200 rounded text-[10px] font-bold hover:bg-teal-100 disabled:opacity-50"
                                  >
                                    Voir
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveExtraAttachment(att)}
                                    className="px-2 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[10px] font-bold hover:bg-rose-100"
                                    title="Retirer cette pièce"
                                  >
                                    ✕
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* 5. DÉCISIONS & ACTIONS */}
                <div className="space-y-3 p-4 bg-emerald-50/50 rounded-xl border border-emerald-200">
                  <h4 className="text-xs font-bold text-emerald-900 uppercase tracking-wider border-b border-emerald-200 pb-1">
                    5. Décisions Prises, Recommandations & Actions à Mener
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-white p-2.5 rounded-lg border border-emerald-200">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Description de la décision / recommandation *</label>
                      <input
                        type="text"
                        value={newDecision.description || ''}
                        onChange={(e) => setNewDecision({ ...newDecision, description: e.target.value })}
                        className="w-full text-xs border border-slate-200 rounded p-1.5 outline-none focus:border-emerald-600 font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Responsable désigné</label>
                      <input
                        type="text"
                        value={newDecision.responsible || ''}
                        onChange={(e) => setNewDecision({ ...newDecision, responsible: e.target.value })}
                        className="w-full text-xs border border-slate-200 rounded p-1.5 outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="flex flex-col">
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Échéance</label>
                      <div className="flex space-x-1">
                        <input
                          type="date"
                          value={newDecision.deadline || ''}
                          onChange={(e) => setNewDecision({ ...newDecision, deadline: e.target.value })}
                          className="w-full text-xs border border-slate-200 rounded p-1.5 outline-none focus:border-emerald-600"
                        />
                        <button
                          type="button"
                          onClick={handleAddDecision}
                          className="px-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-xs font-bold shrink-0"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>

                  {formData.decisions && formData.decisions.length > 0 && (
                    <div className="space-y-1.5">
                      {formData.decisions.map((d) => (
                        <div key={d.id} className="flex justify-between items-center p-2 rounded bg-white border border-emerald-100 text-xs">
                          <div>
                            <span className="font-bold text-slate-800">{d.description}</span>
                            <span className="text-emerald-800 ml-2 font-medium">[Resp: {d.responsible}]</span>
                            {d.deadline && <span className="text-slate-500 ml-1.5">&bull; Échéance: {d.deadline}</span>}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveDecision(d.id)}
                            className="text-rose-600 hover:text-rose-800 font-bold text-sm px-2"
                          >
                            &times;
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 6. PHOTOS & JUSTIFICATIFS DE LA SÉANCE */}
                <div className="space-y-3 p-4 bg-amber-50/50 rounded-xl border border-amber-200">
                  <h4 className="text-xs font-bold text-amber-900 uppercase tracking-wider border-b border-amber-200 pb-1">
                    6. Photos & Justificatifs Visuels de la Séance
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-white p-2.5 rounded-lg border border-amber-200">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">URL de l&apos;image (ou utilisez le bouton ci-dessous)</label>
                      <input
                        type="url"
                        value={newPhotoUrl}
                        onChange={(e) => setNewPhotoUrl(e.target.value)}
                        className="w-full text-xs border border-slate-200 rounded p-1.5 outline-none focus:border-amber-600 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Légende de la photo</label>
                      <input
                        type="text"
                        value={newPhotoCaption}
                        onChange={(e) => setNewPhotoCaption(e.target.value)}
                        className="w-full text-xs border border-slate-200 rounded p-1.5 outline-none focus:border-amber-600"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-2">
                      <label className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 rounded text-xs font-semibold cursor-pointer hover:bg-slate-50 transition">
                        <span> Charger un fichier image depuis le disque</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoFileUpload}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleAddPhoto}
                        className="px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-bold transition"
                      >
                        + Ajouter l’URL
                      </button>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      {formData.photos?.length || 0} photo(s) attachée(s)
                    </span>
                  </div>

                  {formData.photos && formData.photos.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                      {formData.photos.map((p) => (
                        <div key={p.id} className="relative group rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-video">
                          <img src={p.url} alt={p.caption} className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-slate-900/60 opacity-0 group-hover:opacity-100 transition p-2 flex flex-col justify-between text-white text-[10px]">
                            <span className="line-clamp-2">{p.caption}</span>
                            <button
                              type="button"
                              onClick={() => handleRemovePhoto(p.id)}
                              className="self-end px-2 py-0.5 bg-rose-600 rounded text-white font-bold"
                            >
                              Retirer
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Boutons actions modal */}
                <div className="pt-4 border-t border-slate-200 flex justify-end space-x-3">
                  <button
                    type="button"
                    disabled={isSaving || Boolean(uploadProgress)}
                    onClick={() => setFormModalOpen(false)}
                    className="px-4 py-2 border border-slate-300 text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-100 transition disabled:opacity-50"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving || Boolean(uploadProgress)}
                    className="px-5 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold shadow-sm transition disabled:opacity-60 disabled:cursor-wait"
                  >
                    {uploadProgress
                      ? `Transfert de fichier (${uploadProgress.percent}%)...`
                      : isSaving
                        ? 'Enregistrement et synchronisation...'
                        : editingMeeting
                          ? 'Enregistrer les Modifications'
                          : 'Enregistrer la Séance'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL CONSULTATION DÉTAILLÉE DU PROCÈS-VERBAL (PV) */}
        {viewModalMeeting && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full my-6 overflow-hidden border border-slate-200">
              
              {/* Header PV */}
              <div className="bg-gradient-to-r from-teal-900 to-slate-900 p-5 text-white flex justify-between items-start">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <span className="text-[10px] uppercase font-bold bg-white/20 px-2 py-0.5 rounded">
                      Fiche Officielle de Séance
                    </span>
                    <span className="text-[10px] uppercase font-bold bg-teal-500/30 text-teal-200 px-2 py-0.5 rounded">
                      {MEETING_TYPE_LABELS[viewModalMeeting.meeting_type]?.label}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold mt-1">
                    {viewModalMeeting.title}
                  </h3>
                </div>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => handleExportSingleMeetingPdf(viewModalMeeting)}
                    className="px-3 py-1 bg-white/20 hover:bg-white/30 text-white rounded text-xs font-bold transition flex items-center space-x-1"
                  >
                    <span></span>
                    <span>Télécharger PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewModalMeeting(null)}
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white text-lg font-bold"
                  >
                    &times;
                  </button>
                </div>
              </div>

              {/* Contenu PV */}
              <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto text-xs text-slate-800">
                
                {/* Cartouche */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Date & Horaires :</span>
                    <span className="font-bold text-slate-900">{formatMeetingDate(viewModalMeeting)}</span>
                    <span className="text-slate-500 block text-[11px]">{viewModalMeeting.start_time} - {viewModalMeeting.end_time}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Modalité & Format :</span>
                    <span className="font-bold text-slate-900">{FORMAT_LABELS[viewModalMeeting.format]?.label}</span>
                    <span className="text-slate-500 block text-[11px] truncate">
                      {viewModalMeeting.format === 'EN_LIGNE' ? 'Visioconférence' : (viewModalMeeting.location || 'Sur site')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Jalon Lié :</span>
                    <span className="font-bold text-slate-900">Jalon {viewModalMeeting.milestone || 'Transversal'}</span>
                    <span className="text-slate-500 block text-[11px]">{viewModalMeeting.work_plan_code || 'Activité transversale'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Initiative & Modérateur :</span>
                    {viewModalMeeting.organization_type === 'EXTERNAL' || viewModalMeeting.organizing_structure ? (
                      <>
                        <span className="font-bold text-amber-900 block truncate" title={viewModalMeeting.organizing_structure}>
                           {viewModalMeeting.organizing_structure || 'Autre structure'}
                        </span>
                        <span className="text-slate-500 block text-[11px] truncate">
                          Point focal : {viewModalMeeting.organizer_name}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-bold text-teal-900 block">️ SaniNova</span>
                        <span className="text-slate-500 block text-[11px] truncate">
                          Modérateur : {viewModalMeeting.organizer_name}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Lien Visio si en ligne */}
                {viewModalMeeting.format !== 'PRESENTIEL' && viewModalMeeting.online_link && (
                  <div className="p-3 bg-sky-50 rounded-lg border border-sky-200 flex justify-between items-center">
                    <div>
                      <span className="font-bold text-sky-900 block text-xs">Lien de la visioconférence :</span>
                      <span className="font-mono text-[11px] text-sky-700 truncate max-w-lg block">{viewModalMeeting.online_link}</span>
                    </div>
                    <a
                      href={viewModalMeeting.online_link}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded text-xs font-bold transition shrink-0"
                    >
                      Rejoindre la visio 
                    </a>
                  </div>
                )}

                {/* Objectifs & Agenda */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-2">
                    <h4 className="font-bold text-teal-900 uppercase text-xs border-b border-slate-100 pb-1">
                       Objectifs Poursuivis
                    </h4>
                    <p className="text-slate-700 leading-relaxed whitespace-pre-line">
                      {viewModalMeeting.objectives || 'Non spécifiés.'}
                    </p>
                  </div>

                  <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-2">
                    <h4 className="font-bold text-teal-900 uppercase text-xs border-b border-slate-100 pb-1">
                       Ordre du Jour (Agenda)
                    </h4>
                    {viewModalMeeting.agenda && (
                      <p className="text-slate-700 leading-relaxed whitespace-pre-line mb-2">
                        {viewModalMeeting.agenda}
                      </p>
                    )}
                    {viewModalMeeting.agenda_attachment_name && (
                      <div className="p-2.5 bg-teal-50 rounded-lg border border-teal-200 flex items-center justify-between gap-2">
                        <div className="flex items-center space-x-2 text-teal-950 font-bold truncate">
                          <span>📎</span>
                          <span className="truncate">{viewModalMeeting.agenda_attachment_name}</span>
                          {viewModalMeeting.agenda_attachment_size_kb && (
                            <span className="text-[10px] text-teal-700 font-normal">
                              ({formatFileSize(viewModalMeeting.agenda_attachment_size_kb)})
                            </span>
                          )}
                        </div>
                        {hasAttachmentSource(viewModalMeeting.agenda_attachment_url, viewModalMeeting.agenda_attachment_chunk_ids) && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={Boolean(downloadingKey)}
                              onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(viewModalMeeting, 'agenda'), 'view')}
                              className="px-2 py-1 bg-white text-teal-800 border border-teal-300 rounded text-xs font-bold hover:bg-teal-100 transition disabled:opacity-50"
                            >
                              Voir
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(downloadingKey)}
                              onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(viewModalMeeting, 'agenda'), 'download')}
                              className="px-2.5 py-1 bg-teal-800 text-white rounded text-xs font-bold hover:bg-teal-900 transition disabled:opacity-50"
                            >
                              Télécharger
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    {!viewModalMeeting.agenda && !viewModalMeeting.agenda_attachment_name && (
                      <p className="text-slate-400 italic">Non spécifié.</p>
                    )}
                  </div>
                </div>

                {/* Compte-rendu détaillé & Documents */}
                <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-3">
                  <h4 className="font-bold text-teal-900 uppercase text-xs border-b border-slate-100 pb-1">
                     Compte-Rendu des Échanges & Documents Rattachés
                  </h4>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-line text-xs">
                    {viewModalMeeting.summary_report || 'En cours de rédaction.'}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
                    {/* Rapport de séance */}
                    {viewModalMeeting.report_attachment_name && (
                      <div className="p-3 bg-sky-50 rounded-lg border border-sky-200 flex items-center justify-between gap-2">
                        <div className="truncate">
                          <span className="text-[10px] font-bold text-sky-800 uppercase block">Rapport de Séance :</span>
                          <span className="font-bold text-sky-950 truncate block text-xs">
                             {viewModalMeeting.report_attachment_name}
                          </span>
                          {viewModalMeeting.report_attachment_size_kb && (
                            <span className="text-[10px] text-sky-700 block">
                              {formatFileSize(viewModalMeeting.report_attachment_size_kb)}
                            </span>
                          )}
                        </div>
                        {hasAttachmentSource(viewModalMeeting.report_attachment_url, viewModalMeeting.report_attachment_chunk_ids) && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={Boolean(downloadingKey)}
                              onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(viewModalMeeting, 'report'), 'view')}
                              className="px-2 py-1 bg-white text-sky-800 border border-sky-300 rounded text-xs font-bold hover:bg-sky-100 disabled:opacity-50"
                            >
                              Voir
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(downloadingKey)}
                              onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(viewModalMeeting, 'report'), 'download')}
                              className="px-2.5 py-1 bg-sky-700 text-white rounded text-xs font-bold hover:bg-sky-800 disabled:opacity-50"
                            >
                              Télécharger
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* PV officiel */}
                    {viewModalMeeting.pv_attachment_name && (
                      <div className="p-3 bg-indigo-50 rounded-lg border border-indigo-200 flex items-center justify-between gap-2">
                        <div className="truncate">
                          <span className="text-[10px] font-bold text-indigo-800 uppercase block">PV Officiel Signé :</span>
                          <span className="font-bold text-indigo-950 truncate block text-xs">
                             {viewModalMeeting.pv_attachment_name}
                          </span>
                          {viewModalMeeting.pv_attachment_size_kb && (
                            <span className="text-[10px] text-indigo-700 block">
                              {formatFileSize(viewModalMeeting.pv_attachment_size_kb)}
                            </span>
                          )}
                        </div>
                        {hasAttachmentSource(viewModalMeeting.pv_attachment_url, viewModalMeeting.pv_attachment_chunk_ids) && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={Boolean(downloadingKey)}
                              onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(viewModalMeeting, 'pv'), 'view')}
                              className="px-2 py-1 bg-white text-indigo-800 border border-indigo-300 rounded text-xs font-bold hover:bg-indigo-100 disabled:opacity-50"
                            >
                              Voir
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(downloadingKey)}
                              onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(viewModalMeeting, 'pv'), 'download')}
                              className="px-2.5 py-1 bg-indigo-700 text-white rounded text-xs font-bold hover:bg-indigo-800 disabled:opacity-50"
                            >
                              Télécharger
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Liste de présence / feuille d'émargement signée */}
                    {viewModalMeeting.attendance_sheet_name && (
                      <div className="p-3 bg-teal-50 rounded-lg border border-teal-200 flex items-center justify-between gap-2">
                        <div className="truncate">
                          <span className="text-[10px] font-bold text-teal-800 uppercase block">Liste d'Émargement :</span>
                          <span className="font-bold text-teal-950 truncate block text-xs">
                            📋 {viewModalMeeting.attendance_sheet_name}
                          </span>
                          {viewModalMeeting.attendance_sheet_size_kb && (
                            <span className="text-[10px] text-teal-700 block">
                              {formatFileSize(viewModalMeeting.attendance_sheet_size_kb)}
                            </span>
                          )}
                        </div>
                        {hasAttachmentSource(viewModalMeeting.attendance_sheet_url, viewModalMeeting.attendance_sheet_chunk_ids) && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={Boolean(downloadingKey)}
                              onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(viewModalMeeting, 'attendance'), 'view')}
                              className="px-2 py-1 bg-white text-teal-800 border border-teal-300 rounded text-xs font-bold hover:bg-teal-100 disabled:opacity-50"
                            >
                              Voir
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(downloadingKey)}
                              onClick={() => handleOpenStoredAttachment(buildClassicDescriptor(viewModalMeeting, 'attendance'), 'download')}
                              className="px-2.5 py-1 bg-teal-800 text-white rounded text-xs font-bold hover:bg-teal-900 disabled:opacity-50"
                            >
                              Télécharger
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Pièces complémentaires & annexes */}
                  {viewModalMeeting.extra_attachments && viewModalMeeting.extra_attachments.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <span className="text-[11px] font-bold text-emerald-900 uppercase block">
                        📎 Autres Pièces Jointes & Annexes ({viewModalMeeting.extra_attachments.length})
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {viewModalMeeting.extra_attachments.map((att) => (
                          <div
                            key={att.id}
                            className="p-2.5 bg-emerald-50/70 rounded-lg border border-emerald-200 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-extrabold text-[9px] uppercase shrink-0">
                                  {att.file_type}
                                </span>
                                <span className="font-bold text-emerald-950 truncate block text-xs" title={att.file_name}>
                                  {att.label ? `${att.label} — ` : ''}{att.file_name}
                                </span>
                              </div>
                              <span className="text-[10px] text-emerald-700 block mt-0.5">
                                {formatFileSize(att.file_size_kb)}
                                {att.uploaded_at ? ` • ${att.uploaded_at}` : ''}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={Boolean(downloadingKey)}
                                onClick={() => handleOpenStoredAttachment(att, 'view')}
                                className="px-2 py-1 bg-white text-emerald-800 border border-emerald-300 rounded text-xs font-bold hover:bg-emerald-100 disabled:opacity-50"
                              >
                                Voir
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(downloadingKey)}
                                onClick={() => handleOpenStoredAttachment(att, 'download')}
                                className="px-2.5 py-1 bg-emerald-700 text-white rounded text-xs font-bold hover:bg-emerald-800 disabled:opacity-50"
                              >
                                Télécharger
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Décisions & Actions */}
                {viewModalMeeting.decisions && viewModalMeeting.decisions.length > 0 && (
                  <div className="p-4 bg-emerald-50/40 rounded-xl border border-emerald-200 space-y-3">
                    <h4 className="font-bold text-emerald-900 uppercase text-xs">
                       Décisions, Recommandations & Plan d’Action
                    </h4>
                    <div className="space-y-1.5">
                      {viewModalMeeting.decisions.map((d, idx) => (
                        <div key={d.id} className="p-2.5 rounded bg-white border border-emerald-100 flex justify-between items-center text-xs">
                          <div>
                            <span className="font-bold text-slate-800">{idx + 1}. {d.description}</span>
                            <span className="text-emerald-800 ml-2 font-medium">[Resp: {d.responsible}]</span>
                            {d.deadline && <span className="text-slate-500 ml-2">&bull; Échéance: {d.deadline}</span>}
                          </div>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            d.status === 'FAIT' ? 'bg-emerald-100 text-emerald-800' : (d.status === 'EN_COURS' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700')
                          }`}>
                            {d.status === 'FAIT' ? 'Réalisé' : (d.status === 'EN_COURS' ? 'En cours' : 'À faire')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Émargement Participants */}
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <h4 className="font-bold text-slate-800 uppercase text-xs">
                     Émargement des Participants
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <span className="font-bold text-teal-900 block mb-1">Membres Équipe SaniNova :</span>
                      <ul className="space-y-1">
                        {(viewModalMeeting.internal_participants_ids || []).map(id => {
                          const u = users.find(user => user.id === id);
                          return (
                            <li key={id} className="flex items-center space-x-2 text-slate-700">
                              <span className="text-teal-700 font-bold">&bull;</span>
                              <span>{u ? u.full_name : id}</span>
                              <span className="text-[10px] text-slate-400 font-mono">({u?.title})</span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div>
                      <span className="font-bold text-indigo-900 block mb-1">Partenaires Extérieurs :</span>
                      {(viewModalMeeting.external_participants || []).length === 0 ? (
                        <span className="text-slate-400 italic">Aucun participant extérieur</span>
                      ) : (
                        <ul className="space-y-1">
                          {viewModalMeeting.external_participants.map(p => (
                            <li key={p.id} className="flex items-center space-x-2 text-slate-700">
                              <span className="text-indigo-700 font-bold">&bull;</span>
                              <span className="font-medium">{p.name}</span>
                              <span className="text-[10px] text-indigo-800 font-bold">[{p.organization}]</span>
                              {p.role_title && <span className="text-[10px] text-slate-400">- {p.role_title}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>

                {/* Photos */}
                {viewModalMeeting.photos && viewModalMeeting.photos.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="font-bold text-slate-800 uppercase text-xs">
                       Photothèque de la Séance
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {viewModalMeeting.photos.map(p => (
                        <div
                          key={p.id}
                          onClick={() => setPreviewPhoto(p)}
                          className="group relative rounded-xl overflow-hidden border border-slate-200 cursor-pointer shadow-2xs aspect-video"
                        >
                          <img src={p.url} alt={p.caption} className="w-full h-full object-cover group-hover:scale-105 transition" />
                          <div className="absolute inset-x-0 bottom-0 bg-slate-900/70 p-1.5 text-white text-[10px] truncate">
                            {p.caption}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-between items-center">
                <span className="text-[11px] text-slate-500">
                  Document officiel archivé sous le code réf : {viewModalMeeting.id}
                </span>
                <button
                  type="button"
                  onClick={() => setViewModalMeeting(null)}
                  className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-lg text-xs font-semibold transition"
                >
                  Fermer
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL CONFIRMATION SUPPRESSION */}
        {deleteConfirmId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-5 space-y-4 text-center">
              <span className="text-3xl block">️</span>
              <h3 className="font-bold text-sm text-slate-900">Confirmer la suppression</h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Êtes-vous sûr de vouloir supprimer définitivement cette séance et l’ensemble de ses décisions et procès-verbaux ?
              </p>
              <div className="flex justify-center space-x-2 pt-2">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setDeleteConfirmId(null)}
                  className="px-4 py-1.5 border border-slate-300 text-slate-700 rounded text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={async () => {
                    if (!deleteConfirmId || isDeleting) return;
                    setIsDeleting(true);
                    try {
                      const ok = await deleteMeeting(deleteConfirmId);
                      setDeleteConfirmId(null);
                      if (ok) {
                        setSyncFeedback({
                          type: 'success',
                          text: 'Séance supprimée définitivement sur tous les postes.',
                        });
                        setTimeout(() => {
                          setSyncFeedback(prev => (prev?.type === 'success' ? null : prev));
                        }, 6000);
                      } else {
                        setSyncFeedback({
                          type: 'warning',
                          text: 'Supprimée localement, en attente de synchronisation serveur (réseau). Nouvelle tentative automatique en cours.',
                        });
                      }
                    } finally {
                      setIsDeleting(false);
                    }
                  }}
                  className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded text-xs font-bold disabled:opacity-60 disabled:cursor-wait"
                >
                  {isDeleting ? 'Suppression...' : 'Supprimer'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL LIGHTBOX PHOTO PLEIN ÉCRAN */}
        {previewPhoto && (
          <div
            onClick={() => setPreviewPhoto(null)}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs cursor-pointer"
          >
            <div className="max-w-3xl w-full bg-slate-900 rounded-2xl overflow-hidden shadow-2xl p-2 space-y-2">
              <div className="aspect-video w-full overflow-hidden rounded-xl bg-black flex items-center justify-center">
                <img src={previewPhoto.url} alt={previewPhoto.caption} className="max-h-[75vh] w-auto object-contain" />
              </div>
              <div className="p-3 text-white flex justify-between items-center text-xs">
                <span>{previewPhoto.caption}</span>
                <span className="text-slate-400 text-[10px]">Cliquez n’importe où pour fermer</span>
              </div>
            </div>
          </div>
        )}

      </div>
    </ModuleGuard>
  );
}

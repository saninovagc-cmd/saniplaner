'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useApp } from '@/context/AppContext';
import {
  DocumentFileType,
  MilestoneType,
  PeriodicReportFileAttachment,
  PeriodicReportPeriodicity,
  PeriodicReportRecord,
  isReadOnlyRole,
} from '@/types';
import {
  detectDocumentFileType,
  formatFileSize,
  uploadOptimizedDocument,
  fetchDocumentBlob,
  deleteDocumentStorage,
} from '@/lib/document-storage';
import {
  Upload,
  Eye,
  Download,
  Trash2,
  Edit3,
  Paperclip,
  Calendar,
  Search,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  Film,
  Music,
  Archive,
  File as FileIcon,
  Plus,
  Sparkles,
  FolderOpen,
} from 'lucide-react';

const PERIODICITY_META: Record<
  PeriodicReportPeriodicity,
  { label: string; plural: string; badge: string; accent: string }
> = {
  MENSUEL: {
    label: 'Mensuel',
    plural: 'Mensuels',
    badge: 'bg-teal-50 text-teal-800 border-teal-200',
    accent: 'border-l-teal-700',
  },
  TRIMESTRIEL: {
    label: 'Trimestriel',
    plural: 'Trimestriels',
    badge: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    accent: 'border-l-indigo-700',
  },
  SEMESTRIEL: {
    label: 'Semestriel',
    plural: 'Semestriels',
    badge: 'bg-purple-50 text-purple-800 border-purple-200',
    accent: 'border-l-purple-700',
  },
  ANNUEL: {
    label: 'Annuel',
    plural: 'Annuels',
    badge: 'bg-amber-50 text-amber-900 border-amber-200',
    accent: 'border-l-amber-600',
  },
};

const PERIOD_OPTIONS: Record<PeriodicReportPeriodicity, { key: string; label: string }[]> = {
  MENSUEL: [
    { key: '2026-10', label: 'Octobre 2026' },
    { key: '2026-11', label: 'Novembre 2026' },
    { key: '2026-12', label: 'Décembre 2026' },
    { key: '2027-01', label: 'Janvier 2027' },
    { key: '2027-02', label: 'Février 2027' },
    { key: '2027-03', label: 'Mars 2027' },
    { key: '2027-04', label: 'Avril 2027' },
    { key: '2027-05', label: 'Mai 2027' },
    { key: '2027-06', label: 'Juin 2027' },
    { key: '2027-07', label: 'Juillet 2027' },
    { key: '2027-08', label: 'Août 2027' },
    { key: '2027-09', label: 'Septembre 2027' },
  ],
  TRIMESTRIEL: [
    { key: 'T1-FY27', label: 'Trimestre 1 (Oct – Déc 2026)' },
    { key: 'T2-FY27', label: 'Trimestre 2 (Jan – Mar 2027)' },
    { key: 'T3-FY27', label: 'Trimestre 3 (Avr – Juin 2027)' },
    { key: 'T4-FY27', label: 'Trimestre 4 (Juil – Sep 2027)' },
  ],
  SEMESTRIEL: [
    { key: 'S1-FY27', label: 'Semestre 1 (Oct 2026 – Mar 2027)' },
    { key: 'S2-FY27', label: 'Semestre 2 (Avr – Sep 2027)' },
  ],
  ANNUEL: [
    { key: 'FY2026-2027', label: 'Année Fiscale FY2026-2027 (Oct 2026 – Sep 2027)' },
    { key: '2026', label: 'Année Civile 2026' },
    { key: '2027', label: 'Année Civile 2027' },
  ],
};

const FILE_TYPE_BADGE: Record<DocumentFileType, string> = {
  PDF: 'bg-rose-50 text-rose-800 border-rose-200',
  WORD: 'bg-blue-50 text-blue-800 border-blue-200',
  EXCEL: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  POWERPOINT: 'bg-orange-50 text-orange-800 border-orange-200',
  IMAGE: 'bg-purple-50 text-purple-800 border-purple-200',
  VIDEO: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  AUDIO: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  ARCHIVE: 'bg-amber-50 text-amber-900 border-amber-200',
  TEXT: 'bg-slate-100 text-slate-800 border-slate-300',
  AUTRE: 'bg-slate-100 text-slate-700 border-slate-200',
};

const STATUS_BADGE: Record<PeriodicReportRecord['status'], { label: string; cls: string }> = {
  BROUILLON: { label: 'Brouillon', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
  SOUMIS: { label: 'Soumis / Officiel', cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  VALIDE: { label: 'Validé Direction', cls: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
};

function renderFileIcon(type: DocumentFileType, className = 'w-4 h-4') {
  switch (type) {
    case 'EXCEL':
      return <FileSpreadsheet className={className} />;
    case 'IMAGE':
      return <ImageIcon className={className} />;
    case 'VIDEO':
      return <Film className={className} />;
    case 'AUDIO':
      return <Music className={className} />;
    case 'ARCHIVE':
      return <Archive className={className} />;
    case 'PDF':
    case 'WORD':
    case 'POWERPOINT':
    case 'TEXT':
      return <FileText className={className} />;
    default:
      return <FileIcon className={className} />;
  }
}

interface PreviewModalState {
  file: PeriodicReportFileAttachment;
  reportTitle: string;
  loading: boolean;
  progress: number;
  error: string | null;
  objectUrl: string | null;
  textContent: string | null;
  excelSheets: { name: string; rows: string[][] }[] | null;
  activeSheetIdx: number;
}

export default function PeriodicReportsSection() {
  const {
    periodicReports,
    addPeriodicReport,
    updatePeriodicReport,
    deletePeriodicReport,
    currentUser,
  } = useApp();

  const isReadOnly = isReadOnlyRole(currentUser);
  const isDirection = currentUser?.role === 'direction' || Boolean(currentUser?.is_super_admin);

  // Filters
  const [filterPeriodicity, setFilterPeriodicity] = useState<'ALL' | PeriodicReportPeriodicity>('ALL');
  const [filterPeriodKey, setFilterPeriodKey] = useState<string>('ALL');
  const [filterMilestone, setFilterMilestone] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Feedback toast
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modal Create / Edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReport, setEditingReport] = useState<PeriodicReportRecord | null>(null);
  const [formPeriodicity, setFormPeriodicity] = useState<PeriodicReportPeriodicity>('MENSUEL');
  const [formPeriodKey, setFormPeriodKey] = useState<string>('2026-11');
  const [formMilestone, setFormMilestone] = useState<MilestoneType>('TRANSVERSAL');
  const [formTitle, setFormTitle] = useState<string>('');
  const [formSummary, setFormSummary] = useState<string>('');
  const [formStatus, setFormStatus] = useState<PeriodicReportRecord['status']>('SOUMIS');

  // Main report file & supporting attachments (existing + newly queued)
  const [existingMainReport, setExistingMainReport] = useState<PeriodicReportFileAttachment | null>(null);
  const [newMainFile, setNewMainFile] = useState<File | null>(null);
  const [existingAttachments, setExistingAttachments] = useState<PeriodicReportFileAttachment[]>([]);
  const [removedAttachments, setRemovedAttachments] = useState<PeriodicReportFileAttachment[]>([]);
  const [newAttachmentFiles, setNewAttachmentFiles] = useState<File[]>([]);

  const [isSaving, setIsSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState(0);
  const [saveStage, setSaveStage] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);

  const mainFileInputRef = useRef<HTMLInputElement>(null);
  const extraFilesInputRef = useRef<HTMLInputElement>(null);

  // Download progress state
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [downloadPct, setDownloadPct] = useState(0);

  // Preview state
  const [preview, setPreview] = useState<PreviewModalState | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<PeriodicReportRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 5500);
  };

  const closePreview = () => {
    if (preview?.objectUrl) URL.revokeObjectURL(preview.objectUrl);
    setPreview(null);
  };

  useEffect(() => {
    return () => {
      if (preview?.objectUrl) URL.revokeObjectURL(preview.objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canManageReport = (rep: PeriodicReportRecord): boolean => {
    if (isReadOnly || !currentUser) return false;
    if (isDirection) return true;
    if (rep.uploaded_by_id && rep.uploaded_by_id === currentUser.id) return true;
    return rep.uploaded_by === currentUser.full_name;
  };

  // Counts by periodicity
  const countsByPeriodicity = useMemo(() => {
    const counts = { ALL: 0, MENSUEL: 0, TRIMESTRIEL: 0, SEMESTRIEL: 0, ANNUEL: 0 };
    (periodicReports || []).forEach((r) => {
      if (!r) return;
      counts.ALL += 1;
      if (counts[r.periodicity] !== undefined) counts[r.periodicity] += 1;
    });
    return counts;
  }, [periodicReports]);

  // Dynamic period dropdown options for filter bar
  const availableFilterPeriods = useMemo(() => {
    if (filterPeriodicity !== 'ALL') {
      return PERIOD_OPTIONS[filterPeriodicity];
    }
    const seen = new Map<string, string>();
    (periodicReports || []).forEach((r) => {
      if (r?.period_key) seen.set(r.period_key, r.period_label);
    });
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [filterPeriodicity, periodicReports]);

  // Filtered list
  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (periodicReports || []).filter((rep) => {
      if (!rep) return false;
      if (filterPeriodicity !== 'ALL' && rep.periodicity !== filterPeriodicity) return false;
      if (filterPeriodKey !== 'ALL' && rep.period_key !== filterPeriodKey) return false;
      if (filterMilestone !== 'ALL' && rep.milestone !== filterMilestone) return false;
      if (filterStatus !== 'ALL' && rep.status !== filterStatus) return false;
      if (q) {
        const matchMain = (rep.main_report?.file_name || '').toLowerCase().includes(q);
        const matchAtt = (rep.attachments || []).some(
          (a) => (a.file_name || '').toLowerCase().includes(q) || (a.label || '').toLowerCase().includes(q)
        );
        const matchMeta =
          (rep.title || '').toLowerCase().includes(q) ||
          (rep.period_label || '').toLowerCase().includes(q) ||
          (rep.uploaded_by || '').toLowerCase().includes(q) ||
          (rep.summary || '').toLowerCase().includes(q);
        if (!matchMain && !matchAtt && !matchMeta) return false;
      }
      return true;
    });
  }, [periodicReports, filterPeriodicity, filterPeriodKey, filterMilestone, filterStatus, searchQuery]);

  const buildDefaultTitle = (per: PeriodicReportPeriodicity, key: string): string => {
    const opt = PERIOD_OPTIONS[per].find((o) => o.key === key);
    const label = opt?.label || key;
    return `Rapport ${PERIODICITY_META[per].label} d'Activités — ${label}`;
  };

  const openCreateModal = (defaultPeriodicity?: PeriodicReportPeriodicity) => {
    const per = defaultPeriodicity || (filterPeriodicity !== 'ALL' ? filterPeriodicity : 'MENSUEL');
    const firstPeriodKey = PERIOD_OPTIONS[per][per === 'MENSUEL' ? 1 : 0]?.key || PERIOD_OPTIONS[per][0].key;
    setEditingReport(null);
    setFormPeriodicity(per);
    setFormPeriodKey(firstPeriodKey);
    setFormMilestone('TRANSVERSAL');
    setFormTitle(buildDefaultTitle(per, firstPeriodKey));
    setFormSummary('');
    setFormStatus('SOUMIS');
    setExistingMainReport(null);
    setNewMainFile(null);
    setExistingAttachments([]);
    setRemovedAttachments([]);
    setNewAttachmentFiles([]);
    setSaveError(null);
    setSaveProgress(0);
    setSaveStage('');
    setModalOpen(true);
  };

  const openEditModal = (rep: PeriodicReportRecord) => {
    setEditingReport(rep);
    setFormPeriodicity(rep.periodicity);
    setFormPeriodKey(rep.period_key);
    setFormMilestone(rep.milestone);
    setFormTitle(rep.title);
    setFormSummary(rep.summary || '');
    setFormStatus(rep.status);
    setExistingMainReport(rep.main_report);
    setNewMainFile(null);
    setExistingAttachments(rep.attachments || []);
    setRemovedAttachments([]);
    setNewAttachmentFiles([]);
    setSaveError(null);
    setSaveProgress(0);
    setSaveStage('');
    setModalOpen(true);
  };

  const handleChangeFormPeriodicity = (nextPer: PeriodicReportPeriodicity) => {
    const oldAuto = buildDefaultTitle(formPeriodicity, formPeriodKey);
    const nextKey = PERIOD_OPTIONS[nextPer][0].key;
    setFormPeriodicity(nextPer);
    setFormPeriodKey(nextKey);
    if (!editingReport && (!formTitle.trim() || formTitle === oldAuto)) {
      setFormTitle(buildDefaultTitle(nextPer, nextKey));
    }
  };

  const handleChangeFormPeriodKey = (nextKey: string) => {
    const oldAuto = buildDefaultTitle(formPeriodicity, formPeriodKey);
    setFormPeriodKey(nextKey);
    if (!editingReport && (!formTitle.trim() || formTitle === oldAuto)) {
      setFormTitle(buildDefaultTitle(formPeriodicity, nextKey));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    if (!newMainFile && !existingMainReport) {
      setSaveError('Veuillez importer le fichier principal du rapport avant de valider.');
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    setSaveProgress(2);

    try {
      const today = new Date().toISOString().substring(0, 10);
      const totalUploads = (newMainFile ? 1 : 0) + newAttachmentFiles.length;
      let doneUploads = 0;

      const reportProgress = (subPct: number, label: string) => {
        if (totalUploads === 0) {
          setSaveProgress(90);
          setSaveStage(label);
          return;
        }
        const globalPct = Math.round(((doneUploads + subPct / 100) / totalUploads) * 95);
        setSaveProgress(globalPct);
        setSaveStage(label);
      };

      let finalMainReport = existingMainReport;
      if (newMainFile) {
        const uploadedMain = await uploadOptimizedDocument(newMainFile, (pct, st) =>
          reportProgress(pct, `Rapport principal : ${st}`)
        );
        doneUploads += 1;
        // Nettoyer l'ancien rapport remplacé si existant
        if (existingMainReport) {
          await deleteDocumentStorage(existingMainReport);
        }
        finalMainReport = {
          id: `pr-main-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: 'Rapport principal',
          file_name: uploadedMain.file_name,
          file_type: uploadedMain.file_type,
          mime_type: uploadedMain.mime_type,
          file_size_kb: uploadedMain.file_size_kb,
          original_size_kb: uploadedMain.original_size_kb,
          is_compressed: uploadedMain.is_compressed,
          storage_mode: uploadedMain.storage_mode,
          chunk_ids: uploadedMain.chunk_ids,
          file_url: uploadedMain.file_url,
          uploaded_at: today,
        };
      }

      const uploadedExtras: PeriodicReportFileAttachment[] = [];
      for (let i = 0; i < newAttachmentFiles.length; i++) {
        const f = newAttachmentFiles[i];
        const uploadedAtt = await uploadOptimizedDocument(f, (pct, st) =>
          reportProgress(pct, `Pièce justificative ${i + 1}/${newAttachmentFiles.length} : ${st}`)
        );
        doneUploads += 1;
        uploadedExtras.push({
          id: `pr-att-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          label: f.name.replace(/\.[^/.]+$/, ''),
          file_name: uploadedAtt.file_name,
          file_type: uploadedAtt.file_type,
          mime_type: uploadedAtt.mime_type,
          file_size_kb: uploadedAtt.file_size_kb,
          original_size_kb: uploadedAtt.original_size_kb,
          is_compressed: uploadedAtt.is_compressed,
          storage_mode: uploadedAtt.storage_mode,
          chunk_ids: uploadedAtt.chunk_ids,
          file_url: uploadedAtt.file_url,
          uploaded_at: today,
        });
      }

      // Nettoyer les pièces retirées lors de la modification
      for (const rem of removedAttachments) {
        await deleteDocumentStorage(rem);
      }

      const periodOpt = PERIOD_OPTIONS[formPeriodicity].find((o) => o.key === formPeriodKey);
      const periodLabel = periodOpt?.label || formPeriodKey;

      const record: PeriodicReportRecord = {
        id: editingReport ? editingReport.id : `pr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        periodicity: formPeriodicity,
        fiscal_year: 'FY2026-2027',
        period_key: formPeriodKey,
        period_label: periodLabel,
        milestone: formMilestone,
        title: formTitle.trim() || buildDefaultTitle(formPeriodicity, formPeriodKey),
        summary: formSummary.trim() || undefined,
        status: formStatus,
        main_report: finalMainReport!,
        attachments: [...existingAttachments, ...uploadedExtras],
        uploaded_by: editingReport?.uploaded_by || currentUser?.full_name || 'Utilisateur',
        uploaded_by_id: editingReport?.uploaded_by_id || currentUser?.id,
        upload_date: editingReport?.upload_date || today,
        updated_at: new Date().toISOString(),
      };

      setSaveProgress(98);
      setSaveStage('Synchronisation serveur...');
      const ok = editingReport ? await updatePeriodicReport(record) : await addPeriodicReport(record);
      if (!ok) {
        throw new Error("La synchronisation serveur n'a pas abouti. Veuillez réessayer.");
      }

      setModalOpen(false);
      showNotice(
        'success',
        editingReport
          ? `Rapport « ${record.title} » mis à jour avec succès.`
          : `Rapport ${PERIODICITY_META[record.periodicity].label.toLowerCase()} (${record.period_label}) archivé avec ${record.attachments.length} pièce(s) justificative(s).`
      );
    } catch (err: any) {
      setSaveError(err?.message || "Erreur lors de l'enregistrement du rapport.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadFile = async (file: PeriodicReportFileAttachment) => {
    setDownloadingFileId(file.id);
    setDownloadPct(15);
    try {
      const blob = await fetchDocumentBlob(file, (pct) => setDownloadPct(pct));
      if (!blob) {
        showNotice('error', 'Fichier introuvable sur le serveur.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.file_name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err: any) {
      showNotice('error', err?.message || 'Erreur lors du téléchargement.');
    } finally {
      setDownloadingFileId(null);
      setDownloadPct(0);
    }
  };

  const handlePreviewFile = async (file: PeriodicReportFileAttachment, reportTitle: string) => {
    if (preview?.objectUrl) URL.revokeObjectURL(preview.objectUrl);

    setPreview({
      file,
      reportTitle,
      loading: true,
      progress: 10,
      error: null,
      objectUrl: null,
      textContent: null,
      excelSheets: null,
      activeSheetIdx: 0,
    });

    try {
      const blob = await fetchDocumentBlob(file, (pct) => {
        setPreview((prev) => (prev && prev.file.id === file.id ? { ...prev, progress: pct } : prev));
      });
      if (!blob) {
        setPreview((prev) =>
          prev && prev.file.id === file.id
            ? { ...prev, loading: false, error: 'Contenu introuvable.' }
            : prev
        );
        return;
      }

      const objectUrl = URL.createObjectURL(blob);
      let textContent: string | null = null;
      let excelSheets: { name: string; rows: string[][] }[] | null = null;

      if (file.file_type === 'TEXT') {
        const raw = await blob.text();
        textContent = raw.length > 200_000 ? `${raw.slice(0, 200_000)}\n\n... [Aperçu tronqué]` : raw;
      } else if (file.file_type === 'EXCEL') {
        try {
          const XLSX = await import('xlsx');
          const buf = await blob.arrayBuffer();
          const wb = XLSX.read(buf, { type: 'array' });
          excelSheets = wb.SheetNames.slice(0, 8).map((name) => {
            const ws = wb.Sheets[name];
            const jsonRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) as any[][];
            return {
              name,
              rows: jsonRows.slice(0, 150).map((r) => (Array.isArray(r) ? r.slice(0, 25).map((c) => String(c ?? '')) : [])),
            };
          });
        } catch {
          excelSheets = null;
        }
      }

      setPreview({
        file,
        reportTitle,
        loading: false,
        progress: 100,
        error: null,
        objectUrl,
        textContent,
        excelSheets,
        activeSheetIdx: 0,
      });
    } catch (err: any) {
      setPreview((prev) =>
        prev && prev.file.id === file.id
          ? { ...prev, loading: false, error: err?.message || 'Erreur lors du chargement.' }
          : prev
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      const ok = await deletePeriodicReport(deleteTarget.id);
      if (ok) {
        showNotice('success', `Rapport « ${deleteTarget.title} » et ses pièces justificatives supprimés.`);
      } else {
        showNotice('error', 'Erreur lors de la synchronisation de la suppression.');
      }
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Feedback banner */}
      {notice && (
        <div
          className={`rounded-lg px-4 py-3 text-xs font-bold flex items-center justify-between border shadow-xs ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          <div className="flex items-center space-x-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button onClick={() => setNotice(null)} className="ml-3 opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Action Header & Periodicity Pills */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Periodicity tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'MENSUEL', 'TRIMESTRIEL', 'SEMESTRIEL', 'ANNUEL'] as const).map((p) => {
              const active = filterPeriodicity === p;
              const label = p === 'ALL' ? 'Tous' : PERIODICITY_META[p].plural;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setFilterPeriodicity(p);
                    setFilterPeriodKey('ALL');
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center space-x-1.5 border cursor-pointer ${
                    active
                      ? 'bg-teal-900 text-white border-teal-900 shadow-2xs'
                      : 'bg-slate-50/80 text-slate-600 border-slate-200/80 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span>{label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                      active ? 'bg-white/20 text-white' : 'bg-white text-slate-500 border border-slate-200/70'
                    }`}
                  >
                    {countsByPeriodicity[p]}
                  </span>
                </button>
              );
            })}
          </div>

          {!isReadOnly && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition inline-flex items-center space-x-2 shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Charger un rapport</span>
            </button>
          )}
        </div>

        {/* Multi-criteria Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-3.5 border-t border-slate-100">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Rechercher par titre, période, fichier ou annexe..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50/60 focus:bg-white outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/10 transition"
            />
          </div>

          <select
            value={filterPeriodKey}
            onChange={(e) => setFilterPeriodKey(e.target.value)}
            className="text-xs border border-slate-200 rounded-xl px-3 py-2 bg-slate-50/60 focus:bg-white font-medium text-slate-700 outline-none focus:border-teal-600 transition"
          >
            <option value="ALL">
              {filterPeriodicity === 'MENSUEL'
                ? 'Tous les mois'
                : filterPeriodicity === 'TRIMESTRIEL'
                ? 'Tous les trimestres'
                : filterPeriodicity === 'SEMESTRIEL'
                ? 'Tous les semestres'
                : filterPeriodicity === 'ANNUEL'
                ? 'Toutes les années'
                : 'Toutes les périodes'}
            </option>
            {availableFilterPeriods.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={filterMilestone}
            onChange={(e) => setFilterMilestone(e.target.value)}
            className="text-xs border border-slate-200 rounded-xl px-3 py-2 bg-slate-50/60 focus:bg-white font-medium text-slate-700 outline-none focus:border-teal-600 transition"
          >
            <option value="ALL">Tous les jalons</option>
            <option value="TRANSVERSAL">Global / Transversal</option>
            <option value="B09">B09 — Promptitude eSIGL</option>
            <option value="B13">B13 — Quantification</option>
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="text-xs border border-slate-200 rounded-xl px-3 py-2 bg-slate-50/60 focus:bg-white font-medium text-slate-700 outline-none focus:border-teal-600 transition"
          >
            <option value="ALL">Tous les statuts</option>
            <option value="VALIDE">Validé Direction</option>
            <option value="SOUMIS">Soumis / Officiel</option>
            <option value="BROUILLON">Brouillon</option>
          </select>
        </div>
      </div>

      {/* Reports List */}
      {filteredReports.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-14 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <FolderOpen className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-800">
              Aucun rapport périodique trouvé
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Importez vos rapports mensuels, trimestriels, semestriels ou annuels accompagnés de leurs pièces justificatives.
            </p>
          </div>
          {!isReadOnly && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {(['MENSUEL', 'TRIMESTRIEL', 'SEMESTRIEL', 'ANNUEL'] as PeriodicReportPeriodicity[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => openCreateModal(p)}
                  className="px-3.5 py-2 bg-slate-50 hover:bg-teal-50 text-slate-700 hover:text-teal-900 border border-slate-200 hover:border-teal-300 rounded-xl text-xs font-semibold transition inline-flex items-center space-x-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{PERIODICITY_META[p].label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredReports.map((rep) => {
            const pMeta = PERIODICITY_META[rep.periodicity] || PERIODICITY_META.MENSUEL;
            const stMeta = STATUS_BADGE[rep.status] || STATUS_BADGE.SOUMIS;
            const canEdit = canManageReport(rep);
            const mainSavedPct =
              rep.main_report?.original_size_kb && rep.main_report.original_size_kb > rep.main_report.file_size_kb
                ? Math.round((1 - rep.main_report.file_size_kb / rep.main_report.original_size_kb) * 100)
                : 0;

            return (
              <div
                key={rep.id}
                className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5 sm:p-6 space-y-4 hover:border-teal-300/80 hover:shadow-sm transition"
              >
                {/* Top Header */}
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${pMeta.badge}`}>
                        {pMeta.label}
                      </span>
                      <span className="inline-flex items-center space-x-1 text-[11px] font-semibold text-slate-600">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        <span>{rep.period_label}</span>
                      </span>
                      <span className="text-slate-300">&bull;</span>
                      <span className="text-[11px] font-semibold text-slate-600">
                        Jalon {rep.milestone}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${stMeta.cls}`}>
                        {stMeta.label}
                      </span>
                    </div>

                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug">
                      {rep.title}
                    </h3>

                    {rep.summary && (
                      <p className="text-xs text-slate-500 leading-relaxed max-w-3xl">{rep.summary}</p>
                    )}

                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2">
                      <span>
                        Déposé par <strong className="text-slate-600 font-semibold">{rep.uploaded_by}</strong>
                      </span>
                      <span>&bull;</span>
                      <span>{rep.upload_date}</span>
                    </div>
                  </div>

                  {canEdit && (
                    <div className="flex items-center space-x-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(rep)}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 inline-flex items-center space-x-1.5 transition cursor-pointer"
                        title="Modifier le rapport ou ajouter des pièces justificatives"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Modifier</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(rep)}
                        className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                        title="Supprimer ce rapport périodique"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Main Report File Card */}
                {rep.main_report && (
                  <div className="p-4 rounded-xl bg-slate-50/90 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center space-x-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 text-teal-800 flex items-center justify-center shrink-0 shadow-2xs">
                        {renderFileIcon(rep.main_report.file_type, 'w-5 h-5')}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800">
                            Rapport Principal
                          </span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold font-mono border ${
                              FILE_TYPE_BADGE[rep.main_report.file_type] || FILE_TYPE_BADGE.AUTRE
                            }`}
                          >
                            {rep.main_report.file_type}
                          </span>
                          {mainSavedPct >= 5 && (
                            <span className="inline-flex items-center space-x-0.5 text-[10px] font-semibold text-emerald-700">
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>-{mainSavedPct}%</span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-bold text-slate-900 truncate mt-0.5" title={rep.main_report.file_name}>
                          {rep.main_report.file_name}
                        </p>
                        <p className="text-[10.5px] text-slate-500 font-mono">
                          {formatFileSize(rep.main_report.file_size_kb)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePreviewFile(rep.main_report, rep.title)}
                        className="px-3 py-1.5 bg-white hover:bg-teal-50 text-slate-700 hover:text-teal-900 border border-slate-200 hover:border-teal-300 rounded-lg text-xs font-semibold inline-flex items-center space-x-1.5 transition cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Visualiser</span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingFileId === rep.main_report.id}
                        onClick={() => handleDownloadFile(rep.main_report)}
                        className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-semibold inline-flex items-center space-x-1.5 transition disabled:opacity-50 cursor-pointer"
                      >
                        {downloadingFileId === rep.main_report.id ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>{downloadPct}%</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5" />
                            <span>Télécharger</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {/* Supporting Attachments List */}
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider inline-flex items-center space-x-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        Pièces justificatives &amp; Annexes ({(rep.attachments || []).length})
                      </span>
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditModal(rep)}
                        className="text-[11px] font-semibold text-teal-800 hover:underline inline-flex items-center space-x-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Ajouter des pièces</span>
                      </button>
                    )}
                  </div>

                  {(!rep.attachments || rep.attachments.length === 0) ? (
                    <p className="text-[11px] text-slate-400 italic">
                      Aucune pièce justificative annexe attachée.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {rep.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="p-3 rounded-xl bg-white border border-slate-200/80 flex items-center justify-between gap-2 hover:border-teal-300/70 hover:bg-slate-50/50 transition"
                        >
                          <div className="flex items-center space-x-2.5 min-w-0">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold font-mono border shrink-0 ${
                                FILE_TYPE_BADGE[att.file_type] || FILE_TYPE_BADGE.AUTRE
                              }`}
                            >
                              {att.file_type}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-800 truncate" title={att.file_name}>
                                {att.file_name}
                              </p>
                              <p className="text-[10px] text-slate-400 font-mono">
                                {formatFileSize(att.file_size_kb)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center space-x-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handlePreviewFile(att, `${rep.title} — ${att.file_name}`)}
                              className="p-1.5 rounded-lg bg-slate-50 hover:bg-teal-50 text-slate-600 hover:text-teal-800 border border-slate-200/80 transition cursor-pointer"
                              title="Visualiser cette pièce"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={downloadingFileId === att.id}
                              onClick={() => handleDownloadFile(att)}
                              className="p-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200/80 transition disabled:opacity-50 cursor-pointer"
                              title="Télécharger cette pièce"
                            >
                              {downloadingFileId === att.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ============================================================ */}
      {/* CREATE / EDIT PERIODIC REPORT MODAL                          */}
      {/* ============================================================ */}
      {modalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-4 bg-teal-900 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-xs uppercase tracking-wider">
                  {editingReport ? 'Modifier le Rapport Périodique & Pièces' : 'Charger un Rapport Périodique'}
                </h3>
                <p className="text-[11px] text-teal-200 mt-0.5">
                  Mensuel, Trimestriel, Semestriel ou Annuel &bull; Tous formats &amp; tailles optimisés automatiquement
                </p>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setModalOpen(false)}
                className="text-teal-200 hover:text-white p-1 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs overflow-y-auto">
              {/* Step 1: Periodicity Selector */}
              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  1. Type de périodicité *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['MENSUEL', 'TRIMESTRIEL', 'SEMESTRIEL', 'ANNUEL'] as PeriodicReportPeriodicity[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleChangeFormPeriodicity(p)}
                      className={`py-2 px-3 rounded-lg border text-xs font-bold transition cursor-pointer ${
                        formPeriodicity === p
                          ? 'bg-teal-800 text-white border-teal-800 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {PERIODICITY_META[p].label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Step 2: Period + Milestone + Status */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {formPeriodicity === 'MENSUEL'
                      ? 'Mois concerné *'
                      : formPeriodicity === 'TRIMESTRIEL'
                      ? 'Trimestre concerné *'
                      : formPeriodicity === 'SEMESTRIEL'
                      ? 'Semestre concerné *'
                      : 'Année concernée *'}
                  </label>
                  <select
                    value={formPeriodKey}
                    onChange={(e) => handleChangeFormPeriodKey(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white font-semibold outline-none focus:border-teal-700"
                  >
                    {PERIOD_OPTIONS[formPeriodicity].map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Jalon</label>
                  <select
                    value={formMilestone}
                    onChange={(e) => setFormMilestone(e.target.value as MilestoneType)}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white font-medium outline-none focus:border-teal-700"
                  >
                    <option value="TRANSVERSAL">Global / Transversal</option>
                    <option value="B09">B09 — Promptitude eSIGL</option>
                    <option value="B13">B13 — Quantification</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Statut</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as PeriodicReportRecord['status'])}
                    className="w-full border border-slate-300 rounded-lg p-2 bg-white font-semibold outline-none focus:border-teal-700"
                  >
                    <option value="SOUMIS">Soumis / Officiel</option>
                    <option value="BROUILLON">Brouillon</option>
                    {isDirection && <option value="VALIDE">Validé Direction</option>}
                  </select>
                </div>
              </div>

              {/* Title & Summary */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Intitulé du rapport *</label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ex: Rapport Mensuel d'Activités — Novembre 2026"
                  className="w-full border border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 font-medium"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Synthèse / Observations <span className="text-slate-400 font-normal">(optionnel)</span>
                </label>
                <textarea
                  rows={2}
                  value={formSummary}
                  onChange={(e) => setFormSummary(e.target.value)}
                  placeholder="Points clés couverts par ce rapport..."
                  className="w-full border border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 resize-none"
                />
              </div>

              {/* Main Report File Picker */}
              <div className="p-3.5 rounded-xl bg-teal-50/50 border border-teal-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-teal-950">
                    2. Fichier Principal du Rapport *
                  </label>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => mainFileInputRef.current?.click()}
                    className="px-3 py-1 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-[11px] font-bold inline-flex items-center space-x-1 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{newMainFile || existingMainReport ? 'Remplacer le fichier' : 'Importer le rapport'}</span>
                  </button>
                  <input
                    ref={mainFileInputRef}
                    type="file"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setNewMainFile(f);
                        setSaveError(null);
                      }
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>

                {newMainFile ? (
                  <div className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-emerald-300 text-[11px]">
                    <div className="flex items-center space-x-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold font-mono text-[9.5px]">
                        {detectDocumentFileType(newMainFile.name, newMainFile.type)}
                      </span>
                      <span className="font-bold text-slate-800 truncate">{newMainFile.name}</span>
                    </div>
                    <span className="font-mono text-slate-500 shrink-0 ml-2">
                      {formatFileSize(Math.max(1, Math.round(newMainFile.size / 1024)))}
                    </span>
                  </div>
                ) : existingMainReport ? (
                  <div className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-teal-200 text-[11px]">
                    <div className="flex items-center space-x-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 font-bold font-mono text-[9.5px]">
                        {existingMainReport.file_type}
                      </span>
                      <span className="font-semibold text-slate-800 truncate">{existingMainReport.file_name}</span>
                    </div>
                    <span className="font-mono text-slate-500 shrink-0 ml-2">
                      {formatFileSize(existingMainReport.file_size_kb)}
                    </span>
                  </div>
                ) : (
                  <p className="text-[11px] text-teal-800/80 italic">
                    Aucun fichier importé pour le moment (PDF, Word, PowerPoint, Excel, etc.).
                  </p>
                )}
              </div>

              {/* Extra Supporting Attachments Picker */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="font-bold text-slate-800">
                      3. Autres Pièces Justificatives &amp; Annexes
                    </label>
                    <p className="text-[10px] text-slate-500">
                      Listes de présence, tableaux Excel, captures eSIGL, PV, photos, ZIP… (multiples)
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => extraFilesInputRef.current?.click()}
                    className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg text-[11px] font-bold inline-flex items-center space-x-1 cursor-pointer shrink-0"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    <span>+ Ajouter des pièces</span>
                  </button>
                  <input
                    ref={extraFilesInputRef}
                    type="file"
                    multiple
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length > 0) {
                        setNewAttachmentFiles((prev) => [...prev, ...files]);
                      }
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>

                {existingAttachments.length === 0 && newAttachmentFiles.length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic">
                    Aucune pièce justificative complémentaire ajoutée.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {existingAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px]"
                      >
                        <div className="flex items-center space-x-2 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold font-mono text-[9px]">
                            {att.file_type}
                          </span>
                          <span className="truncate font-medium text-slate-800">{att.file_name}</span>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">
                            ({formatFileSize(att.file_size_kb)})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setExistingAttachments((prev) => prev.filter((x) => x.id !== att.id));
                            setRemovedAttachments((prev) => [...prev, att]);
                          }}
                          className="text-rose-600 hover:text-rose-800 font-bold ml-2 shrink-0"
                        >
                          Retirer
                        </button>
                      </div>
                    ))}
                    {newAttachmentFiles.map((f, idx) => (
                      <div
                        key={`${f.name}-${idx}`}
                        className="flex items-center justify-between bg-emerald-50/50 px-2.5 py-1.5 rounded-lg border border-emerald-200 text-[11px]"
                      >
                        <div className="flex items-center space-x-2 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold font-mono text-[9px]">
                            NOUVEAU
                          </span>
                          <span className="truncate font-semibold text-slate-800">{f.name}</span>
                          <span className="font-mono text-[10px] text-slate-500 shrink-0">
                            ({formatFileSize(Math.max(1, Math.round(f.size / 1024)))})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setNewAttachmentFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-rose-600 hover:text-rose-800 font-bold ml-2 shrink-0"
                        >
                          Retirer
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Upload Progress Bar */}
              {isSaving && (
                <div className="p-3 rounded-lg bg-teal-50 border border-teal-200 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-teal-900">
                    <span className="flex items-center space-x-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{saveStage || 'Optimisation et archivage...'}</span>
                    </span>
                    <span className="font-mono">{saveProgress}%</span>
                  </div>
                  <div className="w-full h-2 bg-teal-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-teal-700 transition-all duration-200"
                      style={{ width: `${saveProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {saveError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{saveError}</span>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex justify-end space-x-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg font-bold shadow-xs transition disabled:opacity-50 inline-flex items-center space-x-1.5 cursor-pointer"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Archivage...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>{editingReport ? 'Enregistrer les modifications' : 'Déposer le Rapport & Pièces'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* INLINE UNIVERSAL FILE PREVIEW MODAL                          */}
      {/* ============================================================ */}
      {preview && (
        <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs z-50 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0 flex items-center space-x-2.5">
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono border shrink-0 ${
                    FILE_TYPE_BADGE[preview.file.file_type] || FILE_TYPE_BADGE.AUTRE
                  }`}
                >
                  {preview.file.file_type}
                </span>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold truncate">{preview.reportTitle}</h3>
                  <p className="text-[10px] text-slate-400 font-mono truncate">
                    {preview.file.file_name} &bull; {formatFileSize(preview.file.file_size_kb)}
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-1.5 shrink-0">
                {preview.objectUrl && (
                  <a
                    href={preview.objectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg text-[11px] font-semibold inline-flex items-center space-x-1 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Nouvel onglet</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => handleDownloadFile(preview.file)}
                  className="px-3 py-1.5 bg-teal-700 hover:bg-teal-600 text-white rounded-lg text-[11px] font-bold inline-flex items-center space-x-1 transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Télécharger</span>
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-100 overflow-auto flex flex-col">
              {preview.loading ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 space-y-3">
                  <Loader2 className="w-8 h-8 text-teal-700 animate-spin" />
                  <p className="text-xs font-bold text-slate-700">
                    Chargement du fichier ({preview.progress}%)...
                  </p>
                </div>
              ) : preview.error ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                  <AlertCircle className="w-10 h-10 text-rose-500" />
                  <p className="text-xs font-semibold text-slate-700">{preview.error}</p>
                </div>
              ) : preview.file.file_type === 'PDF' && preview.objectUrl ? (
                <iframe src={preview.objectUrl} title={preview.file.file_name} className="w-full h-full border-0 bg-white" />
              ) : preview.file.file_type === 'IMAGE' && preview.objectUrl ? (
                <div className="flex-1 flex items-center justify-center p-4 bg-slate-900/95">
                  <img src={preview.objectUrl} alt={preview.file.file_name} className="max-w-full max-h-full object-contain rounded shadow-lg" />
                </div>
              ) : preview.file.file_type === 'VIDEO' && preview.objectUrl ? (
                <div className="flex-1 flex items-center justify-center p-4 bg-black">
                  <video src={preview.objectUrl} controls className="max-w-full max-h-full rounded" />
                </div>
              ) : preview.file.file_type === 'AUDIO' && preview.objectUrl ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 space-y-4">
                  <audio src={preview.objectUrl} controls className="w-full max-w-md" />
                </div>
              ) : preview.textContent !== null ? (
                <pre className="p-5 text-xs font-mono text-slate-800 whitespace-pre-wrap break-words bg-white flex-1">
                  {preview.textContent}
                </pre>
              ) : preview.excelSheets && preview.excelSheets.length > 0 ? (
                <div className="flex-1 flex flex-col bg-white overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center space-x-1.5 overflow-x-auto shrink-0">
                    {preview.excelSheets.map((sh, idx) => (
                      <button
                        key={sh.name}
                        type="button"
                        onClick={() => setPreview((prev) => (prev ? { ...prev, activeSheetIdx: idx } : prev))}
                        className={`px-3 py-1 rounded text-xs font-bold whitespace-nowrap transition ${
                          preview.activeSheetIdx === idx
                            ? 'bg-emerald-700 text-white'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {sh.name}
                      </button>
                    ))}
                  </div>
                  <div className="flex-1 overflow-auto p-3">
                    <table className="w-full border-collapse text-[11px]">
                      <tbody>
                        {(preview.excelSheets[preview.activeSheetIdx]?.rows || []).map((row, rIdx) => (
                          <tr key={rIdx} className={rIdx === 0 ? 'bg-slate-100 font-bold text-slate-900' : 'even:bg-slate-50/50'}>
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="border border-slate-200 px-2 py-1 whitespace-nowrap max-w-xs truncate">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto space-y-4">
                  <div className="w-16 h-16 rounded-2xl bg-white border border-slate-200 shadow-sm text-teal-800 flex items-center justify-center">
                    {renderFileIcon(preview.file.file_type, 'w-8 h-8')}
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">{preview.file.file_name}</h4>
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      Aperçu direct non pris en charge par le navigateur pour ce format ({preview.file.file_type}). Téléchargez le fichier original complet ci-dessous.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadFile(preview.file)}
                    className="px-5 py-2.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold shadow-sm inline-flex items-center space-x-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Télécharger ({formatFileSize(preview.file.original_size_kb || preview.file.file_size_kb)})</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* DELETE CONFIRMATION MODAL                                    */}
      {/* ============================================================ */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Supprimer ce rapport périodique ?</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Voulez-vous supprimer définitivement <strong>{deleteTarget.title}</strong> ainsi que ses{' '}
                  <strong>{(deleteTarget.attachments || []).length}</strong> pièce(s) justificative(s) ?
                </p>
              </div>
            </div>
            <div className="flex justify-end space-x-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-4 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 disabled:opacity-50 cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Suppression...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Supprimer définitivement</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

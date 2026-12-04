'use client';

import React, { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { DocumentFileType, DocumentItem, MilestoneType, isReadOnlyRole } from '@/types';
import ModuleGuard from '@/components/ModuleGuard';
import {
  detectDocumentFileType,
  formatFileSize,
  uploadOptimizedDocument,
  fetchDocumentBlob,
} from '@/lib/document-storage';
import {
  buildUnifiedDocuments,
  DOCUMENT_SOURCE_META,
  DocumentSourceModule,
  UnifiedDocumentItem,
} from '@/lib/unified-media';
import {
  Upload,
  Eye,
  Download,
  Trash2,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  Film,
  Music,
  Archive,
  File as FileIcon,
  Search,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  Paperclip,
  Sparkles,
  FolderOpen,
  LayoutGrid,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';

const DEPARTMENTS = ['National', 'Atacora', 'Donga', 'Mono', 'Plateau', 'Alibori'];

const CATEGORY_LABELS: Record<DocumentItem['category'], string> = {
  PREUVE_VERIFICATION: 'Preuve de Vérification',
  RAPPORT_MISSION: 'Rapport de Mission',
  LISTE_PRESENCE: 'Liste de Présence',
  FICHIER_QAT: 'Fichier QAT',
  FICHE_POA: 'Fiche POA',
  AUTRE: 'Autre Document',
};

const FILE_TYPE_META: Record<DocumentFileType, { label: string; badge: string }> = {
  PDF: { label: 'PDF', badge: 'bg-rose-50 text-rose-800 border-rose-200' },
  WORD: { label: 'WORD', badge: 'bg-blue-50 text-blue-800 border-blue-200' },
  EXCEL: { label: 'EXCEL', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  POWERPOINT: { label: 'PPT', badge: 'bg-orange-50 text-orange-800 border-orange-200' },
  IMAGE: { label: 'IMAGE', badge: 'bg-purple-50 text-purple-800 border-purple-200' },
  VIDEO: { label: 'VIDÉO', badge: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  AUDIO: { label: 'AUDIO', badge: 'bg-cyan-50 text-cyan-800 border-cyan-200' },
  ARCHIVE: { label: 'ARCHIVE', badge: 'bg-amber-50 text-amber-900 border-amber-200' },
  TEXT: { label: 'TEXTE', badge: 'bg-slate-100 text-slate-800 border-slate-300' },
  AUTRE: { label: 'FICHIER', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
};

function renderFileTypeIcon(type: DocumentFileType, className = 'w-4 h-4') {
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

function hasStoredBinary(doc: DocumentItem): boolean {
  return Boolean(
    (doc.chunk_ids && doc.chunk_ids.length > 0) ||
    (doc.file_url && doc.file_url.length > 0)
  );
}

interface PreviewState {
  doc: UnifiedDocumentItem;
  loading: boolean;
  progress: number;
  error: string | null;
  objectUrl: string | null;
  textContent: string | null;
  excelSheets: { name: string; rows: string[][] }[] | null;
  activeSheetIdx: number;
}

function DocumentationInner() {
  const {
    documents,
    addDocument,
    updateDocument,
    deleteDocument,
    meetings,
    missions,
    periodicReports,
    weeklyActivities,
    expenditures,
    users,
    currentUser,
  } = useApp();
  const isReadOnly = isReadOnlyRole(currentUser);
  const isDirection = currentUser?.role === 'direction' || Boolean(currentUser?.is_super_admin);
  const searchParams = useSearchParams();

  // Mode d'affichage : Dossiers classés par origine OU Grille plate
  const [viewMode, setViewMode] = useState<'FOLDERS' | 'GRID'>('FOLDERS');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSource, setSelectedSource] = useState<'ALL' | DocumentSourceModule>('ALL');
  const [selectedMilestone, setSelectedMilestone] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedFileType, setSelectedFileType] = useState('ALL');
  const [selectedDept, setSelectedDept] = useState('ALL');

  // Toast notifications
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Upload / Attach Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [replacingDoc, setReplacingDoc] = useState<DocumentItem | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [milestoneInput, setMilestoneInput] = useState<MilestoneType>('B09');
  const [departmentInput, setDepartmentInput] = useState<string>('National');
  const [categoryInput, setCategoryInput] = useState<DocumentItem['category']>('PREUVE_VERIFICATION');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Download state per doc id
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadPct, setDownloadPct] = useState<number>(0);

  // Preview modal state
  const [preview, setPreview] = useState<PreviewState | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<UnifiedDocumentItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Agrégation automatique en temps réel de tous les documents chargés sur toute la plateforme
  const allUnifiedDocs = useMemo(
    () =>
      buildUnifiedDocuments({
        documents,
        meetings,
        missions,
        periodicReports,
        weeklyActivities,
        budgetExpenditures: expenditures,
        users,
      }),
    [documents, meetings, missions, periodicReports, weeklyActivities, expenditures, users]
  );

  const sourceCounts = useMemo(() => {
    const counts: Record<DocumentSourceModule, number> = {
      GED: 0,
      SEANCES: 0,
      MISSIONS: 0,
      RAPPORTS: 0,
      PLANNING: 0,
      BUDGET: 0,
    };
    for (const d of allUnifiedDocs) {
      counts[d.source_module] = (counts[d.source_module] || 0) + 1;
    }
    return counts;
  }, [allUnifiedDocs]);

  useEffect(() => {
    const ms = searchParams.get('milestone');
    if (ms) setSelectedMilestone(ms);
  }, [searchParams]);

  // Cleanup object URL when preview closes
  const closePreview = () => {
    if (preview?.objectUrl) {
      URL.revokeObjectURL(preview.objectUrl);
    }
    setPreview(null);
  };

  useEffect(() => {
    return () => {
      if (preview?.objectUrl) {
        URL.revokeObjectURL(preview.objectUrl);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 5000);
  };

  const canDeleteDoc = (doc: UnifiedDocumentItem): boolean => {
    // Les pièces indexées automatiquement depuis d'autres modules se gèrent depuis leur module d'origine
    if (doc.is_auto_indexed) return false;
    if (isReadOnly || !currentUser) return false;
    if (isDirection) return true;
    if (doc.uploaded_by_id && doc.uploaded_by_id === currentUser.id) return true;
    return doc.uploaded_by === currentUser.full_name;
  };

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allUnifiedDocs.filter((doc) => {
      if (!doc) return false;
      const matchesSource = selectedSource === 'ALL' || doc.source_module === selectedSource;
      const matchesSearch =
        !q ||
        (doc.title || '').toLowerCase().includes(q) ||
        (doc.file_name || '').toLowerCase().includes(q) ||
        (doc.uploaded_by || '').toLowerCase().includes(q) ||
        (doc.description || '').toLowerCase().includes(q) ||
        (doc.source_folder || '').toLowerCase().includes(q) ||
        (doc.work_plan_code || '').toLowerCase().includes(q);
      const matchesMilestone = selectedMilestone === 'ALL' || doc.milestone === selectedMilestone;
      const matchesCat = selectedCategory === 'ALL' || doc.category === selectedCategory;
      const matchesType = selectedFileType === 'ALL' || doc.file_type === selectedFileType;
      const matchesDept = selectedDept === 'ALL' || (doc.department || 'National') === selectedDept;
      return matchesSource && matchesSearch && matchesMilestone && matchesCat && matchesType && matchesDept;
    });
  }, [allUnifiedDocs, selectedSource, searchQuery, selectedMilestone, selectedCategory, selectedFileType, selectedDept]);

  // Regroupement systématique en dossiers classés (par dossier d'origine / activité)
  const groupedFolders = useMemo(() => {
    const map = new Map<
      string,
      {
        folderKey: string;
        folderName: string;
        source_module: DocumentSourceModule;
        source_label: string;
        source_href: string;
        milestone: MilestoneType;
        work_plan_code?: string;
        latestDate: string;
        totalSizeKb: number;
        docs: UnifiedDocumentItem[];
      }
    >();

    for (const doc of filteredDocs) {
      const key = `${doc.source_module}::${doc.source_folder}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          folderKey: key,
          folderName: doc.source_folder,
          source_module: doc.source_module,
          source_label: doc.source_label,
          source_href: doc.source_href,
          milestone: doc.milestone,
          work_plan_code: doc.work_plan_code,
          latestDate: doc.upload_date || '',
          totalSizeKb: doc.file_size_kb || 0,
          docs: [doc],
        });
      } else {
        existing.docs.push(doc);
        existing.totalSizeKb += doc.file_size_kb || 0;
        if ((doc.upload_date || '') > existing.latestDate) {
          existing.latestDate = doc.upload_date || '';
        }
        if (!existing.work_plan_code && doc.work_plan_code) {
          existing.work_plan_code = doc.work_plan_code;
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => b.latestDate.localeCompare(a.latestDate));
  }, [filteredDocs]);

  const totalArchiveKb = useMemo(() => {
    return allUnifiedDocs.reduce((sum, d) => sum + (d?.file_size_kb || 0), 0);
  }, [allUnifiedDocs]);

  const toggleFolder = (folderKey: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [folderKey]: !prev[folderKey] }));
  };

  const openNewUploadModal = () => {
    setReplacingDoc(null);
    setSelectedFiles([]);
    setTitleInput('');
    setDescriptionInput('');
    setMilestoneInput('B09');
    setDepartmentInput('National');
    setCategoryInput('PREUVE_VERIFICATION');
    setUploadError(null);
    setUploadProgress(0);
    setUploadStage('');
    setModalOpen(true);
  };

  const openAttachFileModal = (doc: DocumentItem) => {
    setReplacingDoc(doc);
    setSelectedFiles([]);
    setTitleInput(doc.title || '');
    setDescriptionInput(doc.description || '');
    setMilestoneInput(doc.milestone || 'B09');
    setDepartmentInput(doc.department || 'National');
    setCategoryInput(doc.category || 'PREUVE_VERIFICATION');
    setUploadError(null);
    setUploadProgress(0);
    setUploadStage('');
    setModalOpen(true);
  };

  const handleFilesPicked = (filesList: FileList | File[] | null) => {
    if (!filesList) return;
    const arr = Array.from(filesList);
    if (arr.length === 0) return;
    const finalList = replacingDoc ? [arr[0]] : arr;
    setSelectedFiles(finalList);
    setUploadError(null);
    if (!titleInput.trim() && finalList.length === 1) {
      setTitleInput(finalList[0].name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '));
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUploading) return;

    if (selectedFiles.length === 0) {
      setUploadError('Veuillez sélectionner au moins un fichier depuis votre appareil.');
      return;
    }

    setIsUploading(true);
    setUploadError(null);
    setUploadProgress(2);

    try {
      const today = new Date().toISOString().substring(0, 10);

      for (let idx = 0; idx < selectedFiles.length; idx++) {
        const file = selectedFiles[idx];
        const prefix = selectedFiles.length > 1 ? `[${idx + 1}/${selectedFiles.length}] ` : '';

        const uploaded = await uploadOptimizedDocument(file, (pct, stage) => {
          const overall = Math.round(((idx + pct / 100) / selectedFiles.length) * 100);
          setUploadProgress(overall);
          setUploadStage(`${prefix}${stage}`);
        });

        const docTitle =
          selectedFiles.length === 1 && titleInput.trim()
            ? titleInput.trim()
            : file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');

        if (replacingDoc) {
          const updatedDoc: DocumentItem = {
            ...replacingDoc,
            title: docTitle,
            description: descriptionInput.trim() || replacingDoc.description,
            file_name: uploaded.file_name,
            file_type: uploaded.file_type,
            mime_type: uploaded.mime_type,
            file_size_kb: uploaded.file_size_kb,
            original_size_kb: uploaded.original_size_kb,
            is_compressed: uploaded.is_compressed,
            storage_mode: uploaded.storage_mode,
            chunk_ids: uploaded.chunk_ids,
            file_url: uploaded.file_url,
            milestone: milestoneInput,
            department: departmentInput,
            category: categoryInput,
            uploaded_by: currentUser?.full_name || replacingDoc.uploaded_by,
            uploaded_by_id: currentUser?.id || replacingDoc.uploaded_by_id,
            upload_date: today,
          };
          const ok = await updateDocument(updatedDoc);
          if (!ok) {
            throw new Error("Impossible d'enregistrer les métadonnées sur le serveur.");
          }
        } else {
          const newDocItem: DocumentItem = {
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: docTitle,
            description: descriptionInput.trim() || undefined,
            file_name: uploaded.file_name,
            file_type: uploaded.file_type,
            mime_type: uploaded.mime_type,
            file_size_kb: uploaded.file_size_kb,
            original_size_kb: uploaded.original_size_kb,
            is_compressed: uploaded.is_compressed,
            storage_mode: uploaded.storage_mode,
            chunk_ids: uploaded.chunk_ids,
            file_url: uploaded.file_url,
            milestone: milestoneInput,
            department: departmentInput,
            category: categoryInput,
            uploaded_by: currentUser?.full_name || 'Utilisateur',
            uploaded_by_id: currentUser?.id,
            upload_date: today,
          };
          const ok = await addDocument(newDocItem);
          if (!ok) {
            throw new Error("Impossible d'enregistrer les métadonnées sur le serveur.");
          }
        }
      }

      setModalOpen(false);
      setSelectedFiles([]);
      setReplacingDoc(null);
      showNotice(
        'success',
        selectedFiles.length > 1
          ? `${selectedFiles.length} pièces déposées, optimisées et synchronisées avec succès.`
          : replacingDoc
          ? `Fichier joint et synchronisé pour « ${titleInput || replacingDoc.title} ».`
          : `Pièce « ${titleInput || selectedFiles[0].name} » déposée, optimisée et synchronisée.`
      );
    } catch (err: any) {
      setUploadError(
        err?.message || "Une erreur s'est produite pendant l'optimisation ou le transfert. Veuillez réessayer."
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleDownload = async (doc: UnifiedDocumentItem) => {
    if (!hasStoredBinary(doc)) {
      showNotice(
        'error',
        "Ce document ancien ne contient pas encore de fichier joint. Utilisez « Joindre le fichier » pour y associer la pièce."
      );
      return;
    }

    setDownloadingId(doc.id);
    setDownloadPct(10);
    try {
      const blob = await fetchDocumentBlob(doc, (pct) => setDownloadPct(pct));
      if (!blob) {
        showNotice('error', 'Fichier introuvable sur le serveur.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.file_name || `${doc.title || 'document'}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err: any) {
      showNotice('error', err?.message || 'Erreur lors du téléchargement du fichier.');
    } finally {
      setDownloadingId(null);
      setDownloadPct(0);
    }
  };

  const handlePreview = async (doc: UnifiedDocumentItem) => {
    if (preview?.objectUrl) {
      URL.revokeObjectURL(preview.objectUrl);
    }

    if (!hasStoredBinary(doc)) {
      setPreview({
        doc,
        loading: false,
        progress: 100,
        error: "Cette fiche a été enregistrée avant l'activation du dépôt de fichiers réels. Cliquez sur « Joindre le fichier » pour y déposer la pièce.",
        objectUrl: null,
        textContent: null,
        excelSheets: null,
        activeSheetIdx: 0,
      });
      return;
    }

    setPreview({
      doc,
      loading: true,
      progress: 10,
      error: null,
      objectUrl: null,
      textContent: null,
      excelSheets: null,
      activeSheetIdx: 0,
    });

    try {
      const blob = await fetchDocumentBlob(doc, (pct) => {
        setPreview((prev) => (prev && prev.doc.id === doc.id ? { ...prev, progress: pct } : prev));
      });
      if (!blob) {
        setPreview((prev) =>
          prev && prev.doc.id === doc.id
            ? { ...prev, loading: false, error: 'Contenu du fichier indisponible.' }
            : prev
        );
        return;
      }

      const objectUrl = URL.createObjectURL(blob);
      let textContent: string | null = null;
      let excelSheets: { name: string; rows: string[][] }[] | null = null;

      if (doc.file_type === 'TEXT') {
        const rawText = await blob.text();
        textContent = rawText.length > 200_000 ? `${rawText.slice(0, 200_000)}\n\n... [Aperçu tronqué — utilisez Télécharger pour le fichier complet]` : rawText;
      } else if (doc.file_type === 'EXCEL') {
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
        doc,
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
        prev && prev.doc.id === doc.id
          ? { ...prev, loading: false, error: err?.message || 'Erreur lors du chargement de la prévisualisation.' }
          : prev
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      const ok = await deleteDocument(deleteTarget.id);
      if (preview?.doc.id === deleteTarget.id) {
        closePreview();
      }
      if (ok) {
        showNotice('success', `Document « ${deleteTarget.title} » supprimé définitivement.`);
      } else {
        showNotice('error', 'La suppression locale a réussi mais la synchronisation serveur a échoué.');
      }
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <ModuleGuard moduleId="documentation">
      <div className="space-y-5 font-sans">
        {/* Toast feedback */}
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

        {/* Top Banner */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200 uppercase tracking-wide">
                Documentation &amp; GED Centralisée
              </span>
              <span className="text-xs text-slate-500 font-medium">
                Indexation automatique de tous les modules
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                {allUnifiedDocs.length} pièce{allUnifiedDocs.length > 1 ? 's' : ''} &bull; {formatFileSize(totalArchiveKb)}
              </span>
            </div>
            <h1 className="text-xl font-bold text-slate-900 mt-1.5 uppercase tracking-tight">
              Documentation &amp; Archivage Sécurisé
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Tous les documents déposés sur la plateforme (Séances, Missions, Rapports, Planning Hebdo, Budget et GED directe) sont classés automatiquement par dossier, jalon et module — prêts à visualiser ou télécharger.
            </p>
          </div>

          {!isReadOnly ? (
            <button
              type="button"
              onClick={openNewUploadModal}
              className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold shadow-xs transition flex items-center space-x-2 shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>+ Déposer une Pièce Justificative</span>
            </button>
          ) : (
            <span className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-50 text-amber-900 border border-amber-200 shrink-0">
              {currentUser?.role === 'conseil_admin'
                ? "👁️ Conseil d'Administration (Lecture seule)"
                : '👁️ Mode Consultation Seule (PSI / ABMS)'}
            </span>
          )}
        </div>

        {/* Module Origin Filter Pills + View Switcher */}
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedSource('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                selectedSource === 'ALL'
                  ? 'bg-teal-800 text-white border-teal-800 shadow-2xs'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              Tous les modules ({allUnifiedDocs.length})
            </button>
            {(['GED', 'SEANCES', 'MISSIONS', 'RAPPORTS', 'PLANNING', 'BUDGET'] as DocumentSourceModule[]).map((mod) => {
              const meta = DOCUMENT_SOURCE_META[mod];
              const count = sourceCounts[mod] || 0;
              const isActive = selectedSource === mod;
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => setSelectedSource(isActive ? 'ALL' : mod)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                    isActive
                      ? 'bg-teal-800 text-white border-teal-800 shadow-2xs'
                      : `${meta.badge} hover:opacity-85`
                  }`}
                >
                  {meta.shortLabel} ({count})
                </button>
              );
            })}
          </div>

          <div className="flex items-center space-x-1 p-1 bg-slate-100 rounded-lg border border-slate-200 self-start lg:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('FOLDERS')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center space-x-1.5 transition cursor-pointer ${
                viewMode === 'FOLDERS'
                  ? 'bg-white text-teal-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Dossiers ({groupedFolders.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('GRID')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center space-x-1.5 transition cursor-pointer ${
                viewMode === 'GRID'
                  ? 'bg-white text-teal-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Grille ({filteredDocs.length})</span>
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="relative flex-1 min-w-0 lg:max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Rechercher par titre, dossier, code activité, fichier, auteur..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg outline-none focus:border-teal-700 bg-slate-50/50 focus:bg-white transition"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <select
              value={selectedMilestone}
              onChange={(e) => setSelectedMilestone(e.target.value)}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 font-medium outline-none focus:border-teal-700"
            >
              <option value="ALL">Tous les jalons</option>
              <option value="B09">B09 - Promptitude eSIGL</option>
              <option value="B13">B13 - Quantification &amp; Appro</option>
              <option value="TRANSVERSAL">Transversal</option>
            </select>

            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 font-medium outline-none focus:border-teal-700"
            >
              <option value="ALL">Toutes catégories</option>
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>

            <select
              value={selectedFileType}
              onChange={(e) => setSelectedFileType(e.target.value)}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 font-medium outline-none focus:border-teal-700"
            >
              <option value="ALL">Tous les formats</option>
              {Object.entries(FILE_TYPE_META).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>

            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 font-medium outline-none focus:border-teal-700"
            >
              <option value="ALL">Tous départements</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Documents Content: FOLDERS or GRID */}
        {filteredDocs.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" />
            </div>
            <p className="text-slate-600 font-semibold text-sm">
              Aucun document trouvé pour ces critères.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {(selectedSource !== 'ALL' || selectedMilestone !== 'ALL' || selectedCategory !== 'ALL' || selectedFileType !== 'ALL' || selectedDept !== 'ALL' || searchQuery.trim() !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSource('ALL');
                    setSelectedMilestone('ALL');
                    setSelectedCategory('ALL');
                    setSelectedFileType('ALL');
                    setSelectedDept('ALL');
                    setSearchQuery('');
                  }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold transition"
                >
                  Réinitialiser les filtres
                </button>
              )}
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={openNewUploadModal}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold transition inline-flex items-center space-x-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Déposer une pièce</span>
                </button>
              )}
            </div>
          </div>
        ) : viewMode === 'FOLDERS' ? (
          /* VUE DOSSIERS CLASSÉS SYSTÉMATIQUEMENT */
          <div className="space-y-3.5">
            {groupedFolders.map((folder) => {
              const sourceMeta = DOCUMENT_SOURCE_META[folder.source_module];
              const isCollapsed = Boolean(collapsedFolders[folder.folderKey]);
              return (
                <div
                  key={folder.folderKey}
                  className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
                >
                  {/* Entête du dossier */}
                  <div
                    onClick={() => toggleFolder(folder.folderKey)}
                    className="px-4 py-3 bg-slate-50/90 hover:bg-slate-100/80 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer transition"
                  >
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                      <span className="text-slate-500 mt-0.5 sm:mt-0 shrink-0">
                        {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </span>
                      <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center shrink-0">
                        <FolderOpen className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded text-[9.5px] font-extrabold uppercase border ${sourceMeta.badge}`}>
                            {sourceMeta.shortLabel}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-slate-200/80 text-slate-800 uppercase">
                            Jalon {folder.milestone}
                          </span>
                          {folder.work_plan_code && (
                            <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold bg-teal-50 text-teal-800 border border-teal-200">
                              {folder.work_plan_code}
                            </span>
                          )}
                        </div>
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate mt-0.5" title={folder.folderName}>
                          {folder.folderName}
                        </h3>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 pl-10 sm:pl-0 shrink-0">
                      <span className="text-[11px] font-mono text-slate-600 font-semibold">
                        {folder.docs.length} fichier{folder.docs.length > 1 ? 's' : ''} &bull; {formatFileSize(folder.totalSizeKb)}
                      </span>
                      {folder.source_module !== 'GED' && (
                        <Link
                          href={folder.source_href}
                          onClick={(e) => e.stopPropagation()}
                          className="px-2.5 py-1 rounded-lg bg-white hover:bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-bold inline-flex items-center space-x-1 transition"
                          title={`Ouvrir dans ${folder.source_label}`}
                        >
                          <span>Module</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </Link>
                      )}
                    </div>
                  </div>

                  {/* Contenu du dossier */}
                  {!isCollapsed && (
                    <div className="divide-y divide-slate-100">
                      {folder.docs.map((doc) => {
                        const typeMeta = FILE_TYPE_META[doc.file_type] || FILE_TYPE_META.AUTRE;
                        const stored = hasStoredBinary(doc);
                        const savedPct =
                          doc.original_size_kb && doc.original_size_kb > doc.file_size_kb
                            ? Math.round((1 - doc.file_size_kb / doc.original_size_kb) * 100)
                            : 0;
                        const isThisDownloading = downloadingId === doc.id;
                        const allowDelete = canDeleteDoc(doc);

                        return (
                          <div
                            key={doc.id}
                            className="px-4 py-3 hover:bg-teal-50/30 transition flex flex-col md:flex-row md:items-center justify-between gap-3"
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <span
                                className={`mt-0.5 inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono border shrink-0 ${typeMeta.badge}`}
                              >
                                {renderFileTypeIcon(doc.file_type, 'w-3 h-3')}
                                <span>{typeMeta.label}</span>
                              </span>
                              <div className="min-w-0 flex-1">
                                <h4
                                  onClick={() => handlePreview(doc)}
                                  className="text-xs font-bold text-slate-900 hover:text-teal-800 cursor-pointer truncate"
                                  title={doc.title}
                                >
                                  {doc.title}
                                </h4>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-500 mt-0.5">
                                  <span className="font-mono truncate max-w-[240px]" title={doc.file_name}>
                                    {doc.file_name}
                                  </span>
                                  <span>&bull;</span>
                                  <span className="font-semibold text-slate-700">{formatFileSize(doc.file_size_kb)}</span>
                                  {savedPct >= 5 && (
                                    <span className="text-emerald-700 font-bold">(-{savedPct}%)</span>
                                  )}
                                  <span>&bull;</span>
                                  <span>{CATEGORY_LABELS[doc.category] || doc.category}</span>
                                  <span>&bull;</span>
                                  <span>{doc.uploaded_by}</span>
                                  <span>&bull;</span>
                                  <span className="font-mono">{doc.upload_date}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 pl-10 md:pl-0">
                              <button
                                type="button"
                                onClick={() => handlePreview(doc)}
                                className="inline-flex items-center space-x-1 px-2.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 rounded-lg text-[11px] font-bold transition cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Visualiser</span>
                              </button>
                              <button
                                type="button"
                                disabled={isThisDownloading || !stored}
                                onClick={() => handleDownload(doc)}
                                className="inline-flex items-center space-x-1 px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 rounded-lg text-[11px] font-bold transition disabled:opacity-45 cursor-pointer"
                              >
                                {isThisDownloading ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                                    <span>{downloadPct}%</span>
                                  </>
                                ) : (
                                  <>
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Télécharger</span>
                                  </>
                                )}
                              </button>
                              {allowDelete && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(doc)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition cursor-pointer"
                                  title="Supprimer définitivement cette pièce"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          /* VUE GRILLE COMPLÈTE */
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredDocs.map((doc) => {
              const typeMeta = FILE_TYPE_META[doc.file_type] || FILE_TYPE_META.AUTRE;
              const sourceMeta = DOCUMENT_SOURCE_META[doc.source_module];
              const stored = hasStoredBinary(doc);
              const savedPct =
                doc.original_size_kb && doc.original_size_kb > doc.file_size_kb
                  ? Math.round((1 - doc.file_size_kb / doc.original_size_kb) * 100)
                  : 0;
              const isThisDownloading = downloadingId === doc.id;
              const allowDelete = canDeleteDoc(doc);

              return (
                <div
                  key={doc.id}
                  className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 flex flex-col justify-between hover:border-teal-400/70 hover:shadow-sm transition group"
                >
                  <div>
                    {/* Top Badges */}
                    <div className="flex items-start justify-between gap-2 mb-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono border ${typeMeta.badge}`}
                        >
                          {renderFileTypeIcon(doc.file_type, 'w-3 h-3')}
                          <span>{typeMeta.label}</span>
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[9.5px] font-extrabold uppercase border ${sourceMeta.badge}`}>
                          {sourceMeta.shortLabel}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-1">
                        {savedPct >= 5 && (
                          <span
                            className="inline-flex items-center space-x-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"
                            title={`Optimisé de ${formatFileSize(doc.original_size_kb || 0)} à ${formatFileSize(doc.file_size_kb)}`}
                          >
                            <Sparkles className="w-2.5 h-2.5" />
                            <span>-{savedPct}%</span>
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded text-[9.5px] font-bold bg-slate-100 text-slate-700 uppercase">
                          {CATEGORY_LABELS[doc.category] || doc.category.replace(/_/g, ' ')}
                        </span>
                      </div>
                    </div>

                    {/* Title & File Meta */}
                    <h3
                      className="font-bold text-slate-900 text-xs sm:text-[13px] leading-snug line-clamp-2 cursor-pointer group-hover:text-teal-900 transition"
                      onClick={() => handlePreview(doc)}
                      title={doc.title}
                    >
                      {doc.title}
                    </h3>

                    <p className="text-[11px] text-slate-500 mt-1 font-mono truncate" title={doc.file_name}>
                      {doc.file_name}
                    </p>

                    <p className="text-[10.5px] text-teal-800 font-semibold mt-1 truncate" title={doc.source_folder}>
                      📁 {doc.source_folder}
                    </p>

                    {doc.description && (
                      <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-2 leading-relaxed">
                        {doc.description}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-500 font-mono">
                      <span className="font-semibold text-slate-700">
                        {formatFileSize(doc.file_size_kb)}
                      </span>
                      <span>&bull;</span>
                      <span>Jalon : {doc.milestone}</span>
                      {doc.work_plan_code && (
                        <>
                          <span>&bull;</span>
                          <span className="font-bold text-teal-800">{doc.work_plan_code}</span>
                        </>
                      )}
                      {doc.department && (
                        <>
                          <span>&bull;</span>
                          <span>{doc.department}</span>
                        </>
                      )}
                    </div>

                    {!stored && !doc.is_auto_indexed && (
                      <div className="mt-2 px-2 py-1 rounded bg-amber-50 border border-amber-200 text-[10px] text-amber-900 flex items-center justify-between gap-2">
                        <span>Fiche sans fichier joint</span>
                        {!isReadOnly && (
                          <button
                            type="button"
                            onClick={() => openAttachFileModal(doc)}
                            className="font-bold text-amber-950 underline hover:text-teal-800 inline-flex items-center space-x-1 cursor-pointer"
                          >
                            <Paperclip className="w-3 h-3" />
                            <span>Joindre</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Footer: Author + Actions */}
                  <div className="mt-4 pt-3 border-t border-slate-100 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-800 font-semibold truncate pr-2">{doc.uploaded_by}</span>
                      <span className="text-[10px] text-slate-400 font-mono shrink-0">{doc.upload_date}</span>
                    </div>

                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => handlePreview(doc)}
                        className="flex-1 inline-flex items-center justify-center space-x-1 px-2.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 rounded-lg text-[11px] font-bold transition cursor-pointer"
                        title="Visualiser le document"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Visualiser</span>
                      </button>

                      <button
                        type="button"
                        disabled={isThisDownloading || !stored}
                        onClick={() => handleDownload(doc)}
                        className="flex-1 inline-flex items-center justify-center space-x-1 px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 rounded-lg text-[11px] font-bold transition disabled:opacity-45 cursor-pointer"
                        title={stored ? 'Télécharger le fichier original' : 'Aucun fichier joint à télécharger'}
                      >
                        {isThisDownloading ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                            <span>{downloadPct}%</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5" />
                            <span>Télécharger</span>
                          </>
                        )}
                      </button>

                      {doc.is_auto_indexed ? (
                        <Link
                          href={doc.source_href}
                          className="p-1.5 rounded-lg text-teal-700 hover:bg-teal-50 border border-teal-200 transition shrink-0"
                          title={`Ouvrir dans ${doc.source_label}`}
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </Link>
                      ) : allowDelete ? (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(doc)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition cursor-pointer shrink-0"
                          title="Supprimer définitivement cette pièce"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ============================================================ */}
        {/* UPLOAD / ATTACH FILE MODAL (ANY FORMAT & SIZE, OPTIMIZED)    */}
        {/* ============================================================ */}
        {modalOpen && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-teal-900 text-white shrink-0">
                <div>
                  <h3 className="font-bold text-xs uppercase tracking-wider">
                    {replacingDoc ? 'Joindre un fichier à la fiche' : 'Déposer une ou plusieurs Pièces'}
                  </h3>
                  <p className="text-[11px] text-teal-200 mt-0.5">
                    Tous formats et toutes tailles acceptés &bull; Optimisation &amp; compression automatiques
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => setModalOpen(false)}
                  className="text-teal-200 hover:text-white p-1 rounded disabled:opacity-40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleUploadSubmit} className="p-4 sm:p-5 space-y-3.5 text-xs overflow-y-auto">
                {/* Drag & Drop File Zone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    handleFilesPicked(e.dataTransfer.files);
                  }}
                  onClick={() => !isUploading && fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-5 text-center transition cursor-pointer ${
                    isDragging
                      ? 'border-teal-600 bg-teal-50/70'
                      : selectedFiles.length > 0
                      ? 'border-emerald-400 bg-emerald-50/40'
                      : 'border-slate-300 hover:border-teal-600 bg-slate-50/70'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple={!replacingDoc}
                    onChange={(e) => handleFilesPicked(e.target.files)}
                    className="hidden"
                  />

                  <div className="w-10 h-10 rounded-full bg-teal-100 text-teal-800 flex items-center justify-center mx-auto mb-2">
                    <Upload className="w-5 h-5" />
                  </div>

                  {selectedFiles.length === 0 ? (
                    <>
                      <p className="font-bold text-slate-800">
                        Cliquez pour choisir {replacingDoc ? 'le fichier' : 'un ou plusieurs fichiers'} ou glissez-déposez ici
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        PDF, Word, Excel, PowerPoint, Images, Vidéos, Audio, QAT, ZIP, CSV... — sans limite de format
                      </p>
                    </>
                  ) : (
                    <div className="space-y-1.5 text-left">
                      <p className="text-[11px] font-bold text-emerald-800 text-center mb-2">
                        {selectedFiles.length} fichier{selectedFiles.length > 1 ? 's' : ''} prêt{selectedFiles.length > 1 ? 's' : ''} à optimiser et archiver
                      </p>
                      <div className="max-h-28 overflow-y-auto space-y-1">
                        {selectedFiles.map((f, idx) => {
                          const fType = detectDocumentFileType(f.name, f.type);
                          return (
                            <div
                              key={`${f.name}-${idx}`}
                              className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-emerald-200 text-[11px]"
                            >
                              <div className="flex items-center space-x-2 min-w-0">
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold font-mono border ${FILE_TYPE_META[fType].badge}`}>
                                  {FILE_TYPE_META[fType].label}
                                </span>
                                <span className="truncate font-semibold text-slate-800">{f.name}</span>
                              </div>
                              <span className="font-mono text-[10px] text-slate-500 shrink-0 ml-2">
                                {formatFileSize(Math.max(1, Math.round(f.size / 1024)))}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      <p className="text-[10px] text-slate-500 text-center pt-1">
                        Cliquez à nouveau pour changer la sélection
                      </p>
                    </div>
                  )}
                </div>

                {/* Title (editable for single file) */}
                {selectedFiles.length <= 1 && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Titre descriptif du document *
                    </label>
                    <input
                      type="text"
                      required
                      value={titleInput}
                      onChange={(e) => setTitleInput(e.target.value)}
                      placeholder="Ex: Rapport consolidé de supervision Atacora"
                      className="w-full border border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Jalon</label>
                    <select
                      value={milestoneInput}
                      onChange={(e) => setMilestoneInput(e.target.value as MilestoneType)}
                      className="w-full border border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 bg-white"
                    >
                      <option value="B09">B09 - eSIGL</option>
                      <option value="B13">B13 - Quantification</option>
                      <option value="TRANSVERSAL">Transversal</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Département</label>
                    <select
                      value={departmentInput}
                      onChange={(e) => setDepartmentInput(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 bg-white"
                    >
                      {DEPARTMENTS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Catégorie documentaire</label>
                  <select
                    value={categoryInput}
                    onChange={(e) => setCategoryInput(e.target.value as DocumentItem['category'])}
                    className="w-full border border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 bg-white"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Notes / Observations <span className="text-slate-400 font-normal">(optionnel)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={descriptionInput}
                    onChange={(e) => setDescriptionInput(e.target.value)}
                    placeholder="Contexte, période couverte, version..."
                    className="w-full border border-slate-300 rounded-lg p-2 outline-none focus:border-teal-700 resize-none"
                  />
                </div>

                {/* Progress Bar during upload */}
                {isUploading && (
                  <div className="p-3 rounded-lg bg-teal-50 border border-teal-200 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-teal-900">
                      <span className="flex items-center space-x-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{uploadStage || 'Optimisation et transfert...'}</span>
                      </span>
                      <span className="font-mono">{uploadProgress}%</span>
                    </div>
                    <div className="w-full h-2 bg-teal-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-700 transition-all duration-200"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {uploadError && (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start space-x-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{uploadError}</span>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 flex justify-end space-x-2">
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-semibold disabled:opacity-50"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isUploading || selectedFiles.length === 0}
                    className="px-5 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg font-bold shadow-xs transition disabled:opacity-50 flex items-center space-x-1.5 cursor-pointer"
                  >
                    {isUploading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Archivage en cours...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {replacingDoc
                            ? 'Enregistrer le fichier'
                            : selectedFiles.length > 1
                            ? `Déposer ${selectedFiles.length} pièces`
                            : 'Déposer et Optimiser'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* UNIVERSAL DOCUMENT VIEWER MODAL                              */}
        {/* ============================================================ */}
        {preview && (
          <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs z-50 flex items-center justify-center p-2 sm:p-4">
            <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden">
              {/* Viewer Header */}
              <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0 flex items-center space-x-2.5">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono border shrink-0 ${
                      (FILE_TYPE_META[preview.doc.file_type] || FILE_TYPE_META.AUTRE).badge
                    }`}
                  >
                    {(FILE_TYPE_META[preview.doc.file_type] || FILE_TYPE_META.AUTRE).label}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-bold truncate">{preview.doc.title}</h3>
                    <p className="text-[10px] text-slate-400 font-mono truncate">
                      {preview.doc.source_label} &bull; Jalon {preview.doc.milestone} &bull; {preview.doc.file_name} &bull; {formatFileSize(preview.doc.file_size_kb)} &bull; {preview.doc.uploaded_by} ({preview.doc.upload_date})
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-1.5 shrink-0">
                  {preview.doc.is_auto_indexed && (
                    <Link
                      href={preview.doc.source_href}
                      className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-teal-200 rounded-lg text-[11px] font-semibold inline-flex items-center space-x-1 transition"
                      title={`Ouvrir dans ${preview.doc.source_label}`}
                    >
                      <span className="hidden sm:inline">{DOCUMENT_SOURCE_META[preview.doc.source_module].shortLabel}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                  {preview.objectUrl && (
                    <a
                      href={preview.objectUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg text-[11px] font-semibold inline-flex items-center space-x-1 transition"
                      title="Ouvrir dans un nouvel onglet"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Nouvel onglet</span>
                    </a>
                  )}
                  {hasStoredBinary(preview.doc) && (
                    <button
                      type="button"
                      onClick={() => handleDownload(preview.doc)}
                      className="px-3 py-1.5 bg-teal-700 hover:bg-teal-600 text-white rounded-lg text-[11px] font-bold inline-flex items-center space-x-1 transition cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Télécharger</span>
                    </button>
                  )}
                  {canDeleteDoc(preview.doc) && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(preview.doc)}
                      className="p-1.5 bg-rose-900/60 hover:bg-rose-700 text-rose-100 rounded-lg transition cursor-pointer"
                      title="Supprimer ce document"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={closePreview}
                    className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer"
                    title="Fermer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Viewer Body */}
              <div className="flex-1 bg-slate-100 overflow-auto flex flex-col">
                {preview.loading ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 space-y-3">
                    <Loader2 className="w-8 h-8 text-teal-700 animate-spin" />
                    <p className="text-xs font-bold text-slate-700">
                      Chargement et décompression du document ({preview.progress}%)...
                    </p>
                    <div className="w-56 h-2 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-700 transition-all duration-200"
                        style={{ width: `${preview.progress}%` }}
                      />
                    </div>
                  </div>
                ) : preview.error ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto space-y-4">
                    <div className="w-14 h-14 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center">
                      <AlertCircle className="w-7 h-7" />
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed font-medium">{preview.error}</p>
                    {!hasStoredBinary(preview.doc) && !isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = preview.doc;
                          closePreview();
                          openAttachFileModal(target);
                        }}
                        className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold inline-flex items-center space-x-1.5"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>Joindre le fichier maintenant</span>
                      </button>
                    )}
                  </div>
                ) : preview.doc.file_type === 'PDF' && preview.objectUrl ? (
                  <iframe
                    src={preview.objectUrl}
                    title={preview.doc.title}
                    className="w-full h-full border-0 bg-white"
                  />
                ) : preview.doc.file_type === 'IMAGE' && preview.objectUrl ? (
                  <div className="flex-1 flex items-center justify-center p-4 bg-slate-900/95">
                    <img
                      src={preview.objectUrl}
                      alt={preview.doc.title}
                      className="max-w-full max-h-full object-contain rounded shadow-lg"
                    />
                  </div>
                ) : preview.doc.file_type === 'VIDEO' && preview.objectUrl ? (
                  <div className="flex-1 flex items-center justify-center p-4 bg-black">
                    <video src={preview.objectUrl} controls className="max-w-full max-h-full rounded" />
                  </div>
                ) : preview.doc.file_type === 'AUDIO' && preview.objectUrl ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 space-y-4">
                    <div className="w-16 h-16 rounded-full bg-cyan-100 text-cyan-800 flex items-center justify-center">
                      <Music className="w-8 h-8" />
                    </div>
                    <p className="text-sm font-bold text-slate-800">{preview.doc.title}</p>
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
                  /* Fallback rich card for Word, PowerPoint, Archives, QAT, etc. */
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto space-y-4">
                    <div className="w-16 h-16 rounded-2xl bg-white border border-slate-200 shadow-sm text-teal-800 flex items-center justify-center">
                      {renderFileTypeIcon(preview.doc.file_type, 'w-8 h-8')}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">{preview.doc.title}</h4>
                      <p className="text-xs font-mono text-slate-500 mt-1 break-all">{preview.doc.file_name}</p>
                      <p className="text-[11px] text-slate-500 mt-2">
                        Aperçu direct non pris en charge par le navigateur pour ce format ({preview.doc.file_type}). Cliquez ci-dessous pour ouvrir ou télécharger le fichier original complet.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => handleDownload(preview.doc)}
                        className="px-5 py-2.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold shadow-sm inline-flex items-center space-x-2 cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>Télécharger le fichier ({formatFileSize(preview.doc.original_size_kb || preview.doc.file_size_kb)})</span>
                      </button>
                    </div>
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
                  <h3 className="text-sm font-bold text-slate-900">Supprimer cette pièce ?</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Voulez-vous supprimer définitivement <strong>{deleteTarget.title}</strong>{' '}
                    (<span className="font-mono">{deleteTarget.file_name}</span>) ? Cette action supprimera également les données archivées sur le serveur.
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
    </ModuleGuard>
  );
}

export default function DocumentationPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-500 font-sans">Chargement de la Documentation...</div>}>
      <DocumentationInner />
    </Suspense>
  );
}

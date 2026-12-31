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
  generateUnifiedPdfBlob,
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
  Folder,
  FolderOpen,
  List,
  ArrowUpRight,
  ArrowLeft,
  ChevronRight,
  Layers,
  RotateCcw,
} from 'lucide-react';

const DEPARTMENTS = ['National', 'Atacora', 'Donga', 'Mono', 'Plateau', 'Alibori'];

const CATEGORY_LABELS: Record<DocumentItem['category'], string> = {
  PREUVE_VERIFICATION: 'Preuve de Vérification',
  RAPPORT_MISSION: 'Rapport',
  LISTE_PRESENCE: 'Liste de Présence',
  FICHIER_QAT: 'Fichier QAT',
  FICHE_POA: 'Fiche POA',
  AUTRE: 'Autre Document',
};

const FILE_TYPE_META: Record<DocumentFileType, { label: string; iconBg: string; badge: string }> = {
  PDF: { label: 'PDF', iconBg: 'bg-rose-50 text-rose-600 border-rose-100', badge: 'bg-rose-50 text-rose-700 border-rose-200' },
  WORD: { label: 'WORD', iconBg: 'bg-blue-50 text-blue-600 border-blue-100', badge: 'bg-blue-50 text-blue-700 border-blue-200' },
  EXCEL: { label: 'EXCEL', iconBg: 'bg-emerald-50 text-emerald-600 border-emerald-100', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  POWERPOINT: { label: 'PPT', iconBg: 'bg-orange-50 text-orange-600 border-orange-100', badge: 'bg-orange-50 text-orange-700 border-orange-200' },
  IMAGE: { label: 'IMAGE', iconBg: 'bg-purple-50 text-purple-600 border-purple-100', badge: 'bg-purple-50 text-purple-700 border-purple-200' },
  VIDEO: { label: 'VIDÉO', iconBg: 'bg-indigo-50 text-indigo-600 border-indigo-100', badge: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  AUDIO: { label: 'AUDIO', iconBg: 'bg-cyan-50 text-cyan-600 border-cyan-100', badge: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
  ARCHIVE: { label: 'ARCHIVE', iconBg: 'bg-amber-50 text-amber-700 border-amber-100', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  TEXT: { label: 'TEXTE', iconBg: 'bg-slate-100 text-slate-600 border-slate-200', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  AUTRE: { label: 'FICHIER', iconBg: 'bg-slate-100 text-slate-600 border-slate-200', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const SOURCE_ACCENTS: Record<DocumentSourceModule, { dot: string; folderBg: string; pill: string }> = {
  MISSIONS: { dot: 'bg-emerald-500', folderBg: 'bg-emerald-50 text-emerald-700 border-emerald-100', pill: 'bg-emerald-50 text-emerald-800' },
  B13: { dot: 'bg-blue-600', folderBg: 'bg-blue-50 text-blue-700 border-blue-100', pill: 'bg-blue-50 text-blue-800' },
  RAPPORTS_EQUIPE: { dot: 'bg-cyan-500', folderBg: 'bg-cyan-50 text-cyan-700 border-cyan-100', pill: 'bg-cyan-50 text-cyan-800' },
  SEANCES: { dot: 'bg-indigo-500', folderBg: 'bg-indigo-50 text-indigo-700 border-indigo-100', pill: 'bg-indigo-50 text-indigo-800' },
  RAPPORTS: { dot: 'bg-sky-500', folderBg: 'bg-sky-50 text-sky-700 border-sky-100', pill: 'bg-sky-50 text-sky-800' },
  PLANNING: { dot: 'bg-amber-500', folderBg: 'bg-amber-50 text-amber-700 border-amber-100', pill: 'bg-amber-50 text-amber-800' },
  BUDGET: { dot: 'bg-purple-500', folderBg: 'bg-purple-50 text-purple-700 border-purple-100', pill: 'bg-purple-50 text-purple-800' },
  CHAT: { dot: 'bg-rose-500', folderBg: 'bg-rose-50 text-rose-700 border-rose-100', pill: 'bg-rose-50 text-rose-800' },
  GED: { dot: 'bg-teal-600', folderBg: 'bg-teal-50 text-teal-700 border-teal-100', pill: 'bg-teal-50 text-teal-800' },
};

const ORDERED_MODULES: DocumentSourceModule[] = [
  'MISSIONS',
  'B13',
  'RAPPORTS_EQUIPE',
  'SEANCES',
  'RAPPORTS',
  'PLANNING',
  'BUDGET',
  'CHAT',
  'GED',
];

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

function hasStoredBinary(doc: UnifiedDocumentItem): boolean {
  return Boolean(
    doc.generated_pdf ||
      (doc.chunk_ids && doc.chunk_ids.length > 0) ||
      (doc.file_url && doc.file_url.length > 0)
  );
}

async function resolveDocumentBlob(
  doc: UnifiedDocumentItem,
  onProgress?: (pct: number) => void
): Promise<Blob | null> {
  if (doc.generated_pdf) {
    onProgress?.(40);
    const blob = await generateUnifiedPdfBlob(doc.generated_pdf);
    onProgress?.(100);
    return blob;
  }
  return fetchDocumentBlob(doc, onProgress);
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

interface FolderGroup {
  folderKey: string;
  folderName: string;
  cleanTitle: string;
  source_module: DocumentSourceModule;
  source_label: string;
  source_href: string;
  milestone: MilestoneType;
  work_plan_code?: string;
  latestDate: string;
  totalSizeKb: number;
  docs: UnifiedDocumentItem[];
}

function stripFolderPrefix(name: string): string {
  return name.replace(/^(Mission|Séance|POA B13 \([^)]+\)|Suivi QAT \([^)]+\)|Réunions GTT \([^)]+\)|Preuves B13 \([^)]+\)|Rapports d'Équipe|Rapport [^•]+|Planning Hebdo|Budget & Finances|Chat Équipe|GED Directe)\s*•\s*/i, '').trim() || name;
}

function DocumentationInner() {
  const {
    documents,
    addDocument,
    updateDocument,
    deleteDocument,
    b13Items,
    meetings,
    missions,
    periodicReports,
    monthlyReports,
    weeklyActivities,
    expenditures,
    chatMessages,
    users,
    currentUser,
  } = useApp();

  const isReadOnly = isReadOnlyRole(currentUser);
  const isDirection = currentUser?.role === 'direction' || Boolean(currentUser?.is_super_admin);
  const searchParams = useSearchParams();

  // Navigation & View state
  const [viewMode, setViewMode] = useState<'FOLDERS' | 'LIST'>('FOLDERS');
  const [openFolderKey, setOpenFolderKey] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSource, setSelectedSource] = useState<'ALL' | DocumentSourceModule>('ALL');
  const [selectedMilestone, setSelectedMilestone] = useState('ALL');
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

  // Download state
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadPct, setDownloadPct] = useState<number>(0);

  // Preview modal state
  const [preview, setPreview] = useState<PreviewState | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<UnifiedDocumentItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Agrégation temps réel de TOUS les documents, rapports d'équipes et pièces jointes
  const allUnifiedDocs = useMemo(
    () =>
      buildUnifiedDocuments({
        documents,
        b13Items,
        meetings,
        missions,
        periodicReports,
        monthlyReports,
        weeklyActivities,
        budgetExpenditures: expenditures,
        chatMessages,
        currentUserId: currentUser?.id,
        users,
      }),
    [documents, b13Items, meetings, missions, periodicReports, monthlyReports, weeklyActivities, expenditures, chatMessages, currentUser?.id, users]
  );

  const sourceCounts = useMemo(() => {
    const counts: Record<DocumentSourceModule, number> = {
      GED: 0,
      B13: 0,
      SEANCES: 0,
      MISSIONS: 0,
      RAPPORTS: 0,
      RAPPORTS_EQUIPE: 0,
      PLANNING: 0,
      BUDGET: 0,
      CHAT: 0,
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
      const matchesType = selectedFileType === 'ALL' || doc.file_type === selectedFileType;
      const matchesDept = selectedDept === 'ALL' || (doc.department || 'National') === selectedDept;
      return matchesSource && matchesSearch && matchesMilestone && matchesType && matchesDept;
    });
  }, [allUnifiedDocs, selectedSource, searchQuery, selectedMilestone, selectedFileType, selectedDept]);

  const groupedFolders = useMemo<FolderGroup[]>(() => {
    const map = new Map<string, FolderGroup>();

    for (const doc of filteredDocs) {
      const key = `${doc.source_module}::${doc.source_folder}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          folderKey: key,
          folderName: doc.source_folder,
          cleanTitle: stripFolderPrefix(doc.source_folder),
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

  const activeFolder = useMemo(
    () => (openFolderKey ? groupedFolders.find((f) => f.folderKey === openFolderKey) || null : null),
    [openFolderKey, groupedFolders]
  );

  const totalArchiveKb = useMemo(() => {
    return allUnifiedDocs.reduce((sum, d) => sum + (d?.file_size_kb || 0), 0);
  }, [allUnifiedDocs]);

  const hasActiveFilters =
    selectedSource !== 'ALL' ||
    selectedMilestone !== 'ALL' ||
    selectedFileType !== 'ALL' ||
    selectedDept !== 'ALL' ||
    searchQuery.trim() !== '';

  const resetAllFilters = () => {
    setSelectedSource('ALL');
    setSelectedMilestone('ALL');
    setSelectedFileType('ALL');
    setSelectedDept('ALL');
    setSearchQuery('');
    setOpenFolderKey(null);
  };

  // Upload handlers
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
          ? `${selectedFiles.length} pièces déposées et archivées avec succès.`
          : replacingDoc
          ? `Fichier joint pour « ${titleInput || replacingDoc.title} ».`
          : `Pièce « ${titleInput || selectedFiles[0].name} » déposée avec succès.`
      );
    } catch (err: any) {
      setUploadError(err?.message || "Une erreur s'est produite pendant le transfert. Veuillez réessayer.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleDownload = async (doc: UnifiedDocumentItem) => {
    if (!hasStoredBinary(doc)) {
      showNotice(
        'error',
        doc.is_auto_indexed
          ? "Ce fichier est en cours de synchronisation depuis son module d'origine. Réessayez dans quelques instants ou consultez-le depuis le module source."
          : "Ce document ancien ne contient pas encore de fichier joint. Utilisez « Joindre » pour y associer la pièce."
      );
      return;
    }

    setDownloadingId(doc.id);
    setDownloadPct(15);
    try {
      const blob = await resolveDocumentBlob(doc, (pct) => setDownloadPct(pct));
      if (!blob) {
        showNotice('error', 'Fichier introuvable.');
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
        error: doc.is_auto_indexed
          ? "Le contenu de cette pièce jointe est en cours de synchronisation depuis son module d'origine. Patientez quelques instants puis rouvrez l'aperçu."
          : "Cette fiche ne contient pas encore de fichier joint. Cliquez sur « Joindre le fichier » pour y déposer la pièce.",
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
      progress: 15,
      error: null,
      objectUrl: null,
      textContent: null,
      excelSheets: null,
      activeSheetIdx: 0,
    });

    try {
      const blob = await resolveDocumentBlob(doc, (pct) => {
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
        textContent =
          rawText.length > 200_000
            ? `${rawText.slice(0, 200_000)}\n\n... [Aperçu tronqué — utilisez Télécharger pour le fichier complet]`
            : rawText;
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
              rows: jsonRows
                .slice(0, 150)
                .map((r) => (Array.isArray(r) ? r.slice(0, 25).map((c) => String(c ?? '')) : [])),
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

  // Helper de rendu d'une ligne documentaire propre et aérée
  const renderDocumentRow = (doc: UnifiedDocumentItem, showFolderSubtitle = false) => {
    const typeMeta = FILE_TYPE_META[doc.file_type] || FILE_TYPE_META.AUTRE;
    const accent = SOURCE_ACCENTS[doc.source_module];
    const stored = hasStoredBinary(doc);
    const isThisDownloading = downloadingId === doc.id;
    const allowDelete = canDeleteDoc(doc);
    const folderKey = `${doc.source_module}::${doc.source_folder}`;

    return (
      <div
        key={doc.id}
        className="px-5 py-3.5 hover:bg-slate-50/90 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 group"
      >
        <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
          {/* Icône format épurée */}
          <button
            type="button"
            onClick={() => handlePreview(doc)}
            className={`w-10 h-10 rounded-xl border flex flex-col items-center justify-center shrink-0 transition group-hover:scale-105 cursor-pointer ${typeMeta.iconBg}`}
            title={`Visualiser (${typeMeta.label})`}
          >
            {renderFileTypeIcon(doc.file_type, 'w-4 h-4')}
            <span className="text-[8px] font-black tracking-wider mt-0.5 leading-none">{typeMeta.label}</span>
          </button>

          {/* Titre & métadonnées légères */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4
                onClick={() => handlePreview(doc)}
                className="text-[13px] font-bold text-slate-900 group-hover:text-teal-800 transition cursor-pointer truncate max-w-full"
                title={doc.title}
              >
                {doc.title}
              </h4>
              {doc.doc_badge && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 shrink-0">
                  {doc.doc_badge}
                </span>
              )}
              {!stored && !doc.is_auto_indexed && !isReadOnly && (
                <button
                  type="button"
                  onClick={() => openAttachFileModal(doc)}
                  className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Paperclip className="w-2.5 h-2.5" />
                  <span>Joindre fichier</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 mt-1">
              {showFolderSubtitle && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('FOLDERS');
                      setSearchQuery('');
                      setOpenFolderKey(folderKey);
                    }}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-semibold text-[10.5px] hover:underline cursor-pointer ${accent.pill}`}
                  >
                    <Folder className="w-3 h-3" />
                    <span className="truncate max-w-[200px]">{stripFolderPrefix(doc.source_folder)}</span>
                  </button>
                  <span className="text-slate-300">&bull;</span>
                </>
              )}
              <span className="font-medium text-slate-600">{doc.uploaded_by}</span>
              <span className="text-slate-300">&bull;</span>
              <span>{doc.upload_date || '—'}</span>
              <span className="text-slate-300">&bull;</span>
              <span className="font-mono text-[10.5px]">{formatFileSize(doc.file_size_kb)}</span>
              {showFolderSubtitle && (
                <>
                  <span className="text-slate-300">&bull;</span>
                  <span className="font-semibold text-slate-600">Jalon {doc.milestone}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Actions propres et discrètes */}
        <div className="flex items-center gap-2 pl-13 sm:pl-0 shrink-0">
          <button
            type="button"
            onClick={() => handlePreview(doc)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-teal-50 text-slate-700 hover:text-teal-900 border border-slate-200 hover:border-teal-300 transition cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Visualiser</span>
          </button>

          <button
            type="button"
            disabled={isThisDownloading || !stored}
            onClick={() => handleDownload(doc)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-800 hover:bg-teal-900 text-white shadow-2xs transition disabled:opacity-40 cursor-pointer"
            title={stored ? 'Télécharger le document' : 'Aucun fichier joint'}
          >
            {isThisDownloading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{downloadPct}%</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Télécharger</span>
              </>
            )}
          </button>

          {allowDelete && (
            <button
              type="button"
              onClick={() => setDeleteTarget(doc)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
              title="Supprimer définitivement"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  };

  const isSearching = searchQuery.trim().length > 0;

  return (
    <ModuleGuard moduleId="documentation">
      <div className="space-y-6 font-sans pb-10">
        {/* Toast feedback */}
        {notice && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between border shadow-xs ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center space-x-2">
              {notice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
            <button onClick={() => setNotice(null)} className="ml-3 opacity-60 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* EN-TÊTE EXECUTIVE PREMIUM */}
        <div className="bg-gradient-to-r from-slate-900 via-teal-950 to-teal-900 rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
          <div className="absolute right-0 top-0 w-72 h-full bg-white/[0.03] -skew-x-12 pointer-events-none" />
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-teal-400/20 text-teal-200 border border-teal-400/30">
                  GED &amp; Archives Centralisées
                </span>
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight">
                Bibliothèque Documentaire
              </h1>
              <p className="text-xs sm:text-sm text-teal-100/75 max-w-xl leading-relaxed">
                Tous vos documents, rapports d&apos;équipes de missions, procès-verbaux et pièces justificatives classés automatiquement par dossier.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Indicateurs synthétiques épurés */}
              <div className="flex items-center gap-4 px-4 py-2.5 rounded-xl bg-white/10 backdrop-blur-xs border border-white/15">
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-teal-200/80 font-semibold">Dossiers</span>
                  <span className="text-lg font-extrabold leading-tight">{groupedFolders.length}</span>
                </div>
                <div className="w-px h-7 bg-white/15" />
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-teal-200/80 font-semibold">Documents</span>
                  <span className="text-lg font-extrabold leading-tight">{allUnifiedDocs.length}</span>
                </div>
                <div className="w-px h-7 bg-white/15 hidden sm:block" />
                <div className="hidden sm:block">
                  <span className="block text-[10px] uppercase tracking-wider text-teal-200/80 font-semibold">Volume</span>
                  <span className="text-sm font-bold leading-tight">{formatFileSize(totalArchiveKb)}</span>
                </div>
              </div>

              {!isReadOnly ? (
                <button
                  type="button"
                  onClick={openNewUploadModal}
                  className="px-4 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold shadow-md transition inline-flex items-center gap-2 cursor-pointer active:scale-[0.99]"
                >
                  <Upload className="w-4 h-4" />
                  <span>Déposer un document</span>
                </button>
              ) : (
                <span className="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-white/10 text-teal-100 border border-white/20">
                  {currentUser?.role === 'conseil_admin'
                    ? "👁️ Conseil d'Administration"
                    : '👁️ Consultation Seule'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* EXPLORATEUR 2 COLONNES AÉRÉ */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* COLONNE GAUCHE : NAVIGATION PAR ESPACES & JALONS */}
          <aside className="lg:col-span-3 bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 space-y-5 lg:sticky lg:top-4">
            {/* Espaces (Modules) */}
            <div>
              <h2 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest px-2 mb-2">
                Espaces documentaires
              </h2>
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSource('ALL');
                    setOpenFolderKey(null);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    selectedSource === 'ALL'
                      ? 'bg-teal-900 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100/80'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Layers className="w-3.5 h-3.5 shrink-0 opacity-80" />
                    <span className="truncate">Tous les modules</span>
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      selectedSource === 'ALL' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {allUnifiedDocs.length}
                  </span>
                </button>

                {ORDERED_MODULES.map((mod) => {
                  const meta = DOCUMENT_SOURCE_META[mod];
                  const accent = SOURCE_ACCENTS[mod];
                  const count = sourceCounts[mod] || 0;
                  const active = selectedSource === mod;
                  return (
                    <button
                      key={mod}
                      type="button"
                      onClick={() => {
                        setSelectedSource(active ? 'ALL' : mod);
                        setOpenFolderKey(null);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-teal-50 text-teal-900 border border-teal-200/90'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${accent.dot}`} />
                        <span className="truncate">{meta.label}</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          active ? 'bg-teal-100 text-teal-900' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="h-px bg-slate-100" />

            {/* Filtre Jalon épuré */}
            <div>
              <h2 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest px-2 mb-2">
                Jalon contractuel
              </h2>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'ALL', label: 'Tous' },
                  { id: 'B09', label: 'B09' },
                  { id: 'B13', label: 'B13' },
                  { id: 'TRANSVERSAL', label: 'Transversal' },
                ].map((ms) => (
                  <button
                    key={ms.id}
                    type="button"
                    onClick={() => {
                      setSelectedMilestone(ms.id);
                      setOpenFolderKey(null);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                      selectedMilestone === ms.id
                        ? 'bg-teal-800 text-white border-teal-800 shadow-2xs'
                        : 'bg-slate-50 text-slate-600 border-slate-200/80 hover:bg-slate-100'
                    }`}
                  >
                    {ms.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-px bg-slate-100" />

            {/* Filtres secondaires discrets */}
            <div className="space-y-2.5">
              <h2 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest px-2">
                Affiner
              </h2>
              <select
                value={selectedFileType}
                onChange={(e) => setSelectedFileType(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-xl px-3 py-2 bg-slate-50/70 font-medium text-slate-700 outline-none focus:border-teal-700 focus:bg-white transition"
              >
                <option value="ALL">Tous les formats</option>
                {Object.entries(FILE_TYPE_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    Format : {v.label}
                  </option>
                ))}
              </select>

              <select
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-xl px-3 py-2 bg-slate-50/70 font-medium text-slate-700 outline-none focus:border-teal-700 focus:bg-white transition"
              >
                <option value="ALL">Tous les départements</option>
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-teal-900 bg-slate-100 hover:bg-teal-50 transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Réinitialiser les filtres</span>
                </button>
              )}
            </div>
          </aside>

          {/* COLONNE DROITE : ZONE PRINCIPALE EXPLORATEUR */}
          <main className="lg:col-span-9 space-y-4 min-w-0">
            {/* Barre de recherche + sélecteur Dossiers / Liste */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Rechercher un dossier, un rapport d'équipe, un document, un auteur..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (e.target.value.trim()) setOpenFolderKey(null);
                  }}
                  className="w-full pl-10 pr-9 py-2.5 text-xs sm:text-[13px] bg-white border border-slate-200/90 rounded-xl shadow-2xs outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/10 transition placeholder:text-slate-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center p-1 bg-white rounded-xl border border-slate-200/90 shadow-2xs shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('FOLDERS');
                    setOpenFolderKey(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                    viewMode === 'FOLDERS' && !isSearching
                      ? 'bg-teal-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Dossiers</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('LIST');
                    setOpenFolderKey(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                    viewMode === 'LIST' || isSearching
                      ? 'bg-teal-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Tous les fichiers</span>
                </button>
              </div>
            </div>

            {/* ÉTAT VIDE */}
            {filteredDocs.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-14 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <FolderOpen className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-slate-700">Aucun document trouvé</p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Modifiez vos critères de filtre ou déposez un nouveau document dans la bibliothèque.
                </p>
                <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                    >
                      Réinitialiser les filtres
                    </button>
                  )}
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={openNewUploadModal}
                      className="px-4 py-2 rounded-xl bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Déposer un document</span>
                    </button>
                  )}
                </div>
              </div>
            ) : activeFolder && viewMode === 'FOLDERS' && !isSearching ? (
              /* VUE INTÉRIEURE D'UN DOSSIER OUVERT (ÉPURÉE & RESPIRANTE) */
              <div className="space-y-4">
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setOpenFolderKey(null)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 hover:text-teal-950 transition cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Retour aux dossiers</span>
                    </button>

                    {activeFolder.source_module !== 'GED' && (
                      <Link
                        href={activeFolder.source_href}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-teal-50 text-slate-700 hover:text-teal-900 border border-slate-200 hover:border-teal-300 text-xs font-semibold transition"
                      >
                        <span>Ouvrir dans {activeFolder.source_label}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    )}
                  </div>

                  <div className="flex items-start gap-3.5 pt-1">
                    <div
                      className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
                        SOURCE_ACCENTS[activeFolder.source_module].folderBg
                      }`}
                    >
                      <FolderOpen className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            SOURCE_ACCENTS[activeFolder.source_module].pill
                          }`}
                        >
                          {activeFolder.source_label}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          Jalon {activeFolder.milestone}
                        </span>
                        {activeFolder.work_plan_code && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-teal-50 text-teal-800">
                            {activeFolder.work_plan_code}
                          </span>
                        )}
                      </div>
                      <h2 className="text-base font-extrabold text-slate-900 leading-snug">
                        {activeFolder.cleanTitle}
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        {activeFolder.docs.length} document{activeFolder.docs.length > 1 ? 's' : ''} &bull;{' '}
                        {formatFileSize(activeFolder.totalSizeKb)}
                        {activeFolder.latestDate ? ` • Mis à jour le ${activeFolder.latestDate}` : ''}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Liste aérée des documents du dossier */}
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs divide-y divide-slate-100 overflow-hidden">
                  {activeFolder.docs.map((doc) => renderDocumentRow(doc, false))}
                </div>
              </div>
            ) : viewMode === 'FOLDERS' && !isSearching ? (
              /* GRILLE DE CARTES DOSSIERS PREMIUM (CALME, LISIBLE, ZÉRO SURCHARGE) */
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {groupedFolders.map((folder) => {
                  const accent = SOURCE_ACCENTS[folder.source_module];
                  const teamReportsCount = folder.docs.filter((d) => Boolean(d.generated_pdf)).length;

                  return (
                    <div
                      key={folder.folderKey}
                      onClick={() => setOpenFolderKey(folder.folderKey)}
                      className="bg-white rounded-2xl border border-slate-200/90 p-5 hover:border-teal-500/60 hover:shadow-md transition-all cursor-pointer flex flex-col justify-between group"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition group-hover:scale-105 ${accent.folderBg}`}>
                            <Folder className="w-5 h-5" />
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap justify-end">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${accent.pill}`}>
                              {DOCUMENT_SOURCE_META[folder.source_module].shortLabel}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                              {folder.milestone}
                            </span>
                          </div>
                        </div>

                        <div>
                          <h3
                            className="text-sm font-bold text-slate-900 group-hover:text-teal-900 leading-snug line-clamp-2 transition"
                            title={folder.cleanTitle}
                          >
                            {folder.cleanTitle}
                          </h3>
                          <div className="flex flex-wrap items-center gap-2 mt-1.5">
                            {folder.work_plan_code && (
                              <span className="text-[10.5px] font-mono font-semibold text-teal-800 bg-teal-50 px-1.5 py-0.2 rounded">
                                {folder.work_plan_code}
                              </span>
                            )}
                            {teamReportsCount > 0 && (
                              <span className="text-[10.5px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.2 rounded-full">
                                {teamReportsCount} rapport{teamReportsCount > 1 ? 's' : ''} d&apos;équipe
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="pt-3.5 mt-4 border-t border-slate-100 flex items-center justify-between text-xs">
                        <span className="text-slate-500 font-medium">
                          <strong className="text-slate-800">{folder.docs.length}</strong> pièce{folder.docs.length > 1 ? 's' : ''}
                          {folder.latestDate ? ` • ${folder.latestDate}` : ''}
                        </span>
                        <span className="inline-flex items-center gap-0.5 font-bold text-teal-800 group-hover:translate-x-0.5 transition-transform">
                          <span>Ouvrir</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* VUE LISTE COMPLÈTE / RÉSULTATS DE RECHERCHE */
              <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
                <div className="px-5 py-3 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">
                    {filteredDocs.length} document{filteredDocs.length > 1 ? 's' : ''}
                    {isSearching ? ` pour « ${searchQuery} »` : ''}
                  </span>
                  <span className="text-[11px] text-slate-400">Triés par date décroissante</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {filteredDocs.map((doc) => renderDocumentRow(doc, true))}
                </div>
              </div>
            )}
          </main>
        </div>

        {/* ============================================================ */}
        {/* UPLOAD / ATTACH FILE MODAL (ANY FORMAT & SIZE, OPTIMIZED)    */}
        {/* ============================================================ */}
        {modalOpen && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
              <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-gradient-to-r from-slate-900 to-teal-900 text-white shrink-0">
                <div>
                  <h3 className="font-bold text-sm tracking-tight">
                    {replacingDoc ? 'Joindre un fichier à la fiche' : 'Déposer des documents'}
                  </h3>
                  <p className="text-[11px] text-teal-200 mt-0.5">
                    Tous formats et toutes tailles acceptés &bull; Optimisation automatique
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => setModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white disabled:opacity-40 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleUploadSubmit} className="p-5 space-y-4 text-xs overflow-y-auto">
                {/* Drag & Drop Picker */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Fichier(s) à archiver <span className="text-rose-600">*</span>
                  </label>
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
                        ? 'border-teal-600 bg-teal-50'
                        : selectedFiles.length > 0
                        ? 'border-emerald-400 bg-emerald-50/40'
                        : 'border-slate-300 bg-slate-50/70 hover:border-teal-500 hover:bg-teal-50/30'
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
                    <p className="font-bold text-slate-800">
                      Cliquez pour parcourir ou glissez-déposez vos fichiers ici
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      PDF, Word, Excel, PowerPoint, Images, Vidéos, Audio, ZIP, QAT...
                    </p>
                  </div>

                  {selectedFiles.length > 0 && (
                    <div className="mt-2.5 space-y-1.5 max-h-36 overflow-y-auto">
                      {selectedFiles.map((f, i) => {
                        const detected = detectDocumentFileType(f.name, f.type);
                        return (
                          <div
                            key={`${f.name}-${i}`}
                            className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200"
                          >
                            <div className="flex items-center space-x-2 min-w-0">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold font-mono border shrink-0 ${FILE_TYPE_META[detected].badge}`}
                              >
                                {FILE_TYPE_META[detected].label}
                              </span>
                              <span className="font-semibold text-slate-800 truncate">{f.name}</span>
                              <span className="text-[10px] text-slate-400 font-mono shrink-0">
                                ({formatFileSize(Math.max(1, Math.round(f.size / 1024)))})
                              </span>
                            </div>
                            {!isUploading && (
                              <button
                                type="button"
                                onClick={() => setSelectedFiles((prev) => prev.filter((_, idx) => idx !== i))}
                                className="text-slate-400 hover:text-rose-600 ml-2 shrink-0 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {selectedFiles.length <= 1 && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Titre du document</label>
                    <input
                      type="text"
                      value={titleInput}
                      onChange={(e) => setTitleInput(e.target.value)}
                      placeholder="Ex : Rapport de supervision eSIGL — Atacora"
                      className="w-full border border-slate-300 rounded-xl p-2.5 outline-none focus:border-teal-700"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Jalon</label>
                    <select
                      value={milestoneInput}
                      onChange={(e) => setMilestoneInput(e.target.value as MilestoneType)}
                      className="w-full border border-slate-300 rounded-xl p-2.5 outline-none focus:border-teal-700 bg-white"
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
                      className="w-full border border-slate-300 rounded-xl p-2.5 outline-none focus:border-teal-700 bg-white"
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
                  <label className="block font-semibold text-slate-700 mb-1">Catégorie</label>
                  <select
                    value={categoryInput}
                    onChange={(e) => setCategoryInput(e.target.value as DocumentItem['category'])}
                    className="w-full border border-slate-300 rounded-xl p-2.5 outline-none focus:border-teal-700 bg-white"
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
                    Notes <span className="text-slate-400 font-normal">(optionnel)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={descriptionInput}
                    onChange={(e) => setDescriptionInput(e.target.value)}
                    placeholder="Contexte, période couverte, version..."
                    className="w-full border border-slate-300 rounded-xl p-2.5 outline-none focus:border-teal-700 resize-none"
                  />
                </div>

                {isUploading && (
                  <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 space-y-1.5">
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
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start space-x-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{uploadError}</span>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 flex justify-end space-x-2">
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isUploading || selectedFiles.length === 0}
                    className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-xl font-bold shadow-xs inline-flex items-center space-x-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {isUploading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Transfert ({uploadProgress}%)...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {selectedFiles.length > 1
                            ? `Déposer ${selectedFiles.length} fichiers`
                            : 'Déposer et Archiver'}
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
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-300 w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0 flex items-center space-x-3">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono border shrink-0 ${
                      (FILE_TYPE_META[preview.doc.file_type] || FILE_TYPE_META.AUTRE).badge
                    }`}
                  >
                    {(FILE_TYPE_META[preview.doc.file_type] || FILE_TYPE_META.AUTRE).label}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-bold truncate">{preview.doc.title}</h3>
                    <p className="text-[10.5px] text-slate-400 truncate">
                      {preview.doc.source_label} &bull; Jalon {preview.doc.milestone} &bull; {preview.doc.uploaded_by} ({preview.doc.upload_date})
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

              <div className="flex-1 bg-slate-100 overflow-auto flex flex-col">
                {preview.loading ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 space-y-3">
                    <Loader2 className="w-8 h-8 text-teal-700 animate-spin" />
                    <p className="text-xs font-bold text-slate-700">
                      Préparation du document ({preview.progress}%)...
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
                    {!hasStoredBinary(preview.doc) && !preview.doc.is_auto_indexed && !isReadOnly && (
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
                    {/* eslint-disable-next-line @next/next/no-img-element */}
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
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto space-y-4">
                    <div className="w-16 h-16 rounded-2xl bg-white border border-slate-200 shadow-sm text-teal-800 flex items-center justify-center">
                      {renderFileTypeIcon(preview.doc.file_type, 'w-8 h-8')}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">{preview.doc.title}</h4>
                      <p className="text-xs font-mono text-slate-500 mt-1 break-all">{preview.doc.file_name}</p>
                      <p className="text-[11px] text-slate-500 mt-2">
                        Aperçu direct non pris en charge par le navigateur pour ce format ({preview.doc.file_type}). Cliquez ci-dessous pour télécharger le fichier original complet.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDownload(preview.doc)}
                      className="px-5 py-2.5 bg-teal-800 hover:bg-teal-900 text-white rounded-xl text-xs font-bold shadow-sm inline-flex items-center space-x-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Télécharger ({formatFileSize(preview.doc.original_size_kb || preview.doc.file_size_kb)})</span>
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
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-5 space-y-4">
              <div className="flex items-start space-x-3">
                <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Supprimer cette pièce ?</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Voulez-vous supprimer définitivement <strong>{deleteTarget.title}</strong>{' '}
                    (<span className="font-mono">{deleteTarget.file_name}</span>) ?
                  </p>
                </div>
              </div>
              <div className="flex justify-end space-x-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-1.5 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={handleConfirmDelete}
                  className="px-4 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded-xl text-xs font-bold inline-flex items-center space-x-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Suppression...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Supprimer</span>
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
    <Suspense fallback={<div className="p-8 text-center text-slate-500 font-sans">Chargement de la Bibliothèque Documentaire...</div>}>
      <DocumentationInner />
    </Suspense>
  );
}

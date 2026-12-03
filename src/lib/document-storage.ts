import { supabase, isSupabaseConfigured } from './supabase';
import { DocumentFileType, DocumentItem } from '@/types';

const CHUNK_CHAR_SIZE = 600_000; // ~450 KB binaires par bloc (garantit des requêtes ultra-rapides et fiables)
const UPLOAD_CONCURRENCY = 2;
const DOWNLOAD_CONCURRENCY = 4;

// Cache mémoire de session pour éviter tout re-téléchargement lors de Visualiser -> Télécharger
const sessionBlobCache = new Map<string, Blob>();

/**
 * Détecte automatiquement le type logique d'un fichier à partir de son nom et type MIME.
 */
export function detectDocumentFileType(fileName: string, mimeType = ''): DocumentFileType {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const mime = mimeType.toLowerCase();

  if (ext === 'pdf' || mime === 'application/pdf') return 'PDF';
  if (['xls', 'xlsx', 'xlsm', 'xlsb', 'ods', 'csv'].includes(ext) || mime.includes('spreadsheet') || mime.includes('excel') || mime === 'text/csv') {
    return 'EXCEL';
  }
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext) || mime.includes('wordprocessingml') || mime.includes('msword')) {
    return 'WORD';
  }
  if (['ppt', 'pptx', 'odp', 'key'].includes(ext) || mime.includes('presentationml') || mime.includes('powerpoint')) {
    return 'POWERPOINT';
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'heic', 'heif', 'tif', 'tiff'].includes(ext) || mime.startsWith('image/')) {
    return 'IMAGE';
  }
  if (['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v'].includes(ext) || mime.startsWith('video/')) {
    return 'VIDEO';
  }
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext) || mime.startsWith('audio/')) {
    return 'AUDIO';
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext) || mime.includes('zip') || mime.includes('compressed') || mime.includes('archive')) {
    return 'ARCHIVE';
  }
  if (['txt', 'md', 'json', 'xml', 'html', 'htm', 'log', 'yaml', 'yml'].includes(ext) || mime.startsWith('text/')) {
    return 'TEXT';
  }
  return 'AUTRE';
}

export function formatFileSize(sizeKb: number): string {
  if (!Number.isFinite(sizeKb) || sizeKb <= 0) return '0 Ko';
  if (sizeKb < 1024) return `${Math.round(sizeKb)} Ko`;
  const mb = sizeKb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 10 ? 1 : 2)} Mo`;
  return `${(mb / 1024).toFixed(2)} Go`;
}

/**
 * Génère un UUID v4 valide avec préfixe réservé 11111111-7777-... pour les blocs documentaires
 * (strictement séparé des utilisateurs 0000 et des stores 9999/8888).
 */
function generateDocChunkUuid(): string {
  const hex = (len: number) => {
    let out = '';
    const bytes = typeof crypto !== 'undefined' && crypto.getRandomValues
      ? crypto.getRandomValues(new Uint8Array(len))
      : Array.from({ length: len }, () => Math.floor(Math.random() * 256));
    for (let i = 0; i < len; i++) {
      out += bytes[i].toString(16).padStart(2, '0');
    }
    return out.slice(0, len);
  };
  const part3 = `4${hex(3).slice(0, 3)}`;
  const part4 = `8${hex(3).slice(0, 3)}`;
  const part5 = hex(12).slice(0, 12);
  return `11111111-7777-${part3}-${part4}-${part5}`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const sub = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(sub));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function gzipBytes(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' || typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    const copy = new Uint8Array(input.byteLength);
    copy.set(input);
    writer.write(copy).catch(() => {});
    writer.close().catch(() => {});
    const compressedBuf = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(compressedBuf);
  } catch {
    return null;
  }
}

async function gunzipBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof window === 'undefined' || typeof DecompressionStream === 'undefined') {
    return input;
  }
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  writer.write(copy).catch(() => {});
  writer.close().catch(() => {});
  const outBuf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(outBuf);
}

/**
 * Optimise une image raster via Canvas (redimensionnement max 1600px + compression JPEG/WebP).
 */
async function optimizeRasterImage(file: File): Promise<{ bytes: Uint8Array; mime: string; fileName: string } | null> {
  if (typeof window === 'undefined') return null;
  const lower = file.name.toLowerCase();
  // Ne pas altérer les SVG vectoriels ni les GIF animés
  if (file.type === 'image/svg+xml' || lower.endsWith('.svg') || file.type === 'image/gif' || lower.endsWith('.gif')) {
    return null;
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(null);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        const targetMime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
        canvas.toBlob(
          async (blob) => {
            URL.revokeObjectURL(url);
            if (!blob || blob.size >= file.size * 0.95) {
              resolve(null);
              return;
            }
            const buf = await blob.arrayBuffer();
            const outExt = targetMime === 'image/webp' ? '.webp' : '.jpg';
            const baseName = file.name.replace(/\.[^/.]+$/, '');
            resolve({
              bytes: new Uint8Array(buf),
              mime: targetMime,
              fileName: file.name.toLowerCase().endsWith(outExt) ? file.name : `${baseName}${outExt}`,
            });
          },
          targetMime,
          0.78
        );
      } catch {
        URL.revokeObjectURL(url);
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

export interface OptimizedUploadResult {
  file_name: string;
  file_type: DocumentFileType;
  mime_type: string;
  file_size_kb: number;
  original_size_kb: number;
  is_compressed: boolean;
  storage_mode: 'chunks' | 'storage' | 'inline';
  chunk_ids?: string[];
  file_url?: string;
}

/**
 * Optimise automatiquement tout fichier (image -> redimensionnement+compression,
 * autres formats -> compression gzip native si gain >= 5%) puis le téléverse en blocs
 * sécurisés vers le serveur avec suivi de progression en direct.
 */
export async function uploadOptimizedDocument(
  file: File,
  onProgress?: (percent: number, stage: string) => void
): Promise<OptimizedUploadResult> {
  const originalSizeKb = Math.max(1, Math.round(file.size / 1024));
  const detectedType = detectDocumentFileType(file.name, file.type);

  onProgress?.(5, 'Analyse et optimisation du fichier...');

  let workingBytes: Uint8Array;
  let finalMime = file.type || 'application/octet-stream';
  let finalName = file.name;
  let isCompressed = false;

  if (detectedType === 'IMAGE') {
    const optImg = await optimizeRasterImage(file);
    if (optImg) {
      workingBytes = optImg.bytes;
      finalMime = optImg.mime;
      finalName = optImg.fileName;
    } else {
      workingBytes = new Uint8Array(await file.arrayBuffer());
    }
  } else {
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    // Essayer la compression GZIP native (très efficace sur PDF non compressés, CSV, TXT, QAT, XML, JSON, etc.)
    const zipped = await gzipBytes(rawBytes);
    if (zipped && zipped.byteLength < rawBytes.byteLength * 0.95) {
      workingBytes = zipped;
      isCompressed = true;
    } else {
      workingBytes = rawBytes;
    }
  }

  const storedSizeKb = Math.max(1, Math.round(workingBytes.byteLength / 1024));
  onProgress?.(18, 'Préparation du transfert sécurisé...');

  // Encodage Base64 et découpage en blocs légers de 600 Ko pour fiabilité maximale (quelle que soit la taille)
  const base64Str = uint8ToBase64(workingBytes);
  const chunks: string[] = [];
  for (let i = 0; i < base64Str.length; i += CHUNK_CHAR_SIZE) {
    chunks.push(base64Str.slice(i, i + CHUNK_CHAR_SIZE));
  }

  if (!isSupabaseConfigured || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    // Mode hors-ligne : stockage inline de secours
    const dataUrl = `data:${finalMime};base64,${base64Str}`;
    onProgress?.(100, 'Enregistré en local (mode hors-ligne)');
    return {
      file_name: finalName,
      file_type: detectedType,
      mime_type: finalMime,
      file_size_kb: storedSizeKb,
      original_size_kb: originalSizeKb,
      is_compressed: isCompressed,
      storage_mode: 'inline',
      file_url: dataUrl,
    };
  }

  const chunkIds: string[] = chunks.map(() => generateDocChunkUuid());
  const nowIso = new Date().toISOString();
  let uploadedCount = 0;

  const uploadSingleChunk = async (idx: number): Promise<void> => {
    const id = chunkIds[idx];
    const row = {
      id,
      email: `blob.${id}@saninovagc.com`,
      full_name: `GED Blob [${idx + 1}/${chunks.length}]`,
      department: 'SaniNova GED',
      role: 'system',
      role_label: 'Document Blob',
      title: finalName.slice(0, 120),
      post: chunks[idx],
      updated_at: nowIso,
    };

    let lastErr: any = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { error } = await supabase.from('profiles').upsert(row);
      if (!error) {
        uploadedCount += 1;
        const pct = 20 + Math.round((uploadedCount / chunks.length) * 75);
        onProgress?.(pct, `Transfert sécurisé (${uploadedCount}/${chunks.length} bloc${chunks.length > 1 ? 's' : ''})...`);
        return;
      }
      lastErr = error;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
    throw new Error(lastErr?.message || `Échec d'envoi du bloc ${idx + 1}/${chunks.length}`);
  };

  // Envoi par vagues contrôlées pour ne pas saturer les connexions mobiles/bureau
  try {
    for (let i = 0; i < chunks.length; i += UPLOAD_CONCURRENCY) {
      const batch = [];
      for (let j = i; j < Math.min(i + UPLOAD_CONCURRENCY, chunks.length); j++) {
        batch.push(uploadSingleChunk(j));
      }
      await Promise.all(batch);
    }
  } catch (err) {
    // Nettoyer les blocs déjà envoyés en cas d'échec partiel
    try {
      await supabase.from('profiles').delete().in('id', chunkIds);
    } catch {}
    throw err;
  }

  onProgress?.(100, 'Fichier optimisé et archivé avec succès !');

  return {
    file_name: finalName,
    file_type: detectedType,
    mime_type: finalMime,
    file_size_kb: storedSizeKb,
    original_size_kb: originalSizeKb,
    is_compressed: isCompressed,
    storage_mode: 'chunks',
    chunk_ids: chunkIds,
  };
}

export interface StoredFileDescriptor {
  id: string;
  file_name: string;
  file_type: DocumentFileType;
  mime_type?: string;
  is_compressed?: boolean;
  chunk_ids?: string[];
  file_url?: string;
}

/**
 * Télécharge et réassemble à la demande le contenu binaire d'un document (avec décompression transparente).
 */
export async function fetchDocumentBlob(
  doc: StoredFileDescriptor,
  onProgress?: (percent: number) => void
): Promise<Blob | null> {
  if (sessionBlobCache.has(doc.id)) {
    onProgress?.(100);
    return sessionBlobCache.get(doc.id)!;
  }

  const mime = doc.mime_type || guessMimeFromType(doc.file_type, doc.file_name);

  // Cas 1 : URL directe (Storage ou inline data URL)
  if (doc.file_url && !doc.chunk_ids?.length) {
    onProgress?.(40);
    if (doc.file_url.startsWith('data:')) {
      const base64Part = doc.file_url.split(',')[1] || '';
      let bytes = base64ToUint8(base64Part);
      if (doc.is_compressed) bytes = await gunzipBytes(bytes);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: mime });
      sessionBlobCache.set(doc.id, blob);
      onProgress?.(100);
      return blob;
    }
    const resp = await fetch(doc.file_url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    sessionBlobCache.set(doc.id, blob);
    onProgress?.(100);
    return blob;
  }

  // Cas 2 : Stockage par blocs optimisés
  const chunkIds = doc.chunk_ids || [];
  if (chunkIds.length === 0) return null;

  const chunkMap = new Map<string, string>();
  let loaded = 0;

  for (let i = 0; i < chunkIds.length; i += DOWNLOAD_CONCURRENCY) {
    const batchIds = chunkIds.slice(i, i + DOWNLOAD_CONCURRENCY);
    const { data, error } = await supabase
      .from('profiles')
      .select('id, post')
      .in('id', batchIds);

    if (error || !data) {
      throw new Error('Impossible de récupérer les données du document depuis le serveur.');
    }
    for (const row of data) {
      if (row.id && typeof row.post === 'string') {
        chunkMap.set(row.id, row.post);
      }
    }
    loaded += batchIds.length;
    onProgress?.(Math.min(90, Math.round((loaded / chunkIds.length) * 90)));
  }

  const orderedParts: string[] = [];
  for (const id of chunkIds) {
    const part = chunkMap.get(id);
    if (part === undefined) {
      throw new Error('Un bloc du document est manquant ou a été supprimé.');
    }
    orderedParts.push(part);
  }

  let bytes = base64ToUint8(orderedParts.join(''));
  if (doc.is_compressed) {
    bytes = await gunzipBytes(bytes);
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mime });
  sessionBlobCache.set(doc.id, blob);
  onProgress?.(100);
  return blob;
}

/**
 * Supprime définitivement tous les blocs stockés sur le serveur pour un document donné.
 */
export async function deleteDocumentStorage(doc: Pick<StoredFileDescriptor, 'id' | 'chunk_ids'>): Promise<void> {
  sessionBlobCache.delete(doc.id);
  if (!isSupabaseConfigured) return;
  if (doc.chunk_ids && doc.chunk_ids.length > 0) {
    try {
      for (let i = 0; i < doc.chunk_ids.length; i += 20) {
        const batch = doc.chunk_ids.slice(i, i + 20);
        await supabase.from('profiles').delete().in('id', batch);
      }
    } catch {
      // Non-blocking cleanup
    }
  }
}

export function guessMimeFromType(fileType: DocumentFileType, fileName: string): string {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (fileType === 'PDF' || ext === 'pdf') return 'application/pdf';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (ext === 'doc') return 'application/msword';
  if (ext === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (ext === 'xls') return 'application/vnd.ms-excel';
  if (ext === 'csv') return 'text/csv;charset=utf-8';
  if (ext === 'pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (ext === 'ppt') return 'application/vnd.ms-powerpoint';
  if (ext === 'mp4') return 'video/mp4';
  if (ext === 'webm') return 'video/webm';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'zip') return 'application/zip';
  if (ext === 'txt' || ext === 'md') return 'text/plain;charset=utf-8';
  if (ext === 'json') return 'application/json;charset=utf-8';
  return 'application/octet-stream';
}

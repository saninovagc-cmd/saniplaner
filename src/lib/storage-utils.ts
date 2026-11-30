import { supabase, isSupabaseConfigured } from './supabase';

export interface StorageUploadOptions {
  bucket?: string;
  folder?: string;
  maxImageWidth?: number;
  quality?: number;
}

export interface StorageUploadResult {
  url: string;
  fileName: string;
  fileSizeKb: number;
  isCloud: boolean;
}

/**
 * Lit un fichier en mémoire sous forme de DataURL (Base64).
 */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Erreur lors de la lecture du fichier.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Compresse une image côté client via HTMLCanvasElement pour réduire drastiquement
 * son poids avant stockage (réduction typique de 70% à 90%).
 */
export async function compressImage(
  file: File,
  maxWidth = 1280,
  quality = 0.75
): Promise<{ dataUrl: string; sizeKb: number }> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) {
    const dataUrl = await readFileAsDataUrl(file);
    return { dataUrl, sizeKb: Math.round(file.size / 1024) };
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          const rawUrl = e.target?.result as string;
          resolve({ dataUrl: rawUrl, sizeKb: Math.round(file.size / 1024) });
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);
        resolve({ dataUrl, sizeKb });
      };
      img.onerror = () => reject(new Error("Impossible de charger l'image pour compression"));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier image'));
    reader.readAsDataURL(file);
  });
}

/**
 * Nettoie et normalise un nom de fichier pour un stockage cloud sans risque d'encodage.
 */
function sanitizeFileName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_');
}

/**
 * Téléverse un fichier vers Supabase Storage avec fallback transparent :
 * 1. Tente l'envoi vers le bucket Supabase Storage configuré.
 * 2. Si le bucket n'existe pas, que l'accès échoue ou hors-ligne, bascule automatiquement
 *    sur un DataURL compressé localement (avec compression JPEG si image).
 * 3. Ne bloque jamais l'utilisateur ni la sauvegarde des formulaires.
 */
export async function uploadFileWithFallback(
  file: File,
  options: StorageUploadOptions = {}
): Promise<StorageUploadResult> {
  const {
    bucket = 'saniplaner-media',
    folder = 'uploads',
    maxImageWidth = 1280,
    quality = 0.75,
  } = options;

  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const cleanName = sanitizeFileName(file.name);
  const timeStamp = Date.now();
  const filePath = `${folder}/${timeStamp}_${cleanName}`;

  if (isSupabaseConfigured && isOnline) {
    try {
      const { error } = await supabase.storage
        .from(bucket)
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: true,
        });

      if (!error) {
        const { data } = supabase.storage.from(bucket).getPublicUrl(filePath);
        if (data?.publicUrl) {
          return {
            url: data.publicUrl,
            fileName: file.name,
            fileSizeKb: Math.round(file.size / 1024),
            isCloud: true,
          };
        }
      } else {
        console.warn(
          `[Supabase Storage] Téléversement non abouti vers "${bucket}" (${error.message}). Bascule automatique vers le mode local.`
        );
      }
    } catch (err: any) {
      console.warn(
        `[Supabase Storage] Erreur réseau/accès: ${err?.message || err}. Bascule automatique vers le mode local.`
      );
    }
  }

  // Fallback automatique : lecture en DataURL local (avec compression si image)
  if (file.type.startsWith('image/')) {
    try {
      const { dataUrl, sizeKb } = await compressImage(file, maxImageWidth, quality);
      return {
        url: dataUrl,
        fileName: file.name,
        fileSizeKb: sizeKb,
        isCloud: false,
      };
    } catch {
      const dataUrl = await readFileAsDataUrl(file);
      return {
        url: dataUrl,
        fileName: file.name,
        fileSizeKb: Math.round(file.size / 1024),
        isCloud: false,
      };
    }
  }

  const dataUrl = await readFileAsDataUrl(file);
  return {
    url: dataUrl,
    fileName: file.name,
    fileSizeKb: Math.round(file.size / 1024),
    isCloud: false,
  };
}

/**
 * Vérifie si une URL pointe vers un stockage cloud (HTTP/HTTPS) ou un DataURL Base64 local.
 */
export function isCloudStorageUrl(url?: string | null): boolean {
  if (!url) return false;
  return url.startsWith('http://') || url.startsWith('https://');
}

/**
 * Supprime un fichier hébergé sur Supabase Storage si son URL correspond au bucket.
 */
export async function deleteFileFromStorage(
  url: string,
  bucket = 'saniplaner-media'
): Promise<boolean> {
  if (!isCloudStorageUrl(url)) return true; // Rien à supprimer sur le cloud pour du base64

  try {
    const urlObj = new URL(url);
    const parts = urlObj.pathname.split(`/storage/v1/object/public/${bucket}/`);
    if (parts.length > 1) {
      const filePath = decodeURIComponent(parts[1]);
      const { error } = await supabase.storage.from(bucket).remove([filePath]);
      return !error;
    }
    return false;
  } catch (err) {
    console.warn('[Supabase Storage] Erreur suppression fichier:', err);
    return false;
  }
}

import { api } from './api';

export type MediaPurpose = 'feed_image' | 'marketplace_image' | 'wiki_document';

export interface UploadedMediaRecord {
  id: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  original_filename: string;
  sha256_hash: string | null;
  url: string;
}

export function resolveMediaUrl(urlOrPath: string): string {
  if (!urlOrPath) return '';
  if (/^https?:\/\//i.test(urlOrPath)) return urlOrPath;
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api/v1';
  const origin = apiUrl.replace(/\/api\/v1\/?$/, '');
  return `${origin}${urlOrPath.startsWith('/') ? '' : '/'}${urlOrPath}`;
}

/**
 * Ejecuta el flujo verificado de almacenamiento compartido:
 * 1) Reserva cuota y ruta en servidor (`POST /api/v1/media/reserve`)
 * 2) Sube binario y finaliza tras inspección en backend (`PUT /api/v1/media/:id/content`)
 */
export async function uploadMediaBlob(params: {
  blob: Blob;
  filename: string;
  purpose: MediaPurpose;
  onProgress?: (percent: number) => void;
}): Promise<UploadedMediaRecord> {
  const reserveRes = await api.post('/media/reserve', {
    purpose: params.purpose,
    original_filename: params.filename,
    declared_size_bytes: params.blob.size,
  });

  const mediaId: string = reserveRes.data?.data?.id;
  if (!mediaId) {
    throw new Error('El servidor no devolvió una reserva de subida válida.');
  }

  const uploadRes = await api.put(`/media/${mediaId}/content`, params.blob, {
    headers: {
      'Content-Type': params.blob.type || 'application/octet-stream',
    },
    onUploadProgress: (evt) => {
      if (params.onProgress && evt.total && evt.total > 0) {
        const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
        params.onProgress(pct);
      }
    },
  });

  return uploadRes.data.data as UploadedMediaRecord;
}

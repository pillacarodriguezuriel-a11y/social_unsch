import { AppError } from '../../shared/errors/AppError';
import {
  DEFAULT_FILE_LIMITS,
  FileInspectionLimits,
  FileValidationError,
  inspectBinaryFile,
  MediaPurpose,
} from '../../shared/storage/file-inspector';
import { buildSignedMediaContentPath, getMediaSigningSecret } from '../../shared/storage/media-urls';
import {
  defaultMemoryStorage,
  StorageProvider,
  verifyMediaAccessToken,
} from '../../shared/storage/storage.provider';
import { MediaObjectRow, MediaRepository, QuotaLimits } from './media.repository';

export interface MediaServiceConfig {
  mediaBucket?: string;
  wikiBucket?: string;
  quotas?: QuotaLimits;
  limits?: FileInspectionLimits;
  signedUrlTtlSeconds?: number;
}

const DEFAULT_QUOTAS: QuotaLimits = {
  perUserBytes: 25 * 1024 * 1024, // 25 MB por usuario
  globalBytes: 800 * 1024 * 1024, // 800 MB global (margen seguro bajo 1 GB Supabase Free)
};

export class MediaService {
  private readonly mediaBucket: string;
  private readonly wikiBucket: string;
  private readonly quotas: QuotaLimits;
  private readonly limits: FileInspectionLimits;
  private readonly signedUrlTtlSeconds: number;

  constructor(
    private readonly repo: MediaRepository = new MediaRepository(),
    private readonly storage: StorageProvider = defaultMemoryStorage,
    config: MediaServiceConfig = {}
  ) {
    this.mediaBucket = config.mediaBucket ?? (process.env.SUPABASE_MEDIA_BUCKET || 'social-unsch-media');
    this.wikiBucket = config.wikiBucket ?? (process.env.SUPABASE_WIKI_BUCKET || 'social-unsch-wiki');
    this.quotas = config.quotas ?? {
      perUserBytes: Number(process.env.MEDIA_USER_QUOTA_BYTES || DEFAULT_QUOTAS.perUserBytes),
      globalBytes: Number(process.env.MEDIA_GLOBAL_QUOTA_BYTES || DEFAULT_QUOTAS.globalBytes),
    };
    this.limits = config.limits ?? {
      maxImageBytes: Number(process.env.MEDIA_MAX_IMAGE_BYTES || DEFAULT_FILE_LIMITS.maxImageBytes),
      maxImageDimension: Number(process.env.MEDIA_MAX_IMAGE_DIMENSION || DEFAULT_FILE_LIMITS.maxImageDimension),
      maxWikiBytes: Number(process.env.MEDIA_MAX_WIKI_BYTES || DEFAULT_FILE_LIMITS.maxWikiBytes),
    };
    this.signedUrlTtlSeconds = config.signedUrlTtlSeconds ?? 900;
  }

  private bucketFor(purpose: MediaPurpose): string {
    return purpose === 'wiki_document' ? this.wikiBucket : this.mediaBucket;
  }

  /**
   * Paso 1: Reserva cuota y crea registro `pending` bajo bloqueo transaccional.
   */
  async reserveUpload(params: {
    ownerId: string;
    purpose: MediaPurpose;
    originalFilename: string;
    declaredSizeBytes: number;
  }) {
    const maxForPurpose =
      params.purpose === 'wiki_document' ? this.limits.maxWikiBytes : this.limits.maxImageBytes;

    if (params.declaredSizeBytes > maxForPurpose) {
      throw new AppError(
        `El tamaño declarado supera el límite máximo permitido (${Math.round(maxForPurpose / 1024)} KB).`,
        413,
        'ERR_MEDIA_TOO_LARGE'
      );
    }

    try {
      const reserved = await this.repo.reserveWithQuotaCheck({
        ownerId: params.ownerId,
        purpose: params.purpose,
        bucket: this.bucketFor(params.purpose),
        originalFilename: params.originalFilename,
        declaredSizeBytes: params.declaredSizeBytes,
        quotas: this.quotas,
      });

      return {
        id: reserved.id,
        purpose: reserved.purpose,
        status: reserved.status,
        upload_path: `/api/v1/media/${reserved.id}/content`,
        max_bytes: maxForPurpose,
      };
    } catch (error: any) {
      if (error?.message === 'USER_QUOTA_EXCEEDED') {
        throw new AppError(
          'Has alcanzado tu cuota máxima de almacenamiento. Elimina archivos sin uso antes de subir nuevos.',
          413,
          'ERR_MEDIA_USER_QUOTA_EXCEEDED'
        );
      }
      if (error?.message === 'GLOBAL_QUOTA_EXCEEDED') {
        throw new AppError(
          'El almacenamiento comunitario alcanzó su límite preventivo de la capa gratuita.',
          507,
          'ERR_MEDIA_GLOBAL_QUOTA_EXCEEDED'
        );
      }
      throw error;
    }
  }

  /**
   * Paso 2: Recibe el contenido binario, valida magic bytes/tamaño/dimensiones,
   * almacena en el proveedor (Supabase Storage o memoria en tests) y finaliza `pending -> ready`.
   */
  async uploadAndFinalize(params: {
    mediaId: string;
    ownerId: string;
    buffer: Buffer;
  }): Promise<MediaObjectRow & { url: string }> {
    const record = await this.repo.findById(params.mediaId);
    if (!record) {
      throw new AppError('La reserva de archivo no existe.', 404, 'ERR_MEDIA_NOT_FOUND');
    }
    if (record.owner_id !== params.ownerId) {
      throw new AppError('No tienes permiso para subir contenido a este archivo.', 403, 'ERR_MEDIA_FORBIDDEN');
    }
    if (record.status === 'ready') {
      throw new AppError(
        'Este archivo ya fue validado y finalizado; no puede sustituirse sin una nueva reserva.',
        409,
        'ERR_MEDIA_ALREADY_FINALIZED'
      );
    }
    if (record.status !== 'pending') {
      throw new AppError(
        'La reserva de archivo ya no está disponible para subida.',
        409,
        'ERR_MEDIA_INVALID_STATE'
      );
    }

    let inspected;
    try {
      inspected = inspectBinaryFile(
        params.buffer,
        record.purpose,
        record.original_filename,
        this.limits
      );
    } catch (err) {
      await this.repo.markFailed(record.id);
      if (err instanceof FileValidationError) {
        throw new AppError(err.message, err.statusCode, err.errorCode);
      }
      throw err;
    }

    // Subir al almacenamiento real ANTES de marcar `ready` en PostgreSQL
    try {
      await this.storage.putObject(record.bucket, record.object_key, params.buffer, inspected.mimeType);
    } catch (storageErr) {
      await this.repo.markFailed(record.id);
      throw new AppError(
        'No se pudo almacenar el archivo en el servicio de almacenamiento. Intenta nuevamente.',
        502,
        'ERR_MEDIA_STORAGE_UNAVAILABLE'
      );
    }

    const finalized = await this.repo.markReady({
      mediaId: record.id,
      mimeType: inspected.mimeType,
      sizeBytes: inspected.sizeBytes,
      width: inspected.width,
      height: inspected.height,
      sha256Hash: inspected.sha256,
    });

    if (!finalized) {
      // Carrera rara: limpiar objeto recién subido si ya no estaba en pending
      await this.storage.deleteObject(record.bucket, record.object_key).catch(() => {});
      throw new AppError(
        'No se pudo finalizar el archivo porque su estado cambió concurrentemente.',
        409,
        'ERR_MEDIA_INVALID_STATE'
      );
    }

    const signed = await this.getAccessUrl(finalized);
    return {
      ...finalized,
      url: signed.url,
    };
  }

  /**
   * Genera URL temporal firmada (Supabase Storage o ruta firmada HMAC de la API).
   */
  async getAccessUrl(record: MediaObjectRow): Promise<{ url: string; expires_at: string }> {
    const providerSigned = await this.storage.createSignedDownloadUrl(
      record.bucket,
      record.object_key,
      this.signedUrlTtlSeconds
    );
    if (providerSigned) {
      return {
        url: providerSigned,
        expires_at: new Date(Date.now() + this.signedUrlTtlSeconds * 1000).toISOString(),
      };
    }

    const localSigned = buildSignedMediaContentPath(record.id, this.signedUrlTtlSeconds);
    return {
      url: localSigned.path,
      expires_at: localSigned.expires_at,
    };
  }

  async resolveSignedUrlById(mediaId: string): Promise<{
    id: string;
    mime_type: string;
    size_bytes: number;
    original_filename: string;
    url: string;
    expires_at: string;
  }> {
    const record = await this.repo.findById(mediaId);
    if (!record || record.status !== 'ready') {
      throw new AppError('Archivo no encontrado o aún no validado.', 404, 'ERR_MEDIA_NOT_FOUND');
    }
    const access = await this.getAccessUrl(record);
    return {
      id: record.id,
      mime_type: record.mime_type,
      size_bytes: Number(record.size_bytes),
      original_filename: record.original_filename,
      url: access.url,
      expires_at: access.expires_at,
    };
  }

  /**
   * Devuelve el binario validado para servir desde `/api/v1/media/:id/content`.
   * Requiere usuario autenticado O firma HMAC temporal vigente (`?sig=`).
   */
  async readContent(params: {
    mediaId: string;
    authenticatedUserId?: string;
    sig?: string;
  }): Promise<{
    buffer: Buffer;
    mimeType: string;
    originalFilename: string;
    disposition: 'inline' | 'attachment';
  }> {
    const authorizedBySig =
      typeof params.sig === 'string' &&
      verifyMediaAccessToken(params.mediaId, params.sig, getMediaSigningSecret());

    if (!params.authenticatedUserId && !authorizedBySig) {
      throw new AppError('Autorización requerida para descargar este archivo.', 401, 'ERR_AUTH_UNAUTHORIZED');
    }

    const record = await this.repo.findById(params.mediaId);
    if (!record || record.status !== 'ready') {
      throw new AppError('Archivo no disponible.', 404, 'ERR_MEDIA_NOT_FOUND');
    }

    const payload = await this.storage.getObject(record.bucket, record.object_key);
    if (!payload) {
      throw new AppError('El contenido del archivo no está disponible en el almacenamiento.', 404, 'ERR_MEDIA_NOT_FOUND');
    }

    const isSafeInlineImage =
      record.purpose !== 'wiki_document' &&
      ['image/jpeg', 'image/png', 'image/webp'].includes(record.mime_type);

    return {
      buffer: payload.buffer,
      mimeType: record.mime_type,
      originalFilename: record.original_filename,
      disposition: isSafeInlineImage ? 'inline' : 'attachment',
    };
  }

  /**
   * Eliminación segura y reintentable: nunca elimina archivos todavía referenciados.
   */
  async deleteMedia(mediaId: string, ownerId: string): Promise<{ deleted: true; id: string }> {
    const state = await this.repo.markDeletingIfUnreferenced(mediaId, ownerId);
    if (state === 'NOT_FOUND') {
      throw new AppError('El archivo no existe o ya fue eliminado.', 404, 'ERR_MEDIA_NOT_FOUND');
    }
    if (state === 'FORBIDDEN') {
      throw new AppError('No tienes permiso para eliminar este archivo.', 403, 'ERR_MEDIA_FORBIDDEN');
    }
    if (state === 'IN_USE') {
      throw new AppError(
        'No se puede eliminar este archivo porque todavía está vinculado a una publicación o recurso activo.',
        409,
        'ERR_MEDIA_IN_USE'
      );
    }

    // Si falla el borrado en Storage, el registro permanece en `deleting` para reintento seguro
    await this.storage.deleteObject(state.bucket, state.object_key);
    await this.repo.markDeleted(state.id);
    return { deleted: true, id: state.id };
  }

  /**
   * Limpia subidas abandonadas/fallidas y archivos huérfanos sin referencias activas.
   */
  async cleanupOrphans(olderThanMinutes: number = 60): Promise<{ cleaned: number; failed: number }> {
    const candidates = await this.repo.findOrphanCandidates(olderThanMinutes);
    let cleaned = 0;
    let failed = 0;

    for (const obj of candidates) {
      try {
        const refs = await this.repo.countReferences(obj.id);
        if (refs > 0) continue;
        await this.storage.deleteObject(obj.bucket, obj.object_key);
        await this.repo.markDeleted(obj.id);
        cleaned++;
      } catch {
        failed++;
      }
    }

    return { cleaned, failed };
  }

  async getQuotaSummary(userId: string) {
    const usage = await this.repo.getUserUsageBytes(userId);
    return {
      driver: this.storage.driverName,
      user_used_bytes: usage.user_bytes,
      user_quota_bytes: this.quotas.perUserBytes,
      global_used_bytes: usage.global_bytes,
      global_quota_bytes: this.quotas.globalBytes,
      limits: {
        max_image_bytes: this.limits.maxImageBytes,
        max_wiki_bytes: this.limits.maxWikiBytes,
        max_image_dimension: this.limits.maxImageDimension,
      },
    };
  }
}

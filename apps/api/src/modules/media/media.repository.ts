import crypto from 'crypto';
import { pool } from '../../config/database';
import { MediaPurpose } from '../../shared/storage/file-inspector';

export interface MediaObjectRow {
  id: string;
  owner_id: string;
  purpose: MediaPurpose;
  bucket: string;
  object_key: string;
  original_filename: string;
  mime_type: string;
  declared_size_bytes: number;
  size_bytes: number;
  width: number | null;
  height: number | null;
  sha256_hash: string | null;
  status: 'pending' | 'ready' | 'deleting' | 'deleted' | 'failed';
  created_at: Date;
  finalized_at: Date | null;
  deleted_at: Date | null;
}

export interface QuotaLimits {
  perUserBytes: number;
  globalBytes: number;
}

const GLOBAL_STORAGE_LOCK_ID = 771001;

function userLockKey(userId: string): number {
  const hash = crypto.createHash('sha256').update(userId).digest();
  return hash.readInt32BE(0);
}

export class MediaRepository {
  /**
   * Reserva atómicamente un objeto de medios en estado `pending` verificando cuotas
   * por usuario y globales bajo bloqueos transaccionales PostgreSQL (`pg_advisory_xact_lock`).
   * Evita que solicitudes concurrentes eludan la cuota gratuita.
   */
  async reserveWithQuotaCheck(params: {
    ownerId: string;
    purpose: MediaPurpose;
    bucket: string;
    originalFilename: string;
    declaredSizeBytes: number;
    quotas: QuotaLimits;
  }): Promise<MediaObjectRow> {
    const mediaId = crypto.randomUUID();
    const objectKey = `${params.purpose}/${params.ownerId}/${mediaId}`;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Bloqueo transaccional por usuario y global para evitar carreras de cuota
      await client.query('SELECT pg_advisory_xact_lock($1)', [GLOBAL_STORAGE_LOCK_ID]);
      await client.query('SELECT pg_advisory_xact_lock($1)', [userLockKey(params.ownerId)]);

      const usageRes = await client.query<{ user_bytes: string; global_bytes: string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN owner_id = $1 THEN GREATEST(size_bytes, declared_size_bytes) ELSE 0 END), 0)::text AS user_bytes,
           COALESCE(SUM(GREATEST(size_bytes, declared_size_bytes)), 0)::text AS global_bytes
         FROM media_objects
         WHERE status IN ('pending', 'ready', 'deleting')`,
        [params.ownerId]
      );

      const userUsed = Number(usageRes.rows[0]?.user_bytes ?? 0);
      const globalUsed = Number(usageRes.rows[0]?.global_bytes ?? 0);

      if (userUsed + params.declaredSizeBytes > params.quotas.perUserBytes) {
        throw new Error('USER_QUOTA_EXCEEDED');
      }
      if (globalUsed + params.declaredSizeBytes > params.quotas.globalBytes) {
        throw new Error('GLOBAL_QUOTA_EXCEEDED');
      }

      const insertRes = await client.query<MediaObjectRow>(
        `INSERT INTO media_objects (
           id, owner_id, purpose, bucket, object_key, original_filename,
           declared_size_bytes, size_bytes, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 'pending')
         RETURNING *`,
        [
          mediaId,
          params.ownerId,
          params.purpose,
          params.bucket,
          objectKey,
          params.originalFilename,
          params.declaredSizeBytes,
        ]
      );

      await client.query('COMMIT');
      return insertRes.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async findById(mediaId: string): Promise<MediaObjectRow | null> {
    const res = await pool.query<MediaObjectRow>('SELECT * FROM media_objects WHERE id = $1', [mediaId]);
    return res.rows[0] || null;
  }

  /**
   * Marca un objeto como `ready` con los metadatos verificados por inspección binaria.
   * Solo transiciona desde `pending` para impedir sobrescritura de archivos ya validados.
   */
  async markReady(params: {
    mediaId: string;
    mimeType: string;
    sizeBytes: number;
    width: number | null;
    height: number | null;
    sha256Hash: string;
  }): Promise<MediaObjectRow | null> {
    const res = await pool.query<MediaObjectRow>(
      `UPDATE media_objects
       SET status = 'ready',
           mime_type = $2,
           size_bytes = $3,
           width = $4,
           height = $5,
           sha256_hash = $6,
           finalized_at = NOW()
       WHERE id = $1 AND status = 'pending'
       RETURNING *`,
      [
        params.mediaId,
        params.mimeType,
        params.sizeBytes,
        params.width,
        params.height,
        params.sha256Hash,
      ]
    );
    return res.rows[0] || null;
  }

  async markFailed(mediaId: string): Promise<void> {
    await pool.query(
      `UPDATE media_objects
       SET status = 'failed'
       WHERE id = $1 AND status = 'pending'`,
      [mediaId]
    );
  }

  async countReferences(mediaId: string): Promise<number> {
    const res = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM media_references WHERE media_object_id = $1',
      [mediaId]
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  async markDeletingIfUnreferenced(mediaId: string, ownerId: string): Promise<MediaObjectRow | 'NOT_FOUND' | 'FORBIDDEN' | 'IN_USE'> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const objRes = await client.query<MediaObjectRow>(
        'SELECT * FROM media_objects WHERE id = $1 FOR UPDATE',
        [mediaId]
      );
      const obj = objRes.rows[0];
      if (!obj || obj.status === 'deleted') {
        await client.query('ROLLBACK');
        return 'NOT_FOUND';
      }
      if (obj.owner_id !== ownerId) {
        await client.query('ROLLBACK');
        return 'FORBIDDEN';
      }

      const refRes = await client.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM media_references WHERE media_object_id = $1',
        [mediaId]
      );
      if (Number(refRes.rows[0]?.count ?? 0) > 0) {
        await client.query('ROLLBACK');
        return 'IN_USE';
      }

      const updRes = await client.query<MediaObjectRow>(
        `UPDATE media_objects SET status = 'deleting' WHERE id = $1 RETURNING *`,
        [mediaId]
      );

      await client.query('COMMIT');
      return updRes.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async markDeleted(mediaId: string): Promise<void> {
    await pool.query(
      `UPDATE media_objects SET status = 'deleted', deleted_at = NOW() WHERE id = $1`,
      [mediaId]
    );
  }

  /**
   * Obtiene objetos huérfanos (pendientes/fallidos vencidos o `ready` sin referencias antiguos)
   * para limpieza segura y reintentable.
   */
  async findOrphanCandidates(olderThanMinutes: number = 60, limit: number = 50): Promise<MediaObjectRow[]> {
    const res = await pool.query<MediaObjectRow>(
      `SELECT m.*
       FROM media_objects m
       WHERE (
         (m.status IN ('pending', 'failed', 'deleting') AND m.created_at < NOW() - ($1::int * INTERVAL '1 minute'))
         OR (
           m.status = 'ready'
           AND m.finalized_at < NOW() - ($1::int * INTERVAL '1 minute')
           AND NOT EXISTS (SELECT 1 FROM media_references r WHERE r.media_object_id = m.id)
         )
       )
       LIMIT $2`,
      [olderThanMinutes, limit]
    );
    return res.rows;
  }

  async getUserUsageBytes(ownerId: string): Promise<{ user_bytes: number; global_bytes: number }> {
    const res = await pool.query<{ user_bytes: string; global_bytes: string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN owner_id = $1 THEN size_bytes ELSE 0 END), 0)::text AS user_bytes,
         COALESCE(SUM(size_bytes), 0)::text AS global_bytes
       FROM media_objects
       WHERE status = 'ready'`,
      [ownerId]
    );
    return {
      user_bytes: Number(res.rows[0]?.user_bytes ?? 0),
      global_bytes: Number(res.rows[0]?.global_bytes ?? 0),
    };
  }
}

import { pool } from '../../config/database';
import { AppError } from '../../shared/errors/AppError';
import { buildSignedMediaContentPath } from '../../shared/storage/media-urls';

export const WIKI_UPLOAD_REWARD_CREDITS = 2;

export interface WikiFileDTO {
  id: string;
  owner_id: string;
  owner_name: string;
  faculty_id: number | null;
  faculty_name: string | null;
  school_id: number;
  school_name: string | null;
  course_name: string | null;
  academic_cycle: number;
  material_type: string;
  title: string;
  description: string | null;
  tags: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  original_filename: string | null;
  votes_count: number;
  voted_by_me: boolean;
  downloaded_this_semester: boolean;
  credit_cost: number;
  status: string;
  created_at: Date;
  updated_at: Date;
}

export class WikiService {
  async getCreditsSummary(userId: string) {
    const balRes = await pool.query<{ credits_balance: number }>(
      'SELECT credits_balance FROM users WHERE id = $1',
      [userId]
    );
    const ledgerRes = await pool.query<{
      id: string;
      delta: number;
      reason: string;
      file_id: string | null;
      created_at: Date;
    }>(
      `SELECT id, delta, reason, file_id, created_at
       FROM wiki_credits_log
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 30`,
      [userId]
    );
    return {
      credits_balance: Number(balRes.rows[0]?.credits_balance ?? 0),
      movements: ledgerRes.rows,
    };
  }

  async listFiles(
    viewerUserId: string,
    filters: {
      facultyId?: number;
      schoolId?: number;
      academicCycle?: number;
      materialType?: string;
      q?: string;
      mine?: boolean;
      page?: number;
      limit?: number;
    }
  ) {
    const page = Math.max(filters.page ?? 1, 1);
    const limit = Math.min(Math.max(filters.limit ?? 20, 1), 50);
    const offset = (page - 1) * limit;

    const values: unknown[] = [viewerUserId];
    const conditions = ["af.is_visible = true", "af.status = 'FILE_PUBLISHED'"];

    if (filters.facultyId) {
      values.push(filters.facultyId);
      conditions.push(`COALESCE(af.faculty_id, ps.faculty_id) = $${values.length}`);
    }
    if (filters.schoolId) {
      values.push(filters.schoolId);
      conditions.push(`af.school_id = $${values.length}`);
    }
    if (filters.academicCycle) {
      values.push(filters.academicCycle);
      conditions.push(`af.academic_cycle = $${values.length}`);
    }
    if (filters.materialType) {
      values.push(filters.materialType);
      conditions.push(`af.material_type = $${values.length}`);
    }
    if (filters.mine) {
      conditions.push(`af.owner_id = $1`);
    }
    if (filters.q && filters.q.trim().length > 0) {
      values.push(`%${filters.q.trim()}%`);
      conditions.push(
        `(af.title ILIKE $${values.length} OR COALESCE(af.course_name, '') ILIKE $${values.length} OR COALESCE(af.description, '') ILIKE $${values.length})`
      );
    }

    values.push(limit, offset);

    const filesRes = await pool.query<any>(
      `SELECT af.id, af.owner_id, u.full_name AS owner_name,
              COALESCE(af.faculty_id, ps.faculty_id) AS faculty_id,
              fac.name AS faculty_name,
              af.school_id, ps.name AS school_name,
              af.course_name, af.academic_cycle, af.material_type,
              af.title, af.description, af.tags,
              af.mime_type, af.file_size_bytes, af.original_filename,
              af.votes_count, af.credit_cost, af.status, af.created_at, af.updated_at,
              EXISTS (
                SELECT 1 FROM academic_file_votes v WHERE v.file_id = af.id AND v.user_id = $1
              ) AS voted_by_me,
              EXISTS (
                SELECT 1 FROM file_downloads fd
                WHERE fd.file_id = af.id AND fd.downloader_id = $1
              ) AS downloaded_this_semester,
              COUNT(*) OVER()::int AS total_count
       FROM academic_files af
       INNER JOIN users u ON u.id = af.owner_id
       LEFT JOIN professional_schools ps ON ps.id = af.school_id
       LEFT JOIN faculties fac ON fac.id = COALESCE(af.faculty_id, ps.faculty_id)
       WHERE ${conditions.join(' AND ')}
       ORDER BY af.created_at DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );

    const balRes = await pool.query<{ credits_balance: number }>(
      'SELECT credits_balance FROM users WHERE id = $1',
      [viewerUserId]
    );

    const total = filesRes.rows.length > 0 ? Number(filesRes.rows[0].total_count ?? filesRes.rows.length) : 0;
    const data: WikiFileDTO[] = filesRes.rows.map(({ total_count: _t, ...row }) => ({
      ...row,
      file_size_bytes: row.file_size_bytes !== null && row.file_size_bytes !== undefined ? Number(row.file_size_bytes) : null,
      votes_count: Number(row.votes_count ?? 0),
      credit_cost: Number(row.credit_cost ?? 0),
    }));

    return {
      data,
      credits_balance: Number(balRes.rows[0]?.credits_balance ?? 0),
      pagination: {
        page,
        limit,
        total,
        has_more: page * limit < total,
      },
    };
  }

  /**
   * Publica un aporte académico validado en Wiki-Files dentro de una transacción PostgreSQL:
   * - Verifica que `media_object_id` exista, pertenezca al usuario, sea `wiki_document` y esté `ready`.
   * - Usa SHA-256 para evitar auto-duplicados y evitar bonos por contenido repetido sin revelar archivos de terceros.
   * - Acredita +2 créditos de forma transaccional e idempotente únicamente para contenido nuevo validado.
   */
  async createFile(params: {
    ownerId: string;
    media_object_id: string;
    title: string;
    description: string;
    course_name: string;
    school_id: number;
    faculty_id?: number | null;
    academic_cycle: number;
    material_type: string;
    credit_cost: number;
    tags?: string;
  }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const schoolRes = await client.query<{ id: number; faculty_id: number }>(
        'SELECT id, faculty_id FROM professional_schools WHERE id = $1',
        [params.school_id]
      );
      if (!schoolRes.rows[0]) {
        throw new AppError('La escuela profesional seleccionada no existe.', 400, 'ERR_VALIDATION_INVALID_FIELDS');
      }
      const resolvedFacultyId = schoolRes.rows[0].faculty_id;
      if (params.faculty_id && params.faculty_id !== resolvedFacultyId) {
        throw new AppError(
          'La escuela profesional no corresponde a la facultad indicada.',
          400,
          'ERR_VALIDATION_INVALID_FIELDS'
        );
      }

      const mediaRes = await client.query<{
        id: string;
        owner_id: string;
        purpose: string;
        status: string;
        mime_type: string;
        size_bytes: number;
        original_filename: string;
        sha256_hash: string | null;
      }>(
        `SELECT id, owner_id, purpose, status, mime_type, size_bytes, original_filename, sha256_hash
         FROM media_objects
         WHERE id = $1
         FOR UPDATE`,
        [params.media_object_id]
      );

      const media = mediaRes.rows[0];
      if (!media) {
        throw new AppError('El archivo subido no existe.', 404, 'ERR_MEDIA_NOT_FOUND');
      }
      if (media.owner_id !== params.ownerId) {
        throw new AppError('No puedes publicar un archivo que pertenece a otro usuario.', 403, 'ERR_MEDIA_FORBIDDEN');
      }
      if (media.purpose !== 'wiki_document') {
        throw new AppError('El archivo debe haberse reservado como documento de Wiki-Files.', 400, 'ERR_MEDIA_INVALID_PURPOSE');
      }
      if (media.status !== 'ready') {
        throw new AppError('No se puede publicar un archivo pendiente o no validado.', 400, 'ERR_MEDIA_NOT_READY');
      }

      // Control anti-duplicados por SHA-256 sin revelar metadatos ni existencia de archivos privados ajenos
      let eligibleForCreditReward = true;
      if (media.sha256_hash) {
        const dupRes = await client.query<{ owner_id: string }>(
          `SELECT owner_id
           FROM academic_files
           WHERE sha256_hash = $1 AND is_visible = true
           LIMIT 5`,
          [media.sha256_hash]
        );
        if (dupRes.rows.some((r) => r.owner_id === params.ownerId)) {
          throw new AppError(
            'Ya publicaste anteriormente un archivo con contenido idéntico.',
            409,
            'ERR_WIKI_DUPLICATE_OWN_FILE'
          );
        }
        if (dupRes.rows.length > 0) {
          eligibleForCreditReward = false;
        }
      }

      const fileUrl = `/api/v1/media/${media.id}/content`;
      const insRes = await client.query<{ id: string }>(
        `INSERT INTO academic_files (
           owner_id, faculty_id, school_id, academic_cycle, course_name, material_type,
           title, description, tags, file_url, credit_cost, status,
           media_object_id, sha256_hash, mime_type, file_size_bytes, original_filename, is_visible
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'FILE_PUBLISHED', $12, $13, $14, $15, $16, true)
         RETURNING id`,
        [
          params.ownerId,
          resolvedFacultyId,
          params.school_id,
          params.academic_cycle,
          params.course_name,
          params.material_type,
          params.title,
          params.description,
          params.tags ?? null,
          fileUrl,
          params.credit_cost,
          media.id,
          media.sha256_hash,
          media.mime_type,
          Number(media.size_bytes),
          media.original_filename,
        ]
      );
      const fileId = insRes.rows[0].id;

      await client.query(
        `INSERT INTO media_references (media_object_id, resource_type, resource_id, sort_order)
         VALUES ($1, 'wiki_file', $2, 0)`,
        [media.id, fileId]
      );

      let creditsAwarded = 0;
      if (eligibleForCreditReward) {
        const rewardKey = `upload_reward:${fileId}`;
        const logRes = await client.query(
          `INSERT INTO wiki_credits_log (user_id, delta, reason, file_id, idempotency_key)
           VALUES ($1, $2, 'FILE_UPLOAD_REWARD', $3, $4)
           ON CONFLICT (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
           RETURNING id`,
          [params.ownerId, WIKI_UPLOAD_REWARD_CREDITS, fileId, rewardKey]
        );
        if (logRes.rows.length > 0) {
          await client.query(
            'UPDATE users SET credits_balance = credits_balance + $2, updated_at = NOW() WHERE id = $1',
            [params.ownerId, WIKI_UPLOAD_REWARD_CREDITS]
          );
          creditsAwarded = WIKI_UPLOAD_REWARD_CREDITS;
        }
      }

      const balRes = await client.query<{ credits_balance: number }>(
        'SELECT credits_balance FROM users WHERE id = $1',
        [params.ownerId]
      );

      await client.query('COMMIT');
      return {
        id: fileId,
        credits_awarded: creditsAwarded,
        credits_balance: Number(balRes.rows[0]?.credits_balance ?? 0),
        message:
          creditsAwarded > 0
            ? `Aporte publicado correctamente. Se acreditaron +${creditsAwarded} créditos en tu balance.`
            : 'Aporte publicado correctamente. El bono de créditos aplica únicamente a aportes con contenido único nuevo.',
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Descarga autorizada, transaccional e idempotente (evita doble cobro en reintentos).
   */
  async downloadFile(
    fileId: string,
    downloaderId: string,
    idempotencyKey?: string
  ): Promise<{
    file_id: string;
    download_url: string;
    expires_at: string;
    original_filename: string;
    mime_type: string;
    sha256_hash: string | null;
    credits_charged: number;
    deduplicated: boolean;
    credits_balance: number;
  }> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const fileRes = await client.query<{
        id: string;
        owner_id: string;
        title: string;
        media_object_id: string | null;
        original_filename: string | null;
        mime_type: string | null;
        sha256_hash: string | null;
        credit_cost: number;
      }>(
        `SELECT id, owner_id, title, media_object_id, original_filename, mime_type, sha256_hash, credit_cost
         FROM academic_files
         WHERE id = $1 AND is_visible = true AND status = 'FILE_PUBLISHED'`,
        [fileId]
      );
      const file = fileRes.rows[0];
      if (!file) {
        throw new AppError('El archivo académico no existe o no está disponible.', 404, 'ERR_WIKI_FILE_NOT_FOUND');
      }
      if (!file.media_object_id) {
        throw new AppError('El archivo no tiene un objeto binario asociado.', 404, 'ERR_MEDIA_NOT_FOUND');
      }

      let creditsCharged = 0;
      let deduplicated = false;

      if (idempotencyKey) {
        const existingDl = await client.query<{ credits_charged: number }>(
          `SELECT credits_charged
           FROM file_downloads
           WHERE downloader_id = $1 AND file_id = $2 AND idempotency_key = $3`,
          [downloaderId, fileId, idempotencyKey]
        );
        if (existingDl.rows[0]) {
          creditsCharged = Number(existingDl.rows[0].credits_charged ?? 0);
          deduplicated = true;
        }
      }

      if (!deduplicated) {
        const dlRes = await client.query<{ credits_charged: number }>(
          `INSERT INTO file_downloads (file_id, downloader_id, credits_charged, idempotency_key)
           VALUES ($1, $2, 0, $3)
           RETURNING credits_charged`,
          [fileId, downloaderId, idempotencyKey ?? null]
        );
        creditsCharged = Number(dlRes.rows[0]?.credits_charged ?? 0);
      }

      const balRes = await client.query<{ credits_balance: number }>(
        'SELECT credits_balance FROM users WHERE id = $1',
        [downloaderId]
      );

      await client.query('COMMIT');

      const signed = buildSignedMediaContentPath(file.media_object_id, 600);
      return {
        file_id: file.id,
        download_url: signed.path,
        expires_at: signed.expires_at,
        original_filename: file.original_filename || `${file.title}.bin`,
        mime_type: file.mime_type || 'application/octet-stream',
        sha256_hash: file.sha256_hash,
        credits_charged: creditsCharged,
        deduplicated,
        credits_balance: Number(balRes.rows[0]?.credits_balance ?? 0),
      };
    } catch (error: any) {
      await client.query('ROLLBACK');
      if (error?.message && String(error.message).includes('Saldo insuficiente')) {
        throw new AppError(
          'Saldo insuficiente de créditos para descargar este documento. Comparte un aporte académico para obtener créditos.',
          402,
          'ERR_WIKI_INSUFFICIENT_CREDITS'
        );
      }
      if (error?.code === '23505' && idempotencyKey) {
        // Carrera concurrente con el mismo idempotency_key -> reintentar lectura segura
        return this.downloadFile(fileId, downloaderId, idempotencyKey);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async updateFileMetadata(
    fileId: string,
    actorId: string,
    patch: {
      title?: string;
      description?: string;
      course_name?: string;
      academic_cycle?: number;
      material_type?: string;
      credit_cost?: number;
      tags?: string;
    }
  ) {
    const existingRes = await pool.query<any>(
      'SELECT * FROM academic_files WHERE id = $1 AND is_visible = true',
      [fileId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new AppError('El archivo académico no existe.', 404, 'ERR_WIKI_FILE_NOT_FOUND');
    }
    if (existing.owner_id !== actorId) {
      throw new AppError('Solo el propietario puede editar los metadatos de este archivo.', 403, 'ERR_WIKI_FORBIDDEN');
    }

    const upd = await pool.query<any>(
      `UPDATE academic_files
       SET title = $2,
           description = $3,
           course_name = $4,
           academic_cycle = $5,
           material_type = $6,
           credit_cost = $7,
           tags = $8,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, title, description, course_name, academic_cycle, material_type, credit_cost, tags, updated_at`,
      [
        fileId,
        patch.title ?? existing.title,
        patch.description !== undefined ? patch.description : existing.description,
        patch.course_name ?? existing.course_name,
        patch.academic_cycle ?? existing.academic_cycle,
        patch.material_type ?? existing.material_type,
        patch.credit_cost !== undefined ? patch.credit_cost : existing.credit_cost,
        patch.tags !== undefined ? patch.tags : existing.tags,
      ]
    );
    return upd.rows[0];
  }

  async deleteFile(fileId: string, actorId: string) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query<{ id: string; owner_id: string; is_visible: boolean }>(
        'SELECT id, owner_id, is_visible FROM academic_files WHERE id = $1 FOR UPDATE',
        [fileId]
      );
      const file = existingRes.rows[0];
      if (!file || !file.is_visible) {
        throw new AppError('El archivo académico no existe.', 404, 'ERR_WIKI_FILE_NOT_FOUND');
      }
      if (file.owner_id !== actorId) {
        throw new AppError('Solo el propietario puede eliminar este archivo.', 403, 'ERR_WIKI_FORBIDDEN');
      }

      await client.query(
        'UPDATE academic_files SET is_visible = false, updated_at = NOW() WHERE id = $1',
        [fileId]
      );
      await client.query(
        `DELETE FROM media_references WHERE resource_type = 'wiki_file' AND resource_id = $1`,
        [fileId]
      );
      await client.query('COMMIT');
      return { deleted: true, id: fileId };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async toggleVote(fileId: string, userId: string): Promise<{ voted: boolean; votes_count: number }> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const check = await client.query<{ id: string }>(
        'SELECT id FROM academic_files WHERE id = $1 AND is_visible = true',
        [fileId]
      );
      if (!check.rows[0]) {
        throw new AppError('El archivo académico no existe.', 404, 'ERR_WIKI_FILE_NOT_FOUND');
      }

      const del = await client.query(
        'DELETE FROM academic_file_votes WHERE file_id = $1 AND user_id = $2',
        [fileId, userId]
      );
      let voted = false;
      if ((del.rowCount ?? 0) === 0) {
        await client.query(
          'INSERT INTO academic_file_votes (file_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [fileId, userId]
        );
        voted = true;
      }

      const countRes = await client.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM academic_file_votes WHERE file_id = $1',
        [fileId]
      );
      const votesCount = Number(countRes.rows[0]?.count ?? 0);

      await client.query('UPDATE academic_files SET votes_count = $2 WHERE id = $1', [fileId, votesCount]);
      await client.query('COMMIT');
      return { voted, votes_count: votesCount };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

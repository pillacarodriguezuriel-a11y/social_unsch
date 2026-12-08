import crypto from 'crypto';
import { pool } from '../../config/database';
import { cleanSkillDisplayName, deduplicateSkills, normalizeSkillKey } from '../../shared/utils/skills';

export interface MatchmakingProject {
  id: string; // UUID
  owner_id: string; // UUID
  faculty_id: number | null;
  school_id?: number | null;
  title: string;
  description: string;
  project_type: string;
  availability?: string | null;
  skills_offered: string[];
  skills_needed: string[];
  max_members: number;
  current_members: number;
  is_open: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface MatchmakingProfile {
  id: string; // UUID
  user_id: string; // UUID
  title?: string | null;
  project_type: string;
  description: string;
  availability?: string | null;
  school_id?: number | null;
  school_name?: string | null;
  faculty_id?: number | null;
  faculty_name?: string | null;
  skills_offered?: string[];
  skills_needed?: string[];
  status?: 'open' | 'closed';
  is_visible: boolean;
  created_at: Date;
  updated_at?: Date;
  full_name?: string;
  role?: string;
  email?: string; // Solo visible si hay match aceptado
  phone?: string; // Solo visible si hay match aceptado
  viewer_skills_offered?: string[];
  viewer_skills_needed?: string[];
  total_count?: number;
}

export interface SkillCatalogEntry {
  id: string;
  display_name: string;
  normalized_key: string;
  category: string;
  created_at?: Date;
}

export interface MatchmakingInteraction {
  id: string; // UUID
  sender_id: string; // UUID
  receiver_profile_id: string; // UUID
  status: 'pending' | 'accepted' | 'rejected';
  cooldown_until: Date | null;
  created_at: Date;
  chat_channel_id: string | null;
}

export interface MatchmakingMatchSummary {
  id: string;
  chat_channel_id: string;
  status: 'active' | 'unmatched' | 'blocked';
  created_at: Date;
  peer_user_id: string;
  peer_full_name: string;
  peer_role: string;
  peer_email: string;
  peer_school_id: number | null;
  peer_school_name: string | null;
  peer_project_title: string | null;
  peer_project_type: string | null;
}

export interface DiscoverableProfileFilters {
  facultyId?: number;
  schoolId?: number;
  projectType?: string;
  skills?: string[];
  page?: number;
  limit?: number;
}

export interface UpsertProfileInput {
  title: string;
  description: string;
  project_type: string;
  availability: string;
  school_id: number | null;
  faculty_id: number | null;
  skills_offered: string[];
  skills_needed: string[];
  is_visible: boolean;
  status: 'open' | 'closed';
}

export class MatchmakingRepository {
  /**
   * Busca un proyecto de matchmaking por ID.
   */
  async findProjectById(projectId: string): Promise<MatchmakingProject | null> {
    const query = {
      name: 'find-matchmaking-project-by-id',
      text: 'SELECT * FROM matchmaking_projects WHERE id = $1',
      values: [projectId],
    };
    const result = await pool.query<MatchmakingProject>(query);
    return result.rows[0] || null;
  }

  /**
   * Busca habilidades en el catálogo persistente con autocompletado normalizado.
   */
  async listSkills(search?: string, limit: number = 30): Promise<SkillCatalogEntry[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    if (search && search.trim().length > 0) {
      const normalized = normalizeSkillKey(search);
      const result = await pool.query<SkillCatalogEntry>({
        text: `
          SELECT id, display_name, normalized_key, category, created_at
          FROM skills
          WHERE normalized_key LIKE $1
          ORDER BY
            CASE WHEN normalized_key LIKE $2 THEN 0 ELSE 1 END,
            display_name ASC
          LIMIT $3
        `,
        values: [`%${normalized}%`, `${normalized}%`, safeLimit],
      });
      return result.rows;
    }

    const result = await pool.query<SkillCatalogEntry>({
      text: `
        SELECT id, display_name, normalized_key, category, created_at
        FROM skills
        ORDER BY category ASC, display_name ASC
        LIMIT $1
      `,
      values: [safeLimit],
    });
    return result.rows;
  }

  /**
   * Inserta una habilidad en el catálogo evitando duplicados por clave normalizada.
   * Si ya existe, devuelve la entrada canónica existente preservando su display_name.
   */
  async createOrFindSkill(
    rawName: string,
    category: string = 'General',
    createdBy?: string
  ): Promise<{ skill: SkillCatalogEntry; created: boolean }> {
    const displayName = cleanSkillDisplayName(rawName);
    const normalizedKey = normalizeSkillKey(displayName);

    const inserted = await pool.query<SkillCatalogEntry>({
      text: `
        INSERT INTO skills (display_name, normalized_key, category, created_by)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (normalized_key) DO NOTHING
        RETURNING id, display_name, normalized_key, category, created_at
      `,
      values: [displayName, normalizedKey, category, createdBy ?? null],
    });

    if (inserted.rows[0]) {
      return { skill: inserted.rows[0], created: true };
    }

    const existing = await pool.query<SkillCatalogEntry>({
      text: `
        SELECT id, display_name, normalized_key, category, created_at
        FROM skills
        WHERE normalized_key = $1
      `,
      values: [normalizedKey],
    });

    return { skill: existing.rows[0], created: false };
  }

  /**
   * Recupera el perfil/proyecto propio de Matchmaking del usuario autenticado.
   */
  async getOwnProfile(userId: string): Promise<MatchmakingProfile | null> {
    const result = await pool.query<MatchmakingProfile>({
      text: `
        SELECT p.id, p.user_id, p.title, p.project_type, p.description, p.availability,
               COALESCE(p.school_id, u.professional_school_id) AS school_id,
               ps.name AS school_name,
               COALESCE(p.faculty_id, ps.faculty_id) AS faculty_id,
               fac.name AS faculty_name,
               p.skills_offered, p.skills_needed, p.status, p.is_visible,
               p.created_at, p.updated_at,
               u.full_name, u.role
        FROM matchmaking_profiles p
        INNER JOIN users u ON p.user_id = u.id
        LEFT JOIN professional_schools ps ON COALESCE(p.school_id, u.professional_school_id) = ps.id
        LEFT JOIN faculties fac ON COALESCE(p.faculty_id, ps.faculty_id) = fac.id
        WHERE p.user_id = $1
      `,
      values: [userId],
    });
    return result.rows[0] || null;
  }

  /**
   * Resuelve y valida school_id / faculty_id contra catálogos reales de PostgreSQL.
   */
  async resolveAcademicScope(
    schoolId: number | null,
    facultyId: number | null
  ): Promise<{ schoolId: number | null; facultyId: number | null } | null> {
    if (schoolId !== null) {
      const res = await pool.query<{ id: number; faculty_id: number }>({
        text: 'SELECT id, faculty_id FROM professional_schools WHERE id = $1',
        values: [schoolId],
      });
      if (!res.rows[0]) return null;
      if (facultyId !== null && res.rows[0].faculty_id !== facultyId) {
        return null;
      }
      return { schoolId: res.rows[0].id, facultyId: res.rows[0].faculty_id };
    }

    if (facultyId !== null) {
      const res = await pool.query<{ id: number }>({
        text: 'SELECT id FROM faculties WHERE id = $1',
        values: [facultyId],
      });
      if (!res.rows[0]) return null;
      return { schoolId: null, facultyId: res.rows[0].id };
    }

    return { schoolId: null, facultyId: null };
  }

  /**
   * Crea o actualiza el perfil/proyecto de colaboración del usuario y registra
   * nuevas habilidades en el catálogo persistente dentro de la misma transacción.
   */
  async upsertOwnProfile(userId: string, input: UpsertProfileInput): Promise<MatchmakingProfile> {
    const offeredDedup = deduplicateSkills(input.skills_offered);
    const neededDedup = deduplicateSkills(input.skills_needed);
    const allSkills = deduplicateSkills([
      ...offeredDedup.map((s) => s.displayName),
      ...neededDedup.map((s) => s.displayName),
    ]);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Asegurar todas las habilidades en el catálogo y recuperar su display_name canónico
      const canonicalMap = new Map<string, string>();
      for (const s of allSkills) {
        await client.query(
          `INSERT INTO skills (display_name, normalized_key, category, created_by)
           VALUES ($1, $2, 'Comunidad', $3)
           ON CONFLICT (normalized_key) DO NOTHING`,
          [s.displayName, s.normalizedKey, userId]
        );
        const existing = await client.query<{ display_name: string }>(
          'SELECT display_name FROM skills WHERE normalized_key = $1',
          [s.normalizedKey]
        );
        canonicalMap.set(s.normalizedKey, existing.rows[0]?.display_name ?? s.displayName);
      }

      const canonicalOffered = offeredDedup.map((s) => canonicalMap.get(s.normalizedKey) ?? s.displayName);
      const canonicalNeeded = neededDedup.map((s) => canonicalMap.get(s.normalizedKey) ?? s.displayName);

      const upsertRes = await client.query<MatchmakingProfile>(
        `
        INSERT INTO matchmaking_profiles (
          user_id, title, project_type, description, availability,
          school_id, faculty_id, skills_offered, skills_needed,
          status, is_visible, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          title = EXCLUDED.title,
          project_type = EXCLUDED.project_type,
          description = EXCLUDED.description,
          availability = EXCLUDED.availability,
          school_id = EXCLUDED.school_id,
          faculty_id = EXCLUDED.faculty_id,
          skills_offered = EXCLUDED.skills_offered,
          skills_needed = EXCLUDED.skills_needed,
          status = EXCLUDED.status,
          is_visible = EXCLUDED.is_visible,
          updated_at = NOW()
        RETURNING *
        `,
        [
          userId,
          input.title,
          input.project_type,
          input.description,
          input.availability,
          input.school_id,
          input.faculty_id,
          canonicalOffered,
          canonicalNeeded,
          input.status,
          input.status === 'closed' ? false : input.is_visible,
        ]
      );

      await client.query('COMMIT');
      return upsertRes.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Cierra o reabre el perfil/proyecto de colaboración del usuario.
   */
  async updateOwnProfileStatus(userId: string, status: 'open' | 'closed'): Promise<MatchmakingProfile | null> {
    const result = await pool.query<MatchmakingProfile>({
      text: `
        UPDATE matchmaking_profiles
        SET status = $2,
            is_visible = CASE WHEN $2 = 'closed' THEN false ELSE true END,
            updated_at = NOW()
        WHERE user_id = $1
        RETURNING *
      `,
      values: [userId, status],
    });
    return result.rows[0] || null;
  }

  /**
   * Obtiene la lista de perfiles descubribles (DISCOVERABLE) aplicando filtros reales,
   * paginación y privacidad estricta (Ley N° 29733: nunca expone email ni teléfono).
   */
  async getDiscoverableProfiles(
    userId: string,
    filters?: DiscoverableProfileFilters
  ): Promise<MatchmakingProfile[]> {
    const values: unknown[] = [userId];
    let paramIndex = 2;

    let whereExtras = '';

    if (filters?.facultyId) {
      whereExtras += ` AND COALESCE(p.faculty_id, ps.faculty_id) = $${paramIndex}`;
      values.push(filters.facultyId);
      paramIndex++;
    }

    if (filters?.schoolId) {
      whereExtras += ` AND COALESCE(p.school_id, u.professional_school_id) = $${paramIndex}`;
      values.push(filters.schoolId);
      paramIndex++;
    }

    if (filters?.projectType) {
      whereExtras += ` AND p.project_type = $${paramIndex}`;
      values.push(filters.projectType);
      paramIndex++;
    }

    if (filters?.skills && filters.skills.length > 0) {
      const normalizedSkills = Array.from(new Set(filters.skills.map(normalizeSkillKey).filter(Boolean)));
      if (normalizedSkills.length > 0) {
        whereExtras += ` AND EXISTS (
          SELECT 1
          FROM unnest(COALESCE(p.skills_offered, '{}'::text[]) || COALESCE(p.skills_needed, '{}'::text[])) AS sk
          WHERE lower(translate(trim(sk), 'ÁÉÍÓÚáéíóúÑñ', 'AEIOUaeiouNn')) = ANY($${paramIndex}::text[])
        )`;
        values.push(normalizedSkills);
        paramIndex++;
      }
    }

    const limit = Math.min(Math.max(filters?.limit ?? 20, 1), 50);
    const page = Math.max(filters?.page ?? 1, 1);
    const offset = (page - 1) * limit;

    values.push(limit, offset);

    const query = {
      text: `
        SELECT p.id, p.user_id, p.title, p.project_type, p.description, p.availability,
               COALESCE(p.school_id, u.professional_school_id) AS school_id,
               ps.name AS school_name,
               COALESCE(p.faculty_id, ps.faculty_id) AS faculty_id,
               fac.name AS faculty_name,
               COALESCE(p.skills_offered, '{}'::text[]) AS skills_offered,
               COALESCE(p.skills_needed, '{}'::text[]) AS skills_needed,
               p.status, p.is_visible, p.created_at, p.updated_at,
               u.full_name, u.role,
               COALESCE(viewer.skills_offered, '{}'::text[]) AS viewer_skills_offered,
               COALESCE(viewer.skills_needed, '{}'::text[]) AS viewer_skills_needed,
               COUNT(*) OVER()::int AS total_count
        FROM matchmaking_profiles p
        INNER JOIN users u ON p.user_id = u.id
        LEFT JOIN professional_schools ps ON COALESCE(p.school_id, u.professional_school_id) = ps.id
        LEFT JOIN faculties fac ON COALESCE(p.faculty_id, ps.faculty_id) = fac.id
        LEFT JOIN matchmaking_profiles viewer ON viewer.user_id = $1
        WHERE p.is_visible = true
          AND COALESCE(p.status, 'open') = 'open'
          AND p.user_id != $1
          AND NOT EXISTS (
            SELECT 1
            FROM matchmaking_interactions i
            WHERE i.sender_id = $1
              AND i.receiver_profile_id = p.id
              AND (
                i.status = 'pending'
                OR i.status = 'accepted'
                OR (i.status = 'rejected' AND i.cooldown_until > NOW())
              )
          )
          AND NOT EXISTS (
            SELECT 1
            FROM matchmaking_matches m
            WHERE m.user_low_id = LEAST($1::uuid, p.user_id)
              AND m.user_high_id = GREATEST($1::uuid, p.user_id)
              AND m.status IN ('active', 'blocked')
          )
          ${whereExtras}
        ORDER BY p.created_at DESC
        LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
      `,
      values,
    };

    const result = await pool.query<MatchmakingProfile>(query);
    return result.rows;
  }

  /**
   * Ejecuta transaccionalmente el registro de interacción y la máquina de estados de doble match.
   * Protege contra carreras concurrentes mediante bloqueo ordenado por par (LEAST/GREATEST)
   * y restricción única en `matchmaking_matches`.
   */
  async submitInteraction(
    senderId: string,
    receiverProfileId: string,
    action: 'like' | 'dislike'
  ): Promise<{ status: string; chatChannelId: string | null }> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // 1. Obtener información del perfil receptor (incluyendo su user_id)
      const profileQuery = await client.query(
        'SELECT id, user_id FROM matchmaking_profiles WHERE id = $1',
        [receiverProfileId]
      );
      if (profileQuery.rows.length === 0) {
        throw new Error('EL_PERFIL_RECEPTOR_NO_EXISTE');
      }
      const receiverUserId = profileQuery.rows[0].user_id;

      // Evitar auto-likes
      if (receiverUserId === senderId) {
        throw new Error('AUTOLIKE_NO_PERMITIDO');
      }

      // 2. Obtener el perfil propio del emisor (sender) para el cruce de visibilidad
      const senderProfileQuery = await client.query(
        'SELECT id FROM matchmaking_profiles WHERE user_id = $1',
        [senderId]
      );
      const senderProfileId = senderProfileQuery.rows[0]?.id;

      // 3. Buscar si existe una interacción pendiente en la dirección contraria (Double Match Handshake)
      const reverseQuery = await client.query(
        `SELECT id, status FROM matchmaking_interactions
         WHERE sender_id = $1 AND receiver_profile_id = $2 AND status = 'pending'
         FOR UPDATE`,
        [receiverUserId, senderProfileId]
      );

      let status: 'pending' | 'accepted' | 'rejected' = 'pending';
      let chatChannelId: string | null = null;

      if (reverseQuery.rows.length > 0) {
        const existingInteractionId = reverseQuery.rows[0].id;

        if (action === 'like') {
          status = 'accepted';
          const candidateChannelId = crypto.randomUUID();
          const [lowId, highId] =
            senderId < receiverUserId ? [senderId, receiverUserId] : [receiverUserId, senderId];

          // Registrar un único match por par (idempotente bajo concurrencia)
          const matchRes = await client.query<{ chat_channel_id: string; status: string }>(
            `INSERT INTO matchmaking_matches (user_low_id, user_high_id, chat_channel_id, status, initiated_by)
             VALUES ($1, $2, $3, 'active', $4)
             ON CONFLICT (user_low_id, user_high_id)
             DO UPDATE SET
               status = CASE WHEN matchmaking_matches.status = 'blocked' THEN 'blocked' ELSE 'active' END,
               updated_at = NOW()
             RETURNING chat_channel_id, status`,
            [lowId, highId, candidateChannelId, senderId]
          );

          if (matchRes?.rows?.[0]?.status === 'blocked') {
            throw new Error('MATCHMAKING_BLOCKED');
          }
          chatChannelId = matchRes?.rows?.[0]?.chat_channel_id || candidateChannelId;

          // Transición Aceptado: Actualizar la interacción inversa a aceptada
          await client.query(
            `UPDATE matchmaking_interactions
             SET status = 'accepted', chat_channel_id = $1
             WHERE id = $2`,
            [chatChannelId, existingInteractionId]
          );

          // Insertar la interacción simétrica de forma que ambas queden registradas
          await client.query(
            `INSERT INTO matchmaking_interactions (sender_id, receiver_profile_id, status, chat_channel_id)
             VALUES ($1, $2, 'accepted', $3)
             ON CONFLICT (sender_id, receiver_profile_id)
             DO UPDATE SET status = 'accepted', chat_channel_id = $3`,
            [senderId, receiverProfileId, chatChannelId]
          );

          // Ambos perfiles alteran su visibilidad tras el Match
          if (senderProfileId) {
            await client.query(
              'UPDATE matchmaking_profiles SET is_visible = false WHERE id IN ($1, $2)',
              [senderProfileId, receiverProfileId]
            );
          }
        } else {
          status = 'rejected';
          await client.query(
            `UPDATE matchmaking_interactions
             SET status = 'rejected', cooldown_until = NOW() + INTERVAL '30 days'
             WHERE id = $1`,
            [existingInteractionId]
          );

          await client.query(
            `INSERT INTO matchmaking_interactions (sender_id, receiver_profile_id, status, cooldown_until)
             VALUES ($1, $2, 'rejected', NOW() + INTERVAL '30 days')
             ON CONFLICT (sender_id, receiver_profile_id)
             DO UPDATE SET status = 'rejected', cooldown_until = NOW() + INTERVAL '30 days'`,
            [senderId, receiverProfileId]
          );
        }
      } else {
        if (action === 'like') {
          status = 'pending';
          await client.query(
            `INSERT INTO matchmaking_interactions (sender_id, receiver_profile_id, status)
             VALUES ($1, $2, 'pending')
             ON CONFLICT (sender_id, receiver_profile_id)
             DO UPDATE SET status = 'pending', cooldown_until = NULL`,
            [senderId, receiverProfileId]
          );
        } else {
          status = 'rejected';
          await client.query(
            `INSERT INTO matchmaking_interactions (sender_id, receiver_profile_id, status, cooldown_until)
             VALUES ($1, $2, 'rejected', NOW() + INTERVAL '30 days')
             ON CONFLICT (sender_id, receiver_profile_id)
             DO UPDATE SET status = 'rejected', cooldown_until = NOW() + INTERVAL '30 days'`,
            [senderId, receiverProfileId]
          );
        }
      }

      await client.query('COMMIT');
      return { status, chatChannelId };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Obtiene la información de contacto de un match aceptado (Doble confirmación).
   */
  async getMatchedContactInfo(userId: string, receiverProfileId: string): Promise<MatchmakingProfile | null> {
    const query = {
      name: 'get-matched-contact-info',
      text: `
        SELECT p.id, p.user_id, p.title, p.project_type, p.description,
               u.full_name, u.role, u.email
        FROM matchmaking_profiles p
        INNER JOIN users u ON p.user_id = u.id
        WHERE p.id = $1
          AND EXISTS (
            SELECT 1
            FROM matchmaking_interactions i
            WHERE i.sender_id = $2
              AND i.receiver_profile_id = p.id
              AND i.status = 'accepted'
          )
      `,
      values: [receiverProfileId, userId],
    };
    const result = await pool.query<MatchmakingProfile>(query);
    return result.rows[0] || null;
  }

  /**
   * Lista los matches mutuos vigentes del usuario autenticado.
   */
  async listUserMatches(userId: string): Promise<MatchmakingMatchSummary[]> {
    const result = await pool.query<MatchmakingMatchSummary>({
      text: `
        SELECT m.id, m.chat_channel_id, m.status, m.created_at,
               peer.id AS peer_user_id,
               peer.full_name AS peer_full_name,
               peer.role AS peer_role,
               peer.email AS peer_email,
               COALESCE(pp.school_id, peer.professional_school_id) AS peer_school_id,
               ps.name AS peer_school_name,
               pp.title AS peer_project_title,
               pp.project_type AS peer_project_type
        FROM matchmaking_matches m
        INNER JOIN users peer
          ON peer.id = CASE WHEN m.user_low_id = $1 THEN m.user_high_id ELSE m.user_low_id END
        LEFT JOIN matchmaking_profiles pp ON pp.user_id = peer.id
        LEFT JOIN professional_schools ps ON COALESCE(pp.school_id, peer.professional_school_id) = ps.id
        WHERE (m.user_low_id = $1 OR m.user_high_id = $1)
          AND m.status = 'active'
        ORDER BY m.created_at DESC
      `,
      values: [userId],
    });
    return result.rows;
  }

  /**
   * Retira un match (unmatch) o bloquea a la contraparte en Matchmaking.
   * Revoca las interacciones aceptadas del par para impedir acceso posterior.
   */
  async closeMatch(
    matchId: string,
    actorUserId: string,
    nextStatus: 'unmatched' | 'blocked'
  ): Promise<{ id: string; status: 'unmatched' | 'blocked'; peerUserId: string } | null> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existing = await client.query<{
        id: string;
        user_low_id: string;
        user_high_id: string;
        status: string;
      }>(
        `SELECT id, user_low_id, user_high_id, status
         FROM matchmaking_matches
         WHERE id = $1
         FOR UPDATE`,
        [matchId]
      );

      const row = existing.rows[0];
      if (!row) {
        await client.query('ROLLBACK');
        return null;
      }

      if (row.user_low_id !== actorUserId && row.user_high_id !== actorUserId) {
        throw new Error('MATCH_FORBIDDEN');
      }

      const peerUserId = row.user_low_id === actorUserId ? row.user_high_id : row.user_low_id;

      await client.query(
        `UPDATE matchmaking_matches
         SET status = $2, closed_by = $3, updated_at = NOW()
         WHERE id = $1`,
        [matchId, nextStatus, actorUserId]
      );

      await client.query(
        `UPDATE matchmaking_interactions i
         SET status = 'rejected',
             chat_channel_id = NULL,
             cooldown_until = NOW() + INTERVAL '30 days'
         FROM matchmaking_profiles p
         WHERE i.receiver_profile_id = p.id
           AND (
             (i.sender_id = $1 AND p.user_id = $2)
             OR (i.sender_id = $2 AND p.user_id = $1)
           )`,
        [actorUserId, peerUserId]
      );

      await client.query('COMMIT');
      return { id: matchId, status: nextStatus, peerUserId };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

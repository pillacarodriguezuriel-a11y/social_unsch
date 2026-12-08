import {
  DiscoverableProfileFilters,
  MatchmakingMatchSummary,
  MatchmakingProfile,
  MatchmakingRepository,
  SkillCatalogEntry,
  UpsertProfileInput,
} from './matchmaking.repository';
import { AppError } from '../../shared/errors/AppError';
import {
  AffinityLevel,
  computeDeterministicAffinity,
  normalizeSkillKey,
} from '../../shared/utils/skills';

export interface ScoreResponse {
  project_id: string;
  affinity_score: number;
  affinity_level: 'Alta' | 'Media' | 'Baja';
  matched_skills: string[];
  missing_skills: string[];
  affinity_explanation?: string;
}

export interface EnrichedMatchmakingProfile extends MatchmakingProfile {
  affinity_score: number | null;
  affinity_level: AffinityLevel;
  affinity_explanation: string;
  matched_skills: string[];
  missing_skills: string[];
}

export interface PaginatedProfilesResponse {
  data: EnrichedMatchmakingProfile[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    has_more: boolean;
  };
}

export class MatchmakingService {
  private matchmakingRepository = new MatchmakingRepository();

  /**
   * Calcula el puntaje de compatibilidad algorítmica (UNSCH-301)
   */
  async calculateScore(projectId: string, userSkills: string[]): Promise<ScoreResponse> {
    const project = await this.matchmakingRepository.findProjectById(projectId);
    if (!project || !project.is_open) {
      throw new AppError(
        'El proyecto de emparejamiento especificado no existe o ha sido cerrado.',
        404,
        'ERR_FEED_POST_NOT_FOUND'
      );
    }

    const normalizedUser = userSkills.map((s) => normalizeSkillKey(s));
    const normalizedNeeded = project.skills_needed.map((s) => normalizeSkillKey(s));
    const normalizedOffered = project.skills_offered.map((s) => normalizeSkillKey(s));

    const matchesNeeded = normalizedUser.filter((s) => normalizedNeeded.includes(s));
    const matchesOffered = normalizedUser.filter((s) => normalizedOffered.includes(s));

    let score = 0;
    if (normalizedNeeded.length > 0) {
      score = (matchesNeeded.length / normalizedNeeded.length) * 100;
    } else {
      score = (matchesOffered.length / Math.max(normalizedOffered.length, 1)) * 100;
    }

    const affinityScore = parseFloat(score.toFixed(2));

    let affinityLevel: 'Alta' | 'Media' | 'Baja' = 'Baja';
    if (affinityScore >= 75.0) {
      affinityLevel = 'Alta';
    } else if (affinityScore >= 40.0) {
      affinityLevel = 'Media';
    }

    const matchedSkills = userSkills.filter((s) => {
      const norm = normalizeSkillKey(s);
      return normalizedNeeded.includes(norm) || normalizedOffered.includes(norm);
    });

    const targetSkillsSource = project.skills_needed.length > 0 ? project.skills_needed : project.skills_offered;
    const missingSkills = targetSkillsSource.filter(
      (s) => !normalizedUser.includes(normalizeSkillKey(s))
    );

    const denominator = normalizedNeeded.length > 0 ? normalizedNeeded.length : normalizedOffered.length;
    const numerator = normalizedNeeded.length > 0 ? matchesNeeded.length : matchesOffered.length;
    const explanation =
      denominator === 0
        ? 'Información insuficiente: el proyecto aún no declara habilidades.'
        : `Estimación orientativa basada en ${numerator} de ${denominator} habilidades declaradas coincidentes. No garantiza compatibilidad personal ni éxito del proyecto.`;

    return {
      project_id: projectId,
      affinity_score: affinityScore,
      affinity_level: affinityLevel,
      matched_skills: matchedSkills,
      missing_skills: missingSkills,
      affinity_explanation: explanation,
    };
  }

  /**
   * Lista el catálogo persistente de habilidades (con búsqueda opcional).
   */
  async listSkills(search?: string, limit?: number): Promise<SkillCatalogEntry[]> {
    return this.matchmakingRepository.listSkills(search, limit);
  }

  /**
   * Registra una nueva habilidad en el catálogo evitando duplicados normalizados.
   */
  async addSkill(
    name: string,
    category: string | undefined,
    userId: string
  ): Promise<{ skill: SkillCatalogEntry; created: boolean }> {
    return this.matchmakingRepository.createOrFindSkill(name, category ?? 'Comunidad', userId);
  }

  /**
   * Recupera el perfil/proyecto de colaboración del usuario actual.
   */
  async getOwnProfile(userId: string): Promise<MatchmakingProfile | null> {
    return this.matchmakingRepository.getOwnProfile(userId);
  }

  /**
   * Crea o actualiza el perfil/proyecto de colaboración del usuario con habilidades persistentes.
   */
  async upsertOwnProfile(
    userId: string,
    payload: {
      title: string;
      description: string;
      project_type: string;
      availability: string;
      school_id?: number | null;
      faculty_id?: number | null;
      skills_offered?: string[];
      skills_needed?: string[];
      is_visible?: boolean;
      status?: 'open' | 'closed';
    },
    fallbackSchoolId: number | null = null
  ): Promise<MatchmakingProfile> {
    const requestedSchoolId = payload.school_id !== undefined ? payload.school_id : fallbackSchoolId;
    const requestedFacultyId = payload.faculty_id !== undefined ? payload.faculty_id : null;

    const resolvedScope = await this.matchmakingRepository.resolveAcademicScope(
      requestedSchoolId ?? null,
      requestedFacultyId ?? null
    );

    if (!resolvedScope) {
      throw new AppError(
        'La facultad o escuela profesional especificada no existe o no coincide en el catálogo institucional.',
        400,
        'ERR_VALIDATION_INVALID_FIELDS'
      );
    }

    const input: UpsertProfileInput = {
      title: payload.title,
      description: payload.description,
      project_type: payload.project_type,
      availability: payload.availability,
      school_id: resolvedScope.schoolId,
      faculty_id: resolvedScope.facultyId,
      skills_offered: payload.skills_offered ?? [],
      skills_needed: payload.skills_needed ?? [],
      is_visible: payload.is_visible ?? true,
      status: payload.status ?? 'open',
    };

    return this.matchmakingRepository.upsertOwnProfile(userId, input);
  }

  /**
   * Cierra o reabre el perfil/proyecto del usuario.
   */
  async updateOwnProfileStatus(userId: string, status: 'open' | 'closed'): Promise<MatchmakingProfile> {
    const updated = await this.matchmakingRepository.updateOwnProfileStatus(userId, status);
    if (!updated) {
      throw new AppError(
        'Aún no tienes un perfil de Matchmaking creado para actualizar.',
        404,
        'ERR_MATCHMAKING_PROFILE_NOT_FOUND'
      );
    }
    return updated;
  }

  /**
   * Recupera perfiles descubribles anonimizados enriquecidos con afinidad determinista real.
   */
  async getDiscoverableProfiles(
    userId: string,
    filters?: DiscoverableProfileFilters
  ): Promise<EnrichedMatchmakingProfile[]> {
    const result = await this.getDiscoverableProfilesPaginated(userId, filters);
    return result.data;
  }

  async getDiscoverableProfilesPaginated(
    userId: string,
    filters?: DiscoverableProfileFilters
  ): Promise<PaginatedProfilesResponse> {
    const page = Math.max(filters?.page ?? 1, 1);
    const limit = Math.min(Math.max(filters?.limit ?? 20, 1), 50);

    const rows = await this.matchmakingRepository.getDiscoverableProfiles(userId, {
      ...filters,
      page,
      limit,
    });

    const total = rows.length > 0 ? Number(rows[0].total_count ?? rows.length) : 0;

    const enriched: EnrichedMatchmakingProfile[] = rows.map((row) => {
      const affinity = computeDeterministicAffinity({
        viewerOffered: row.viewer_skills_offered ?? [],
        viewerNeeded: row.viewer_skills_needed ?? [],
        targetOffered: row.skills_offered ?? [],
        targetNeeded: row.skills_needed ?? [],
      });

      const {
        viewer_skills_offered: _vo,
        viewer_skills_needed: _vn,
        total_count: _tc,
        email: _email,
        phone: _phone,
        ...safeProfile
      } = row;

      return {
        ...safeProfile,
        skills_offered: row.skills_offered ?? [],
        skills_needed: row.skills_needed ?? [],
        ...affinity,
      };
    });

    // Ordenar determinísticamente: primero perfiles con puntaje calculable (descendente),
    // luego 'Información insuficiente' por fecha reciente
    enriched.sort((a, b) => {
      if (a.affinity_score === null && b.affinity_score === null) return 0;
      if (a.affinity_score === null) return 1;
      if (b.affinity_score === null) return -1;
      return b.affinity_score - a.affinity_score;
    });

    return {
      data: enriched,
      pagination: {
        page,
        limit,
        total,
        has_more: page * limit < total,
      },
    };
  }

  /**
   * Envía interacción y procesa el handshake de la máquina de estados (UNSCH-303).
   */
  async submitInteraction(
    senderId: string,
    receiverProfileId: string,
    action: 'like' | 'dislike'
  ): Promise<{ status: string; chatChannelId: string | null; contactInfo?: MatchmakingProfile }> {
    try {
      const result = await this.matchmakingRepository.submitInteraction(
        senderId,
        receiverProfileId,
        action
      );

      if (result.status === 'accepted') {
        const contactInfo = await this.matchmakingRepository.getMatchedContactInfo(
          senderId,
          receiverProfileId
        );
        return {
          status: result.status,
          chatChannelId: result.chatChannelId,
          contactInfo: contactInfo || undefined,
        };
      }

      return result;
    } catch (error: any) {
      if (error.message === 'EL_PERFIL_RECEPTOR_NO_EXISTE') {
        throw new AppError(
          'El perfil estudiantil seleccionado no existe.',
          404,
          'ERR_FEED_POST_NOT_FOUND'
        );
      }
      if (error.message === 'AUTOLIKE_NO_PERMITIDO') {
        throw new AppError(
          'No puedes enviarte una solicitud de conexión a ti mismo.',
          400,
          'ERR_MOD_SELF_REPORT'
        );
      }
      if (error.message === 'MATCHMAKING_BLOCKED') {
        throw new AppError(
          'No es posible concretar el match porque existe un bloqueo activo entre ambos usuarios.',
          403,
          'ERR_MATCHMAKING_BLOCKED'
        );
      }
      throw error;
    }
  }

  /**
   * Lista los matches mutuos vigentes del usuario.
   */
  async listUserMatches(userId: string): Promise<MatchmakingMatchSummary[]> {
    return this.matchmakingRepository.listUserMatches(userId);
  }

  /**
   * Retira un match o bloquea a la contraparte desde Matchmaking.
   */
  async closeMatch(
    matchId: string,
    userId: string,
    nextStatus: 'unmatched' | 'blocked'
  ): Promise<{ id: string; status: 'unmatched' | 'blocked'; peerUserId: string }> {
    try {
      const closed = await this.matchmakingRepository.closeMatch(matchId, userId, nextStatus);
      if (!closed) {
        throw new AppError('El match especificado no existe.', 404, 'ERR_MATCH_NOT_FOUND');
      }
      return closed;
    } catch (error: any) {
      if (error.message === 'MATCH_FORBIDDEN') {
        throw new AppError(
          'No tienes permiso para modificar este match.',
          403,
          'ERR_MATCH_FORBIDDEN'
        );
      }
      throw error;
    }
  }
}

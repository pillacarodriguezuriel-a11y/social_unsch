import { Request, Response, NextFunction } from 'express';
import { MatchmakingService } from './matchmaking.service';
import {
  createSkillRequestSchema,
  matchIdParamSchema,
  matchmakingInteractRequestSchema,
  matchmakingScoreRequestSchema,
  updateProfileStatusSchema,
  upsertMatchmakingProfileSchema,
} from './matchmaking.validators';

const parsePositiveIntQuery = (raw: unknown): number | undefined => {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const trimmed = String(raw).trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return undefined;
  return Number(trimmed);
};

export class MatchmakingController {
  private matchmakingService = new MatchmakingService();

  /**
   * Endpoint de puntuación de afinidad algorítmica.
   */
  calculateScore = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = matchmakingScoreRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const result = await this.matchmakingService.calculateScore(
        parsed.data.project_id,
        parsed.data.user_skills
      );

      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  /**
   * GET /api/v1/matchmaking/skills
   * Catálogo persistente de habilidades con autocompletado.
   */
  listSkills = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;
      const limit = parsePositiveIntQuery(req.query.limit);
      const skills = await this.matchmakingService.listSkills(q, limit);
      res.status(200).json({ data: skills });
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/matchmaking/skills
   * Agrega una habilidad nueva o devuelve la entrada canónica existente.
   */
  addSkill = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      const parsed = createSkillRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const result = await this.matchmakingService.addSkill(
        parsed.data.name,
        parsed.data.category,
        userId
      );

      res.status(result.created ? 201 : 200).json({
        success: true,
        created: result.created,
        data: result.skill,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * GET /api/v1/matchmaking/profile/me
   */
  getOwnProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      const profile = await this.matchmakingService.getOwnProfile(userId);
      res.status(200).json({ data: profile });
    } catch (error) {
      next(error);
    }
  };

  /**
   * PUT /api/v1/matchmaking/profile/me
   */
  upsertOwnProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      const parsed = upsertMatchmakingProfileSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const profile = await this.matchmakingService.upsertOwnProfile(
        userId,
        parsed.data,
        req.user?.school_id ?? null
      );

      res.status(200).json({
        success: true,
        message: 'Perfil de Matchmaking guardado correctamente.',
        data: profile,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * PATCH /api/v1/matchmaking/profile/me/status
   */
  updateOwnProfileStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      const parsed = updateProfileStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const profile = await this.matchmakingService.updateOwnProfileStatus(userId, parsed.data.status);
      res.status(200).json({
        success: true,
        message:
          parsed.data.status === 'closed'
            ? 'Tu perfil de colaboración fue cerrado y ya no aparece en descubrimiento.'
            : 'Tu perfil de colaboración fue reabierto.',
        data: profile,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * GET /api/v1/matchmaking/profiles
   * Recupera perfiles descubribles con filtros reales, paginación y afinidad determinista.
   */
  getDiscoverableProfiles = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      const facultyId = parsePositiveIntQuery(req.query.faculty_id);
      const schoolId = parsePositiveIntQuery(req.query.school_id);
      const projectType =
        typeof req.query.project_type === 'string' && req.query.project_type.trim()
          ? req.query.project_type.trim()
          : undefined;
      const rawSkills = req.query.skills ?? req.query.skill;
      let skills: string[] | undefined;
      if (typeof rawSkills === 'string' && rawSkills.trim()) {
        skills = rawSkills
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (Array.isArray(rawSkills)) {
        skills = rawSkills.map((s) => String(s).trim()).filter(Boolean);
      }

      const page = parsePositiveIntQuery(req.query.page) ?? 1;
      const limit = parsePositiveIntQuery(req.query.limit) ?? 20;

      const result = await this.matchmakingService.getDiscoverableProfilesPaginated(userId, {
        facultyId,
        schoolId,
        projectType,
        skills,
        page,
        limit,
      });

      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/matchmaking/interact
   */
  submitInteraction = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      const parsed = matchmakingInteractRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const result = await this.matchmakingService.submitInteraction(
        userId,
        parsed.data.receiver_profile_id,
        parsed.data.action
      );

      if (result.status === 'accepted') {
        res.status(200).json({
          message: '¡Conexión Sancristobalina exitosa! Doble match confirmado.',
          match: true,
          status: 'accepted',
          chat_channel_id: result.chatChannelId,
          contact_info: result.contactInfo,
        });
      } else {
        res.status(200).json({
          message:
            parsed.data.action === 'like'
              ? 'Solicitud de conexión enviada. Esperando confirmación del receptor.'
              : 'Perfil descartado de la cola de emparejamiento.',
          match: false,
          status: result.status,
        });
      }
    } catch (error) {
      next(error);
    }
  };

  /**
   * GET /api/v1/matchmaking/matches
   */
  listMatches = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      const matches = await this.matchmakingService.listUserMatches(userId);
      res.status(200).json({ data: matches });
    } catch (error) {
      next(error);
    }
  };

  /**
   * DELETE /api/v1/matchmaking/matches/:match_id
   */
  unmatch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      const idCheck = matchIdParamSchema.safeParse(req.params.match_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const result = await this.matchmakingService.closeMatch(idCheck.data, userId, 'unmatched');
      res.status(200).json({
        success: true,
        message: 'Match retirado correctamente. Se revocó el acceso de Matchmaking.',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/matchmaking/matches/:match_id/block
   */
  blockMatch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      const idCheck = matchIdParamSchema.safeParse(req.params.match_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const result = await this.matchmakingService.closeMatch(idCheck.data, userId, 'blocked');
      res.status(200).json({
        success: true,
        message: 'Usuario bloqueado en Matchmaking. No podrán volver a emparejarse ni usar este canal.',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };
}

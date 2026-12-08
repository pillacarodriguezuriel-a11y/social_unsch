import { Request, Response, NextFunction } from 'express';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { parseOrThrow } from '../../shared/errors/AppError';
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
  return /^[1-9]\d*$/.test(trimmed) ? Number(trimmed) : undefined;
};

export class MatchmakingController {
  private matchmakingService = new MatchmakingService();

  calculateScore = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseOrThrow(matchmakingScoreRequestSchema, req.body);
      const result = await this.matchmakingService.calculateScore(parsed.project_id, parsed.user_skills);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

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

  addSkill = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(createSkillRequestSchema, req.body);
      const result = await this.matchmakingService.addSkill(parsed.name, parsed.category, userId);
      res.status(result.created ? 201 : 200).json({
        success: true,
        created: result.created,
        data: result.skill,
      });
    } catch (error) {
      next(error);
    }
  };

  getOwnProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const profile = await this.matchmakingService.getOwnProfile(getAuthenticatedUserId(req));
      res.status(200).json({ data: profile });
    } catch (error) {
      next(error);
    }
  };

  upsertOwnProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(upsertMatchmakingProfileSchema, req.body);
      const profile = await this.matchmakingService.upsertOwnProfile(
        userId,
        parsed,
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

  updateOwnProfileStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(updateProfileStatusSchema, req.body);
      const profile = await this.matchmakingService.updateOwnProfileStatus(userId, parsed.status);
      res.status(200).json({
        success: true,
        message:
          parsed.status === 'closed'
            ? 'Tu perfil de colaboración fue cerrado y ya no aparece en descubrimiento.'
            : 'Tu perfil de colaboración fue reabierto.',
        data: profile,
      });
    } catch (error) {
      next(error);
    }
  };

  getDiscoverableProfiles = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const facultyId = parsePositiveIntQuery(req.query.faculty_id);
      const schoolId = parsePositiveIntQuery(req.query.school_id);
      const projectType =
        typeof req.query.project_type === 'string' && req.query.project_type.trim()
          ? req.query.project_type.trim()
          : undefined;
      const rawSkills = req.query.skills ?? req.query.skill;
      let skills: string[] | undefined;
      if (typeof rawSkills === 'string' && rawSkills.trim()) {
        skills = rawSkills.split(',').map((s) => s.trim()).filter(Boolean);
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

  submitInteraction = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(matchmakingInteractRequestSchema, req.body);
      const result = await this.matchmakingService.submitInteraction(
        userId,
        parsed.receiver_profile_id,
        parsed.action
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
            parsed.action === 'like'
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

  listMatches = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const matches = await this.matchmakingService.listUserMatches(getAuthenticatedUserId(req));
      res.status(200).json({ data: matches });
    } catch (error) {
      next(error);
    }
  };

  unmatch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const matchId = parseOrThrow(matchIdParamSchema, req.params.match_id);
      const result = await this.matchmakingService.closeMatch(matchId, userId, 'unmatched');
      res.status(200).json({
        success: true,
        message: 'Match retirado correctamente. Se revocó el acceso de Matchmaking.',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  blockMatch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const matchId = parseOrThrow(matchIdParamSchema, req.params.match_id);
      const result = await this.matchmakingService.closeMatch(matchId, userId, 'blocked');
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

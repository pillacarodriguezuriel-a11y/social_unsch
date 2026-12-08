import { Request, Response, NextFunction } from 'express';
import { WikiService } from './wiki.service';
import {
  createWikiFileSchema,
  downloadWikiFileSchema,
  updateWikiFileSchema,
  wikiFileIdSchema,
} from './wiki.validators';

const parseOptPositiveInt = (raw: unknown): number | undefined => {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

export class WikiController {
  constructor(private readonly service: WikiService = new WikiService()) {}

  getCredits = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const data = await this.service.getCreditsSummary(userId);
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  listFiles = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const result = await this.service.listFiles(userId, {
        facultyId: parseOptPositiveInt(req.query.faculty_id),
        schoolId: parseOptPositiveInt(req.query.school_id),
        academicCycle: parseOptPositiveInt(req.query.academic_cycle),
        materialType: typeof req.query.material_type === 'string' && req.query.material_type ? req.query.material_type : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        mine: req.query.mine === 'true',
        page: parseOptPositiveInt(req.query.page) ?? 1,
        limit: parseOptPositiveInt(req.query.limit) ?? 20,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  createFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const parsed = createWikiFileSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const data = await this.service.createFile({
        ownerId: userId,
        ...parsed.data,
      });
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  downloadFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = wikiFileIdSchema.safeParse(req.params.file_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const bodyCheck = downloadWikiFileSchema.safeParse(req.body ?? {});
      if (!bodyCheck.success) {
        res.status(400).json({
          error: true,
          message: bodyCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const data = await this.service.downloadFile(idCheck.data, userId, bodyCheck.data.idempotency_key);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  updateFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = wikiFileIdSchema.safeParse(req.params.file_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const parsed = updateWikiFileSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const data = await this.service.updateFileMetadata(idCheck.data, userId, parsed.data);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  deleteFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = wikiFileIdSchema.safeParse(req.params.file_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const data = await this.service.deleteFile(idCheck.data, userId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  toggleVote = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = wikiFileIdSchema.safeParse(req.params.file_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const data = await this.service.toggleVote(idCheck.data, userId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };
}

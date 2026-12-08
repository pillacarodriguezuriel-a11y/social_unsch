import { Request, Response, NextFunction } from 'express';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { parseOrThrow } from '../../shared/errors/AppError';
import { parseOptionalPositiveInt, parseOptionalString } from '../../shared/utils/query';
import { WikiService } from './wiki.service';
import {
  createWikiFileSchema,
  downloadWikiFileSchema,
  updateWikiFileSchema,
  wikiFileIdSchema,
} from './wiki.validators';

export class WikiController {
  constructor(private readonly service: WikiService = new WikiService()) {}

  getCredits = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.service.getCreditsSummary(getAuthenticatedUserId(req));
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  listFiles = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.listFiles(getAuthenticatedUserId(req), {
        facultyId: parseOptionalPositiveInt(req.query.faculty_id),
        schoolId: parseOptionalPositiveInt(req.query.school_id),
        academicCycle: parseOptionalPositiveInt(req.query.academic_cycle),
        materialType: parseOptionalString(req.query.material_type),
        q: parseOptionalString(req.query.q),
        mine: req.query.mine === 'true',
        page: parseOptionalPositiveInt(req.query.page, 1),
        limit: parseOptionalPositiveInt(req.query.limit, 20),
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  createFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ownerId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(createWikiFileSchema, req.body);
      const data = await this.service.createFile({ ownerId, ...parsed });
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  downloadFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const fileId = parseOrThrow(wikiFileIdSchema, req.params.file_id);
      const body = parseOrThrow(downloadWikiFileSchema, req.body ?? {});
      const data = await this.service.downloadFile(fileId, userId, body.idempotency_key);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  updateFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const fileId = parseOrThrow(wikiFileIdSchema, req.params.file_id);
      const parsed = parseOrThrow(updateWikiFileSchema, req.body);
      const data = await this.service.updateFileMetadata(fileId, userId, parsed);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  deleteFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const fileId = parseOrThrow(wikiFileIdSchema, req.params.file_id);
      const data = await this.service.deleteFile(fileId, userId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  toggleVote = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const fileId = parseOrThrow(wikiFileIdSchema, req.params.file_id);
      const data = await this.service.toggleVote(fileId, userId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };
}

import { Request, Response, NextFunction } from 'express';
import type { FeedHttpHandlers } from '@social-unsch/feed-domain';
import {
  createCommentSchema,
  createRichPostSchema,
  feedCommentIdParamSchema,
  FeedExtrasService,
  feedPostIdParamSchema,
  updatePostSchema,
} from './feed.extras';

/**
 * Adaptador Express del dominio Feed en modo local.
 * Conserva la delegación a `@social-unsch/feed-domain` y añade adjuntos,
 * idempotencia, edición/eliminación por propietario, reacciones y comentarios persistentes.
 */
export class FeedController {
  constructor(
    private readonly handlers: FeedHttpHandlers,
    private readonly extras?: FeedExtrasService
  ) {}

  getFeed = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.handlers.getFeed(req.query as Record<string, unknown>);
      if (result.status === 200 && this.extras && Array.isArray((result.body as any)?.data)) {
        const enriched = await this.extras.enrichPosts((result.body as any).data, req.user?.user_id);
        res.status(200).json({ data: enriched });
        return;
      }
      res.status(result.status).json(result.body);
    } catch (error) {
      next(error);
    }
  };

  createPost = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body ?? {};
      const hasMediaOrIdem =
        (Array.isArray(body.media_ids) && body.media_ids.length > 0) ||
        typeof body.client_request_id === 'string';

      if (hasMediaOrIdem && this.extras) {
        const userId = req.user?.user_id;
        if (!userId) {
          res.status(401).json({
            error: true,
            message: 'Usuario no autenticado en el contexto.',
            code: 'ERR_AUTH_UNAUTHORIZED',
          });
          return;
        }
        const parsed = createRichPostSchema.safeParse(body);
        if (!parsed.success) {
          res.status(400).json({
            error: true,
            message: parsed.error.issues[0].message,
            code: 'ERR_VALIDATION_INVALID_FIELDS',
          });
          return;
        }
        const created = await this.extras.createRichPost({
          userId,
          content: parsed.data.content,
          facultyId: parsed.data.faculty_id ?? null,
          schoolId: parsed.data.school_id ?? null,
          mediaIds: parsed.data.media_ids,
          clientRequestId: parsed.data.client_request_id,
        });
        res.status(created.deduplicated ? 200 : 201).json({
          success: true,
          deduplicated: created.deduplicated,
          message: created.deduplicated
            ? 'Publicación ya registrada anteriormente (idempotente).'
            : 'Publicación creada exitosamente.',
          post_id: created.postId,
        });
        return;
      }

      const result = await this.handlers.createPost({
        body: req.body,
        userId: req.user?.user_id,
      });
      res.status(result.status).json(result.body);
    } catch (error) {
      next(error);
    }
  };

  updatePost = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = feedPostIdParamSchema.safeParse(req.params.post_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const bodyCheck = updatePostSchema.safeParse(req.body);
      if (!bodyCheck.success) {
        res.status(400).json({
          error: true,
          message: bodyCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const updated = await this.extras!.updatePost(idCheck.data, userId, bodyCheck.data.content);
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  };

  deletePost = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = feedPostIdParamSchema.safeParse(req.params.post_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const result = await this.extras!.deletePost(idCheck.data, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };

  toggleReaction = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = feedPostIdParamSchema.safeParse(req.params.post_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const result = await this.extras!.toggleReaction(idCheck.data, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };

  listComments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const idCheck = feedPostIdParamSchema.safeParse(req.params.post_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const page = req.query.page ? Number(req.query.page) : 1;
      const limit = req.query.limit ? Number(req.query.limit) : 20;
      const comments = await this.extras!.listComments(
        idCheck.data,
        Number.isFinite(page) ? page : 1,
        Number.isFinite(limit) ? limit : 20
      );
      res.status(200).json({ data: comments });
    } catch (error) {
      next(error);
    }
  };

  addComment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = feedPostIdParamSchema.safeParse(req.params.post_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const bodyCheck = createCommentSchema.safeParse(req.body);
      if (!bodyCheck.success) {
        res.status(400).json({
          error: true,
          message: bodyCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const comment = await this.extras!.addComment(idCheck.data, userId, bodyCheck.data.content);
      res.status(201).json({ success: true, data: comment });
    } catch (error) {
      next(error);
    }
  };

  deleteComment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const postCheck = feedPostIdParamSchema.safeParse(req.params.post_id);
      const commentCheck = feedCommentIdParamSchema.safeParse(req.params.comment_id);
      if (!postCheck.success || !commentCheck.success) {
        res.status(400).json({
          error: true,
          message: 'Los identificadores de publicación y comentario deben ser UUID válidos.',
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const result = await this.extras!.deleteComment(postCheck.data, commentCheck.data, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };
}

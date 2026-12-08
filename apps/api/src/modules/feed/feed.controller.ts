import { Request, Response, NextFunction } from 'express';
import type { FeedHttpHandlers } from '@social-unsch/feed-domain';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { parseOrThrow } from '../../shared/errors/AppError';
import {
  createCommentSchema,
  createRichPostSchema,
  feedCommentIdParamSchema,
  FeedExtrasService,
  feedPostIdParamSchema,
  updatePostSchema,
} from './feed.extras';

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
        const userId = getAuthenticatedUserId(req);
        const parsed = parseOrThrow(createRichPostSchema, body);
        const created = await this.extras.createRichPost({
          userId,
          content: parsed.content,
          facultyId: parsed.faculty_id ?? null,
          schoolId: parsed.school_id ?? null,
          mediaIds: parsed.media_ids,
          clientRequestId: parsed.client_request_id,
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
      const userId = getAuthenticatedUserId(req);
      const postId = parseOrThrow(feedPostIdParamSchema, req.params.post_id);
      const body = parseOrThrow(updatePostSchema, req.body);
      const updated = await this.extras!.updatePost(postId, userId, body.content);
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  };

  deletePost = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const postId = parseOrThrow(feedPostIdParamSchema, req.params.post_id);
      const result = await this.extras!.deletePost(postId, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };

  toggleReaction = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const postId = parseOrThrow(feedPostIdParamSchema, req.params.post_id);
      const result = await this.extras!.toggleReaction(postId, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };

  listComments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const postId = parseOrThrow(feedPostIdParamSchema, req.params.post_id);
      const page = req.query.page ? Number(req.query.page) : 1;
      const limit = req.query.limit ? Number(req.query.limit) : 20;
      const comments = await this.extras!.listComments(
        postId,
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
      const userId = getAuthenticatedUserId(req);
      const postId = parseOrThrow(feedPostIdParamSchema, req.params.post_id);
      const body = parseOrThrow(createCommentSchema, req.body);
      const comment = await this.extras!.addComment(postId, userId, body.content);
      res.status(201).json({ success: true, data: comment });
    } catch (error) {
      next(error);
    }
  };

  deleteComment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const postId = parseOrThrow(feedPostIdParamSchema, req.params.post_id);
      const commentId = parseOrThrow(feedCommentIdParamSchema, req.params.comment_id);
      const result = await this.extras!.deleteComment(postId, commentId, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };
}

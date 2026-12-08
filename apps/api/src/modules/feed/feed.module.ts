import { Router } from 'express';
import { Pool } from 'pg';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';
import { FeedHttpHandlers, FeedService } from '@social-unsch/feed-domain';
import { FeedRepository } from './feed.repository';
import { FeedController } from './feed.controller';
import { FeedExtrasService } from './feed.extras';

export interface FeedModuleDeps {
  pool: Pool;
}

/**
 * Punto de composición del dominio Feed en modo local.
 */
export function createFeedRouter(deps: FeedModuleDeps): Router {
  const feedRepository = new FeedRepository(deps.pool);
  const handlers = new FeedHttpHandlers(new FeedService(feedRepository));
  const extras = new FeedExtrasService(deps.pool);
  const feedController = new FeedController(handlers, extras);

  const router = Router();
  router.get('/', requireAuth, requireTermsAccepted, feedController.getFeed);
  router.post('/', requireAuth, requireTermsAccepted, feedController.createPost);
  router.patch('/:post_id', requireAuth, requireTermsAccepted, feedController.updatePost);
  router.delete('/:post_id', requireAuth, requireTermsAccepted, feedController.deletePost);
  router.post('/:post_id/reactions', requireAuth, requireTermsAccepted, feedController.toggleReaction);
  router.get('/:post_id/comments', requireAuth, requireTermsAccepted, feedController.listComments);
  router.post('/:post_id/comments', requireAuth, requireTermsAccepted, feedController.addComment);
  router.delete('/:post_id/comments/:comment_id', requireAuth, requireTermsAccepted, feedController.deleteComment);
  return router;
}

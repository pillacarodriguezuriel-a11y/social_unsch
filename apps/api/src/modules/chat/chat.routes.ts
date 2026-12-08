import { Router } from 'express';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';
import { createRateLimitMiddleware } from '../../middlewares/rate-limit.middleware';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

export interface ChatRouterOptions {
  rateLimitEnabled?: boolean;
  chatService?: ChatService;
}

export function createChatRouter(options: ChatRouterOptions = {}): Router {
  const router = Router();
  const controller = new ChatController(options.chatService);
  const rateLimitEnabled = options.rateLimitEnabled ?? true;

  const messageRateLimit = createRateLimitMiddleware({
    enabled: rateLimitEnabled,
    windowMs: 60_000,
    maxRequests: 40,
    keyGenerator: (req) => `chat-msg:${req.user?.user_id ?? req.ip}`,
    message: 'Demasiados mensajes enviados en poco tiempo. Espera unos segundos.',
  });

  const requestRateLimit = createRateLimitMiddleware({
    enabled: rateLimitEnabled,
    windowMs: 10 * 60_000,
    maxRequests: 20,
    keyGenerator: (req) => `chat-req:${req.user?.user_id ?? req.ip}`,
    message: 'Demasiadas solicitudes de conversación en poco tiempo.',
  });

  const reportRateLimit = createRateLimitMiddleware({
    enabled: rateLimitEnabled,
    windowMs: 15 * 60_000,
    maxRequests: 10,
    keyGenerator: (req) => `chat-rep:${req.user?.user_id ?? req.ip}`,
    message: 'Has alcanzado el límite temporal de reportes.',
  });

  router.get('/users', requireAuth, requireTermsAccepted, controller.searchUsers);
  router.get('/conversations', requireAuth, requireTermsAccepted, controller.listConversations);
  router.post('/conversations', requireAuth, requireTermsAccepted, requestRateLimit, controller.startConversation);
  router.patch('/contexts/:context_id', requireAuth, requireTermsAccepted, controller.respondContext);
  router.get('/conversations/:conversation_id/messages', requireAuth, requireTermsAccepted, controller.listMessages);
  router.post(
    '/conversations/:conversation_id/messages',
    requireAuth,
    requireTermsAccepted,
    messageRateLimit,
    controller.sendMessage
  );
  router.post('/conversations/:conversation_id/read', requireAuth, requireTermsAccepted, controller.markRead);
  router.get('/blocks', requireAuth, requireTermsAccepted, controller.listBlocks);
  router.post('/blocks', requireAuth, requireTermsAccepted, controller.blockUser);
  router.delete('/blocks/:user_id', requireAuth, requireTermsAccepted, controller.unblockUser);
  router.post('/reports', requireAuth, requireTermsAccepted, reportRateLimit, controller.createReport);

  return router;
}

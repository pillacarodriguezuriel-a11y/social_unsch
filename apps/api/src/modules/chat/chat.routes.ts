import { Router } from 'express';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';
import { createRateLimitMiddleware } from '../../middlewares/rate-limit.middleware';
import { rateLimitKeyByUser } from '../../shared/utils/query';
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
    name: 'chat_messages',
    enabled: rateLimitEnabled,
    windowMs: 60_000,
    max: 40,
    keyGenerator: rateLimitKeyByUser('chat-msg'),
    message: 'Demasiados mensajes enviados en poco tiempo. Espera unos segundos.',
  });

  const requestRateLimit = createRateLimitMiddleware({
    name: 'chat_requests',
    enabled: rateLimitEnabled,
    windowMs: 10 * 60_000,
    max: 20,
    keyGenerator: rateLimitKeyByUser('chat-req'),
    message: 'Demasiadas solicitudes de conversación en poco tiempo.',
  });

  const reportRateLimit = createRateLimitMiddleware({
    name: 'chat_reports',
    enabled: rateLimitEnabled,
    windowMs: 15 * 60_000,
    max: 10,
    keyGenerator: rateLimitKeyByUser('chat-rep'),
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

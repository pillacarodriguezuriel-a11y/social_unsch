import { Request, Response, NextFunction } from 'express';
import { ChatService } from './chat.service';
import {
  blockUserSchema,
  reportChatSchema,
  respondContextSchema,
  sendMessageSchema,
  startConversationSchema,
  uuidParamSchema,
} from './chat.validators';

export class ChatController {
  constructor(private readonly chatService: ChatService = new ChatService()) {}

  listConversations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const limit = req.query.limit ? Number(req.query.limit) : undefined;
      const data = await this.chatService.listConversations(userId, Number.isFinite(limit) ? limit : undefined);
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  startConversation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const parsed = startConversationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const result = await this.chatService.startConversation({
        requesterId: userId,
        peerUserId: parsed.data.peer_user_id,
        origin: parsed.data.origin,
        referenceId: parsed.data.reference_id,
        introMessage: parsed.data.intro_message,
        clientMessageId: parsed.data.client_message_id,
      });
      res.status(201).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };

  respondContext = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = uuidParamSchema.safeParse(req.params.context_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const bodyCheck = respondContextSchema.safeParse(req.body);
      if (!bodyCheck.success) {
        res.status(400).json({
          error: true,
          message: bodyCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const updated = await this.chatService.respondToContext(idCheck.data, userId, bodyCheck.data.action);
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  };

  listMessages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const convCheck = uuidParamSchema.safeParse(req.params.conversation_id);
      if (!convCheck.success) {
        res.status(400).json({
          error: true,
          message: convCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const limit = req.query.limit ? Number(req.query.limit) : 30;
      const beforeCreatedAt =
        typeof req.query.before_created_at === 'string' ? req.query.before_created_at : undefined;
      const beforeId = typeof req.query.before_id === 'string' ? req.query.before_id : undefined;
      const afterCreatedAt =
        typeof req.query.after_created_at === 'string' ? req.query.after_created_at : undefined;
      const afterId = typeof req.query.after_id === 'string' ? req.query.after_id : undefined;

      if ((beforeId && !uuidParamSchema.safeParse(beforeId).success) || (afterId && !uuidParamSchema.safeParse(afterId).success)) {
        res.status(400).json({
          error: true,
          message: 'El cursor de identificador debe ser un UUID válido.',
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const result = await this.chatService.listMessages({
        conversationId: convCheck.data,
        userId,
        limit: Number.isFinite(limit) ? limit : 30,
        beforeCreatedAt,
        beforeId,
        afterCreatedAt,
        afterId,
      });

      res.status(200).json({
        data: result.messages,
        has_more: result.has_more,
        next_cursor: result.next_cursor,
      });
    } catch (error) {
      next(error);
    }
  };

  sendMessage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const convCheck = uuidParamSchema.safeParse(req.params.conversation_id);
      if (!convCheck.success) {
        res.status(400).json({
          error: true,
          message: convCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const parsed = sendMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const result = await this.chatService.sendMessage({
        conversationId: convCheck.data,
        senderId: userId,
        body: parsed.data.body,
        origin: parsed.data.origin,
        referenceId: parsed.data.reference_id,
        clientMessageId: parsed.data.client_message_id,
      });

      res.status(result.deduplicated ? 200 : 201).json({
        success: true,
        deduplicated: result.deduplicated,
        data: result.message,
      });
    } catch (error) {
      next(error);
    }
  };

  markRead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const convCheck = uuidParamSchema.safeParse(req.params.conversation_id);
      if (!convCheck.success) {
        res.status(400).json({
          error: true,
          message: convCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const result = await this.chatService.markRead(convCheck.data, userId);
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  };

  listBlocks = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const blocks = await this.chatService.listBlockedUsers(userId);
      res.status(200).json({ data: blocks });
    } catch (error) {
      next(error);
    }
  };

  blockUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const parsed = blockUserSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      await this.chatService.blockUser(userId, parsed.data.blocked_user_id, parsed.data.reason);
      res.status(201).json({
        success: true,
        message: 'Usuario bloqueado correctamente. Se impidieron nuevos envíos en ambas direcciones.',
      });
    } catch (error) {
      next(error);
    }
  };

  unblockUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = uuidParamSchema.safeParse(req.params.user_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      await this.chatService.unblockUser(userId, idCheck.data);
      res.status(200).json({ success: true, message: 'Usuario desbloqueado.' });
    } catch (error) {
      next(error);
    }
  };

  createReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const parsed = reportChatSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const report = await this.chatService.report({
        reporterId: userId,
        targetType: parsed.data.target_type,
        targetId: parsed.data.target_id,
        reason: parsed.data.reason,
        details: parsed.data.details,
      });
      res.status(201).json({
        success: true,
        message: 'Reporte registrado para revisión.',
        data: report,
      });
    } catch (error) {
      next(error);
    }
  };

  searchUsers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const users = await this.chatService.searchUsers(userId, q);
      res.status(200).json({ data: users });
    } catch (error) {
      next(error);
    }
  };
}

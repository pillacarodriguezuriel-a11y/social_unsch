import { Request, Response, NextFunction } from 'express';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { parseOrThrow } from '../../shared/errors/AppError';
import { parseOptionalPositiveInt, parseOptionalString } from '../../shared/utils/query';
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
      const userId = getAuthenticatedUserId(req);
      const data = await this.chatService.listConversations(userId, parseOptionalPositiveInt(req.query.limit));
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  startConversation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(startConversationSchema, req.body);
      const result = await this.chatService.startConversation({
        requesterId: userId,
        peerUserId: parsed.peer_user_id,
        origin: parsed.origin,
        referenceId: parsed.reference_id,
        introMessage: parsed.intro_message,
        clientMessageId: parsed.client_message_id,
      });
      res.status(201).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };

  respondContext = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const contextId = parseOrThrow(uuidParamSchema, req.params.context_id);
      const body = parseOrThrow(respondContextSchema, req.body);
      const updated = await this.chatService.respondToContext(contextId, userId, body.action);
      res.status(200).json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  };

  listMessages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const conversationId = parseOrThrow(uuidParamSchema, req.params.conversation_id);
      const beforeCreatedAt = parseOptionalString(req.query.before_created_at);
      const beforeIdRaw = parseOptionalString(req.query.before_id);
      const beforeId = beforeIdRaw ? parseOrThrow(uuidParamSchema, beforeIdRaw) : undefined;
      const afterCreatedAt = parseOptionalString(req.query.after_created_at);
      const afterIdRaw = parseOptionalString(req.query.after_id);
      const afterId = afterIdRaw ? parseOrThrow(uuidParamSchema, afterIdRaw) : undefined;

      const result = await this.chatService.listMessages({
        conversationId,
        userId,
        limit: parseOptionalPositiveInt(req.query.limit, 30),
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
      const userId = getAuthenticatedUserId(req);
      const conversationId = parseOrThrow(uuidParamSchema, req.params.conversation_id);
      const parsed = parseOrThrow(sendMessageSchema, req.body);
      const result = await this.chatService.sendMessage({
        conversationId,
        senderId: userId,
        body: parsed.body,
        origin: parsed.origin,
        referenceId: parsed.reference_id,
        clientMessageId: parsed.client_message_id,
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
      const userId = getAuthenticatedUserId(req);
      const conversationId = parseOrThrow(uuidParamSchema, req.params.conversation_id);
      const result = await this.chatService.markRead(conversationId, userId);
      res.status(200).json({ success: true, ...result });
    } catch (error) {
      next(error);
    }
  };

  listBlocks = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const blocks = await this.chatService.listBlockedUsers(userId);
      res.status(200).json({ data: blocks });
    } catch (error) {
      next(error);
    }
  };

  blockUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(blockUserSchema, req.body);
      await this.chatService.blockUser(userId, parsed.blocked_user_id, parsed.reason);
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
      const userId = getAuthenticatedUserId(req);
      const targetId = parseOrThrow(uuidParamSchema, req.params.user_id);
      await this.chatService.unblockUser(userId, targetId);
      res.status(200).json({ success: true, message: 'Usuario desbloqueado.' });
    } catch (error) {
      next(error);
    }
  };

  createReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(reportChatSchema, req.body);
      const report = await this.chatService.report({
        reporterId: userId,
        targetType: parsed.target_type,
        targetId: parsed.target_id,
        reason: parsed.reason,
        details: parsed.details,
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
      const userId = getAuthenticatedUserId(req);
      const users = await this.chatService.searchUsers(userId, parseOptionalString(req.query.q) ?? '');
      res.status(200).json({ data: users });
    } catch (error) {
      next(error);
    }
  };
}

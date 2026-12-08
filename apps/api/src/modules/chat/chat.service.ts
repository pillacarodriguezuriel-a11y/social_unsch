import { AppError } from '../../shared/errors/AppError';
import { ChatRealtimeHub, defaultChatRealtimeHub } from '../../shared/realtime/chat-hub';
import {
  BlockedUserItem,
  ChatMessageRow,
  ChatRepository,
  ChatUserSearchItem,
  ConversationContextRow,
  ConversationListItem,
} from './chat.repository';
import {
  CHAT_INTRO_MAX_LENGTH,
  CHAT_MAX_PENDING_REQUESTS,
  ChatOrigin,
} from './chat.validators';

export class ChatService {
  constructor(
    private readonly repo: ChatRepository = new ChatRepository(),
    private readonly realtimeHub: ChatRealtimeHub = defaultChatRealtimeHub
  ) {}

  /**
   * Verifica que el usuario sea participante de la conversación y devuelve el peer_user_id.
   */
  async assertParticipant(conversationId: string, userId: string): Promise<{ peerUserId: string }> {
    const participants = await this.repo.getConversationParticipants(conversationId);
    if (!participants) {
      throw new AppError('La conversación especificada no existe.', 404, 'ERR_CHAT_CONVERSATION_NOT_FOUND');
    }
    if (participants.user_low_id !== userId && participants.user_high_id !== userId) {
      throw new AppError(
        'No tienes autorización para acceder a esta conversación.',
        403,
        'ERR_CHAT_FORBIDDEN'
      );
    }
    const peerUserId =
      participants.user_low_id === userId ? participants.user_high_id : participants.user_low_id;
    return { peerUserId };
  }

  /**
   * Inicia o recupera una conversación 1 a 1 validando las reglas específicas de cada origen.
   */
  async startConversation(params: {
    requesterId: string;
    peerUserId: string;
    origin: ChatOrigin;
    referenceId?: string;
    introMessage?: string;
    clientMessageId?: string;
  }): Promise<{
    conversation_id: string;
    context: ConversationContextRow;
    initial_message?: ChatMessageRow;
  }> {
    if (params.requesterId === params.peerUserId) {
      throw new AppError(
        'No puedes iniciar una conversación contigo mismo.',
        400,
        'ERR_CHAT_SELF_CONVERSATION'
      );
    }

    const peerExists = await this.repo.userExists(params.peerUserId);
    if (!peerExists) {
      throw new AppError('El usuario destinatario no existe.', 404, 'ERR_USER_NOT_FOUND');
    }

    const blockState = await this.repo.isBlockedBetween(params.requesterId, params.peerUserId);
    if (blockState.blocked) {
      throw new AppError(
        'No es posible iniciar o continuar esta conversación debido a un bloqueo activo.',
        403,
        'ERR_CHAT_BLOCKED'
      );
    }

    const refId = (params.referenceId ?? '').trim();
    let initialStatus: 'pending' | 'active' = 'pending';

    if (params.origin === 'profile') {
      const pendingCount = await this.repo.countPendingOutgoingRequests(params.requesterId);
      if (pendingCount >= CHAT_MAX_PENDING_REQUESTS) {
        throw new AppError(
          `Alcanzaste el límite de ${CHAT_MAX_PENDING_REQUESTS} solicitudes de chat pendientes. Espera respuesta antes de enviar más.`,
          429,
          'ERR_CHAT_PENDING_LIMIT'
        );
      }
      initialStatus = 'pending';
    } else if (params.origin === 'matchmaking') {
      const matched = await this.repo.hasActiveMatchmakingMatch(params.requesterId, params.peerUserId);
      if (!matched) {
        throw new AppError(
          'El chat de Matchmaking solo se habilita cuando existe un match mutuo vigente.',
          403,
          'ERR_CHAT_MATCH_REQUIRED'
        );
      }
      initialStatus = 'active';
    } else if (params.origin === 'carpooling') {
      if (!refId) {
        throw new AppError(
          'Debes indicar el identificador del viaje (reference_id) para chatear desde Ruta Sancristobalina.',
          400,
          'ERR_VALIDATION_INVALID_FIELDS'
        );
      }
      const authorized = await this.repo.isAuthorizedForCarpoolingRoute(
        refId,
        params.requesterId,
        params.peerUserId
      );
      if (!authorized) {
        throw new AppError(
          'Solo el conductor y pasajeros con solicitud activa o confirmada en este viaje pueden abrir el chat.',
          403,
          'ERR_CHAT_FORBIDDEN'
        );
      }
      initialStatus = 'active';
    } else if (params.origin === 'marketplace') {
      if (!refId) {
        throw new AppError(
          'Debes indicar el identificador del artículo (reference_id) para contactar por Marketplace.',
          400,
          'ERR_VALIDATION_INVALID_FIELDS'
        );
      }
      const authorized = await this.repo.isAuthorizedForMarketplaceItem(
        refId,
        params.requesterId,
        params.peerUserId
      );
      if (!authorized) {
        throw new AppError(
          'El artículo referenciado no existe o no pertenece al vendedor indicado.',
          403,
          'ERR_CHAT_FORBIDDEN'
        );
      }
      initialStatus = 'active';
    }

    const { conversationId, context } = await this.repo.ensureConversationWithContext({
      requesterId: params.requesterId,
      peerId: params.peerUserId,
      origin: params.origin,
      referenceId: refId,
      initialStatus,
    });

    let initialMessage: ChatMessageRow | undefined;
    if (params.introMessage && params.introMessage.trim().length > 0) {
      const sent = await this.sendMessage({
        conversationId,
        senderId: params.requesterId,
        body: params.introMessage.trim(),
        origin: params.origin,
        referenceId: refId || undefined,
        clientMessageId: params.clientMessageId,
      });
      initialMessage = sent.message;
    }

    return {
      conversation_id: conversationId,
      context,
      ...(initialMessage ? { initial_message: initialMessage } : {}),
    };
  }

  /**
   * Acepta o rechaza una solicitud pendiente de conversación (perfil).
   */
  async respondToContext(
    contextId: string,
    actorId: string,
    action: 'accept' | 'reject'
  ): Promise<ConversationContextRow> {
    const existing = await this.repo.findContextById(contextId);
    if (!existing) {
      throw new AppError('La solicitud de conversación no existe.', 404, 'ERR_CHAT_CONTEXT_NOT_FOUND');
    }
    if (existing.recipient_id !== actorId) {
      throw new AppError(
        'Solo el destinatario de la solicitud puede aceptarla o rechazarla.',
        403,
        'ERR_CHAT_FORBIDDEN'
      );
    }
    if (existing.status !== 'pending') {
      throw new AppError(
        'Esta solicitud de conversación ya fue procesada.',
        409,
        'ERR_CHAT_CONTEXT_ALREADY_PROCESSED'
      );
    }

    const updated = await this.repo.respondToContext(contextId, actorId, action);
    if (!updated) {
      throw new AppError(
        'No se pudo actualizar la solicitud de conversación.',
        409,
        'ERR_CHAT_CONTEXT_ALREADY_PROCESSED'
      );
    }
    return updated;
  }

  /**
   * Lista las conversaciones del usuario autenticado.
   */
  async listConversations(userId: string, limit?: number): Promise<ConversationListItem[]> {
    return this.repo.listUserConversations(userId, limit);
  }

  /**
   * Obtiene historial paginado por cursor verificando pertenencia.
   */
  async listMessages(params: {
    conversationId: string;
    userId: string;
    limit?: number;
    beforeCreatedAt?: string;
    beforeId?: string;
    afterCreatedAt?: string;
    afterId?: string;
  }): Promise<{
    messages: ChatMessageRow[];
    has_more: boolean;
    next_cursor: { created_at: string; id: string } | null;
  }> {
    await this.assertParticipant(params.conversationId, params.userId);

    const { messages, hasMore } = await this.repo.listMessages({
      conversationId: params.conversationId,
      limit: params.limit ?? 30,
      beforeCreatedAt: params.beforeCreatedAt,
      beforeId: params.beforeId,
      afterCreatedAt: params.afterCreatedAt,
      afterId: params.afterId,
    });

    const first = messages[0];
    return {
      messages,
      has_more: hasMore,
      next_cursor:
        hasMore && first
          ? {
              created_at: new Date(first.created_at).toISOString(),
              id: first.id,
            }
          : null,
    };
  }

  /**
   * Envía un mensaje de texto persistente validando pertenencia, bloqueos y permisos por origen.
   * Guarda en PostgreSQL antes de emitir eventos en tiempo real.
   */
  async sendMessage(params: {
    conversationId: string;
    senderId: string;
    body: string;
    origin?: ChatOrigin;
    referenceId?: string;
    clientMessageId?: string;
  }): Promise<{ message: ChatMessageRow; deduplicated: boolean; peerUserId: string }> {
    const { peerUserId } = await this.assertParticipant(params.conversationId, params.senderId);

    const blockState = await this.repo.isBlockedBetween(params.senderId, peerUserId);
    if (blockState.blocked) {
      throw new AppError(
        'No puedes enviar mensajes porque existe un bloqueo activo en esta conversación.',
        403,
        'ERR_CHAT_BLOCKED'
      );
    }

    const contexts = await this.repo.getConversationContexts(params.conversationId);
    if (contexts.length === 0) {
      throw new AppError(
        'No existe un permiso de conversación vigente.',
        403,
        'ERR_CHAT_FORBIDDEN'
      );
    }

    // Evaluar contextos activos verificando vigencia real en Matchmaking
    let activeContext: ConversationContextRow | null = null;
    for (const ctx of contexts) {
      if (ctx.status !== 'active') continue;
      if (ctx.origin === 'matchmaking') {
        const stillMatched = await this.repo.hasActiveMatchmakingMatch(params.senderId, peerUserId);
        if (!stillMatched) continue;
      }
      if (!params.origin || ctx.origin === params.origin) {
        activeContext = ctx;
        break;
      }
      if (!activeContext) {
        activeContext = ctx;
      }
    }

    let chosenOrigin: ChatOrigin;
    let chosenRef: string | null = params.referenceId ?? null;
    let incrementIntroContextId: string | undefined;

    if (activeContext) {
      chosenOrigin = activeContext.origin;
      chosenRef = activeContext.reference_id || chosenRef;
    } else {
      // Buscar solicitud pendiente de perfil enviada por el remitente (máx 1 mensaje de introducción)
      const pendingProfileCtx = contexts.find(
        (c) => c.origin === 'profile' && c.status === 'pending' && c.requester_id === params.senderId
      );

      if (!pendingProfileCtx) {
        throw new AppError(
          'La conversación requiere aceptación previa o un permiso vigente para enviar mensajes.',
          403,
          'ERR_CHAT_REQUEST_PENDING'
        );
      }

      if (pendingProfileCtx.intro_messages_used >= 1) {
        throw new AppError(
          'Ya enviaste tu mensaje de introducción. Espera a que el destinatario acepte tu solicitud para continuar.',
          403,
          'ERR_CHAT_REQUEST_PENDING'
        );
      }

      if (params.body.length > CHAT_INTRO_MAX_LENGTH) {
        throw new AppError(
          `Antes de que acepten tu solicitud, el mensaje introductorio tiene un máximo de ${CHAT_INTRO_MAX_LENGTH} caracteres.`,
          400,
          'ERR_VALIDATION_INVALID_FIELDS'
        );
      }

      chosenOrigin = 'profile';
      chosenRef = null;
      incrementIntroContextId = pendingProfileCtx.id;
    }

    let persisted: { message: ChatMessageRow; deduplicated: boolean };
    try {
      persisted = await this.repo.insertMessageTransaction({
        conversationId: params.conversationId,
        senderId: params.senderId,
        recipientId: peerUserId,
        origin: chosenOrigin,
        referenceId: chosenRef,
        body: params.body,
        clientMessageId: params.clientMessageId ?? null,
        incrementIntroContextId,
      });
    } catch (error: any) {
      if (error?.message === 'CHAT_INTRO_LIMIT_REACHED') {
        throw new AppError(
          'Ya enviaste tu mensaje de introducción. Espera a que el destinatario acepte tu solicitud para continuar.',
          403,
          'ERR_CHAT_REQUEST_PENDING'
        );
      }
      throw error;
    }

    // Emitir solo DESPUÉS de confirmar persistencia en PostgreSQL
    if (!persisted.deduplicated) {
      this.realtimeHub.emitToUsers([params.senderId, peerUserId], {
        type: 'message.new',
        conversation_id: params.conversationId,
        message: persisted.message,
      });
    }

    return {
      ...persisted,
      peerUserId,
    };
  }

  async markRead(conversationId: string, userId: string): Promise<{ read_at: string }> {
    const { peerUserId } = await this.assertParticipant(conversationId, userId);
    const { readAt } = await this.repo.markConversationRead(conversationId, userId);
    this.realtimeHub.emitToUsers([peerUserId], {
      type: 'conversation.read',
      conversation_id: conversationId,
      reader_id: userId,
      read_at: readAt,
    });
    return { read_at: readAt };
  }

  async blockUser(blockerId: string, blockedId: string, reason?: string): Promise<void> {
    if (blockerId === blockedId) {
      throw new AppError('No puedes bloquearte a ti mismo.', 400, 'ERR_CHAT_SELF_BLOCK');
    }
    const exists = await this.repo.userExists(blockedId);
    if (!exists) {
      throw new AppError('El usuario especificado no existe.', 404, 'ERR_USER_NOT_FOUND');
    }
    await this.repo.blockUser(blockerId, blockedId, reason);
  }

  async unblockUser(blockerId: string, blockedId: string): Promise<void> {
    const removed = await this.repo.unblockUser(blockerId, blockedId);
    if (!removed) {
      throw new AppError('No existe un bloqueo activo para este usuario.', 404, 'ERR_CHAT_BLOCK_NOT_FOUND');
    }
  }

  async listBlockedUsers(blockerId: string): Promise<BlockedUserItem[]> {
    return this.repo.listBlockedUsers(blockerId);
  }

  async report(params: {
    reporterId: string;
    targetType: 'conversation' | 'chat_message' | 'user';
    targetId: string;
    reason: string;
    details?: string;
  }) {
    if (params.targetType === 'conversation') {
      await this.assertParticipant(params.targetId, params.reporterId);
    }
    if (params.targetType === 'user' && params.targetId === params.reporterId) {
      throw new AppError('No puedes reportarte a ti mismo.', 400, 'ERR_MOD_SELF_REPORT');
    }
    return this.repo.createReport(params);
  }

  async searchUsers(requesterId: string, query: string): Promise<ChatUserSearchItem[]> {
    if (!query || query.trim().length < 2) return [];
    return this.repo.searchUsers(requesterId, query);
  }
}

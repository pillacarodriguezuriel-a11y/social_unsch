import { pool } from '../../config/database';
import { ChatOrigin } from './chat.validators';

export interface ConversationContextRow {
  id: string;
  conversation_id: string;
  origin: ChatOrigin;
  reference_id: string;
  requester_id: string;
  recipient_id: string;
  status: 'pending' | 'active' | 'rejected' | 'revoked';
  intro_messages_used: number;
  created_at: Date;
  updated_at: Date;
}

export interface ConversationListItem {
  id: string;
  peer_user_id: string;
  peer_full_name: string;
  peer_role: string;
  peer_school_name: string | null;
  last_message_at: Date | null;
  last_message_preview: string | null;
  unread_count: number;
  last_read_at: Date | null;
  is_blocked: boolean;
  blocked_by_me: boolean;
  contexts: ConversationContextRow[];
  updated_at: Date;
}

export interface ChatMessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  origin: ChatOrigin;
  reference_id: string | null;
  body: string;
  client_message_id: string | null;
  created_at: Date;
}

export interface ChatUserSearchItem {
  id: string;
  full_name: string;
  role: string;
  school_name: string | null;
}

export interface BlockedUserItem {
  blocked_id: string;
  full_name: string;
  role: string;
  reason: string | null;
  created_at: Date;
}

export class ChatRepository {
  /**
   * Ordena un par de UUIDs para garantizar unicidad de conversación 1 a 1.
   */
  private orderPair(userA: string, userB: string): [string, string] {
    return userA < userB ? [userA, userB] : [userB, userA];
  }

  async userExists(userId: string): Promise<boolean> {
    const res = await pool.query<{ id: string }>('SELECT id FROM users WHERE id = $1', [userId]);
    return res.rows.length > 0;
  }

  async isBlockedBetween(userA: string, userB: string): Promise<{ blocked: boolean; blockedByA: boolean }> {
    const res = await pool.query<{ blocker_id: string }>(
      `SELECT blocker_id
       FROM user_blocks
       WHERE (blocker_id = $1 AND blocked_id = $2)
          OR (blocker_id = $2 AND blocked_id = $1)`,
      [userA, userB]
    );
    return {
      blocked: res.rows.length > 0,
      blockedByA: res.rows.some((r) => r.blocker_id === userA),
    };
  }

  async hasActiveMatchmakingMatch(userA: string, userB: string): Promise<boolean> {
    const [low, high] = this.orderPair(userA, userB);
    const res = await pool.query<{ id: string }>(
      `SELECT id FROM matchmaking_matches
       WHERE user_low_id = $1 AND user_high_id = $2 AND status = 'active'`,
      [low, high]
    );
    return res.rows.length > 0;
  }

  async isAuthorizedForCarpoolingRoute(routeId: string, userA: string, userB: string): Promise<boolean> {
    const res = await pool.query<{ ok: number }>(
      `SELECT 1 AS ok
       FROM carpooling_routes r
       INNER JOIN carpooling_requests req ON req.route_id = r.id
       WHERE r.id = $1
         AND req.status IN ('SEAT_REQUESTED', 'SEAT_CONFIRMED')
         AND (
           (r.driver_id = $2 AND req.passenger_id = $3)
           OR (r.driver_id = $3 AND req.passenger_id = $2)
         )
       LIMIT 1`,
      [routeId, userA, userB]
    );
    return res.rows.length > 0;
  }

  async isAuthorizedForMarketplaceItem(itemId: string, requesterId: string, peerId: string): Promise<boolean> {
    const res = await pool.query<{ seller_id: string }>(
      `SELECT seller_id FROM marketplace_items WHERE id = $1 AND is_visible = true`,
      [itemId]
    );
    const item = res.rows[0];
    if (!item) return false;
    return item.seller_id === peerId || item.seller_id === requesterId;
  }

  async countPendingOutgoingRequests(userId: string): Promise<number> {
    const res = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM conversation_contexts
       WHERE requester_id = $1 AND origin = 'profile' AND status = 'pending'`,
      [userId]
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  /**
   * Busca o crea la conversación única entre dos usuarios y registra/actualiza el contexto de origen.
   */
  async ensureConversationWithContext(params: {
    requesterId: string;
    peerId: string;
    origin: ChatOrigin;
    referenceId: string;
    initialStatus: 'pending' | 'active';
  }): Promise<{ conversationId: string; context: ConversationContextRow }> {
    const [low, high] = this.orderPair(params.requesterId, params.peerId);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const convRes = await client.query<{ id: string }>(
        `INSERT INTO conversations (user_low_id, user_high_id)
         VALUES ($1, $2)
         ON CONFLICT (user_low_id, user_high_id) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [low, high]
      );
      const conversationId = convRes.rows[0].id;

      await client.query(
        `INSERT INTO conversation_participants (conversation_id, user_id)
         VALUES ($1, $2), ($1, $3)
         ON CONFLICT (conversation_id, user_id) DO NOTHING`,
        [conversationId, low, high]
      );

      const ctxRes = await client.query<ConversationContextRow>(
        `INSERT INTO conversation_contexts (
           conversation_id, origin, reference_id, requester_id, recipient_id, status
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (conversation_id, origin, reference_id) DO UPDATE SET
           status = CASE
             WHEN conversation_contexts.status = 'active' THEN 'active'
             WHEN EXCLUDED.status = 'active' THEN 'active'
             ELSE conversation_contexts.status
           END,
           updated_at = NOW()
         RETURNING *`,
        [
          conversationId,
          params.origin,
          params.referenceId,
          params.requesterId,
          params.peerId,
          params.initialStatus,
        ]
      );

      await client.query('COMMIT');
      return { conversationId, context: ctxRes.rows[0] };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Verifica pertenencia de un usuario a una conversación y devuelve sus participantes.
   */
  async getConversationParticipants(
    conversationId: string
  ): Promise<{ user_low_id: string; user_high_id: string } | null> {
    const res = await pool.query<{ user_low_id: string; user_high_id: string }>(
      'SELECT user_low_id, user_high_id FROM conversations WHERE id = $1',
      [conversationId]
    );
    return res.rows[0] || null;
  }

  async getConversationContexts(conversationId: string): Promise<ConversationContextRow[]> {
    const res = await pool.query<ConversationContextRow>(
      `SELECT * FROM conversation_contexts WHERE conversation_id = $1 ORDER BY created_at DESC`,
      [conversationId]
    );
    return res.rows;
  }

  /**
   * Lista la bandeja de conversaciones del usuario autenticado con contextos y contador de no leídos.
   */
  async listUserConversations(userId: string, limit: number = 30): Promise<ConversationListItem[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 50);
    const convsRes = await pool.query<any>(
      `SELECT c.id,
              c.last_message_at,
              c.last_message_preview,
              c.updated_at,
              cp.unread_count,
              cp.last_read_at,
              peer.id AS peer_user_id,
              peer.full_name AS peer_full_name,
              peer.role AS peer_role,
              ps.name AS peer_school_name,
              EXISTS (
                SELECT 1 FROM user_blocks ub
                WHERE (ub.blocker_id = $1 AND ub.blocked_id = peer.id)
                   OR (ub.blocker_id = peer.id AND ub.blocked_id = $1)
              ) AS is_blocked,
              EXISTS (
                SELECT 1 FROM user_blocks ub
                WHERE ub.blocker_id = $1 AND ub.blocked_id = peer.id
              ) AS blocked_by_me
       FROM conversations c
       INNER JOIN conversation_participants cp
         ON cp.conversation_id = c.id AND cp.user_id = $1
       INNER JOIN users peer
         ON peer.id = CASE WHEN c.user_low_id = $1 THEN c.user_high_id ELSE c.user_low_id END
       LEFT JOIN professional_schools ps ON peer.professional_school_id = ps.id
       ORDER BY COALESCE(c.last_message_at, c.updated_at) DESC
       LIMIT $2`,
      [userId, safeLimit]
    );

    if (convsRes.rows.length === 0) return [];

    const convIds = convsRes.rows.map((r) => r.id);
    const ctxRes = await pool.query<ConversationContextRow>(
      `SELECT * FROM conversation_contexts
       WHERE conversation_id = ANY($1::uuid[])
       ORDER BY created_at DESC`,
      [convIds]
    );

    const ctxByConv = new Map<string, ConversationContextRow[]>();
    for (const ctx of ctxRes.rows) {
      const list = ctxByConv.get(ctx.conversation_id) || [];
      list.push(ctx);
      ctxByConv.set(ctx.conversation_id, list);
    }

    return convsRes.rows.map((row) => ({
      ...row,
      unread_count: Number(row.unread_count ?? 0),
      contexts: ctxByConv.get(row.id) || [],
    }));
  }

  /**
   * Lista mensajes paginados por cursor (hacia atrás con `before_*` o recuperación hacia adelante con `after_*`).
   */
  async listMessages(params: {
    conversationId: string;
    limit: number;
    beforeCreatedAt?: string;
    beforeId?: string;
    afterCreatedAt?: string;
    afterId?: string;
  }): Promise<{ messages: ChatMessageRow[]; hasMore: boolean }> {
    const safeLimit = Math.min(Math.max(params.limit, 1), 100);

    if (params.afterCreatedAt && params.afterId) {
      const res = await pool.query<ChatMessageRow>(
        `SELECT id, conversation_id, sender_id, origin, reference_id, body, client_message_id, created_at
         FROM chat_messages
         WHERE conversation_id = $1
           AND (created_at, id) > ($2::timestamptz, $3::uuid)
         ORDER BY created_at ASC, id ASC
         LIMIT $4`,
        [params.conversationId, params.afterCreatedAt, params.afterId, safeLimit + 1]
      );
      const hasMore = res.rows.length > safeLimit;
      return {
        messages: hasMore ? res.rows.slice(0, safeLimit) : res.rows,
        hasMore,
      };
    }

    const values: unknown[] = [params.conversationId];
    let cursorClause = '';
    if (params.beforeCreatedAt && params.beforeId) {
      cursorClause = 'AND (created_at, id) < ($2::timestamptz, $3::uuid)';
      values.push(params.beforeCreatedAt, params.beforeId);
    }
    values.push(safeLimit + 1);

    const res = await pool.query<ChatMessageRow>(
      `SELECT id, conversation_id, sender_id, origin, reference_id, body, client_message_id, created_at
       FROM chat_messages
       WHERE conversation_id = $1
         ${cursorClause}
       ORDER BY created_at DESC, id DESC
       LIMIT $${values.length}`,
      values
    );

    const hasMore = res.rows.length > safeLimit;
    const slice = hasMore ? res.rows.slice(0, safeLimit) : res.rows;
    // Devolver en orden cronológico ascendente para renderizado de conversación
    return {
      messages: slice.reverse(),
      hasMore,
    };
  }

  /**
   * Persiste un mensaje de texto de forma transaccional e idempotente (guardado en PostgreSQL antes del ACK).
   */
  async insertMessageTransaction(params: {
    conversationId: string;
    senderId: string;
    recipientId: string;
    origin: ChatOrigin;
    referenceId: string | null;
    body: string;
    clientMessageId: string | null;
    incrementIntroContextId?: string;
  }): Promise<{ message: ChatMessageRow; deduplicated: boolean }> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (params.clientMessageId) {
        const existing = await client.query<ChatMessageRow>(
          `SELECT id, conversation_id, sender_id, origin, reference_id, body, client_message_id, created_at
           FROM chat_messages
           WHERE conversation_id = $1 AND sender_id = $2 AND client_message_id = $3`,
          [params.conversationId, params.senderId, params.clientMessageId]
        );
        if (existing.rows[0]) {
          await client.query('COMMIT');
          return { message: existing.rows[0], deduplicated: true };
        }
      }

      if (params.incrementIntroContextId) {
        const introUpdate = await client.query<{ intro_messages_used: number }>(
          `UPDATE conversation_contexts
           SET intro_messages_used = intro_messages_used + 1, updated_at = NOW()
           WHERE id = $1 AND status = 'pending' AND intro_messages_used < 1
           RETURNING intro_messages_used`,
          [params.incrementIntroContextId]
        );
        if (introUpdate.rows.length === 0) {
          throw new Error('CHAT_INTRO_LIMIT_REACHED');
        }
      }

      const insertRes = await client.query<ChatMessageRow>(
        `INSERT INTO chat_messages (
           conversation_id, sender_id, origin, reference_id, body, client_message_id
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, conversation_id, sender_id, origin, reference_id, body, client_message_id, created_at`,
        [
          params.conversationId,
          params.senderId,
          params.origin,
          params.referenceId,
          params.body,
          params.clientMessageId,
        ]
      );
      const message = insertRes.rows[0];
      const preview = params.body.length > 140 ? `${params.body.slice(0, 137)}...` : params.body;

      await client.query(
        `UPDATE conversations
         SET last_message_at = $2, last_message_preview = $3, updated_at = NOW()
         WHERE id = $1`,
        [params.conversationId, message.created_at, preview]
      );

      await client.query(
        `UPDATE conversation_participants
         SET unread_count = unread_count + 1
         WHERE conversation_id = $1 AND user_id = $2`,
        [params.conversationId, params.recipientId]
      );

      await client.query('COMMIT');
      return { message, deduplicated: false };
    } catch (error: any) {
      await client.query('ROLLBACK');
      // Carrera idempotente concurrente: recuperar el mensaje ya guardado
      if (error?.code === '23505' && params.clientMessageId) {
        const existing = await pool.query<ChatMessageRow>(
          `SELECT id, conversation_id, sender_id, origin, reference_id, body, client_message_id, created_at
           FROM chat_messages
           WHERE conversation_id = $1 AND sender_id = $2 AND client_message_id = $3`,
          [params.conversationId, params.senderId, params.clientMessageId]
        );
        if (existing.rows[0]) {
          return { message: existing.rows[0], deduplicated: true };
        }
      }
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Acepta o rechaza una solicitud de contexto pendiente (solo destinatario).
   */
  async respondToContext(
    contextId: string,
    recipientId: string,
    action: 'accept' | 'reject'
  ): Promise<ConversationContextRow | null> {
    const nextStatus = action === 'accept' ? 'active' : 'rejected';
    const res = await pool.query<ConversationContextRow>(
      `UPDATE conversation_contexts
       SET status = $3, updated_at = NOW()
       WHERE id = $1 AND recipient_id = $2 AND status = 'pending'
       RETURNING *`,
      [contextId, recipientId, nextStatus]
    );
    return res.rows[0] || null;
  }

  async findContextById(contextId: string): Promise<ConversationContextRow | null> {
    const res = await pool.query<ConversationContextRow>(
      'SELECT * FROM conversation_contexts WHERE id = $1',
      [contextId]
    );
    return res.rows[0] || null;
  }

  async markConversationRead(conversationId: string, userId: string): Promise<{ readAt: string }> {
    const res = await pool.query<{ last_read_at: Date }>(
      `UPDATE conversation_participants
       SET unread_count = 0, last_read_at = NOW()
       WHERE conversation_id = $1 AND user_id = $2
       RETURNING last_read_at`,
      [conversationId, userId]
    );
    const readAt = res.rows[0]?.last_read_at
      ? new Date(res.rows[0].last_read_at).toISOString()
      : new Date().toISOString();
    return { readAt };
  }

  async blockUser(blockerId: string, blockedId: string, reason?: string): Promise<void> {
    await pool.query(
      `INSERT INTO user_blocks (blocker_id, blocked_id, reason)
       VALUES ($1, $2, $3)
       ON CONFLICT (blocker_id, blocked_id) DO UPDATE SET reason = EXCLUDED.reason`,
      [blockerId, blockedId, reason ?? null]
    );
  }

  async unblockUser(blockerId: string, blockedId: string): Promise<boolean> {
    const res = await pool.query(
      'DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2',
      [blockerId, blockedId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async listBlockedUsers(blockerId: string): Promise<BlockedUserItem[]> {
    const res = await pool.query<BlockedUserItem>(
      `SELECT ub.blocked_id, u.full_name, u.role, ub.reason, ub.created_at
       FROM user_blocks ub
       INNER JOIN users u ON u.id = ub.blocked_id
       WHERE ub.blocker_id = $1
       ORDER BY ub.created_at DESC`,
      [blockerId]
    );
    return res.rows;
  }

  async createReport(params: {
    reporterId: string;
    targetType: 'conversation' | 'chat_message' | 'user';
    targetId: string;
    reason: string;
    details?: string;
  }): Promise<{ id: string; status: string; created_at: Date }> {
    const res = await pool.query<{ id: string; status: string; created_at: Date }>(
      `INSERT INTO content_reports (reporter_id, target_type, target_id, reason, details)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, status, created_at`,
      [params.reporterId, params.targetType, params.targetId, params.reason, params.details ?? null]
    );
    return res.rows[0];
  }

  /**
   * Busca miembros de la comunidad para enviar una solicitud de chat de perfil (sin exponer email/teléfono).
   */
  async searchUsers(requesterId: string, query: string, limit: number = 15): Promise<ChatUserSearchItem[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 30);
    const pattern = `%${query.trim()}%`;
    const res = await pool.query<ChatUserSearchItem>(
      `SELECT u.id, u.full_name, u.role, ps.name AS school_name
       FROM users u
       LEFT JOIN professional_schools ps ON u.professional_school_id = ps.id
       WHERE u.id <> $1
         AND u.full_name ILIKE $2
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks ub
           WHERE (ub.blocker_id = $1 AND ub.blocked_id = u.id)
              OR (ub.blocker_id = u.id AND ub.blocked_id = $1)
         )
       ORDER BY u.full_name ASC
       LIMIT $3`,
      [requesterId, pattern, safeLimit]
    );
    return res.rows;
  }
}

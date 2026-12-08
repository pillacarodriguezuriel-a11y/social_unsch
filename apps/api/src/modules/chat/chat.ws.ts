import { IncomingMessage, Server } from 'http';
import { WebSocketServer, WebSocket, RawData } from 'ws';
import { TokenPayload, verifyAccessToken } from '../../config/jwt';
import { ChatRealtimeHub, defaultChatRealtimeHub } from '../../shared/realtime/chat-hub';
import { ChatService } from './chat.service';
import { sendMessageSchema, uuidParamSchema } from './chat.validators';
import { AppError } from '../../shared/errors/AppError';

export interface ChatWebSocketGateway {
  close(): Promise<void>;
}

interface AuthenticatedSocketState {
  user: TokenPayload;
  subscribedConversations: Set<string>;
  unsubscribeHub: () => void;
  expiryTimer: NodeJS.Timeout | null;
  msgTimestamps: number[];
}

const AUTH_TIMEOUT_MS = 5000;
const WS_MSG_WINDOW_MS = 60_000;
const WS_MAX_MESSAGES_PER_WINDOW = 40;
const WS_MAX_PAYLOAD_BYTES = 16 * 1024;

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

/**
 * Adjunta el servidor WebSocket de chat privado (`/ws/chat`) al servidor HTTP existente.
 *
 * Garantías de seguridad y costo cero:
 * - Autenticación por RS256 (cabecera `Authorization: Bearer` o primer frame `{ type: 'auth', token }`).
 *   Nunca se aceptan tokens en query string para no exponerlos en logs.
 * - Autorización por pertenencia en cada suscripción y envío.
 * - Cierre automático cuando expira el JWT (`exp`) — nunca mantiene acceso indefinido.
 * - Guarda el mensaje en PostgreSQL antes de emitir `message.ack` / `message.new`.
 * - Sin pings artificiales para mantener despierto Render Free.
 */
export function attachChatWebSocket(
  server: Server,
  options: {
    chatService?: ChatService;
    realtimeHub?: ChatRealtimeHub;
    verifyToken?: (token: string) => TokenPayload;
    allowedOrigins?: string[];
  } = {}
): ChatWebSocketGateway {
  const chatService = options.chatService ?? new ChatService();
  const realtimeHub = options.realtimeHub ?? defaultChatRealtimeHub;
  const verifyToken = options.verifyToken ?? verifyAccessToken;
  const allowedOrigins = options.allowedOrigins;

  const wss = new WebSocketServer({
    server,
    path: '/ws/chat',
    maxPayload: WS_MAX_PAYLOAD_BYTES,
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    // Validar origen en conexiones desde navegador si allowedOrigins fue configurado
    const origin = req.headers.origin;
    if (origin && allowedOrigins && allowedOrigins.length > 0 && !allowedOrigins.includes(origin)) {
      ws.close(4403, 'Origen no permitido');
      return;
    }

    let state: AuthenticatedSocketState | null = null;

    const cleanup = () => {
      if (state) {
        if (state.expiryTimer) clearTimeout(state.expiryTimer);
        state.unsubscribeHub();
        state = null;
      }
    };

    const isTokenExpired = (user: TokenPayload): boolean => {
      if (typeof user.exp !== 'number') return false;
      return Date.now() >= user.exp * 1000;
    };

    const authenticate = (token: string): boolean => {
      try {
        const decoded = verifyToken(token);
        if (!decoded || typeof decoded.user_id !== 'string') {
          sendJson(ws, { type: 'error', code: 'ERR_AUTH_INVALID_TOKEN', message: 'Token inválido.' });
          ws.close(4401, 'Token inválido');
          return false;
        }
        if (decoded.has_accepted_terms !== true) {
          sendJson(ws, {
            type: 'error',
            code: 'ERR_TERMS_NOT_ACCEPTED',
            message: 'Debes aceptar los términos y condiciones.',
          });
          ws.close(4403, 'Términos no aceptados');
          return false;
        }
        if (isTokenExpired(decoded)) {
          sendJson(ws, { type: 'error', code: 'ERR_AUTH_TOKEN_EXPIRED', message: 'Sesión expirada.' });
          ws.close(4401, 'Sesión expirada');
          return false;
        }

        const subscribedConversations = new Set<string>();
        const unsubscribeHub = realtimeHub.subscribeUser(decoded.user_id, (event) => {
          if (state && isTokenExpired(state.user)) {
            sendJson(ws, { type: 'error', code: 'ERR_AUTH_TOKEN_EXPIRED', message: 'Sesión expirada.' });
            ws.close(4401, 'Sesión expirada');
            return;
          }
          if (subscribedConversations.size === 0 || subscribedConversations.has(event.conversation_id)) {
            sendJson(ws, event);
          }
        });

        let expiryTimer: NodeJS.Timeout | null = null;
        if (typeof decoded.exp === 'number') {
          const msUntilExpiry = Math.max(decoded.exp * 1000 - Date.now(), 0);
          // Limitar a 24h máximo para evitar overflow de setTimeout de 32-bit
          const boundedDelay = Math.min(msUntilExpiry, 24 * 60 * 60 * 1000);
          expiryTimer = setTimeout(() => {
            sendJson(ws, { type: 'error', code: 'ERR_AUTH_TOKEN_EXPIRED', message: 'Sesión expirada.' });
            ws.close(4401, 'Sesión expirada');
          }, boundedDelay);
          expiryTimer.unref();
        }

        state = {
          user: decoded,
          subscribedConversations,
          unsubscribeHub,
          expiryTimer,
          msgTimestamps: [],
        };

        sendJson(ws, { type: 'auth.ok', user_id: decoded.user_id });
        return true;
      } catch (err: any) {
        const expired = err?.name === 'TokenExpiredError';
        sendJson(ws, {
          type: 'error',
          code: expired ? 'ERR_AUTH_TOKEN_EXPIRED' : 'ERR_AUTH_INVALID_TOKEN',
          message: expired ? 'Sesión expirada.' : 'Token inválido.',
        });
        ws.close(4401, expired ? 'Sesión expirada' : 'Token inválido');
        return false;
      }
    };

    // Intentar autenticar desde cabecera Authorization si fue provista
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      authenticate(authHeader.slice(7).trim());
    }

    const authTimeout = setTimeout(() => {
      if (!state) {
        sendJson(ws, { type: 'error', code: 'ERR_AUTH_TOKEN_MISSING', message: 'Autenticación requerida.' });
        ws.close(4401, 'Autenticación requerida');
      }
    }, AUTH_TIMEOUT_MS);
    authTimeout.unref();

    ws.on('message', async (raw: RawData) => {
      let frame: any;
      try {
        frame = JSON.parse(raw.toString('utf8'));
      } catch {
        sendJson(ws, { type: 'error', code: 'ERR_VALIDATION_INVALID_FIELDS', message: 'Mensaje JSON inválido.' });
        return;
      }

      if (!frame || typeof frame.type !== 'string') {
        sendJson(ws, { type: 'error', code: 'ERR_VALIDATION_INVALID_FIELDS', message: 'Tipo de evento requerido.' });
        return;
      }

      if (!state) {
        if (frame.type === 'auth' && typeof frame.token === 'string') {
          if (authenticate(frame.token)) {
            clearTimeout(authTimeout);
          }
          return;
        }
        sendJson(ws, { type: 'error', code: 'ERR_AUTH_TOKEN_MISSING', message: 'Debes autenticarte primero.' });
        ws.close(4401, 'Autenticación requerida');
        return;
      }

      if (isTokenExpired(state.user)) {
        sendJson(ws, { type: 'error', code: 'ERR_AUTH_TOKEN_EXPIRED', message: 'Sesión expirada.' });
        ws.close(4401, 'Sesión expirada');
        return;
      }

      if (frame.type === 'subscribe') {
        const convCheck = uuidParamSchema.safeParse(frame.conversation_id);
        if (!convCheck.success) {
          sendJson(ws, {
            type: 'error',
            code: 'ERR_VALIDATION_INVALID_FIELDS',
            message: 'conversation_id debe ser un UUID válido.',
          });
          return;
        }
        try {
          await chatService.assertParticipant(convCheck.data, state.user.user_id);
          state.subscribedConversations.add(convCheck.data);
          sendJson(ws, { type: 'subscribed', conversation_id: convCheck.data });
        } catch (err) {
          const appErr = err instanceof AppError ? err : null;
          sendJson(ws, {
            type: 'error',
            code: appErr?.errorCode ?? 'ERR_CHAT_FORBIDDEN',
            message: appErr?.message ?? 'No autorizado para suscribirse a esta conversación.',
          });
        }
        return;
      }

      if (frame.type === 'unsubscribe') {
        if (typeof frame.conversation_id === 'string') {
          state.subscribedConversations.delete(frame.conversation_id);
        }
        return;
      }

      if (frame.type === 'message.send') {
        // Control de tasa en WebSocket por conexión autenticada
        const now = Date.now();
        state.msgTimestamps = state.msgTimestamps.filter((t) => now - t < WS_MSG_WINDOW_MS);
        if (state.msgTimestamps.length >= WS_MAX_MESSAGES_PER_WINDOW) {
          sendJson(ws, {
            type: 'error',
            code: 'ERR_RATE_LIMIT_EXCEEDED',
            client_message_id: frame.client_message_id ?? null,
            message: 'Demasiados mensajes enviados en poco tiempo.',
          });
          return;
        }
        state.msgTimestamps.push(now);

        const convCheck = uuidParamSchema.safeParse(frame.conversation_id);
        const bodyCheck = sendMessageSchema.safeParse({
          body: frame.body,
          client_message_id: frame.client_message_id,
          origin: frame.origin,
          reference_id: frame.reference_id,
        });

        if (!convCheck.success) {
          sendJson(ws, {
            type: 'error',
            code: 'ERR_VALIDATION_INVALID_FIELDS',
            client_message_id: frame.client_message_id ?? null,
            message: convCheck.error.issues[0].message,
          });
          return;
        }
        if (!bodyCheck.success) {
          sendJson(ws, {
            type: 'error',
            code: 'ERR_VALIDATION_INVALID_FIELDS',
            client_message_id: frame.client_message_id ?? null,
            message: bodyCheck.error.issues[0].message,
          });
          return;
        }

        try {
          const result = await chatService.sendMessage({
            conversationId: convCheck.data,
            senderId: state.user.user_id,
            body: bodyCheck.data.body,
            origin: bodyCheck.data.origin,
            referenceId: bodyCheck.data.reference_id,
            clientMessageId: bodyCheck.data.client_message_id,
          });
          sendJson(ws, {
            type: 'message.ack',
            client_message_id: bodyCheck.data.client_message_id ?? null,
            deduplicated: result.deduplicated,
            message: result.message,
          });
        } catch (err) {
          const appErr = err instanceof AppError ? err : null;
          sendJson(ws, {
            type: 'error',
            code: appErr?.errorCode ?? 'ERR_CHAT_SEND_FAILED',
            client_message_id: bodyCheck.data.client_message_id ?? null,
            message: appErr?.message ?? 'No se pudo enviar el mensaje.',
          });
        }
        return;
      }

      sendJson(ws, {
        type: 'error',
        code: 'ERR_VALIDATION_INVALID_FIELDS',
        message: 'Evento WebSocket no soportado.',
      });
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      cleanup();
    });

    ws.on('error', () => {
      clearTimeout(authTimeout);
      cleanup();
    });
  });

  return {
    close(): Promise<void> {
      return new Promise((resolve) => {
        for (const client of wss.clients) {
          try {
            client.terminate();
          } catch {
            // ignorar
          }
        }
        wss.close(() => resolve());
      });
    },
  };
}

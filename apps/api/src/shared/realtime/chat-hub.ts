/**
 * Hub en memoria liviano para despachar eventos de chat en tiempo real
 * entre los endpoints HTTP y las conexiones WebSocket del mismo proceso.
 * No sustituye a PostgreSQL (la persistencia siempre ocurre antes de emitir).
 */

export interface RealtimeChatMessageEvent {
  type: 'message.new';
  conversation_id: string;
  message: {
    id: string;
    conversation_id: string;
    sender_id: string;
    origin: string;
    reference_id: string | null;
    body: string;
    client_message_id: string | null;
    created_at: string | Date;
  };
}

export interface RealtimeReadEvent {
  type: 'conversation.read';
  conversation_id: string;
  reader_id: string;
  read_at: string;
}

export type RealtimeChatEvent = RealtimeChatMessageEvent | RealtimeReadEvent;

type UserEventListener = (event: RealtimeChatEvent) => void;

export class ChatRealtimeHub {
  private readonly listeners = new Map<string, Set<UserEventListener>>();

  subscribeUser(userId: string, listener: UserEventListener): () => void {
    let set = this.listeners.get(userId);
    if (!set) {
      set = new Set();
      this.listeners.set(userId, set);
    }
    set.add(listener);

    return () => {
      const current = this.listeners.get(userId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(userId);
      }
    };
  }

  emitToUsers(userIds: string[], event: RealtimeChatEvent): void {
    for (const userId of userIds) {
      const set = this.listeners.get(userId);
      if (!set) continue;
      for (const listener of set) {
        try {
          listener(event);
        } catch {
          // Nunca interrumpir el flujo por un socket caído
        }
      }
    }
  }

  activeUserCount(): number {
    return this.listeners.size;
  }
}

export const defaultChatRealtimeHub = new ChatRealtimeHub();

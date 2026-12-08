import http from 'http';
import { AddressInfo } from 'net';
import WebSocket from 'ws';
import { attachChatWebSocket } from '../../src/modules/chat/chat.ws';
import { ChatRealtimeHub } from '../../src/shared/realtime/chat-hub';
import { TokenPayload } from '../../src/config/jwt';
import { AppError } from '../../src/shared/errors/AppError';

const userA = '11111111-1111-4111-8111-111111111111';
const userB = '22222222-2222-4222-8222-222222222222';
const userC = '33333333-3333-4333-8333-333333333333';
const convId = '44444444-4444-4444-8444-444444444444';

function waitForMessage(ws: WebSocket): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS message timeout')), 3000);
    ws.once('message', (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString('utf8')));
    });
  });
}

function waitForClose(ws: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS close timeout')), 3000);
    ws.once('close', (code, reason) => {
      clearTimeout(timer);
      resolve({ code, reason: reason.toString('utf8') });
    });
  });
}

describe('Chat WebSocket Gateway — Integration', () => {
  let server: http.Server;
  let port: number;
  let hub: ChatRealtimeHub;
  let gateway: { close(): Promise<void> };
  let mockChatService: any;
  let tokenMap: Record<string, TokenPayload>;

  beforeEach(async () => {
    hub = new ChatRealtimeHub();
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    tokenMap = {
      'token-a': {
        jti: 'jti-a',
        user_id: userA,
        role: 'student',
        school_id: 1,
        has_accepted_terms: true,
        facultad_id: 1,
        escuela_id: 1,
        ciclo: 5,
        exp: futureExp,
      },
      'token-b': {
        jti: 'jti-b',
        user_id: userB,
        role: 'student',
        school_id: 1,
        has_accepted_terms: true,
        facultad_id: 1,
        escuela_id: 1,
        ciclo: 5,
        exp: futureExp,
      },
      'token-c': {
        jti: 'jti-c',
        user_id: userC,
        role: 'student',
        school_id: 1,
        has_accepted_terms: true,
        facultad_id: 1,
        escuela_id: 1,
        ciclo: 5,
        exp: futureExp,
      },
      'token-expired': {
        jti: 'jti-exp',
        user_id: userA,
        role: 'student',
        school_id: 1,
        has_accepted_terms: true,
        facultad_id: 1,
        escuela_id: 1,
        ciclo: 5,
        exp: Math.floor(Date.now() / 1000) - 10,
      },
    };

    mockChatService = {
      assertParticipant: jest.fn(async (cId: string, uId: string) => {
        if (cId !== convId || (uId !== userA && uId !== userB)) {
          throw new AppError('No autorizado', 403, 'ERR_CHAT_FORBIDDEN');
        }
        return { peerUserId: uId === userA ? userB : userA };
      }),
      sendMessage: jest.fn(async (params: any) => {
        const message = {
          id: '99999999-9999-4999-8999-999999999999',
          conversation_id: params.conversationId,
          sender_id: params.senderId,
          origin: 'profile',
          reference_id: null,
          body: params.body,
          client_message_id: params.clientMessageId ?? null,
          created_at: new Date().toISOString(),
        };
        hub.emitToUsers([userA, userB], {
          type: 'message.new',
          conversation_id: params.conversationId,
          message,
        });
        return { message, deduplicated: false, peerUserId: userB };
      }),
    };

    server = http.createServer();
    gateway = attachChatWebSocket(server, {
      chatService: mockChatService,
      realtimeHub: hub,
      verifyToken: (t: string) => {
        if (!tokenMap[t]) throw new Error('Invalid token');
        return tokenMap[t];
      },
    });

    await new Promise<void>((resolve) => {
      server.listen(0, () => {
        port = (server.address() as AddressInfo).port;
        resolve();
      });
    });
  });

  afterEach(async () => {
    await gateway.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('delivers persisted messages between two authorized users and rejects third party subscription', async () => {
    const wsA = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`);
    const wsB = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`);
    const wsC = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`);

    await Promise.all([
      new Promise((r) => wsA.once('open', r)),
      new Promise((r) => wsB.once('open', r)),
      new Promise((r) => wsC.once('open', r)),
    ]);

    const authAProm = waitForMessage(wsA);
    wsA.send(JSON.stringify({ type: 'auth', token: 'token-a' }));
    expect((await authAProm).type).toBe('auth.ok');

    const authBProm = waitForMessage(wsB);
    wsB.send(JSON.stringify({ type: 'auth', token: 'token-b' }));
    expect((await authBProm).type).toBe('auth.ok');

    const authCProm = waitForMessage(wsC);
    wsC.send(JSON.stringify({ type: 'auth', token: 'token-c' }));
    expect((await authCProm).type).toBe('auth.ok');

    // Subscribe B -> allowed
    const subBProm = waitForMessage(wsB);
    wsB.send(JSON.stringify({ type: 'subscribe', conversation_id: convId }));
    expect((await subBProm).type).toBe('subscribed');

    // Subscribe C (third party) -> forbidden
    const subCProm = waitForMessage(wsC);
    wsC.send(JSON.stringify({ type: 'subscribe', conversation_id: convId }));
    const cErr = await subCProm;
    expect(cErr.type).toBe('error');
    expect(cErr.code).toBe('ERR_CHAT_FORBIDDEN');

    // Send from A -> B receives message.new, A gets message.ack
    const recvBProm = waitForMessage(wsB);
    wsA.send(
      JSON.stringify({
        type: 'message.send',
        conversation_id: convId,
        body: 'Hola en tiempo real',
        client_message_id: 'ws-msg-1',
      })
    );

    const recvB = await recvBProm;
    expect(recvB.type).toBe('message.new');
    expect(recvB.message.body).toBe('Hola en tiempo real');
    expect(mockChatService.sendMessage).toHaveBeenCalledTimes(1);

    wsA.close();
    wsB.close();
    wsC.close();
  });

  it('closes connection with 4401 when JWT token is already expired', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`);
    await new Promise((r) => ws.once('open', r));

    const msgProm = waitForMessage(ws);
    const closeProm = waitForClose(ws);
    ws.send(JSON.stringify({ type: 'auth', token: 'token-expired' }));

    const msg = await msgProm;
    expect(msg.code).toBe('ERR_AUTH_TOKEN_EXPIRED');
    const closed = await closeProm;
    expect(closed.code).toBe(4401);
  });
});

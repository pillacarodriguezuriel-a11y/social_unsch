jest.mock('../../src/config/database', () => ({
  pool: {
    query: jest.fn(),
    connect: jest.fn(),
  },
}));

jest.mock('../../src/config/jwt', () => ({
  signAccessToken: jest.fn(),
  verifyAccessToken: jest.fn(),
}));

import request from 'supertest';
import { pool } from '../../src/config/database';
import { verifyAccessToken, TokenPayload } from '../../src/config/jwt';
import { createTestApp } from '../helpers/test-app';

const app = createTestApp({ rateLimitEnabled: false });
const mockQuery = pool.query as jest.Mock;
const mockConnect = pool.connect as jest.Mock;
const mockVerify = verifyAccessToken as jest.Mock;

const userA = '11111111-1111-4111-8111-111111111111';
const userB = '22222222-2222-4222-8222-222222222222';
const userC = '33333333-3333-4333-8333-333333333333';
const convId = '44444444-4444-4444-8444-444444444444';
const ctxId = '55555555-5555-4555-8555-555555555555';
const msgId = '66666666-6666-4666-8666-666666666666';
const routeId = '77777777-7777-4777-8777-777777777777';
const itemId = '88888888-8888-4888-8888-888888888888';

const tokenFor = (userId: string): TokenPayload => ({
  jti: `jti-${userId}`,
  user_id: userId,
  role: 'student',
  school_id: 20,
  has_accepted_terms: true,
  facultad_id: 5,
  escuela_id: 20,
  ciclo: 6,
});

describe('Private Chat HTTP Routes — Integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates a profile request with limited intro and blocks second message while pending', async () => {
    mockVerify.mockReturnValue(tokenFor(userA));

    // startConversation -> userExists, isBlockedBetween, countPendingOutgoingRequests
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: userB }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] });

    const client = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client);
    client.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: convId }] }) // upsert conversation
      .mockResolvedValueOnce(undefined) // participants
      .mockResolvedValueOnce({
        rows: [
          {
            id: ctxId,
            conversation_id: convId,
            origin: 'profile',
            reference_id: '',
            requester_id: userA,
            recipient_id: userB,
            status: 'pending',
            intro_messages_used: 0,
          },
        ],
      })
      .mockResolvedValueOnce(undefined); // COMMIT

    const startRes = await request(app)
      .post('/api/v1/chat/conversations')
      .set('Authorization', 'Bearer tok')
      .send({ peer_user_id: userB, origin: 'profile' });

    expect(startRes.status).toBe(201);
    expect(startRes.body.data.context.status).toBe('pending');

    // Attempt second message after intro_messages_used === 1 while still pending -> 403
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: userA, user_high_id: userB }] }) // participants
      .mockResolvedValueOnce({ rows: [] }) // isBlockedBetween
      .mockResolvedValueOnce({
        rows: [
          {
            id: ctxId,
            conversation_id: convId,
            origin: 'profile',
            reference_id: '',
            requester_id: userA,
            recipient_id: userB,
            status: 'pending',
            intro_messages_used: 1,
          },
        ],
      });

    const secondRes = await request(app)
      .post(`/api/v1/chat/conversations/${convId}/messages`)
      .set('Authorization', 'Bearer tok')
      .send({ body: 'Segundo mensaje sin aceptación' });

    expect(secondRes.status).toBe(403);
    expect(secondRes.body.code).toBe('ERR_CHAT_REQUEST_PENDING');
  });

  it('rejects matchmaking chat when no active mutual match exists', async () => {
    mockVerify.mockReturnValue(tokenFor(userA));
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: userB }] }) // userExists
      .mockResolvedValueOnce({ rows: [] }) // isBlockedBetween
      .mockResolvedValueOnce({ rows: [] }); // hasActiveMatchmakingMatch -> false

    const res = await request(app)
      .post('/api/v1/chat/conversations')
      .set('Authorization', 'Bearer tok')
      .send({ peer_user_id: userB, origin: 'matchmaking' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ERR_CHAT_MATCH_REQUIRED');
  });

  it('rejects carpooling chat for unauthorized user and allows marketplace item chat', async () => {
    mockVerify.mockReturnValue(tokenFor(userA));
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: userB }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] }); // not authorized for route

    const carpoolRes = await request(app)
      .post('/api/v1/chat/conversations')
      .set('Authorization', 'Bearer tok')
      .send({ peer_user_id: userB, origin: 'carpooling', reference_id: routeId });

    expect(carpoolRes.status).toBe(403);
    expect(carpoolRes.body.code).toBe('ERR_CHAT_FORBIDDEN');

    // Marketplace authorized item
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: userB }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ seller_id: userB }] });

    const client = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client);
    client.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: convId }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        rows: [
          {
            id: ctxId,
            conversation_id: convId,
            origin: 'marketplace',
            reference_id: itemId,
            requester_id: userA,
            recipient_id: userB,
            status: 'active',
            intro_messages_used: 0,
          },
        ],
      })
      .mockResolvedValueOnce(undefined);

    const mpRes = await request(app)
      .post('/api/v1/chat/conversations')
      .set('Authorization', 'Bearer tok')
      .send({ peer_user_id: userB, origin: 'marketplace', reference_id: itemId });
    expect(mpRes.status).toBe(201);
    expect(mpRes.body.data.context.origin).toBe('marketplace');
  });

  it('rejects third party reading or sending messages in a conversation (403)', async () => {
    mockVerify.mockReturnValue(tokenFor(userC));

    mockQuery.mockResolvedValueOnce({ rows: [{ user_low_id: userA, user_high_id: userB }] });
    const readRes = await request(app)
      .get(`/api/v1/chat/conversations/${convId}/messages`)
      .set('Authorization', 'Bearer tok');
    expect(readRes.status).toBe(403);
    expect(readRes.body.code).toBe('ERR_CHAT_FORBIDDEN');

    mockQuery.mockResolvedValueOnce({ rows: [{ user_low_id: userA, user_high_id: userB }] });
    const sendRes = await request(app)
      .post(`/api/v1/chat/conversations/${convId}/messages`)
      .set('Authorization', 'Bearer tok')
      .send({ body: 'Intruso' });
    expect(sendRes.status).toBe(403);
    expect(sendRes.body.code).toBe('ERR_CHAT_FORBIDDEN');
  });

  it('sends message idempotently (retry returns 200 deduplicated without duplicating)', async () => {
    mockVerify.mockReturnValue(tokenFor(userA));

    // First send
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: userA, user_high_id: userB }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: ctxId, conversation_id: convId, origin: 'profile', reference_id: '', requester_id: userA, recipient_id: userB, status: 'active', intro_messages_used: 0 }],
      });

    const client1 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client1);
    const savedMsg = {
      id: msgId,
      conversation_id: convId,
      sender_id: userA,
      origin: 'profile',
      reference_id: null,
      body: 'Hola UNSCH',
      client_message_id: 'idem-001',
      created_at: new Date().toISOString(),
    };
    client1.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // idempotency check
      .mockResolvedValueOnce({ rows: [savedMsg] }) // INSERT message
      .mockResolvedValueOnce(undefined) // UPDATE conversation
      .mockResolvedValueOnce(undefined) // UPDATE unread
      .mockResolvedValueOnce(undefined); // COMMIT

    const first = await request(app)
      .post(`/api/v1/chat/conversations/${convId}/messages`)
      .set('Authorization', 'Bearer tok')
      .send({ body: 'Hola UNSCH', client_message_id: 'idem-001' });

    expect(first.status).toBe(201);
    expect(first.body.deduplicated).toBe(false);

    // Retry with same client_message_id
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: userA, user_high_id: userB }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: ctxId, conversation_id: convId, origin: 'profile', reference_id: '', requester_id: userA, recipient_id: userB, status: 'active', intro_messages_used: 0 }],
      });
    const client2 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client2);
    client2.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({ rows: [savedMsg] }) // existing found
      .mockResolvedValueOnce(undefined); // COMMIT

    const retry = await request(app)
      .post(`/api/v1/chat/conversations/${convId}/messages`)
      .set('Authorization', 'Bearer tok')
      .send({ body: 'Hola UNSCH', client_message_id: 'idem-001' });

    expect(retry.status).toBe(200);
    expect(retry.body.deduplicated).toBe(true);
    expect(retry.body.data.id).toBe(msgId);
  });

  it('blocks sends when blocked and supports reconnect cursor recovery, accept/reject, mark read, blocks & reports', async () => {
    mockVerify.mockReturnValue(tokenFor(userA));

    // Blocked send -> 403 ERR_CHAT_BLOCKED
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: userA, user_high_id: userB }] })
      .mockResolvedValueOnce({ rows: [{ blocker_id: userB }] });

    const blockedRes = await request(app)
      .post(`/api/v1/chat/conversations/${convId}/messages`)
      .set('Authorization', 'Bearer tok')
      .send({ body: 'Mensaje bloqueado' });
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.code).toBe('ERR_CHAT_BLOCKED');

    // Reconnect recovery via after_created_at & after_id
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: userA, user_high_id: userB }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: msgId,
            conversation_id: convId,
            sender_id: userB,
            origin: 'profile',
            reference_id: null,
            body: 'Mensaje perdido en reconexión',
            client_message_id: null,
            created_at: new Date().toISOString(),
          },
        ],
      });
    const recoverRes = await request(app)
      .get(`/api/v1/chat/conversations/${convId}/messages?after_created_at=2026-01-01T00:00:00Z&after_id=${msgId}`)
      .set('Authorization', 'Bearer tok');
    expect(recoverRes.status).toBe(200);
    expect(recoverRes.body.data).toHaveLength(1);

    // Accept pending context by recipient B
    mockVerify.mockReturnValue(tokenFor(userB));
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: ctxId, conversation_id: convId, recipient_id: userB, status: 'pending' }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: ctxId, conversation_id: convId, recipient_id: userB, status: 'active' }],
      });
    const acceptRes = await request(app)
      .patch(`/api/v1/chat/contexts/${ctxId}`)
      .set('Authorization', 'Bearer tok')
      .send({ action: 'accept' });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.status).toBe('active');

    // Mark read
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: userA, user_high_id: userB }] })
      .mockResolvedValueOnce({ rows: [{ last_read_at: new Date() }] });
    const readRes = await request(app)
      .post(`/api/v1/chat/conversations/${convId}/read`)
      .set('Authorization', 'Bearer tok');
    expect(readRes.status).toBe(200);
    expect(readRes.body.success).toBe(true);

    // Block, list blocks, unblock
    mockQuery.mockResolvedValueOnce({ rows: [{ id: userA }] }).mockResolvedValueOnce({ rows: [] });
    const blkRes = await request(app)
      .post('/api/v1/chat/blocks')
      .set('Authorization', 'Bearer tok')
      .send({ blocked_user_id: userA, reason: 'spam' });
    expect(blkRes.status).toBe(201);

    mockQuery.mockResolvedValueOnce({ rows: [{ blocked_id: userA, full_name: 'Usuario A', role: 'student', reason: 'spam', created_at: new Date() }] });
    const listBlkRes = await request(app).get('/api/v1/chat/blocks').set('Authorization', 'Bearer tok');
    expect(listBlkRes.status).toBe(200);
    expect(listBlkRes.body.data).toHaveLength(1);

    mockQuery.mockResolvedValueOnce({ rowCount: 1 });
    const unblkRes = await request(app).delete(`/api/v1/chat/blocks/${userA}`).set('Authorization', 'Bearer tok');
    expect(unblkRes.status).toBe(200);

    // Report conversation
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: userA, user_high_id: userB }] })
      .mockResolvedValueOnce({ rows: [{ id: 'rep-1', status: 'open', created_at: new Date() }] });
    const repRes = await request(app)
      .post('/api/v1/chat/reports')
      .set('Authorization', 'Bearer tok')
      .send({ target_type: 'conversation', target_id: convId, reason: 'spam' });
    expect(repRes.status).toBe(201);

    // List conversations & search users
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: convId,
            peer_user_id: userA,
            peer_full_name: 'Ana',
            peer_role: 'student',
            peer_school_name: 'Sistemas',
            last_message_at: null,
            last_message_preview: null,
            unread_count: 0,
            last_read_at: null,
            is_blocked: false,
            blocked_by_me: false,
            updated_at: new Date(),
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });
    const convsRes = await request(app).get('/api/v1/chat/conversations').set('Authorization', 'Bearer tok');
    expect(convsRes.status).toBe(200);
    expect(convsRes.body.data).toHaveLength(1);

    mockQuery.mockResolvedValueOnce({ rows: [{ id: userA, full_name: 'Ana', role: 'student', school_name: 'Sistemas' }] });
    const searchRes = await request(app).get('/api/v1/chat/users?q=An').set('Authorization', 'Bearer tok');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data).toHaveLength(1);
  });
});

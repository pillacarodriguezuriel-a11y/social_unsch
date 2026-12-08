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

import http from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import WebSocket from 'ws';
import { pool } from '../../src/config/database';
import { verifyAccessToken, TokenPayload } from '../../src/config/jwt';
import { createTestApp } from '../helpers/test-app';
import { attachChatWebSocket } from '../../src/modules/chat/chat.ws';
import { ChatRealtimeHub } from '../../src/shared/realtime/chat-hub';
import { ChatService } from '../../src/modules/chat/chat.service';
import { ChatRepository } from '../../src/modules/chat/chat.repository';
import { MediaService } from '../../src/modules/media/media.service';
import { MediaRepository } from '../../src/modules/media/media.repository';
import { defaultMemoryStorage, MemoryStorageProvider } from '../../src/shared/storage/storage.provider';
import { FeedExtrasService } from '../../src/modules/feed/feed.extras';
import { MarketplaceService } from '../../src/modules/marketplace/marketplace.service';
import { createMarketplaceItemSchema } from '../../src/modules/marketplace/marketplace.validators';
import { WikiService } from '../../src/modules/wiki/wiki.service';
import { CarpoolingService } from '../../src/modules/carpooling/carpooling.service';
import { MatchmakingService } from '../../src/modules/matchmaking/matchmaking.service';
import { AppError } from '../../src/shared/errors/AppError';
import { parseOptionalPositiveInt, parseOptionalString, rateLimitKeyByUser } from '../../src/shared/utils/query';
import { computeDeterministicAffinity } from '../../src/shared/utils/skills';
import { inspectBinaryFile } from '../../src/shared/storage/file-inspector';
import { buildSignedMediaContentPath } from '../../src/shared/storage/media-urls';
import { createChatRouter } from '../../src/modules/chat/chat.routes';
import { createMediaRouter } from '../../src/modules/media/media.routes';
import { createMarketplaceRouter } from '../../src/modules/marketplace/marketplace.routes';
import { createWikiRouter } from '../../src/modules/wiki/wiki.routes';

const mockQuery = pool.query as jest.Mock;
const mockConnect = pool.connect as jest.Mock;
const mockVerify = verifyAccessToken as jest.Mock;

const u1 = '11111111-1111-4111-8111-111111111111';
const u2 = '22222222-2222-4222-8222-222222222222';
const c1 = '33333333-3333-4333-8333-333333333333';
const id1 = '44444444-4444-4444-8444-444444444444';
const id2 = '55555555-5555-4555-8555-555555555555';

const authToken = (uid: string): TokenPayload => ({
  jti: `j-${uid}`,
  user_id: uid,
  role: 'student',
  school_id: 20,
  has_accepted_terms: true,
  facultad_id: 5,
  escuela_id: 20,
  ciclo: 6,
});

function makePng(): Buffer {
  const b = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(64, 16);
  b.writeUInt32BE(64, 20);
  return b;
}

describe('Deep Branch Coverage across Chat, Media, Feed, Marketplace, Wiki, Carpooling, Matchmaking', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('exercises ChatService & ChatRepository remaining branches', async () => {
    const repo = new ChatRepository();
    const hub = new ChatRealtimeHub();
    const chat = new ChatService(repo, hub);

    // assertParticipant 404
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(chat.assertParticipant(c1, u1)).rejects.toMatchObject({ statusCode: 404 });

    // carpooling missing ref / marketplace missing ref / marketplace unauthorized
    mockQuery.mockResolvedValueOnce({ rows: [{ id: u2 }] }).mockResolvedValueOnce({ rows: [] });
    await expect(chat.startConversation({ requesterId: u1, peerUserId: u2, origin: 'carpooling' })).rejects.toMatchObject({ statusCode: 400 });

    mockQuery.mockResolvedValueOnce({ rows: [{ id: u2 }] }).mockResolvedValueOnce({ rows: [] });
    await expect(chat.startConversation({ requesterId: u1, peerUserId: u2, origin: 'marketplace' })).rejects.toMatchObject({ statusCode: 400 });

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: u2 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(chat.startConversation({ requesterId: u1, peerUserId: u2, origin: 'marketplace', referenceId: id1 })).rejects.toMatchObject({ statusCode: 403 });

    // matchmaking active + introMessage sent
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: u2 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'm1' }] }); // hasActiveMatchmakingMatch
    const cl1 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(cl1);
    cl1.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: c1 }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        rows: [{ id: id1, conversation_id: c1, origin: 'matchmaking', reference_id: '', requester_id: u1, recipient_id: u2, status: 'active', intro_messages_used: 0 }],
      })
      .mockResolvedValueOnce(undefined);
    // sendMessage inside startConversation
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: u1, user_high_id: u2 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: id1, conversation_id: c1, origin: 'matchmaking', reference_id: '', requester_id: u1, recipient_id: u2, status: 'active', intro_messages_used: 0 }],
      })
      .mockResolvedValueOnce({ rows: [{ id: 'm1' }] }); // stillMatched
    const cl2 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(cl2);
    cl2.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id2, conversation_id: c1, sender_id: u1, origin: 'matchmaking', reference_id: null, body: 'Hola', client_message_id: null, created_at: new Date() }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    const started = await chat.startConversation({
      requesterId: u1,
      peerUserId: u2,
      origin: 'matchmaking',
      introMessage: 'Hola',
    });
    expect(started.initial_message?.id).toBe(id2);

    // respondToContext 404, 403, 409, race null
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(chat.respondToContext(id1, u2, 'accept')).rejects.toMatchObject({ statusCode: 404 });
    mockQuery.mockResolvedValueOnce({ rows: [{ id: id1, recipient_id: u1, status: 'pending' }] });
    await expect(chat.respondToContext(id1, u2, 'accept')).rejects.toMatchObject({ statusCode: 403 });
    mockQuery.mockResolvedValueOnce({ rows: [{ id: id1, recipient_id: u2, status: 'active' }] });
    await expect(chat.respondToContext(id1, u2, 'reject')).rejects.toMatchObject({ statusCode: 409 });
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: id1, recipient_id: u2, status: 'pending' }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(chat.respondToContext(id1, u2, 'reject')).rejects.toMatchObject({ statusCode: 409 });

    // sendMessage: no contexts, pending intro > 300 chars, pending intro happy path, CHAT_INTRO_LIMIT_REACHED, 23505 race
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: u1, user_high_id: u2 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(chat.sendMessage({ conversationId: c1, senderId: u1, body: 'x' })).rejects.toMatchObject({ statusCode: 403 });

    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: u1, user_high_id: u2 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: id1, conversation_id: c1, origin: 'profile', reference_id: '', requester_id: u1, recipient_id: u2, status: 'pending', intro_messages_used: 0 }],
      });
    await expect(chat.sendMessage({ conversationId: c1, senderId: u1, body: 'a'.repeat(305) })).rejects.toMatchObject({ statusCode: 400 });

    // Pending intro ok + CHAT_INTRO_LIMIT_REACHED
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: u1, user_high_id: u2 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: id1, conversation_id: c1, origin: 'profile', reference_id: '', requester_id: u1, recipient_id: u2, status: 'pending', intro_messages_used: 0 }],
      });
    const clIntroFail = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clIntroFail);
    clIntroFail.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [] }) // UPDATE intro returned 0 rows -> CHAT_INTRO_LIMIT_REACHED
      .mockResolvedValueOnce(undefined);
    await expect(chat.sendMessage({ conversationId: c1, senderId: u1, body: 'Hola' })).rejects.toMatchObject({ statusCode: 403, errorCode: 'ERR_CHAT_REQUEST_PENDING' });

    // 23505 idempotent race recovery in insertMessageTransaction
    const clRace = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clRace);
    clRace.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce({ code: '23505' })
      .mockResolvedValueOnce(undefined);
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: id2, conversation_id: c1, sender_id: u1, origin: 'profile', reference_id: null, body: 'hi', client_message_id: 'k1', created_at: new Date() }],
    });
    const raced = await repo.insertMessageTransaction({
      conversationId: c1,
      senderId: u1,
      recipientId: u2,
      origin: 'profile',
      referenceId: null,
      body: 'hi',
      clientMessageId: 'k1',
    });
    expect(raced.deduplicated).toBe(true);

    // listMessages backward cursor with hasMore
    mockQuery
      .mockResolvedValueOnce({ rows: [{ user_low_id: u1, user_high_id: u2 }] })
      .mockResolvedValueOnce({
        rows: [
          { id: id2, conversation_id: c1, sender_id: u1, origin: 'profile', reference_id: null, body: 'm2', client_message_id: null, created_at: new Date() },
          { id: id1, conversation_id: c1, sender_id: u2, origin: 'profile', reference_id: null, body: 'm1', client_message_id: null, created_at: new Date() },
        ],
      });
    const paged = await chat.listMessages({
      conversationId: c1,
      userId: u1,
      limit: 1,
      beforeCreatedAt: new Date().toISOString(),
      beforeId: id2,
    });
    expect(paged.has_more).toBe(true);
    expect(paged.next_cursor?.id).toBe(id2);
  });

  it('exercises Chat WebSocket error/origin/header/rate-limit/unsubscribe branches', async () => {
    const server = http.createServer();
    const hub = new ChatRealtimeHub();
    const mockSvc: any = {
      assertParticipant: jest.fn().mockResolvedValue({ peerUserId: u2 }),
      sendMessage: jest.fn().mockRejectedValue(new AppError('Bloqueado', 403, 'ERR_CHAT_BLOCKED')),
    };
    const gw = attachChatWebSocket(server, {
      chatService: mockSvc,
      realtimeHub: hub,
      allowedOrigins: ['https://allowed.unsch.edu.pe'],
      verifyToken: (t: string) => {
        if (t === 'bad') throw new Error('bad');
        if (t === 'noterms') return { ...authToken(u1), has_accepted_terms: false };
        return { ...authToken(u1), exp: Math.floor(Date.now() / 1000) + 300 };
      },
    });
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as AddressInfo).port;

    // Disallowed origin -> 4403
    const wsBadOrigin = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`, {
      headers: { origin: 'https://evil.example' },
    });
    const badCode = await new Promise<number>((r) => wsBadOrigin.once('close', (c) => r(c)));
    expect(badCode).toBe(4403);

    // Header auth with unaccepted terms -> 4403
    const wsNoTerms = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`, {
      headers: { origin: 'https://allowed.unsch.edu.pe', authorization: 'Bearer noterms' },
    });
    const noTermsCode = await new Promise<number>((r) => wsNoTerms.once('close', (c) => r(c)));
    expect(noTermsCode).toBe(4403);

    // Valid header auth -> test invalid JSON, missing type, bad subscribe UUID, unsubscribe, failed send, unknown type
    const wsOk = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`, {
      headers: { origin: 'https://allowed.unsch.edu.pe', authorization: 'Bearer good' },
    });
    const received: any[] = [];
    wsOk.on('message', (d) => received.push(JSON.parse(d.toString())));
    await new Promise((r) => wsOk.once('open', r));
    await new Promise((r) => setTimeout(r, 40));

    wsOk.send('not-json');
    wsOk.send(JSON.stringify({}));
    wsOk.send(JSON.stringify({ type: 'subscribe', conversation_id: 'not-uuid' }));
    wsOk.send(JSON.stringify({ type: 'unsubscribe', conversation_id: c1 }));
    wsOk.send(JSON.stringify({ type: 'message.send', conversation_id: 'not-uuid', body: '' }));
    wsOk.send(JSON.stringify({ type: 'message.send', conversation_id: c1, body: 'hola', client_message_id: 'cm1' }));
    wsOk.send(JSON.stringify({ type: 'unknown.event' }));
    await new Promise((r) => setTimeout(r, 80));

    expect(received.some((m) => m.type === 'auth.ok')).toBe(true);
    expect(received.some((m) => m.code === 'ERR_CHAT_BLOCKED')).toBe(true);

    // Unauthenticated frame before auth -> closes 4401
    const wsUnauth = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`, {
      headers: { origin: 'https://allowed.unsch.edu.pe' },
    });
    await new Promise((r) => wsUnauth.once('open', r));
    const unauthClose = new Promise<number>((r) => wsUnauth.once('close', (c) => r(c)));
    wsUnauth.send(JSON.stringify({ type: 'subscribe', conversation_id: c1 }));
    expect(await unauthClose).toBe(4401);

    wsOk.close();
    await gw.close();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('exercises MediaService, MediaController, FeedExtras, Marketplace, Wiki, Carpooling & Matchmaking remaining branches', async () => {
    const app = createTestApp({ rateLimitEnabled: true });
    mockVerify.mockReturnValue(authToken(u1));

    // Exercise MediaController GET /quota, GET /:id/url, GET /:id/content with Bearer
    mockQuery.mockResolvedValueOnce({ rows: [{ user_bytes: '0', global_bytes: '0' }] });
    expect((await request(app).get('/api/v1/media/quota').set('Authorization', 'Bearer t')).status).toBe(200);

    mockQuery.mockResolvedValueOnce({
      rows: [{ id: id1, bucket: 'b', object_key: 'k', mime_type: 'image/png', size_bytes: 32, original_filename: 'a.png', status: 'ready' }],
    });
    expect((await request(app).get(`/api/v1/media/${id1}/url`).set('Authorization', 'Bearer t')).status).toBe(200);

    // MediaService direct branches: > maxForPurpose, GLOBAL_QUOTA_EXCEEDED, 404/failed/storage-down/race on upload
    const badStorage = {
      driverName: 'memory' as const,
      putObject: jest.fn().mockRejectedValue(new Error('disk full')),
      getObject: jest.fn(),
      createSignedDownloadUrl: jest.fn().mockResolvedValue(null),
      deleteObject: jest.fn().mockResolvedValue(undefined),
    };
    const ms = new MediaService(new MediaRepository(), badStorage);
    await expect(
      ms.reserveUpload({ ownerId: u1, purpose: 'feed_image', originalFilename: 'x.png', declaredSizeBytes: 5 * 1024 * 1024 })
    ).rejects.toMatchObject({ statusCode: 413 });

    const clGlob = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clGlob);
    clGlob.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ user_bytes: '0', global_bytes: String(900 * 1024 * 1024) }] })
      .mockResolvedValueOnce(undefined);
    await expect(
      ms.reserveUpload({ ownerId: u1, purpose: 'feed_image', originalFilename: 'x.png', declaredSizeBytes: 100 })
    ).rejects.toMatchObject({ statusCode: 507 });

    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(ms.uploadAndFinalize({ mediaId: id1, ownerId: u1, buffer: makePng() })).rejects.toMatchObject({ statusCode: 404 });

    mockQuery.mockResolvedValueOnce({ rows: [{ id: id1, owner_id: u1, status: 'failed' }] });
    await expect(ms.uploadAndFinalize({ mediaId: id1, ownerId: u1, buffer: makePng() })).rejects.toMatchObject({ statusCode: 409 });

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: id1, owner_id: u1, purpose: 'feed_image', bucket: 'b', object_key: 'k', original_filename: 'a.png', status: 'pending' }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(ms.uploadAndFinalize({ mediaId: id1, ownerId: u1, buffer: makePng() })).rejects.toMatchObject({ statusCode: 502 });

    // FeedExtras enrichPosts with real rows + unlike toggle
    const feed = new FeedExtrasService(pool as any);
    mockQuery
      .mockResolvedValueOnce({ rows: [{ post_id: id1, id: id2, mime_type: 'image/png', size_bytes: 50, width: 10, height: 10, original_filename: 'a.png' }] })
      .mockResolvedValueOnce({ rows: [{ post_id: id1, likes_count: 2, liked_by_me: true }] })
      .mockResolvedValueOnce({ rows: [{ post_id: id1, comments_count: 3 }] });
    const enriched = await feed.enrichPosts([{ id: id1, content: 'hi' }], u1);
    expect(enriched[0].attachments).toHaveLength(1);
    expect(enriched[0].likes_count).toBe(2);
    expect(enriched[0].comments_count).toBe(3);

    // Marketplace validator barter with price_cents + service filters & errors
    expect(
      createMarketplaceItemSchema.safeParse({
        title: 'Libro',
        description: 'Descripción suficientemente larga',
        category: 'Libros / Copias',
        condition: 'used',
        is_barter: true,
        price_cents: 1000,
        delivery_location: 'Pabellón W',
      }).success
    ).toBe(false);

    const mp = new MarketplaceService();
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect((await mp.listItems({ status: 'available', condition: 'new', sellerId: u1, q: 'x' })).data).toEqual([]);

    const clMp = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clMp);
    clMp.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(undefined);
    await expect(mp.deleteItem(id1, u1)).rejects.toMatchObject({ statusCode: 404 });

    // WikiService filters, third-party duplicate hash (0 credits without leaking), unvote, delete 403/404
    const wiki = new WikiService();
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ credits_balance: 5 }] });
    await wiki.listFiles(u1, { facultyId: 5, schoolId: 20, academicCycle: 3, materialType: 'examen', mine: true, q: 'bd' });

    const clWikiDup3rd = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clWikiDup3rd);
    clWikiDup3rd.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: 20, faculty_id: 5 }] })
      .mockResolvedValueOnce({
        rows: [{ id: id2, owner_id: u1, purpose: 'wiki_document', status: 'ready', mime_type: 'application/pdf', size_bytes: 50, original_filename: 'a.pdf', sha256_hash: 'h1' }],
      })
      .mockResolvedValueOnce({ rows: [{ owner_id: u2 }] }) // uploaded by someone else -> 0 bonus, no leak
      .mockResolvedValueOnce({ rows: [{ id: id1 }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ credits_balance: 5 }] })
      .mockResolvedValueOnce(undefined);
    const dup3rd = await wiki.createFile({
      ownerId: u1,
      media_object_id: id2,
      title: 'Aporte similar',
      description: '',
      course_name: 'BD',
      school_id: 20,
      academic_cycle: 5,
      material_type: 'apuntes',
      credit_cost: 0,
    });
    expect(dup3rd.credits_awarded).toBe(0);
    expect(dup3rd.message).not.toContain(u2);

    // CarpoolingService error mappings & populated driver trips/bookings
    const cp = new CarpoolingService();
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: id1, driver_id: u1, price_soles: '2.00' }] })
      .mockResolvedValueOnce({ rows: [{ id: id2, route_id: id1, passenger_id: u2, status: 'SEAT_REQUESTED' }] });
    expect((await cp.getDriverTrips(u1))[0].requests).toHaveLength(1);

    mockQuery.mockResolvedValueOnce({ rows: [{ request_id: id2, route_id: id1, price_soles: '1.50' }] });
    expect((await cp.getPassengerBookings(u2))[0].price_soles).toBe(1.5);

    const clRej403 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clRej403);
    clRej403.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [{ id: id1, driver_id: u2 }] }).mockResolvedValueOnce(undefined);
    await expect(cp.rejectSeat(id1, u1, u2)).rejects.toMatchObject({ statusCode: 403 });

    const clCancel404 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clCancel404);
    clCancel404.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(undefined);
    await expect(cp.cancelPassengerBooking(id1, u2)).rejects.toMatchObject({ statusCode: 404 });

    const clUpdClosed = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clUpdClosed);
    clUpdClosed.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id1, driver_id: u1, status: 'completed' }] })
      .mockResolvedValueOnce(undefined);
    await expect(cp.updateTripStatus(id1, u1, 'cancelled')).rejects.toMatchObject({ statusCode: 400 });

    // MatchmakingService closeMatch 404 + faculty-only resolve
    const mm = new MatchmakingService();
    const clMm404 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clMm404);
    clMm404.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(undefined);
    await expect(mm.closeMatch(id1, u1, 'unmatched')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('covers query helpers, router defaults, and rate-limited route keys', async () => {
    expect(parseOptionalString(undefined)).toBeUndefined();
    expect(parseOptionalString('')).toBeUndefined();
    expect(parseOptionalString('abc')).toBe('abc');
    expect(parseOptionalPositiveInt(undefined)).toBeUndefined();
    expect(parseOptionalPositiveInt('', 5)).toBe(5);
    expect(parseOptionalPositiveInt('0', 5)).toBe(5);
    expect(parseOptionalPositiveInt('-2')).toBeUndefined();
    expect(parseOptionalPositiveInt('12', 5)).toBe(12);
    expect(rateLimitKeyByUser('p')({ ip: '127.0.0.1' } as any)).toBe('p:127.0.0.1');
    expect(rateLimitKeyByUser('p')({ user: { user_id: u1 }, ip: '127.0.0.1' } as any)).toBe(`p:${u1}`);

    // Default router constructors (options omitted)
    expect(createChatRouter()).toBeDefined();
    expect(createMediaRouter()).toBeDefined();
    expect(createMarketplaceRouter()).toBeDefined();
    expect(createWikiRouter()).toBeDefined();

    // Hit rate-limited endpoints on test app with rateLimitEnabled: true
    const app = createTestApp({ rateLimitEnabled: true });
    mockVerify.mockReturnValue(authToken(u1));

    await request(app).post('/api/v1/chat/conversations').set('Authorization', 'Bearer t').send({});
    await request(app).post(`/api/v1/chat/conversations/${c1}/messages`).set('Authorization', 'Bearer t').send({});
    await request(app).post('/api/v1/chat/reports').set('Authorization', 'Bearer t').send({});
    await request(app).post('/api/v1/media/reserve').set('Authorization', 'Bearer t').send({});
    await request(app).post('/api/v1/marketplace').set('Authorization', 'Bearer t').send({});
    await request(app).post('/api/v1/wiki/files').set('Authorization', 'Bearer t').send({});
  });

  it('covers WikiService full error, download, metadata, delete and vote branches', async () => {
    const wiki = new WikiService();

    // getCreditsSummary with empty user row
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    expect((await wiki.getCreditsSummary(u1)).credits_balance).toBe(0);

    // listFiles with populated row (null size, null counts)
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: id1,
            owner_id: u1,
            owner_name: 'Ana',
            faculty_id: 5,
            faculty_name: 'FIEE',
            school_id: 20,
            school_name: 'Sistemas',
            course_name: 'BD',
            academic_cycle: 5,
            material_type: 'apuntes',
            title: 'Guía',
            description: null,
            tags: null,
            mime_type: 'application/pdf',
            file_size_bytes: null,
            original_filename: 'g.pdf',
            votes_count: null,
            credit_cost: null,
            status: 'FILE_PUBLISHED',
            created_at: new Date(),
            updated_at: new Date(),
            voted_by_me: false,
            downloaded_this_semester: false,
            total_count: undefined,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });
    const listed = await wiki.listFiles(u1, { q: '   ' });
    expect(listed.data[0].file_size_bytes).toBeNull();
    expect(listed.pagination.total).toBe(1);

    const baseCreate = {
      ownerId: u1,
      media_object_id: id2,
      title: 'Título',
      description: 'Desc',
      course_name: 'BD',
      school_id: 20,
      academic_cycle: 5,
      material_type: 'apuntes',
      credit_cost: 1,
    };

    const runCreateExpect = async (queries: any[], status: number, extra: any = {}) => {
      const cl = { query: jest.fn(), release: jest.fn() };
      mockConnect.mockResolvedValueOnce(cl);
      for (const q of queries) cl.query.mockResolvedValueOnce(q);
      cl.query.mockResolvedValueOnce(undefined); // ROLLBACK
      await expect(wiki.createFile({ ...baseCreate, ...extra })).rejects.toMatchObject({ statusCode: status });
    };

    // school 400
    await runCreateExpect([undefined, { rows: [] }], 400);
    // faculty mismatch 400
    await runCreateExpect([undefined, { rows: [{ id: 20, faculty_id: 5 }] }], 400, { faculty_id: 9 });
    // media 404
    await runCreateExpect([undefined, { rows: [{ id: 20, faculty_id: 5 }] }, { rows: [] }], 404);
    // media 403
    await runCreateExpect(
      [undefined, { rows: [{ id: 20, faculty_id: 5 }] }, { rows: [{ id: id2, owner_id: u2, purpose: 'wiki_document', status: 'ready' }] }],
      403
    );
    // media wrong purpose 400
    await runCreateExpect(
      [undefined, { rows: [{ id: 20, faculty_id: 5 }] }, { rows: [{ id: id2, owner_id: u1, purpose: 'feed_image', status: 'ready' }] }],
      400
    );
    // media not ready 400
    await runCreateExpect(
      [undefined, { rows: [{ id: 20, faculty_id: 5 }] }, { rows: [{ id: id2, owner_id: u1, purpose: 'wiki_document', status: 'pending' }] }],
      400
    );

    // createFile with null sha256 + reward ON CONFLICT returning 0 rows + empty balance
    const clNoHash = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clNoHash);
    clNoHash.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: 20, faculty_id: 5 }] })
      .mockResolvedValueOnce({
        rows: [{ id: id2, owner_id: u1, purpose: 'wiki_document', status: 'ready', mime_type: 'application/pdf', size_bytes: 100, original_filename: 'a.pdf', sha256_hash: null }],
      })
      .mockResolvedValueOnce({ rows: [{ id: id1 }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [] }) // logRes ON CONFLICT DO NOTHING
      .mockResolvedValueOnce({ rows: [] }) // balRes empty
      .mockResolvedValueOnce(undefined);
    const createdNoReward = await wiki.createFile({ ...baseCreate, tags: 'sql' });
    expect(createdNoReward.credits_awarded).toBe(0);
    expect(createdNoReward.credits_balance).toBe(0);

    // downloadFile: 404 not found, 404 missing media_object_id, idempotent hit, 23505 race retry, generic error
    const clDl404 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clDl404);
    clDl404.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(undefined);
    await expect(wiki.downloadFile(id1, u1)).rejects.toMatchObject({ statusCode: 404 });

    const clDlNoMedia = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clDlNoMedia);
    clDlNoMedia.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id1, owner_id: u2, title: 'T', media_object_id: null }] })
      .mockResolvedValueOnce(undefined);
    await expect(wiki.downloadFile(id1, u1)).rejects.toMatchObject({ statusCode: 404 });

    // Idempotent hit with null filename/mime/balance
    const clDlIdem = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clDlIdem);
    clDlIdem.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        rows: [{ id: id1, owner_id: u2, title: 'Doc', media_object_id: id2, original_filename: null, mime_type: null, sha256_hash: null, credit_cost: 1 }],
      })
      .mockResolvedValueOnce({ rows: [{ credits_charged: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce(undefined);
    const dlIdem = await wiki.downloadFile(id1, u1, 'k-idem');
    expect(dlIdem.deduplicated).toBe(true);
    expect(dlIdem.original_filename).toBe('Doc.bin');

    // 23505 concurrent race on downloadFile -> retries cleanly
    const clDlRace1 = { query: jest.fn(), release: jest.fn() };
    const clDlRace2 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clDlRace1).mockResolvedValueOnce(clDlRace2);
    clDlRace1.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        rows: [{ id: id1, owner_id: u2, title: 'Doc', media_object_id: id2, original_filename: 'a.pdf', mime_type: 'application/pdf', sha256_hash: 'h', credit_cost: 1 }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce({ code: '23505' })
      .mockResolvedValueOnce(undefined);
    clDlRace2.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        rows: [{ id: id1, owner_id: u2, title: 'Doc', media_object_id: id2, original_filename: 'a.pdf', mime_type: 'application/pdf', sha256_hash: 'h', credit_cost: 1 }],
      })
      .mockResolvedValueOnce({ rows: [{ credits_charged: 1 }] })
      .mockResolvedValueOnce({ rows: [{ credits_balance: 4 }] })
      .mockResolvedValueOnce(undefined);
    const dlRaced = await wiki.downloadFile(id1, u1, 'k-race');
    expect(dlRaced.deduplicated).toBe(true);
    expect(dlRaced.credits_charged).toBe(1);

    // updateFileMetadata: 404, 403, partial patch with all undefined fields
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(wiki.updateFileMetadata(id1, u1, { title: 'X' })).rejects.toMatchObject({ statusCode: 404 });
    mockQuery.mockResolvedValueOnce({ rows: [{ id: id1, owner_id: u2 }] });
    await expect(wiki.updateFileMetadata(id1, u1, { title: 'X' })).rejects.toMatchObject({ statusCode: 403 });
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: id1, owner_id: u1, title: 'T', description: 'D', course_name: 'C', academic_cycle: 3, material_type: 'apuntes', credit_cost: 1, tags: 'x' }],
      })
      .mockResolvedValueOnce({ rows: [{ id: id1, title: 'T' }] });
    await wiki.updateFileMetadata(id1, u1, {});

    // deleteFile: 404, 403
    const clDel404 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clDel404);
    clDel404.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(undefined);
    await expect(wiki.deleteFile(id1, u1)).rejects.toMatchObject({ statusCode: 404 });

    const clDel403 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clDel403);
    clDel403.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [{ id: id1, owner_id: u2, is_visible: true }] }).mockResolvedValueOnce(undefined);
    await expect(wiki.deleteFile(id1, u1)).rejects.toMatchObject({ statusCode: 403 });

    // toggleVote: 404 and unvote (rowCount = 1)
    const clV404 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clV404);
    clV404.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(undefined);
    await expect(wiki.toggleVote(id1, u1)).rejects.toMatchObject({ statusCode: 404 });

    const clUnvote = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clUnvote);
    clUnvote.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id1 }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);
    const unvoted = await wiki.toggleVote(id1, u1);
    expect(unvoted).toEqual({ voted: false, votes_count: 0 });
  });

  it('covers MarketplaceService full branches (pavilion, media errors, barter, update, delete, report)', async () => {
    const mp = new MarketplaceService();

    // listItems with populated barter row (price_cents: null, total_count undefined) + photo attachment
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: id1,
            seller_id: u1,
            title: 'Calculadora',
            description: 'En buen estado',
            category: 'Electrónica',
            condition: 'used',
            price_cents: null,
            currency: 'PEN',
            is_barter: true,
            delivery_location: 'Pabellón W',
            delivery_pavilion_code: null,
            status: 'available',
            created_at: new Date(),
            updated_at: new Date(),
            seller_name: 'Ana',
            seller_role: 'student',
            seller_school: 'Sistemas',
            total_count: undefined,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ item_id: id1, id: id2, mime_type: 'image/png', width: 100, height: 100, original_filename: 'c.png' }],
      });
    const listRes = await mp.listItems({ q: '   ' });
    expect(listRes.data[0].price_cents).toBeNull();
    expect(listRes.data[0].photos).toHaveLength(1);

    const baseItem = {
      sellerId: u1,
      title: 'Libro',
      description: 'Buen estado',
      category: 'Libros',
      condition: 'used' as const,
      is_barter: true,
      price_cents: null,
      currency: 'PEN' as const,
      delivery_location: 'Biblioteca',
      delivery_pavilion_code: 'W',
      media_ids: [id2],
    };

    const runMpCreate = async (queries: any[], status: number) => {
      const cl = { query: jest.fn(), release: jest.fn() };
      mockConnect.mockResolvedValueOnce(cl);
      for (const q of queries) cl.query.mockResolvedValueOnce(q);
      cl.query.mockResolvedValueOnce(undefined);
      await expect(mp.createItem(baseItem)).rejects.toMatchObject({ statusCode: status });
    };

    // invalid pavilion 400
    await runMpCreate([undefined, { rows: [] }], 400);
    // media 404
    await runMpCreate([undefined, { rows: [{ code: 'W' }] }, { rows: [] }], 404);
    // media 403
    await runMpCreate([undefined, { rows: [{ code: 'W' }] }, { rows: [{ id: id2, owner_id: u2, purpose: 'marketplace_image', status: 'ready' }] }], 403);
    // media wrong purpose 400
    await runMpCreate([undefined, { rows: [{ code: 'W' }] }, { rows: [{ id: id2, owner_id: u1, purpose: 'feed_image', status: 'ready' }] }], 400);
    // media not ready 400
    await runMpCreate([undefined, { rows: [{ code: 'W' }] }, { rows: [{ id: id2, owner_id: u1, purpose: 'marketplace_image', status: 'pending' }] }], 400);

    // updateItem: 404, 403, switch barter->paid without price 400, valid barter update with pavilion patch
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(mp.updateItem(id1, u1, { title: 'N' })).rejects.toMatchObject({ statusCode: 404 });

    mockQuery.mockResolvedValueOnce({ rows: [{ id: id1, seller_id: u2, is_barter: false, price_cents: 1000 }] });
    await expect(mp.updateItem(id1, u1, { title: 'N' })).rejects.toMatchObject({ statusCode: 403 });

    mockQuery.mockResolvedValueOnce({ rows: [{ id: id1, seller_id: u1, is_barter: true, price_cents: null }] });
    await expect(mp.updateItem(id1, u1, { is_barter: false })).rejects.toMatchObject({ statusCode: 400 });

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: id1, seller_id: u1, title: 'T', description: 'D', category: 'C', condition: 'used', is_barter: false, price_cents: 1500, currency: 'PEN', delivery_location: 'L', delivery_pavilion_code: 'W', status: 'available' }],
      })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id1, seller_id: u1, price_cents: null, is_barter: true }] })
      .mockResolvedValueOnce({ rows: [] });
    const upd = await mp.updateItem(id1, u1, { is_barter: true, delivery_pavilion_code: null, status: 'reserved' });
    expect(upd.is_barter).toBe(true);

    // deleteItem 403
    const clDel403 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clDel403);
    clDel403.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [{ id: id1, seller_id: u2, is_visible: true }] }).mockResolvedValueOnce(undefined);
    await expect(mp.deleteItem(id1, u1)).rejects.toMatchObject({ statusCode: 403 });

    // reportItem 404 + happy path without details
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(mp.reportItem(id1, u2, 'spam')).rejects.toMatchObject({ statusCode: 404 });

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: id1, seller_id: u1 }] })
      .mockResolvedValueOnce({ rows: [{ id: id2, status: 'open', created_at: new Date() }] });
    expect((await mp.reportItem(id1, u2, 'spam')).status).toBe('open');
  });

  it('covers FeedExtras, CarpoolingService, MediaService/Controller, ChatWS & FileInspector branches', async () => {
    // FeedExtras
    const feed = new FeedExtrasService(pool as any);
    expect(await feed.enrichPosts([], u1)).toEqual([]);
    expect(await feed.enrichPosts([{ content: 'no-id' }])).toEqual([{ content: 'no-id' }]);

    const runFeedCreate = async (queries: any[], status: number) => {
      const cl = { query: jest.fn(), release: jest.fn() };
      mockConnect.mockResolvedValueOnce(cl);
      for (const q of queries) cl.query.mockResolvedValueOnce(q);
      cl.query.mockResolvedValueOnce(undefined);
      await expect(
        feed.createRichPost({ userId: u1, content: 'x', facultyId: 5, schoolId: 20, mediaIds: [id2] })
      ).rejects.toMatchObject({ statusCode: status });
    };
    await runFeedCreate([undefined, { rows: [] }], 404);
    await runFeedCreate([undefined, { rows: [{ id: id2, owner_id: u2, purpose: 'feed_image', status: 'ready' }] }], 403);
    await runFeedCreate([undefined, { rows: [{ id: id2, owner_id: u1, purpose: 'wiki_document', status: 'ready' }] }], 400);
    await runFeedCreate([undefined, { rows: [{ id: id2, owner_id: u1, purpose: 'feed_image', status: 'pending' }] }], 400);

    // Feed 23505 client_request_id race recovery
    const clFeedRace = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clFeedRace);
    clFeedRace.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce({ code: '23505' })
      .mockResolvedValueOnce(undefined);
    mockQuery.mockResolvedValueOnce({ rows: [{ id: id1 }] });
    expect(
      await feed.createRichPost({ userId: u1, content: 'hola', facultyId: 5, schoolId: 20, mediaIds: [], clientRequestId: 'cr1' })
    ).toEqual({ postId: id1, deduplicated: true });

    // Feed deletePost 404 / 403 + toggleReaction unlike + addComment fallback author
    const clFd404 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clFd404);
    clFd404.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(undefined);
    await expect(feed.deletePost(id1, u1)).rejects.toMatchObject({ statusCode: 404 });

    const clFd403 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clFd403);
    clFd403.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [{ id: id1, user_id: u2, is_visible: true }] }).mockResolvedValueOnce(undefined);
    await expect(feed.deletePost(id1, u1)).rejects.toMatchObject({ statusCode: 403 });

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: id1 }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [] });
    expect(await feed.toggleReaction(id1, u1)).toEqual({ liked: false, likes_count: 0 });

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: id1 }] })
      .mockResolvedValueOnce({ rows: [{ id: id2, post_id: id1, user_id: u1, content: 'c', created_at: new Date() }] })
      .mockResolvedValueOnce({ rows: [] });
    const comm = await feed.addComment(id1, u1, 'c');
    expect(comm.author_name).toBe('Comunidad UNSCH');

    // CarpoolingService remaining error mappings
    const cp = new CarpoolingService();
    await expect(
      cp.createTrip(u1, {
        origin_district: 'Ayacucho',
        destination: 'Campus',
        departure_time: 'not-a-date',
        available_seats: 2,
        price_soles: 2,
        driver_alias: 'Auto',
      })
    ).rejects.toMatchObject({ statusCode: 400 });

    // getTripDetail as driver (no myRequest query) & as passenger with request
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: id1, driver_id: u1, origin_district: 'A', destination: 'B', departure_time: new Date(), available_seats: 2, price_soles: '2.00', driver_alias: 'X' }],
    });
    expect((await cp.getTripDetail(id1, u1)).is_driver).toBe(true);

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: id1, driver_id: u1, origin_district: 'A', destination: 'B', departure_time: new Date(), available_seats: 2, price_soles: '2.00', driver_alias: 'X', status: 'active', notes: 'n' }],
      })
      .mockResolvedValueOnce({ rows: [{ id: id2, status: 'SEAT_REQUESTED', created_at: new Date() }] });
    expect((await cp.getTripDetail(id1, u2)).my_request?.id).toBe(id2);

    // confirmSeat TRIP_CLOSED & TRIP_EXPIRED
    const clCpClosed = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clCpClosed);
    clCpClosed.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id1, driver_id: u1, status: 'cancelled', available_seats: 2, departure_time: new Date(Date.now() + 60000) }] })
      .mockResolvedValueOnce(undefined);
    await expect(cp.confirmSeat(id1, u1, u2)).rejects.toMatchObject({ statusCode: 400, errorCode: 'ERR_CARPOOLING_TRIP_CLOSED' });

    const clCpExp = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clCpExp);
    clCpExp.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id1, driver_id: u1, status: 'active', available_seats: 2, departure_time: new Date(Date.now() - 60000) }] })
      .mockResolvedValueOnce(undefined);
    await expect(cp.confirmSeat(id1, u1, u2)).rejects.toMatchObject({ statusCode: 400, errorCode: 'ERR_CARPOOLING_TRIP_EXPIRED' });

    // rejectSeat ROUTE_NOT_FOUND & REQUEST_NOT_FOUND
    const clRej404 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clRej404);
    clRej404.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(undefined);
    await expect(cp.rejectSeat(id1, u1, u2)).rejects.toMatchObject({ statusCode: 404, errorCode: 'ERR_CARPOOLING_ROUTE_NOT_FOUND' });

    const clRejNoReq = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clRejNoReq);
    clRejNoReq.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id1, driver_id: u1 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce(undefined);
    await expect(cp.rejectSeat(id1, u1, u2)).rejects.toMatchObject({ statusCode: 404, errorCode: 'ERR_CARPOOLING_REQUEST_NOT_FOUND' });

    // cancelPassengerBooking TRIP_CLOSED & REQUEST_NOT_FOUND
    const clCanClosed = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clCanClosed);
    clCanClosed.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id1, status: 'completed' }] })
      .mockResolvedValueOnce(undefined);
    await expect(cp.cancelPassengerBooking(id1, u2)).rejects.toMatchObject({ statusCode: 400, errorCode: 'ERR_CARPOOLING_TRIP_CLOSED' });

    const clCanNoReq = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clCanNoReq);
    clCanNoReq.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id1, status: 'active' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce(undefined);
    await expect(cp.cancelPassengerBooking(id1, u2)).rejects.toMatchObject({ statusCode: 404, errorCode: 'ERR_CARPOOLING_REQUEST_NOT_FOUND' });

    // updateTripStatus ROUTE_NOT_FOUND & NOT_ROUTE_DRIVER
    const clUpd404 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clUpd404);
    clUpd404.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(undefined);
    await expect(cp.updateTripStatus(id1, u1, 'cancelled')).rejects.toMatchObject({ statusCode: 404 });

    const clUpd403 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clUpd403);
    clUpd403.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: id1, driver_id: u2, status: 'active' }] })
      .mockResolvedValueOnce(undefined);
    await expect(cp.updateTripStatus(id1, u1, 'cancelled')).rejects.toMatchObject({ statusCode: 403 });

    // MediaService: markReady race, provider signed URL, readContent 404/attachment, cleanupOrphans, MediaController Bearer & sig fallback
    const mem = new MemoryStorageProvider();
    await mem.putObject('b', 'k1', makePng(), 'image/png');
    const ms = new MediaService(new MediaRepository(), mem);

    // cleanupOrphans: 1 with refs (skipped), 1 cleaned, 1 failed
    const fakeRepo: any = {
      findOrphanCandidates: jest.fn().mockResolvedValue([
        { id: id1, bucket: 'b', object_key: 'k1' },
        { id: id2, bucket: 'b', object_key: 'k2' },
        { id: c1, bucket: 'b', object_key: 'k3' },
      ]),
      countReferences: jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0).mockResolvedValueOnce(0),
      markDeleted: jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('db err')),
    };
    const msOrph = new MediaService(fakeRepo, mem);
    expect(await msOrph.cleanupOrphans()).toEqual({ cleaned: 1, failed: 1 });

    // provider signed URL branch + wiki attachment disposition
    const signedStorage: any = {
      driverName: 'supabase',
      putObject: jest.fn(),
      getObject: jest.fn().mockResolvedValue({ buffer: Buffer.from('%PDF-1.7'), mimeType: 'application/pdf' }),
      createSignedDownloadUrl: jest.fn().mockResolvedValue('https://signed.example/obj'),
      deleteObject: jest.fn().mockResolvedValue(undefined),
    };
    const msSup = new MediaService(new MediaRepository(), signedStorage);
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: id1, owner_id: u1, purpose: 'wiki_document', bucket: 'w', object_key: 'k', mime_type: 'application/pdf', size_bytes: 8, original_filename: 'a.pdf', status: 'ready' }],
    });
    expect((await msSup.resolveSignedUrlById(id1)).url).toBe('https://signed.example/obj');

    mockQuery.mockResolvedValueOnce({
      rows: [{ id: id1, owner_id: u1, purpose: 'wiki_document', bucket: 'w', object_key: 'k', mime_type: 'application/pdf', size_bytes: 8, original_filename: '!!!', status: 'ready' }],
    });
    expect((await msSup.readContent({ mediaId: id1, authenticatedUserId: u1 })).disposition).toBe('attachment');

    // MediaController GET /content with valid Bearer AND invalid Bearer falling back to ?sig=
    await defaultMemoryStorage.putObject('b', 'k1', makePng(), 'image/png');
    const app = createTestApp();
    mockVerify.mockReturnValueOnce(authToken(u1));
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: id1, owner_id: u1, purpose: 'feed_image', bucket: 'b', object_key: 'k1', mime_type: 'image/png', size_bytes: 32, original_filename: '', status: 'ready' }],
    });
    const resBearer = await request(app).get(`/api/v1/media/${id1}/content`).set('Authorization', 'Bearer ok');
    expect(resBearer.status).toBe(200);

    mockVerify.mockImplementationOnce(() => {
      throw new Error('expired');
    });
    const signedPath = buildSignedMediaContentPath(id1, 300).path;
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: id1, owner_id: u1, purpose: 'feed_image', bucket: 'b', object_key: 'k1', mime_type: 'image/png', size_bytes: 32, original_filename: 'f.png', status: 'ready' }],
    });
    const resSigFallback = await request(app).get(signedPath).set('Authorization', 'Bearer bad');
    expect(resSigFallback.status).toBe(200);

    // MediaService: wiki_document reserve, markReady concurrent race (returns null -> deletes uploaded blob)
    const clWikiRes = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clWikiRes);
    clWikiRes.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ user_bytes: '0', global_bytes: '0' }] })
      .mockResolvedValueOnce({ rows: [{ id: id1, purpose: 'wiki_document', status: 'pending' }] })
      .mockResolvedValueOnce(undefined);
    expect(
      (await ms.reserveUpload({ ownerId: u1, purpose: 'wiki_document', originalFilename: 'd.pdf', declaredSizeBytes: 500 })).purpose
    ).toBe('wiki_document');

    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: id1, owner_id: u1, purpose: 'feed_image', bucket: 'b', object_key: 'k-race', original_filename: 'a.png', status: 'pending' }],
      })
      .mockResolvedValueOnce({ rows: [] }); // markReady returns null
    await expect(ms.uploadAndFinalize({ mediaId: id1, ownerId: u1, buffer: makePng() })).rejects.toMatchObject({ statusCode: 409 });

    // File inspector edge cases: truncated PNG, zero-dim PNG, WebP VP8/VP8L/VP8X + invalid WebP chunks, JPEG standalone marker & SOF2 & truncated
    expect(() => inspectBinaryFile(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), 'feed_image', 's.png')).toThrow();
    const zeroPng = makePng();
    zeroPng.writeUInt32BE(0, 16);
    expect(() => inspectBinaryFile(zeroPng, 'feed_image', 'z.png')).toThrow();

    const vp8Webp = Buffer.alloc(32);
    vp8Webp.write('RIFF', 0, 'ascii');
    vp8Webp.write('WEBP', 8, 'ascii');
    vp8Webp.write('VP8 ', 12, 'ascii');
    vp8Webp[23] = 0x9d;
    vp8Webp[24] = 0x01;
    vp8Webp[25] = 0x2a;
    vp8Webp.writeUInt16LE(120, 26);
    vp8Webp.writeUInt16LE(80, 28);
    expect(inspectBinaryFile(vp8Webp, 'feed_image', 'a.webp')).toMatchObject({ width: 120, height: 80 });

    const badVp8 = Buffer.from(vp8Webp);
    badVp8[23] = 0x00;
    expect(() => inspectBinaryFile(badVp8, 'feed_image', 'bad.webp')).toThrow();

    const vp8lWebp = Buffer.alloc(32);
    vp8lWebp.write('RIFF', 0, 'ascii');
    vp8lWebp.write('WEBP', 8, 'ascii');
    vp8lWebp.write('VP8L', 12, 'ascii');
    vp8lWebp[20] = 0x2f;
    vp8lWebp.writeUInt32LE((99) | (49 << 14), 21);
    expect(inspectBinaryFile(vp8lWebp, 'feed_image', 'b.webp')).toMatchObject({ width: 100, height: 50 });

    const badVp8l = Buffer.from(vp8lWebp);
    badVp8l[20] = 0x00;
    expect(() => inspectBinaryFile(badVp8l, 'feed_image', 'badl.webp')).toThrow();

    const vp8xWebp = Buffer.alloc(32);
    vp8xWebp.write('RIFF', 0, 'ascii');
    vp8xWebp.write('WEBP', 8, 'ascii');
    vp8xWebp.write('VP8X', 12, 'ascii');
    vp8xWebp.writeUIntLE(199, 24, 3);
    vp8xWebp.writeUIntLE(149, 27, 3);
    expect(inspectBinaryFile(vp8xWebp, 'feed_image', 'c.webp')).toMatchObject({ width: 200, height: 150 });

    const unknownWebp = Buffer.alloc(32);
    unknownWebp.write('RIFF', 0, 'ascii');
    unknownWebp.write('WEBP', 8, 'ascii');
    unknownWebp.write('XXXX', 12, 'ascii');
    expect(() => inspectBinaryFile(unknownWebp, 'feed_image', 'u.webp')).toThrow();

    // JPEG with standalone marker (0xff 0xd0), APP0 skip segment, and SOF2 (0xc2)
    const jpgSof2 = Buffer.from([
      0xff, 0xd8, 0xff, 0xd0, // SOI + RST0
      0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, // APP0 len=4
      0xff, 0xc2, 0x00, 0x0b, 0x08, 0x00, 0x40, 0x00, 0x80, 0x01, 0x01, 0x11, 0x00,
    ]);
    expect(inspectBinaryFile(jpgSof2, 'feed_image', 'j.jpg')).toMatchObject({ width: 128, height: 64 });
    // Malformed JPEG (bad marker / zero segLen)
    expect(() => inspectBinaryFile(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0x00, 0x00]), 'feed_image', 'bad.jpg')).toThrow();
    expect(() => inspectBinaryFile(Buffer.from([0xff, 0xd8, 0x00, 0x00, 0x00, 0x00]), 'feed_image', 'bad2.jpg')).toThrow();
  });

  it('covers Chat WebSocket expiry timer, TokenExpiredError, subscribe failure, rate limit & hub filter', async () => {
    const server = http.createServer();
    const hub = new ChatRealtimeHub();
    const mockSvc: any = {
      assertParticipant: jest.fn().mockRejectedValueOnce(new Error('unexpected')).mockResolvedValue({ peerUserId: u2 }),
      sendMessage: jest.fn().mockResolvedValue({ deduplicated: false, message: { id: id1, body: 'ok' } }),
    };

    const gw = attachChatWebSocket(server, {
      chatService: mockSvc,
      realtimeHub: hub,
      verifyToken: (t: string) => {
        if (t === 'expired-err') {
          const e: any = new Error('jwt expired');
          e.name = 'TokenExpiredError';
          throw e;
        }
        if (t === 'short-exp') {
          return { ...authToken(u1), exp: Math.floor(Date.now() / 1000) + 0.08 };
        }
        if (t === 'no-uid') return {} as any;
        return authToken(u1);
      },
    });
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as AddressInfo).port;

    // TokenExpiredError catch branch -> 4401
    const wsExp = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`, { headers: { authorization: 'Bearer expired-err' } });
    expect(await new Promise<number>((r) => wsExp.once('close', (c) => r(c)))).toBe(4401);

    // Missing user_id -> 4401
    const wsNoUid = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`, { headers: { authorization: 'Bearer no-uid' } });
    expect(await new Promise<number>((r) => wsNoUid.once('close', (c) => r(c)))).toBe(4401);

    // Short expiry timer fires -> closes 4401 automatically
    const wsShort = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`, { headers: { authorization: 'Bearer short-exp' } });
    expect(await new Promise<number>((r) => wsShort.once('close', (c) => r(c)))).toBe(4401);

    // Subscribe error catch + subscribe success + hub filter + WS rate limit (>40 msgs)
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/chat`, { headers: { authorization: 'Bearer ok' } });
    const frames: any[] = [];
    ws.on('message', (d) => frames.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.once('open', r));
    await new Promise((r) => setTimeout(r, 30));

    ws.send(JSON.stringify({ type: 'subscribe', conversation_id: c1 })); // triggers assertParticipant error
    await new Promise((r) => setTimeout(r, 30));
    ws.send(JSON.stringify({ type: 'subscribe', conversation_id: c1 })); // succeeds
    await new Promise((r) => setTimeout(r, 30));

    // Hub publish to subscribed vs unsubscribed conversation
    hub.emitToUsers([u1], {
      type: 'message.new',
      conversation_id: id2,
      message: { id: id2, conversation_id: id2, sender_id: u2, origin: 'profile', reference_id: null, body: 'other', client_message_id: null, created_at: new Date() },
    });
    hub.emitToUsers([u1], {
      type: 'message.new',
      conversation_id: c1,
      message: { id: id1, conversation_id: c1, sender_id: u2, origin: 'profile', reference_id: null, body: 'mine', client_message_id: null, created_at: new Date() },
    });

    // Send 41 messages to hit WS_MAX_MESSAGES_PER_WINDOW (40)
    for (let i = 0; i < 41; i++) {
      ws.send(JSON.stringify({ type: 'message.send', conversation_id: c1, body: `m${i}` }));
    }
    await new Promise((r) => setTimeout(r, 120));

    expect(frames.some((f) => f.code === 'ERR_CHAT_FORBIDDEN')).toBe(true);
    expect(frames.some((f) => f.type === 'subscribed')).toBe(true);
    expect(frames.some((f) => f.type === 'message.new' && f.conversation_id === c1)).toBe(true);
    expect(frames.some((f) => f.code === 'ERR_RATE_LIMIT_EXCEEDED')).toBe(true);

    ws.close();
    await gw.close();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('covers remaining affinity sorting, skills fallback, media 404/rethrow & carpooling rollback branches', async () => {
    // skills.ts lines 70-73 fallback branches
    expect(
      computeDeterministicAffinity({
        viewerOffered: undefined as any,
        viewerNeeded: undefined as any,
        targetOffered: undefined as any,
        targetNeeded: undefined as any,
      }).affinity_score
    ).toBeNull();

    // matchmaking.service.ts deterministic sort: null vs null, null vs scored, scored vs null, scored vs scored
    const mm = new MatchmakingService();
    mockQuery.mockResolvedValueOnce({
      rows: [
        { profile_id: 'p1', user_id: u2, viewer_skills_offered: ['TypeScript'], viewer_skills_needed: ['SQL'], skills_offered: [], skills_needed: [], total_count: 4 },
        { profile_id: 'p2', user_id: id1, viewer_skills_offered: ['TypeScript'], viewer_skills_needed: ['SQL'], skills_offered: [], skills_needed: [], total_count: 4 },
        { profile_id: 'p3', user_id: id2, viewer_skills_offered: ['TypeScript'], viewer_skills_needed: ['SQL'], skills_offered: ['SQL'], skills_needed: ['TypeScript'], total_count: 4 },
        { profile_id: 'p4', user_id: c1, viewer_skills_offered: ['TypeScript'], viewer_skills_needed: ['SQL'], skills_offered: ['Python'], skills_needed: ['TypeScript'], total_count: 4 },
      ],
    });
    const feed = await mm.getDiscoverableProfilesPaginated(u1, { page: 1, limit: 10 });
    expect(feed.data[0].user_id).toBe(id2);
    expect(feed.data[3].affinity_score).toBeNull();

    // media.service.ts: readContent 404 when DB row missing, 404 when storage object missing, reserveUpload generic error rethrow
    const ms = new MediaService(new MediaRepository(), new MemoryStorageProvider());
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(ms.readContent({ mediaId: id1, authenticatedUserId: u1 })).rejects.toMatchObject({ statusCode: 404 });

    mockQuery.mockResolvedValueOnce({
      rows: [{ id: id1, owner_id: u1, purpose: 'feed_image', bucket: 'b', object_key: 'missing', mime_type: 'image/png', size_bytes: 10, original_filename: 'a.png', status: 'ready' }],
    });
    await expect(ms.readContent({ mediaId: id1, authenticatedUserId: u1 })).rejects.toMatchObject({ statusCode: 404 });

    const clErr = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clErr);
    clErr.query.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('DB_CONN_LOST')).mockResolvedValueOnce(undefined);
    await expect(
      ms.reserveUpload({ ownerId: u1, purpose: 'feed_image', originalFilename: 'a.png', declaredSizeBytes: 100 })
    ).rejects.toThrow('DB_CONN_LOST');

    // carpooling.service.ts INJECTED_TRANSACTION_FAILURE
    const cp = new CarpoolingService();
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: id1, driver_id: u1, status: 'active', available_seats: 2, departure_time: new Date(Date.now() + 3600_000), driver_alias: 'Auto' }],
      })
      .mockResolvedValueOnce({ rows: [] });
    const clCpFail = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clCpFail);
    clCpFail.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [{ id: id2 }] }).mockResolvedValueOnce(undefined);
    await expect(cp.requestSeat(id1, u2, { injectedFailure: true })).rejects.toMatchObject({ statusCode: 500, errorCode: 'ERR_INJECTED_FAILURE' });
  });
});

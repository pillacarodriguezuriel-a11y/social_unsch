jest.mock('../../src/config/database', () => ({
  pool: {
    query: jest.fn(),
    connect: jest.fn(),
  },
}));

import { pool } from '../../src/config/database';
import {
  MemoryStorageProvider,
  SupabaseStorageProvider,
  createStorageProviderFromEnv,
  signMediaAccessToken,
  verifyMediaAccessToken,
} from '../../src/shared/storage/storage.provider';
import { inspectBinaryFile, FileValidationError } from '../../src/shared/storage/file-inspector';
import { getMediaSigningSecret, buildSignedMediaContentPath } from '../../src/shared/storage/media-urls';
import { ChatRealtimeHub } from '../../src/shared/realtime/chat-hub';
import { MediaService } from '../../src/modules/media/media.service';
import { MediaRepository } from '../../src/modules/media/media.repository';
import { ChatService } from '../../src/modules/chat/chat.service';
import { ChatRepository } from '../../src/modules/chat/chat.repository';
import { FeedExtrasService } from '../../src/modules/feed/feed.extras';
import { MarketplaceService } from '../../src/modules/marketplace/marketplace.service';
import { WikiService } from '../../src/modules/wiki/wiki.service';
import { CarpoolingService } from '../../src/modules/carpooling/carpooling.service';
import { createChatRouter } from '../../src/modules/chat/chat.routes';
import { createMediaRouter } from '../../src/modules/media/media.routes';
import { createMarketplaceRouter } from '../../src/modules/marketplace/marketplace.routes';
import { createWikiRouter } from '../../src/modules/wiki/wiki.routes';

const mockQuery = pool.query as jest.Mock;
const mockConnect = pool.connect as jest.Mock;

describe('Storage Provider, File Inspector, Media URLs & Chat Hub — Deep Branch Coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('exercises SupabaseStorageProvider put/get/signedUrl/delete and error handling', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch' as any);
    const provider = new SupabaseStorageProvider({
      supabaseUrl: 'https://demo.supabase.co/',
      serviceRoleKey: 'fake-service-role',
    });

    // putObject ok & error
    fetchSpy.mockResolvedValueOnce({ ok: true, status: 200 } as any);
    await provider.putObject('bucket', 'a/b.png', Buffer.from('abc'), 'image/png');

    fetchSpy.mockResolvedValueOnce({ ok: false, status: 500 } as any);
    await expect(provider.putObject('bucket', 'a/b.png', Buffer.from('abc'), 'image/png')).rejects.toThrow('500');

    // getObject ok, 404, 500
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      headers: { get: () => 'image/png' },
    } as any);
    const obj = await provider.getObject('bucket', 'a/b.png');
    expect(obj?.contentType).toBe('image/png');

    fetchSpy.mockResolvedValueOnce({ ok: false, status: 404 } as any);
    expect(await provider.getObject('bucket', 'missing')).toBeNull();

    fetchSpy.mockResolvedValueOnce({ ok: false, status: 503 } as any);
    await expect(provider.getObject('bucket', 'err')).rejects.toThrow('503');

    // createSignedDownloadUrl relative, absolute, empty, fail
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ signedURL: '/object/sign/bucket/a/b.png?token=xyz' }),
    } as any);
    const rel = await provider.createSignedDownloadUrl('bucket', 'a/b.png', 300);
    expect(rel).toContain('https://demo.supabase.co/storage/v1/object/sign/');

    fetchSpy.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ signedURL: 'https://cdn.example/signed' }),
    } as any);
    expect(await provider.createSignedDownloadUrl('bucket', 'a/b.png', 300)).toBe('https://cdn.example/signed');

    fetchSpy.mockResolvedValueOnce({ ok: true, json: async () => ({}) } as any);
    expect(await provider.createSignedDownloadUrl('bucket', 'a/b.png', 300)).toBeNull();

    fetchSpy.mockResolvedValueOnce({ ok: false, status: 400 } as any);
    expect(await provider.createSignedDownloadUrl('bucket', 'a/b.png', 300)).toBeNull();

    // deleteObject ok, 404, 500
    fetchSpy.mockResolvedValueOnce({ ok: true, status: 200 } as any);
    await provider.deleteObject('bucket', 'a/b.png');
    fetchSpy.mockResolvedValueOnce({ ok: false, status: 404 } as any);
    await provider.deleteObject('bucket', 'a/b.png');
    fetchSpy.mockResolvedValueOnce({ ok: false, status: 500 } as any);
    await expect(provider.deleteObject('bucket', 'a/b.png')).rejects.toThrow('500');

    fetchSpy.mockRestore();
  });

  it('exercises createStorageProviderFromEnv and HMAC media token signing/verification', () => {
    expect(createStorageProviderFromEnv({ STORAGE_DRIVER: 'memory' }).driverName).toBe('memory');
    expect(() => createStorageProviderFromEnv({ STORAGE_DRIVER: 'supabase' })).toThrow('SUPABASE_URL');
    expect(
      createStorageProviderFromEnv({
        STORAGE_DRIVER: 'supabase',
        SUPABASE_URL: 'https://x.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'key',
      }).driverName
    ).toBe('supabase');

    const secret = 'test-secret';
    const valid = signMediaAccessToken('m1', Math.floor(Date.now() / 1000) + 60, secret);
    expect(verifyMediaAccessToken('m1', valid, secret)).toBe(true);
    expect(verifyMediaAccessToken('m1', 'invalid', secret)).toBe(false);
    expect(verifyMediaAccessToken('m1', '0.bad', secret)).toBe(false);
    expect(verifyMediaAccessToken('m2', valid, secret)).toBe(false);

    expect(getMediaSigningSecret({ MEDIA_SIGNING_SECRET: 'abc' })).toBe('abc');
    expect(getMediaSigningSecret({ JWT_PRIVATE_KEY: 'pem-body' })).toHaveLength(64);
    expect(getMediaSigningSecret({}).length).toBeGreaterThan(10);
    expect(buildSignedMediaContentPath('m1', 60, { MEDIA_SIGNING_SECRET: 'abc' }).path).toContain('/api/v1/media/m1/content?sig=');
  });

  it('exercises remaining file-inspector branches (VP8, VP8L, PPTX, XLSX, TXT, ELF, Mach-O, shebang, corrupt)', () => {
    // Empty
    expect(() => inspectBinaryFile(Buffer.alloc(0), 'feed_image', 'e.png')).toThrow(FileValidationError);
    // ELF, Mach-O, shebang
    expect(() => inspectBinaryFile(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0]), 'wiki_document', 'a.pdf')).toThrow(FileValidationError);
    expect(() => inspectBinaryFile(Buffer.from([0xfe, 0xed, 0xfa, 0xce, 0]), 'wiki_document', 'a.pdf')).toThrow(FileValidationError);
    expect(() => inspectBinaryFile(Buffer.from('#!/bin/sh\nrm -rf /'), 'wiki_document', 'a.txt')).toThrow(FileValidationError);

    // WebP VP8L
    const vp8l = Buffer.alloc(32);
    vp8l.write('RIFF', 0, 'ascii');
    vp8l.write('WEBP', 8, 'ascii');
    vp8l.write('VP8L', 12, 'ascii');
    vp8l[20] = 0x2f;
    vp8l.writeUInt32LE((99 & 0x3fff) | ((79 & 0x3fff) << 14), 21);
    expect(inspectBinaryFile(vp8l, 'feed_image', 'a.webp')).toMatchObject({ width: 100, height: 80 });

    // WebP VP8 lossy
    const vp8 = Buffer.alloc(32);
    vp8.write('RIFF', 0, 'ascii');
    vp8.write('WEBP', 8, 'ascii');
    vp8.write('VP8 ', 12, 'ascii');
    vp8[23] = 0x9d;
    vp8[24] = 0x01;
    vp8[25] = 0x2a;
    vp8.writeUInt16LE(120, 26);
    vp8.writeUInt16LE(90, 28);
    expect(inspectBinaryFile(vp8, 'wiki_document', 'scan.webp')).toMatchObject({ width: 120, height: 90 });

    // Corrupt PNG, JPEG, WebP
    const badPng = Buffer.alloc(32);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(badPng, 0);
    expect(() => inspectBinaryFile(badPng, 'feed_image', 'bad.png')).toThrow(FileValidationError);

    const badJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02]);
    expect(() => inspectBinaryFile(badJpg, 'feed_image', 'bad.jpg')).toThrow(FileValidationError);

    const badWebp = Buffer.alloc(32);
    badWebp.write('RIFF', 0, 'ascii');
    badWebp.write('WEBP', 8, 'ascii');
    badWebp.write('UNKN', 12, 'ascii');
    expect(() => inspectBinaryFile(badWebp, 'feed_image', 'bad.webp')).toThrow(FileValidationError);

    // PPTX, XLSX, TXT, unsupported ZIP, binary TXT
    const pptx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('ppt/presentation.xml')]);
    expect(inspectBinaryFile(pptx, 'wiki_document', 'clase.pptx').extension).toBe('pptx');

    const xlsx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('xl/workbook.xml')]);
    expect(inspectBinaryFile(xlsx, 'wiki_document', 'notas.xlsx').extension).toBe('xlsx');

    expect(inspectBinaryFile(Buffer.from('Resumen de fisica'), 'wiki_document', 'resumen.txt').mimeType).toBe('text/plain');

    const arbitraryZip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('random.bin')]);
    expect(() => inspectBinaryFile(arbitraryZip, 'wiki_document', 'arch.zip')).toThrow(FileValidationError);

    expect(() =>
      inspectBinaryFile(Buffer.from('abc\x00def'), 'wiki_document', 'bin.txt')
    ).toThrow(FileValidationError);

    // Wiki oversized
    expect(() =>
      inspectBinaryFile(Buffer.from('%PDF-1.7\n12345678901234567890'), 'wiki_document', 'big.pdf', {
        maxImageBytes: 1024,
        maxImageDimension: 4096,
        maxWikiBytes: 10,
      })
    ).toThrow(FileValidationError);
  });

  it('exercises ChatRealtimeHub subscribe, emit, error isolation and unsubscribe', () => {
    const hub = new ChatRealtimeHub();
    const okListener = jest.fn();
    const badListener = jest.fn(() => {
      throw new Error('socket closed');
    });
    const unsub1 = hub.subscribeUser('u1', okListener);
    const unsub2 = hub.subscribeUser('u1', badListener);
    expect(hub.activeUserCount()).toBe(1);

    hub.emitToUsers(['u1', 'u-missing'], {
      type: 'conversation.read',
      conversation_id: 'c1',
      reader_id: 'u2',
      read_at: new Date().toISOString(),
    });
    expect(okListener).toHaveBeenCalledTimes(1);
    expect(badListener).toHaveBeenCalledTimes(1);

    unsub1();
    unsub2();
    unsub2(); // idempotent
    expect(hub.activeUserCount()).toBe(0);
  });

  it('exercises MediaService cleanupOrphans, quota summary, delete happy path, and storage failure branches', async () => {
    const storage = new MemoryStorageProvider();
    const repo = new MediaRepository();
    const service = new MediaService(repo, storage);

    // getQuotaSummary
    mockQuery.mockResolvedValueOnce({ rows: [{ user_bytes: '100', global_bytes: '200' }] });
    const q = await service.getQuotaSummary('u1');
    expect(q.user_used_bytes).toBe(100);

    // resolveSignedUrlById not found & ready
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(service.resolveSignedUrlById('m1')).rejects.toMatchObject({ statusCode: 404 });

    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 'm1', bucket: 'b', object_key: 'k', mime_type: 'image/png', size_bytes: 50, original_filename: 'a.png', status: 'ready' }],
    });
    const urlRes = await service.resolveSignedUrlById('m1');
    expect(urlRes.url).toContain('/api/v1/media/m1/content?sig=');

    // readContent unauthorized & missing in storage
    await expect(service.readContent({ mediaId: 'm1' })).rejects.toMatchObject({ statusCode: 401 });
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 'm1', bucket: 'b', object_key: 'missing', purpose: 'wiki_document', mime_type: 'application/pdf', original_filename: 'a.pdf', status: 'ready' }],
    });
    await expect(service.readContent({ mediaId: 'm1', authenticatedUserId: 'u1' })).rejects.toMatchObject({ statusCode: 404 });

    // deleteMedia happy path, 404, 403
    const clientOk = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientOk);
    clientOk.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: 'm1', owner_id: 'u1', bucket: 'b', object_key: 'k', status: 'ready' }] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'm1', owner_id: 'u1', bucket: 'b', object_key: 'k', status: 'deleting' }] })
      .mockResolvedValueOnce(undefined);
    mockQuery.mockResolvedValueOnce({ rows: [] });
    expect(await service.deleteMedia('m1', 'u1')).toEqual({ deleted: true, id: 'm1' });

    const client404 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client404);
    client404.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(undefined);
    await expect(service.deleteMedia('m2', 'u1')).rejects.toMatchObject({ statusCode: 404 });

    const client403 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client403);
    client403.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: 'm2', owner_id: 'other', status: 'ready' }] })
      .mockResolvedValueOnce(undefined);
    await expect(service.deleteMedia('m2', 'u1')).rejects.toMatchObject({ statusCode: 403 });

    // cleanupOrphans (1 referenced skipped, 1 cleaned, 1 failed storage)
    const failingStorage = {
      ...storage,
      deleteObject: jest
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('storage down')),
    };
    const cleanupService = new MediaService(repo, failingStorage as any);
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          { id: 'c1', bucket: 'b', object_key: 'k1' },
          { id: 'c2', bucket: 'b', object_key: 'k2' },
          { id: 'c3', bucket: 'b', object_key: 'k3' },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ count: '1' }] }) // c1 still referenced -> skip
      .mockResolvedValueOnce({ rows: [{ count: '0' }] }) // c2 unreferenced -> delete
      .mockResolvedValueOnce({ rows: [] }) // markDeleted c2
      .mockResolvedValueOnce({ rows: [{ count: '0' }] }); // c3 unreferenced -> storage fails

    const cleaned = await cleanupService.cleanupOrphans(30);
    expect(cleaned).toEqual({ cleaned: 1, failed: 1 });
  });

  it('exercises ChatService, FeedExtrasService, MarketplaceService, WikiService, CarpoolingService edge branches and routers', async () => {
    // Instantiate routers with rateLimitEnabled true
    expect(createChatRouter({ rateLimitEnabled: true })).toBeDefined();
    expect(createMediaRouter({ rateLimitEnabled: true })).toBeDefined();
    expect(createMarketplaceRouter({ rateLimitEnabled: true })).toBeDefined();
    expect(createWikiRouter({ rateLimitEnabled: true })).toBeDefined();

    // ChatService error branches
    const chat = new ChatService(new ChatRepository(), new ChatRealtimeHub());
    await expect(
      chat.startConversation({ requesterId: 'u1', peerUserId: 'u1', origin: 'profile' })
    ).rejects.toMatchObject({ statusCode: 400 });

    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(
      chat.startConversation({ requesterId: 'u1', peerUserId: 'u2', origin: 'profile' })
    ).rejects.toMatchObject({ statusCode: 404 });

    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'u2' }] }).mockResolvedValueOnce({ rows: [{ blocker_id: 'u2' }] });
    await expect(
      chat.startConversation({ requesterId: 'u1', peerUserId: 'u2', origin: 'profile' })
    ).rejects.toMatchObject({ statusCode: 403, errorCode: 'ERR_CHAT_BLOCKED' });

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: 'u2' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ count: '10' }] });
    await expect(
      chat.startConversation({ requesterId: 'u1', peerUserId: 'u2', origin: 'profile' })
    ).rejects.toMatchObject({ statusCode: 429 });

    await expect(chat.blockUser('u1', 'u1')).rejects.toMatchObject({ statusCode: 400 });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(chat.blockUser('u1', 'u2')).rejects.toMatchObject({ statusCode: 404 });
    mockQuery.mockResolvedValueOnce({ rowCount: 0 });
    await expect(chat.unblockUser('u1', 'u2')).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      chat.report({ reporterId: 'u1', targetType: 'user', targetId: 'u1', reason: 'spam' })
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(await chat.searchUsers('u1', 'a')).toEqual([]);

    // FeedExtrasService error branches
    const feed = new FeedExtrasService(pool as any);
    await expect(
      feed.createRichPost({ userId: 'u1', content: '   ', facultyId: null, schoolId: null, mediaIds: [] })
    ).rejects.toMatchObject({ statusCode: 400 });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(feed.updatePost('p1', 'u1', 'x')).rejects.toMatchObject({ statusCode: 404 });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(feed.toggleReaction('p1', 'u1')).rejects.toMatchObject({ statusCode: 404 });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(feed.listComments('p1')).rejects.toMatchObject({ statusCode: 404 });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(feed.addComment('p1', 'u1', 'hi')).rejects.toMatchObject({ statusCode: 404 });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(feed.deleteComment('p1', 'c1', 'u1')).rejects.toMatchObject({ statusCode: 404 });
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'c1', user_id: 'other' }] });
    await expect(feed.deleteComment('p1', 'c1', 'u1')).rejects.toMatchObject({ statusCode: 403 });

    // MarketplaceService error branches
    const mp = new MarketplaceService();
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(mp.getItemById('i1')).rejects.toMatchObject({ statusCode: 404 });
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(mp.updateItem('i1', 'u1', { status: 'sold' })).rejects.toMatchObject({ statusCode: 404 });
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'i1', seller_id: 'u1' }] });
    await expect(mp.reportItem('i1', 'u1', 'spam')).rejects.toMatchObject({ statusCode: 400 });

    // WikiService error branches
    const wiki = new WikiService();
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(wiki.updateFileMetadata('f1', 'u1', { title: 'Test' })).rejects.toMatchObject({ statusCode: 404 });

    // CarpoolingService error branches
    const cp = new CarpoolingService();
    await expect(
      cp.createTrip('u1', {
        origin_district: 'Ayacucho',
        destination: 'UNSCH',
        departure_time: new Date(Date.now() + 45 * 86400_000).toISOString(),
        available_seats: 2,
        price_soles: 1,
        driver_alias: 'Alias',
      })
    ).rejects.toMatchObject({ statusCode: 400 });

    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(cp.getTripDetail('r1', 'u1')).rejects.toMatchObject({ statusCode: 404 });
  });
});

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
import { createApp } from '../../src/app';
import { createLocalRadarModule } from '../../src/modules/radar/radar.module';
import { createFeedRouter } from '../../src/modules/feed/feed.module';
import { MemoryStorageProvider } from '../../src/shared/storage/storage.provider';
import { createFakeRedis } from '../helpers/test-app';

const storage = new MemoryStorageProvider();
const app = createApp({
  radar: createLocalRadarModule({ redis: createFakeRedis() as any, rateLimitEnabled: false }),
  feedRouter: createFeedRouter({ pool: pool as any }),
  readinessChecks: [],
  rateLimitEnabled: false,
  storageProvider: storage,
});

const mockQuery = pool.query as jest.Mock;
const mockConnect = pool.connect as jest.Mock;
const mockVerify = verifyAccessToken as jest.Mock;

const userA = '11111111-1111-4111-8111-111111111111';
const userB = '22222222-2222-4222-8222-222222222222';
const mediaId = '33333333-3333-4333-8333-333333333333';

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

function makePngBuffer(): Buffer {
  const buf = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(120, 16);
  buf.writeUInt32BE(90, 20);
  return buf;
}

describe('Shared Media Routes — Integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    storage.clear();
  });

  it('reserves, uploads valid PNG, finalizes ready, serves via signed URL, and blocks re-upload overwrite', async () => {
    mockVerify.mockReturnValue(tokenFor(userA));

    // Reserve
    const client = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client);
    client.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce(undefined) // global lock
      .mockResolvedValueOnce(undefined) // user lock
      .mockResolvedValueOnce({ rows: [{ user_bytes: '0', global_bytes: '0' }] }) // quota usage
      .mockResolvedValueOnce({
        rows: [
          {
            id: mediaId,
            owner_id: userA,
            purpose: 'feed_image',
            bucket: 'social-unsch-media',
            object_key: `feed_image/${userA}/${mediaId}`,
            original_filename: 'campus.png',
            declared_size_bytes: 32,
            size_bytes: 0,
            status: 'pending',
          },
        ],
      })
      .mockResolvedValueOnce(undefined); // COMMIT

    const reserveRes = await request(app)
      .post('/api/v1/media/reserve')
      .set('Authorization', 'Bearer tok')
      .send({ purpose: 'feed_image', original_filename: 'campus.png', declared_size_bytes: 32 });

    expect(reserveRes.status).toBe(201);
    expect(reserveRes.body.data.status).toBe('pending');

    // Upload content (valid PNG)
    const pngBuf = makePngBuffer();
    const pendingRow = {
      id: mediaId,
      owner_id: userA,
      purpose: 'feed_image',
      bucket: 'social-unsch-media',
      object_key: `feed_image/${userA}/${mediaId}`,
      original_filename: 'campus.png',
      mime_type: 'application/octet-stream',
      declared_size_bytes: 32,
      size_bytes: 0,
      status: 'pending',
    };
    const readyRow = {
      ...pendingRow,
      mime_type: 'image/png',
      size_bytes: 32,
      width: 120,
      height: 90,
      sha256_hash: 'abc123',
      status: 'ready',
    };

    mockQuery
      .mockResolvedValueOnce({ rows: [pendingRow] }) // findById
      .mockResolvedValueOnce({ rows: [readyRow] }); // markReady

    const uploadRes = await request(app)
      .put(`/api/v1/media/${mediaId}/content`)
      .set('Authorization', 'Bearer tok')
      .set('Content-Type', 'image/png')
      .send(pngBuf);

    expect(uploadRes.status).toBe(200);
    expect(uploadRes.body.data.status).toBe('ready');
    expect(uploadRes.body.data.url).toContain(`/api/v1/media/${mediaId}/content?sig=`);

    // Access via signed URL (no Bearer header required, as in <img>)
    mockQuery.mockResolvedValueOnce({ rows: [readyRow] });
    const getRes = await request(app).get(uploadRes.body.data.url);
    expect(getRes.status).toBe(200);
    expect(getRes.headers['content-type']).toContain('image/png');
    expect(getRes.headers['x-content-type-options']).toBe('nosniff');
    expect(getRes.headers['cross-origin-resource-policy']).toBe('cross-origin');

    // Attempting to overwrite an already finalized file -> 409 ERR_MEDIA_ALREADY_FINALIZED
    mockQuery.mockResolvedValueOnce({ rows: [readyRow] });
    const overwriteRes = await request(app)
      .put(`/api/v1/media/${mediaId}/content`)
      .set('Authorization', 'Bearer tok')
      .set('Content-Type', 'image/png')
      .send(pngBuf);
    expect(overwriteRes.status).toBe(409);
    expect(overwriteRes.body.code).toBe('ERR_MEDIA_ALREADY_FINALIZED');
  });

  it('rejects spoofed content (415), quota overflow (413), foreign upload (403), and deleting referenced media (409)', async () => {
    mockVerify.mockReturnValue(tokenFor(userA));

    // Quota overflow on reserve
    const clientQuota = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientQuota);
    clientQuota.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ user_bytes: String(25 * 1024 * 1024), global_bytes: String(25 * 1024 * 1024) }] })
      .mockResolvedValueOnce(undefined);

    const quotaRes = await request(app)
      .post('/api/v1/media/reserve')
      .set('Authorization', 'Bearer tok')
      .send({ purpose: 'feed_image', original_filename: 'extra.png', declared_size_bytes: 1024 });
    expect(quotaRes.status).toBe(413);
    expect(quotaRes.body.code).toBe('ERR_MEDIA_USER_QUOTA_EXCEEDED');

    // Spoofed executable disguised as PNG -> marks failed & returns 415
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            id: mediaId,
            owner_id: userA,
            purpose: 'feed_image',
            bucket: 'social-unsch-media',
            object_key: `feed_image/${userA}/${mediaId}`,
            original_filename: 'fake.png',
            status: 'pending',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] }); // markFailed

    const spoofRes = await request(app)
      .put(`/api/v1/media/${mediaId}/content`)
      .set('Authorization', 'Bearer tok')
      .set('Content-Type', 'image/png')
      .send(Buffer.from('MZfake-executable'));
    expect(spoofRes.status).toBe(415);

    // Foreign user trying to upload to userA's reservation -> 403
    mockVerify.mockReturnValue(tokenFor(userB));
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: mediaId, owner_id: userA, purpose: 'feed_image', status: 'pending' }],
    });
    const foreignRes = await request(app)
      .put(`/api/v1/media/${mediaId}/content`)
      .set('Authorization', 'Bearer tok')
      .send(makePngBuffer());
    expect(foreignRes.status).toBe(403);

    // Deleting a referenced media object -> 409 ERR_MEDIA_IN_USE
    mockVerify.mockReturnValue(tokenFor(userA));
    const clientDel = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientDel);
    clientDel.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({
        rows: [{ id: mediaId, owner_id: userA, bucket: 'b', object_key: 'k', status: 'ready' }],
      })
      .mockResolvedValueOnce({ rows: [{ count: '1' }] }) // still referenced!
      .mockResolvedValueOnce(undefined); // ROLLBACK

    const delRes = await request(app)
      .delete(`/api/v1/media/${mediaId}`)
      .set('Authorization', 'Bearer tok');
    expect(delRes.status).toBe(409);
    expect(delRes.body.code).toBe('ERR_MEDIA_IN_USE');
  });
});

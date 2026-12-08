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

const ownerId = '11111111-1111-4111-8111-111111111111';
const buyerId = '22222222-2222-4222-8222-222222222222';
const fileId = '33333333-3333-4333-8333-333333333333';
const mediaId = '44444444-4444-4444-8444-444444444444';

const tokenFor = (userId: string): TokenPayload => ({
  jti: `jti-${userId}`,
  user_id: userId,
  role: 'student',
  school_id: 20,
  has_accepted_terms: true,
  facultad_id: 5,
  escuela_id: 20,
  ciclo: 5,
});

describe('Wiki-Files HTTP Routes — Integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('publishes validated unique document awarding +2 credits and rejects own duplicate hash', async () => {
    mockVerify.mockReturnValue(tokenFor(ownerId));

    const client = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client);
    client.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: 20, faculty_id: 5 }] }) // school
      .mockResolvedValueOnce({
        rows: [
          {
            id: mediaId,
            owner_id: ownerId,
            purpose: 'wiki_document',
            status: 'ready',
            mime_type: 'application/pdf',
            size_bytes: 12000,
            original_filename: 'parcial.pdf',
            sha256_hash: 'hash-unique-1',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] }) // no duplicate hash
      .mockResolvedValueOnce({ rows: [{ id: fileId }] }) // INSERT academic_files
      .mockResolvedValueOnce(undefined) // INSERT media_references
      .mockResolvedValueOnce({ rows: [{ id: 'log-1' }] }) // INSERT wiki_credits_log
      .mockResolvedValueOnce(undefined) // UPDATE users credits_balance
      .mockResolvedValueOnce({ rows: [{ credits_balance: 7 }] })
      .mockResolvedValueOnce(undefined); // COMMIT

    const res = await request(app)
      .post('/api/v1/wiki/files')
      .set('Authorization', 'Bearer tok')
      .send({
        media_object_id: mediaId,
        title: 'Examen Parcial Base de Datos',
        description: 'Solucionario completo',
        course_name: 'Base de Datos II',
        school_id: 20,
        academic_cycle: 5,
        material_type: 'examen',
        credit_cost: 1,
      });

    expect(res.status).toBe(201);
    expect(res.body.data.credits_awarded).toBe(2);
    expect(res.body.data.credits_balance).toBe(7);

    // Same user re-uploading identical hash -> 409
    const clientDup = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientDup);
    clientDup.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: 20, faculty_id: 5 }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: mediaId,
            owner_id: ownerId,
            purpose: 'wiki_document',
            status: 'ready',
            mime_type: 'application/pdf',
            size_bytes: 12000,
            original_filename: 'parcial.pdf',
            sha256_hash: 'hash-unique-1',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ owner_id: ownerId }] })
      .mockResolvedValueOnce(undefined); // ROLLBACK

    const dupRes = await request(app)
      .post('/api/v1/wiki/files')
      .set('Authorization', 'Bearer tok')
      .send({
        media_object_id: mediaId,
        title: 'Copia repetida',
        course_name: 'Base de Datos II',
        school_id: 20,
        academic_cycle: 5,
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('ERR_WIKI_DUPLICATE_OWN_FILE');
  });

  it('handles idempotent download without double-charging and returns 402 on insufficient credits', async () => {
    mockVerify.mockReturnValue(tokenFor(buyerId));

    // Retry with same idempotency_key -> deduplicated = true, no second charge
    const clientIdem = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientIdem);
    clientIdem.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({
        rows: [
          {
            id: fileId,
            owner_id: ownerId,
            title: 'Parcial',
            media_object_id: mediaId,
            original_filename: 'parcial.pdf',
            mime_type: 'application/pdf',
            sha256_hash: 'hash-unique-1',
            credit_cost: 1,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ credits_charged: 1 }] }) // existing download for idempotency_key
      .mockResolvedValueOnce({ rows: [{ credits_balance: 4 }] })
      .mockResolvedValueOnce(undefined); // COMMIT

    const dlRes = await request(app)
      .post(`/api/v1/wiki/files/${fileId}/download`)
      .set('Authorization', 'Bearer tok')
      .send({ idempotency_key: 'dl-retry-001' });

    expect(dlRes.status).toBe(200);
    expect(dlRes.body.data.deduplicated).toBe(true);
    expect(dlRes.body.data.download_url).toContain(`/api/v1/media/${mediaId}/content?sig=`);
    expect(dlRes.body.data.sha256_hash).toBe('hash-unique-1');

    // Insufficient credits from PG trigger -> 402
    const clientNoCred = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientNoCred);
    clientNoCred.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        rows: [
          {
            id: fileId,
            owner_id: ownerId,
            title: 'Parcial',
            media_object_id: mediaId,
            original_filename: 'parcial.pdf',
            mime_type: 'application/pdf',
            sha256_hash: 'hash-unique-1',
            credit_cost: 1,
          },
        ],
      })
      .mockRejectedValueOnce(new Error('Saldo insuficiente de créditos para descargar el archivo'))
      .mockResolvedValueOnce(undefined); // ROLLBACK

    const noCredRes = await request(app)
      .post(`/api/v1/wiki/files/${fileId}/download`)
      .set('Authorization', 'Bearer tok')
      .send({});
    expect(noCredRes.status).toBe(402);
    expect(noCredRes.body.code).toBe('ERR_WIKI_INSUFFICIENT_CREDITS');
  });

  it('supports listing, credits summary, voting, owner edit/delete, and forbids non-owner edits', async () => {
    mockVerify.mockReturnValue(tokenFor(buyerId));

    // List files + server credits balance
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ credits_balance: 5 }] });
    const listRes = await request(app).get('/api/v1/wiki/files?q=SQL').set('Authorization', 'Bearer tok');
    expect(listRes.status).toBe(200);
    expect(listRes.body.credits_balance).toBe(5);

    // Credits ledger
    mockQuery
      .mockResolvedValueOnce({ rows: [{ credits_balance: 5 }] })
      .mockResolvedValueOnce({ rows: [{ id: 'l1', delta: 2, reason: 'FILE_UPLOAD_REWARD', file_id: fileId, created_at: new Date() }] });
    const credRes = await request(app).get('/api/v1/wiki/credits').set('Authorization', 'Bearer tok');
    expect(credRes.status).toBe(200);
    expect(credRes.body.data.credits_balance).toBe(5);

    // Non-owner edit -> 403
    mockQuery.mockResolvedValueOnce({ rows: [{ id: fileId, owner_id: ownerId, title: 'Old' }] });
    const forbEdit = await request(app)
      .patch(`/api/v1/wiki/files/${fileId}`)
      .set('Authorization', 'Bearer tok')
      .send({ title: 'Intento ajeno' });
    expect(forbEdit.status).toBe(403);

    // Vote toggle
    const clientVote = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientVote);
    clientVote.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: fileId }] })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ count: '1' }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);
    const voteRes = await request(app).post(`/api/v1/wiki/files/${fileId}/vote`).set('Authorization', 'Bearer tok');
    expect(voteRes.status).toBe(200);
    expect(voteRes.body.data).toEqual({ voted: true, votes_count: 1 });

    // Owner edit & delete
    mockVerify.mockReturnValue(tokenFor(ownerId));
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: fileId, owner_id: ownerId, title: 'Old', course_name: 'BD', academic_cycle: 5, material_type: 'examen', credit_cost: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: fileId, title: 'Updated' }] });
    const editOk = await request(app)
      .patch(`/api/v1/wiki/files/${fileId}`)
      .set('Authorization', 'Bearer tok')
      .send({ title: 'Updated' });
    expect(editOk.status).toBe(200);

    const clientDel = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientDel);
    clientDel.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: fileId, owner_id: ownerId, is_visible: true }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);
    const delOk = await request(app).delete(`/api/v1/wiki/files/${fileId}`).set('Authorization', 'Bearer tok');
    expect(delOk.status).toBe(200);
  });
});

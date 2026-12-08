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
const postId = '33333333-3333-4333-8333-333333333333';
const mediaId = '44444444-4444-4444-8444-444444444444';
const commentId = '55555555-5555-4555-8555-555555555555';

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

describe('Feed Extended Features (Attachments, Idempotency, Edit/Delete, Reactions, Comments)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects attaching pending media or foreign media to a Feed post', async () => {
    mockVerify.mockReturnValue(tokenFor(userA));

    // Pending media -> 400 ERR_MEDIA_NOT_READY
    const client1 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client1);
    client1.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({
        rows: [{ id: mediaId, owner_id: userA, purpose: 'feed_image', status: 'pending' }],
      })
      .mockResolvedValueOnce(undefined); // ROLLBACK

    const pendingRes = await request(app)
      .post('/api/v1/feed')
      .set('Authorization', 'Bearer tok')
      .send({ content: 'Con imagen pendiente', media_ids: [mediaId] });
    expect(pendingRes.status).toBe(400);
    expect(pendingRes.body.code).toBe('ERR_MEDIA_NOT_READY');

    // Foreign media -> 403 ERR_MEDIA_FORBIDDEN
    const client2 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client2);
    client2.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        rows: [{ id: mediaId, owner_id: userB, purpose: 'feed_image', status: 'ready' }],
      })
      .mockResolvedValueOnce(undefined);

    const foreignRes = await request(app)
      .post('/api/v1/feed')
      .set('Authorization', 'Bearer tok')
      .send({ content: '', media_ids: [mediaId] });
    expect(foreignRes.status).toBe(403);
    expect(foreignRes.body.code).toBe('ERR_MEDIA_FORBIDDEN');
  });

  it('publishes image-only post with idempotency key and deduplicates retry', async () => {
    mockVerify.mockReturnValue(tokenFor(userA));

    // First publish
    const client1 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client1);
    client1.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // idempotency check
      .mockResolvedValueOnce({
        rows: [{ id: mediaId, owner_id: userA, purpose: 'feed_image', status: 'ready' }],
      })
      .mockResolvedValueOnce({ rows: [{ id: postId }] }) // INSERT feed_posts
      .mockResolvedValueOnce(undefined) // INSERT media_references
      .mockResolvedValueOnce(undefined); // COMMIT

    const first = await request(app)
      .post('/api/v1/feed')
      .set('Authorization', 'Bearer tok')
      .send({ content: '', media_ids: [mediaId], client_request_id: 'req-feed-01' });
    expect(first.status).toBe(201);
    expect(first.body.post_id).toBe(postId);

    // Retry -> 200 deduplicated
    const client2 = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client2);
    client2.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: postId }] })
      .mockResolvedValueOnce(undefined);

    const retry = await request(app)
      .post('/api/v1/feed')
      .set('Authorization', 'Bearer tok')
      .send({ content: '', media_ids: [mediaId], client_request_id: 'req-feed-01' });
    expect(retry.status).toBe(200);
    expect(retry.body.deduplicated).toBe(true);
    expect(retry.body.post_id).toBe(postId);
  });

  it('enforces owner authorization on edit/delete and supports persistent reactions & comments', async () => {
    // Non-owner edit -> 403
    mockVerify.mockReturnValue(tokenFor(userB));
    mockQuery.mockResolvedValueOnce({ rows: [{ id: postId, user_id: userA, is_visible: true }] });
    const editForbidden = await request(app)
      .patch(`/api/v1/feed/${postId}`)
      .set('Authorization', 'Bearer tok')
      .send({ content: 'Editado ajeno' });
    expect(editForbidden.status).toBe(403);

    // Owner edit -> 200
    mockVerify.mockReturnValue(tokenFor(userA));
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: postId, user_id: userA, is_visible: true }] })
      .mockResolvedValueOnce({ rows: [{ id: postId, content: 'Editado propio', updated_at: new Date() }] });
    const editOk = await request(app)
      .patch(`/api/v1/feed/${postId}`)
      .set('Authorization', 'Bearer tok')
      .send({ content: 'Editado propio' });
    expect(editOk.status).toBe(200);

    // Toggle reaction -> liked = true, likes_count = 1
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: postId }] }) // postCheck
      .mockResolvedValueOnce({ rowCount: 0 }) // DELETE existing reaction
      .mockResolvedValueOnce({ rows: [] }) // INSERT reaction
      .mockResolvedValueOnce({ rows: [{ count: '1' }] }); // COUNT
    const likeRes = await request(app)
      .post(`/api/v1/feed/${postId}/reactions`)
      .set('Authorization', 'Bearer tok');
    expect(likeRes.status).toBe(200);
    expect(likeRes.body.data).toEqual({ liked: true, likes_count: 1 });

    // Add & list & delete comment
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: postId }] })
      .mockResolvedValueOnce({
        rows: [{ id: commentId, post_id: postId, user_id: userA, content: 'Buen aporte', created_at: new Date() }],
      })
      .mockResolvedValueOnce({ rows: [{ full_name: 'Ana', role: 'student' }] });
    const commRes = await request(app)
      .post(`/api/v1/feed/${postId}/comments`)
      .set('Authorization', 'Bearer tok')
      .send({ content: 'Buen aporte' });
    expect(commRes.status).toBe(201);

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: postId }] })
      .mockResolvedValueOnce({
        rows: [{ id: commentId, post_id: postId, user_id: userA, author_name: 'Ana', author_role: 'student', content: 'Buen aporte', created_at: new Date() }],
      });
    const listComm = await request(app)
      .get(`/api/v1/feed/${postId}/comments`)
      .set('Authorization', 'Bearer tok');
    expect(listComm.status).toBe(200);
    expect(listComm.body.data).toHaveLength(1);

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: commentId, user_id: userA }] })
      .mockResolvedValueOnce({ rows: [] });
    const delComm = await request(app)
      .delete(`/api/v1/feed/${postId}/comments/${commentId}`)
      .set('Authorization', 'Bearer tok');
    expect(delComm.status).toBe(200);

    // Owner delete post -> releases media_references transactionally
    const clientDel = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientDel);
    clientDel.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: postId, user_id: userA, is_visible: true }] })
      .mockResolvedValueOnce(undefined) // soft delete
      .mockResolvedValueOnce(undefined) // delete media_references
      .mockResolvedValueOnce(undefined); // COMMIT
    const delPost = await request(app)
      .delete(`/api/v1/feed/${postId}`)
      .set('Authorization', 'Bearer tok');
    expect(delPost.status).toBe(200);
  });
});

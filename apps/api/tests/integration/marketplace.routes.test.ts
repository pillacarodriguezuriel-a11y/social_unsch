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

const sellerId = '11111111-1111-4111-8111-111111111111';
const buyerId = '22222222-2222-4222-8222-222222222222';
const itemId = '33333333-3333-4333-8333-333333333333';
const photoId = '44444444-4444-4444-8444-444444444444';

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

const itemRow = {
  id: itemId,
  seller_id: sellerId,
  seller_name: 'Carlos Mendoza',
  seller_role: 'student',
  seller_school: 'Ingeniería de Sistemas',
  title: 'Libro de Cálculo Thomas',
  description: 'Edición original en excelente estado para primeros ciclos.',
  category: 'Libros / Copias',
  condition: 'like_new',
  price_cents: 4500,
  currency: 'PEN',
  is_barter: false,
  delivery_location: 'Pabellón W',
  delivery_pavilion_code: 'W',
  status: 'available',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

describe('Marketplace HTTP Routes — Integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates an item with cents pricing and validated photo, lists & fetches detail from another account', async () => {
    mockVerify.mockReturnValue(tokenFor(sellerId));

    const client = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(client);
    client.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({ rows: [{ code: 'W' }] }) // pavilion check
      .mockResolvedValueOnce({
        rows: [{ id: photoId, owner_id: sellerId, purpose: 'marketplace_image', status: 'ready' }],
      })
      .mockResolvedValueOnce({ rows: [{ id: itemId }] }) // INSERT item
      .mockResolvedValueOnce(undefined) // INSERT media_references
      .mockResolvedValueOnce(undefined); // COMMIT

    // getItemById after create
    mockQuery
      .mockResolvedValueOnce({ rows: [itemRow] })
      .mockResolvedValueOnce({
        rows: [{ item_id: itemId, id: photoId, mime_type: 'image/webp', width: 800, height: 600, original_filename: 'libro.webp' }],
      });

    const createRes = await request(app)
      .post('/api/v1/marketplace')
      .set('Authorization', 'Bearer tok')
      .send({
        title: 'Libro de Cálculo Thomas',
        description: 'Edición original en excelente estado para primeros ciclos.',
        category: 'Libros / Copias',
        condition: 'like_new',
        is_barter: false,
        price_cents: 4500,
        currency: 'PEN',
        delivery_location: 'Pabellón W',
        delivery_pavilion_code: 'W',
        media_ids: [photoId],
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.price_cents).toBe(4500);
    expect(createRes.body.data.photos).toHaveLength(1);

    // Consult from buyer account
    mockVerify.mockReturnValue(tokenFor(buyerId));
    mockQuery
      .mockResolvedValueOnce({ rows: [{ ...itemRow, total_count: 1 }] })
      .mockResolvedValueOnce({ rows: [] });
    const listRes = await request(app)
      .get('/api/v1/marketplace?category=Libros%20%2F%20Copias&q=Cálculo&page=1&limit=10')
      .set('Authorization', 'Bearer tok');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);

    mockQuery.mockResolvedValueOnce({ rows: [itemRow] }).mockResolvedValueOnce({ rows: [] });
    const detailRes = await request(app)
      .get(`/api/v1/marketplace/${itemId}`)
      .set('Authorization', 'Bearer tok');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.id).toBe(itemId);
  });

  it('forbids non-owner edit/delete, allows owner marking sold & deleting, and supports reporting', async () => {
    // Non-owner PATCH -> 403
    mockVerify.mockReturnValue(tokenFor(buyerId));
    mockQuery.mockResolvedValueOnce({ rows: [itemRow] });
    const forbiddenRes = await request(app)
      .patch(`/api/v1/marketplace/${itemId}`)
      .set('Authorization', 'Bearer tok')
      .send({ status: 'sold' });
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.code).toBe('ERR_MARKETPLACE_FORBIDDEN');

    // Buyer reports item -> 201
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: itemId, seller_id: sellerId }] })
      .mockResolvedValueOnce({ rows: [{ id: 'rep-1', status: 'open', created_at: new Date() }] });
    const reportRes = await request(app)
      .post(`/api/v1/marketplace/${itemId}/report`)
      .set('Authorization', 'Bearer tok')
      .send({ reason: 'scam', details: 'Precio sospechoso' });
    expect(reportRes.status).toBe(201);

    // Owner marks sold -> 200
    mockVerify.mockReturnValue(tokenFor(sellerId));
    mockQuery
      .mockResolvedValueOnce({ rows: [itemRow] })
      .mockResolvedValueOnce({ rows: [] }) // UPDATE
      .mockResolvedValueOnce({ rows: [{ ...itemRow, status: 'sold' }] })
      .mockResolvedValueOnce({ rows: [] });
    const soldRes = await request(app)
      .patch(`/api/v1/marketplace/${itemId}`)
      .set('Authorization', 'Bearer tok')
      .send({ status: 'sold' });
    expect(soldRes.status).toBe(200);
    expect(soldRes.body.data.status).toBe('sold');

    // Owner deletes -> 200
    const clientDel = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientDel);
    clientDel.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: itemId, seller_id: sellerId, is_visible: true }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);
    const delRes = await request(app)
      .delete(`/api/v1/marketplace/${itemId}`)
      .set('Authorization', 'Bearer tok');
    expect(delRes.status).toBe(200);
  });

  it('rejects invalid price/barter combinations (400)', async () => {
    mockVerify.mockReturnValue(tokenFor(sellerId));
    const res = await request(app)
      .post('/api/v1/marketplace')
      .set('Authorization', 'Bearer tok')
      .send({
        title: 'Calculadora',
        description: 'Calculadora científica usada por un ciclo.',
        category: 'Herramientas / Equipos',
        condition: 'used',
        is_barter: false,
        delivery_location: 'Biblioteca Central',
      });
    expect(res.status).toBe(400);
  });
});

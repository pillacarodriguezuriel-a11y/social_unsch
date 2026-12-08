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

const app = createTestApp();
const mockQuery = pool.query as jest.Mock;
const mockConnect = pool.connect as jest.Mock;
const mockVerify = verifyAccessToken as jest.Mock;

const authPayload: TokenPayload = {
  jti: 'jti-mm-ext',
  user_id: '11111111-1111-4111-8111-111111111111',
  role: 'student',
  school_id: 20,
  has_accepted_terms: true,
  facultad_id: 5,
  escuela_id: 20,
  ciclo: 7,
};

const matchUuid = '22222222-2222-4222-8222-222222222222';
const peerUuid = '33333333-3333-4333-8333-333333333333';

describe('Matchmaking Extended Routes (Skills, Profile, Filters, Matches)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET & POST /api/v1/matchmaking/skills', () => {
    it('lists skills with and without search query', async () => {
      mockVerify.mockReturnValue(authPayload);
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 's1', display_name: 'Python', normalized_key: 'python', category: 'Tecnología' }],
      });

      const res1 = await request(app)
        .get('/api/v1/matchmaking/skills?q=py&limit=10')
        .set('Authorization', 'Bearer token');
      expect(res1.status).toBe(200);
      expect(res1.body.data).toHaveLength(1);

      mockQuery.mockResolvedValueOnce({ rows: [] });
      const res2 = await request(app)
        .get('/api/v1/matchmaking/skills')
        .set('Authorization', 'Bearer token');
      expect(res2.status).toBe(200);
      expect(res2.body.data).toEqual([]);
    });

    it('creates a new skill (201) and deduplicates normalized variants (200)', async () => {
      mockVerify.mockReturnValue(authPayload);

      // New skill
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 's2', display_name: 'Diseño Gráfico', normalized_key: 'diseno grafico', category: 'Comunidad' }],
      });
      const created = await request(app)
        .post('/api/v1/matchmaking/skills')
        .set('Authorization', 'Bearer token')
        .send({ name: '  Diseño   Gráfico ' });
      expect(created.status).toBe(201);
      expect(created.body.created).toBe(true);
      expect(created.body.data.display_name).toBe('Diseño Gráfico');

      // Duplicate normalized variant -> returns existing canonical skill
      mockQuery
        .mockResolvedValueOnce({ rows: [] }) // INSERT ON CONFLICT DO NOTHING
        .mockResolvedValueOnce({
          rows: [{ id: 's2', display_name: 'Diseño Gráfico', normalized_key: 'diseno grafico', category: 'Comunidad' }],
        });
      const dup = await request(app)
        .post('/api/v1/matchmaking/skills')
        .set('Authorization', 'Bearer token')
        .send({ name: 'diseno grafico' });
      expect(dup.status).toBe(200);
      expect(dup.body.created).toBe(false);
      expect(dup.body.data.display_name).toBe('Diseño Gráfico');
    });

    it('rejects invalid skill name (400)', async () => {
      mockVerify.mockReturnValue(authPayload);
      const res = await request(app)
        .post('/api/v1/matchmaking/skills')
        .set('Authorization', 'Bearer token')
        .send({ name: 'a' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('ERR_VALIDATION_INVALID_FIELDS');
    });
  });

  describe('GET/PUT/PATCH /api/v1/matchmaking/profile/me', () => {
    it('returns own profile or null', async () => {
      mockVerify.mockReturnValue(authPayload);
      mockQuery.mockResolvedValueOnce({ rows: [] });
      const res = await request(app)
        .get('/api/v1/matchmaking/profile/me')
        .set('Authorization', 'Bearer token');
      expect(res.status).toBe(200);
      expect(res.body.data).toBeNull();
    });

    it('upserts own profile validating school/faculty against catalog and saving skills', async () => {
      mockVerify.mockReturnValue(authPayload);
      // resolveAcademicScope -> school lookup
      mockQuery.mockResolvedValueOnce({ rows: [{ id: 20, faculty_id: 5 }] });

      const client = { query: jest.fn(), release: jest.fn() };
      mockConnect.mockResolvedValueOnce(client);
      client.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockResolvedValueOnce(undefined) // INSERT skill 1
        .mockResolvedValueOnce({ rows: [{ display_name: 'Python' }] }) // SELECT skill 1
        .mockResolvedValueOnce(undefined) // INSERT skill 2
        .mockResolvedValueOnce({ rows: [{ display_name: 'React' }] }) // SELECT skill 2
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'prof-1',
              user_id: authPayload.user_id,
              title: 'Tesis de Sistemas',
              description: 'Busco apoyo en frontend para tesis UNSCH',
              project_type: 'undergraduate_thesis',
              availability: 'Tardes',
              school_id: 20,
              faculty_id: 5,
              skills_offered: ['Python'],
              skills_needed: ['React'],
              status: 'open',
              is_visible: true,
            },
          ],
        })
        .mockResolvedValueOnce(undefined); // COMMIT

      const res = await request(app)
        .put('/api/v1/matchmaking/profile/me')
        .set('Authorization', 'Bearer token')
        .send({
          title: 'Tesis de Sistemas',
          description: 'Busco apoyo en frontend para tesis UNSCH',
          project_type: 'undergraduate_thesis',
          availability: 'Tardes',
          school_id: 20,
          skills_offered: ['Python'],
          skills_needed: ['React'],
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.skills_offered).toEqual(['Python']);
    });

    it('rejects non-existent school_id (400)', async () => {
      mockVerify.mockReturnValue(authPayload);
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const res = await request(app)
        .put('/api/v1/matchmaking/profile/me')
        .set('Authorization', 'Bearer token')
        .send({
          title: 'Proyecto Inválido',
          description: 'Descripción suficientemente larga para pasar Zod.',
          project_type: 'course_project',
          availability: 'Mañanas',
          school_id: 9999,
          skills_offered: ['Python'],
          skills_needed: [],
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('ERR_VALIDATION_INVALID_FIELDS');
    });

    it('closes and reopens profile via PATCH /profile/me/status', async () => {
      mockVerify.mockReturnValue(authPayload);
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'prof-1', status: 'closed', is_visible: false }],
      });

      const res = await request(app)
        .patch('/api/v1/matchmaking/profile/me/status')
        .set('Authorization', 'Bearer token')
        .send({ status: 'closed' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('closed');

      // 404 if user has no profile yet
      mockQuery.mockResolvedValueOnce({ rows: [] });
      const res404 = await request(app)
        .patch('/api/v1/matchmaking/profile/me/status')
        .set('Authorization', 'Bearer token')
        .send({ status: 'open' });
      expect(res404.status).toBe(404);
    });
  });

  describe('GET /api/v1/matchmaking/profiles with filters & pagination', () => {
    it('applies faculty_id, school_id, project_type, skills filters and computes real affinity', async () => {
      mockVerify.mockReturnValue(authPayload);
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            id: 'p-1',
            user_id: peerUuid,
            title: 'App Campus',
            project_type: 'startup',
            description: 'Proyecto real',
            availability: 'Fines de semana',
            school_id: 20,
            school_name: 'Ingeniería de Sistemas',
            faculty_id: 5,
            faculty_name: 'FIMG',
            skills_offered: ['React'],
            skills_needed: ['Python', 'SQL'],
            status: 'open',
            is_visible: true,
            created_at: new Date().toISOString(),
            full_name: 'Carlos',
            role: 'student',
            viewer_skills_offered: ['Python'],
            viewer_skills_needed: ['React'],
            total_count: 1,
          },
        ],
      });

      const res = await request(app)
        .get('/api/v1/matchmaking/profiles?faculty_id=5&school_id=20&project_type=startup&skills=Python,React&page=1&limit=10')
        .set('Authorization', 'Bearer token');

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].affinity_score).toBe(75);
      expect(res.body.data[0].affinity_level).toBe('Alta');
      expect(res.body.data[0].email).toBeUndefined();
      expect(res.body.pagination).toEqual({ page: 1, limit: 10, total: 1, has_more: false });
    });
  });

  describe('Matches list, unmatch, and block', () => {
    it('lists active matches', async () => {
      mockVerify.mockReturnValue(authPayload);
      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            id: matchUuid,
            chat_channel_id: '44444444-4444-4444-8444-444444444444',
            status: 'active',
            created_at: new Date().toISOString(),
            peer_user_id: peerUuid,
            peer_full_name: 'María',
            peer_role: 'student',
            peer_email: 'maria@unsch.edu.pe',
            peer_school_id: 20,
            peer_school_name: 'Ingeniería de Sistemas',
            peer_project_title: 'Tesis',
            peer_project_type: 'undergraduate_thesis',
          },
        ],
      });

      const res = await request(app)
        .get('/api/v1/matchmaking/matches')
        .set('Authorization', 'Bearer token');

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
    });

    it('unmatches and blocks an active match, rejecting unauthorized third parties', async () => {
      mockVerify.mockReturnValue(authPayload);

      // Unmatch happy path
      const client1 = { query: jest.fn(), release: jest.fn() };
      mockConnect.mockResolvedValueOnce(client1);
      client1.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockResolvedValueOnce({
          rows: [{ id: matchUuid, user_low_id: authPayload.user_id, user_high_id: peerUuid, status: 'active' }],
        })
        .mockResolvedValueOnce(undefined) // UPDATE matchmaking_matches
        .mockResolvedValueOnce(undefined) // UPDATE matchmaking_interactions
        .mockResolvedValueOnce(undefined); // COMMIT

      const unmatchRes = await request(app)
        .delete(`/api/v1/matchmaking/matches/${matchUuid}`)
        .set('Authorization', 'Bearer token');
      expect(unmatchRes.status).toBe(200);
      expect(unmatchRes.body.data.status).toBe('unmatched');

      // Block forbidden for third party
      const client2 = { query: jest.fn(), release: jest.fn() };
      mockConnect.mockResolvedValueOnce(client2);
      client2.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockResolvedValueOnce({
          rows: [{ id: matchUuid, user_low_id: 'aaaa', user_high_id: 'bbbb', status: 'active' }],
        })
        .mockResolvedValueOnce(undefined); // ROLLBACK

      const blockRes = await request(app)
        .post(`/api/v1/matchmaking/matches/${matchUuid}/block`)
        .set('Authorization', 'Bearer token');
      expect(blockRes.status).toBe(403);
      expect(blockRes.body.code).toBe('ERR_MATCH_FORBIDDEN');
    });
  });
});

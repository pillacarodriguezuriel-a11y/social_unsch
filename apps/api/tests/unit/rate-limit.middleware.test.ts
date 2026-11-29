import express from 'express';
import request from 'supertest';
import { createRateLimitMiddleware, resolveRateLimitMax } from '../../src/middlewares/rate-limit.middleware';
import { createRadarRouter } from '../../src/modules/radar/radar.routes';

describe('rate-limit.middleware', () => {
  it('resolveRateLimitMax valida enteros positivos y aplica fallback en valores inválidos', () => {
    expect(resolveRateLimitMax(undefined, 15)).toBe(15);
    expect(resolveRateLimitMax('', 15)).toBe(15);
    expect(resolveRateLimitMax('0', 15)).toBe(15);
    expect(resolveRateLimitMax('-3', 15)).toBe(15);
    expect(resolveRateLimitMax('2.5', 15)).toBe(15);
    expect(resolveRateLimitMax('25', 15)).toBe(25);
  });

  it('responde 429 ERR_RATE_LIMIT_EXCEEDED con cabeceras Retry-After y RateLimit-* al superar el máximo', async () => {
    const limiter = createRateLimitMiddleware({
      name: 'test-login',
      windowMs: 60_000,
      max: 2,
      message: 'Demasiados intentos.',
    });

    const app = express();
    app.post('/login', limiter, (_req, res) => res.status(200).json({ ok: true }));

    const r1 = await request(app).post('/login');
    expect(r1.status).toBe(200);
    expect(r1.headers['ratelimit-limit']).toBe('2');
    expect(r1.headers['ratelimit-remaining']).toBe('1');

    const r2 = await request(app).post('/login');
    expect(r2.status).toBe(200);
    expect(r2.headers['ratelimit-remaining']).toBe('0');

    const r3 = await request(app).post('/login');
    expect(r3.status).toBe(429);
    expect(r3.headers['retry-after']).toBeDefined();
    expect(r3.body).toEqual({
      error: true,
      message: 'Demasiados intentos.',
      code: 'ERR_RATE_LIMIT_EXCEEDED',
    });

    limiter.reset();
    const r4 = await request(app).post('/login');
    expect(r4.status).toBe(200);
  });

  it('impide evasión mediante X-Forwarded-For falsificado cuando trust proxy está desactivado', async () => {
    const limiter = createRateLimitMiddleware({
      name: 'no-proxy',
      windowMs: 60_000,
      max: 1,
      message: 'Límite excedido.',
    });

    const app = express();
    app.set('trust proxy', false);
    app.post('/register', limiter, (_req, res) => res.status(201).json({ ok: true }));

    const first = await request(app).post('/register').set('X-Forwarded-For', '203.0.113.10');
    expect(first.status).toBe(201);

    const spoofedAttempt = await request(app).post('/register').set('X-Forwarded-For', '198.51.100.77');
    expect(spoofedAttempt.status).toBe(429);
  });

  it('con trust proxy = 1 (Render) toma el salto real del proxy e ignora prefijos falsificados', async () => {
    const limiter = createRateLimitMiddleware({
      name: 'render-proxy',
      windowMs: 60_000,
      max: 1,
      message: 'Límite excedido.',
    });

    const app = express();
    app.set('trust proxy', 1);
    app.post('/login', limiter, (_req, res) => res.status(200).json({ ok: true }));

    const client1 = await request(app).post('/login').set('X-Forwarded-For', '1.1.1.1, 203.0.113.50');
    expect(client1.status).toBe(200);

    // El atacante cambia la IP más a la izquierda, pero el salto del proxy (203.0.113.50) es el mismo
    const client1Spoof = await request(app).post('/login').set('X-Forwarded-For', '9.9.9.9, 203.0.113.50');
    expect(client1Spoof.status).toBe(429);

    // Un segundo cliente distinto tras el mismo proxy sí tiene cuota propia
    const client2 = await request(app).post('/login').set('X-Forwarded-For', '198.51.100.25');
    expect(client2.status).toBe(200);
  });

  it('omite el conteo cuando enabled es false y expulsa entradas viejas al alcanzar maxEntries', async () => {
    const disabledLimiter = createRateLimitMiddleware({
      name: 'disabled',
      windowMs: 60_000,
      max: 1,
      message: 'No debe bloquear',
      enabled: false,
    });
    const app = express();
    app.post('/disabled', disabledLimiter, (_req, res) => res.status(200).json({ ok: true }));
    expect((await request(app).post('/disabled')).status).toBe(200);
    expect((await request(app).post('/disabled')).status).toBe(200);

    let keyIdx = 0;
    const bounded = createRateLimitMiddleware({
      name: 'bounded',
      windowMs: 60_000,
      max: 1,
      message: 'Bloqueado',
      maxEntries: 2,
      keyGenerator: () => `k-${keyIdx++}`,
    });
    const appBounded = express();
    appBounded.post('/bounded', bounded, (_req, res) => res.status(200).json({ ok: true }));
    expect((await request(appBounded).post('/bounded')).status).toBe(200);
    expect((await request(appBounded).post('/bounded')).status).toBe(200);
    expect((await request(appBounded).post('/bounded')).status).toBe(200);
  });

  it('purga entradas expiradas antes de expulsar activas y tolera req.ip ausente', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-29T12:00:00Z'));

    const middleware = createRateLimitMiddleware({
      name: 'prune-expired',
      windowMs: 1000,
      max: 1,
      message: 'Rate limit',
      maxEntries: 1,
    });

    const runDirect = (ip?: string) => {
      const res: any = {
        setHeader: jest.fn(),
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
      };
      const next = jest.fn();
      middleware({ ip } as any, res, next);
      return { res, next };
    };

    expect(runDirect(undefined).next).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1500);
    // La entrada anterior expiró: debe limpiarse al superar maxEntries=1
    expect(runDirect('10.0.0.1').next).toHaveBeenCalledTimes(1);
    expect(runDirect('10.0.0.1').res.status).toHaveBeenCalledWith(429);

    jest.useRealTimers();
  });

  it('en createRadarRouter usa fallback por IP cuando req.user no trae user_id y limita tras reportMax', async () => {
    const fakeController = {
      getStatus: jest.fn((_req, res) => res.status(200).json({ ok: true })),
      submitReport: jest.fn((_req, res) => res.status(200).json({ updated: true })),
    } as any;
    const passGuard: express.RequestHandler = (req, _res, next) => {
      req.user = { has_accepted_terms: true } as any;
      next();
    };
    const router = createRadarRouter(fakeController, passGuard, { reportMax: 1 });
    const app = express();
    app.use(express.json());
    app.use('/radar', router);

    expect((await request(app).post('/radar/report').send({ node: 'comedor', status: 'fluid' })).status).toBe(200);
    expect((await request(app).post('/radar/report').send({ node: 'comedor', status: 'fluid' })).status).toBe(429);
  });
});

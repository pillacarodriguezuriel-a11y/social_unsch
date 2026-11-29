jest.mock('../../src/config/database', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../src/config/jwt', () => ({ signAccessToken: jest.fn(), verifyAccessToken: jest.fn() }));

import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { Application } from 'express';
import { createTestApp } from '../helpers/test-app';
import { buildOpenApiDocument } from '../../src/docs/openapi';

function normalizeExpressRoutePath(prefix: string, routePath: string): string {
  const joined = `${prefix}${routePath}`.replace(/\/+/g, '/');
  const trimmed = joined.length > 1 && joined.endsWith('/') ? joined.slice(0, -1) : joined;
  return trimmed.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function extractMountPrefix(regexp: RegExp): string {
  const src = regexp.source
    .replace(/^\^/, '')
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
    .replace(/\(\?=\\\/\|\$\)$/, '')
    .replace(/\\\//g, '/');
  return src === '/' ? '' : src;
}

function collectExpressRoutes(app: Application): Set<string> {
  const routes = new Set<string>();
  const stack = (app as unknown as { _router?: { stack?: any[] } })._router?.stack ?? [];

  const walk = (layers: any[], prefix: string) => {
    for (const layer of layers) {
      if (layer.route) {
        const routePath = normalizeExpressRoutePath(prefix, layer.route.path);
        for (const [method, active] of Object.entries(layer.route.methods ?? {})) {
          if (active && ['get', 'post', 'put', 'patch', 'delete'].includes(method)) {
            routes.add(`${method.toUpperCase()} ${routePath}`);
          }
        }
      } else if (layer.name === 'router' && layer.handle?.stack) {
        const mountPrefix = `${prefix}${extractMountPrefix(layer.regexp)}`.replace(/\/+/g, '/');
        if (mountPrefix.startsWith('/api/docs')) continue;
        walk(layer.handle.stack, mountPrefix);
      }
    }
  };

  walk(stack, '');
  return routes;
}

function collectOpenApiRoutes(spec: ReturnType<typeof buildOpenApiDocument>): Set<string> {
  const routes = new Set<string>();
  for (const [p, ops] of Object.entries(spec.paths ?? {})) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      if ((ops as Record<string, unknown>)[method]) {
        routes.add(`${method.toUpperCase()} ${p}`);
      }
    }
  }
  return routes;
}

describe('OpenAPI & Swagger UI', () => {
  const app = createTestApp();

  it('sirve la especificación JSON OpenAPI 3.0.3 en GET /api/openapi.json sin secretos ni tokens reales', async () => {
    const res = await request(app).get('/api/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.info?.title).toBe('SOCIAL-UNSCH API');
    expect(res.body.components?.securitySchemes?.bearerAuth).toMatchObject({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });

    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/BEGIN (RSA )?PRIVATE KEY/);
    expect(raw).not.toMatch(/postgres(ql)?:\/\//i);
    expect(raw).not.toMatch(/rediss?:\/\//i);
    expect(raw).not.toMatch(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
  });

  it('sirve Swagger UI en GET /api/docs/ con CSP compatible', async () => {
    const res = await request(app).get('/api/docs/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('swagger-ui');
    expect(res.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
  });

  it('alinea exactamente las rutas implementadas en Express con los paths y operationIds de OpenAPI', () => {
    const spec = buildOpenApiDocument();
    const expressRoutes = collectExpressRoutes(app);
    const openApiRoutes = collectOpenApiRoutes(spec);

    expect([...expressRoutes].sort()).toEqual([...openApiRoutes].sort());

    const operationIds = new Set<string>();
    for (const ops of Object.values(spec.paths ?? {})) {
      for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        const op = (ops as Record<string, any>)[method];
        if (op) {
          expect(typeof op.operationId).toBe('string');
          expect(operationIds.has(op.operationId)).toBe(false);
          operationIds.add(op.operationId);
          expect(Array.isArray(op.tags) && op.tags.length > 0).toBe(true);
        }
      }
    }

    // Rutas protegidas declaran security bearerAuth; rutas públicas no la exigen
    const paths = spec.paths as Record<string, any>;
    expect(paths['/health/live'].get.security).toBeUndefined();
    expect(paths['/api/v1/auth/login'].post.security).toBeUndefined();
    expect(paths['/api/v1/catalogs'].get.security).toBeUndefined();
    expect(paths['/api/v1/radar/status'].get.security).toEqual([{ bearerAuth: [] }]);
    expect(paths['/api/v1/feed'].post.security).toEqual([{ bearerAuth: [] }]);
    expect(paths['/api/v1/carpooling/{route_id}/confirm'].patch.security).toEqual([{ bearerAuth: [] }]);
  });

  it('mantiene docs/api/openapi.json sincronizado con la especificación generada', () => {
    const specPath = path.resolve(__dirname, '../../../../docs/api/openapi.json');
    expect(fs.existsSync(specPath)).toBe(true);
    const diskContent = JSON.parse(fs.readFileSync(specPath, 'utf8'));
    expect(diskContent).toEqual(buildOpenApiDocument());
  });
});

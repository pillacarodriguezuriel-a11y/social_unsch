/**
 * Carga mixta representativa para línea base (10 VU), carga progresiva (25, 50 VU), estrés (100 VU)
 * y verificación de recuperación post-pico.
 *
 * Incluye las operaciones representativas exigidas en la Fase 5:
 *  - Lectura de catálogos institucionales (con caché Redis).
 *  - Lectura paginada de Feed comunitario.
 *  - Consulta de estado de Campus Radar.
 *  - Exploración de Marketplace y bandeja de Chat Privado.
 *  - Publicación en Feed (~10% de iteraciones) y reportes de Campus Radar (~5%).
 *  - Inicio de sesión con cuentas sintéticas (~2% de iteraciones, bcrypt real).
 */
import http from 'k6/http';
import { check, group } from 'k6';
import { BASE_URL, accountForVu, authHeaders, jsonSummary } from './lib/common.js';

const TARGET = Number(__ENV.VUS || 50);

export const options = {
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  scenarios: {
    mezcla: {
      executor: 'constant-vus',
      vus: TARGET,
      duration: __ENV.DURATION || '35s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{ruta:catalogs}': ['p(95)<500'],
    'http_req_duration{ruta:feed-lectura}': ['p(95)<800'],
    'http_req_duration{ruta:feed-escritura}': ['p(95)<1000'],
    'http_req_duration{ruta:radar-estado}': ['p(95)<500'],
    'http_req_duration{ruta:marketplace-lectura}': ['p(95)<800'],
    'http_req_duration{ruta:chat-bandeja}': ['p(95)<800'],
  },
  discardResponseBodies: false,
};

const NODOS = [
  { node: 'comedor', status: 'fluid' },
  { node: 'comedor', status: 'medium_queue' },
  { node: 'rectorado', status: 'empty_window' },
  { node: 'biblioteca_floor_1', status: '40' },
  { node: 'biblioteca_floor_2', status: '70' },
];

export default function () {
  const account = accountForVu();
  const auth = authHeaders(account);

  group('lectura', () => {
    const catalogs = http.get(`${BASE_URL}/api/v1/catalogs`, { tags: { ruta: 'catalogs' } });
    check(catalogs, { 'catálogos 200': (r) => r.status === 200 });

    const feed = http.get(`${BASE_URL}/api/v1/feed?limit=20`, { ...auth, tags: { ruta: 'feed-lectura' } });
    check(feed, { 'feed 200': (r) => r.status === 200 });

    const radar = http.get(`${BASE_URL}/api/v1/radar/status`, { ...auth, tags: { ruta: 'radar-estado' } });
    check(radar, { 'radar 200': (r) => r.status === 200 });

    if (__ITER % 2 === 0) {
      const market = http.get(`${BASE_URL}/api/v1/marketplace?limit=12`, {
        ...auth,
        tags: { ruta: 'marketplace-lectura' },
      });
      check(market, { 'marketplace 200': (r) => r.status === 200 });
    } else {
      const chat = http.get(`${BASE_URL}/api/v1/chat/conversations?limit=15`, {
        ...auth,
        tags: { ruta: 'chat-bandeja' },
      });
      check(chat, { 'chat 200': (r) => r.status === 200 });
    }
  });

  if (__ITER % 10 === 0) {
    group('escritura', () => {
      const post = http.post(
        `${BASE_URL}/api/v1/feed`,
        JSON.stringify({ content: `Publicacion sintetica VU${__VU} iteracion ${__ITER} ${Date.now()}` }),
        { ...auth, tags: { ruta: 'feed-escritura' } }
      );
      check(post, { 'publicación 201': (r) => r.status === 201 });
    });
  }

  if (__ITER % 20 === 7) {
    const voto = NODOS[__VU % NODOS.length];
    const vote = http.post(`${BASE_URL}/api/v1/radar/report`, JSON.stringify(voto), {
      ...auth,
      tags: { ruta: 'radar-reporte' },
    });
    check(vote, { 'reporte de radar aceptado': (r) => r.status === 200 || r.status === 201 });
  }

  if (__ITER % 50 === 13 && account.email && account.password) {
    const login = http.post(
      `${BASE_URL}/api/v1/auth/login`,
      JSON.stringify({ email: account.email, password: account.password }),
      { headers: { 'Content-Type': 'application/json' }, tags: { ruta: 'auth-login' } }
    );
    check(login, { 'login periódico 200': (r) => r.status === 200 });
  }
}

export function handleSummary(data) {
  return jsonSummary(data);
}

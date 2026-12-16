/**
 * Humo (1 VU): comprueba que todas las operaciones representativas responden 2xx antes de iniciar
 * las fases de carga progresiva, estrés, pico y comparación de caché.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, accountForVu, authHeaders, jsonSummary } from './lib/common.js';

export const options = {
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  vus: 1,
  duration: __ENV.DURATION || '15s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const account = accountForVu();
  const auth = authHeaders(account);

  if (account.email && account.password) {
    const login = http.post(
      `${BASE_URL}/api/v1/auth/login`,
      JSON.stringify({ email: account.email, password: account.password }),
      { headers: { 'Content-Type': 'application/json' }, tags: { ruta: 'auth-login' } }
    );
    check(login, { 'login sintético 200': (r) => r.status === 200 });
  }

  const catalogs = http.get(`${BASE_URL}/api/v1/catalogs`, { tags: { ruta: 'catalogs' } });
  check(catalogs, {
    'catálogos 200': (r) => r.status === 200,
    'catálogos traen facultades': (r) => (r.json('data.faculties') || []).length > 0,
  });

  const feed = http.get(`${BASE_URL}/api/v1/feed?limit=20`, { ...auth, tags: { ruta: 'feed-lectura' } });
  check(feed, { 'feed 200': (r) => r.status === 200 });

  const radar = http.get(`${BASE_URL}/api/v1/radar/status`, { ...auth, tags: { ruta: 'radar-estado' } });
  check(radar, { 'radar 200': (r) => r.status === 200 });

  const marketplace = http.get(`${BASE_URL}/api/v1/marketplace?limit=12`, {
    ...auth,
    tags: { ruta: 'marketplace-lectura' },
  });
  check(marketplace, { 'marketplace 200': (r) => r.status === 200 });

  const chat = http.get(`${BASE_URL}/api/v1/chat/conversations?limit=15`, {
    ...auth,
    tags: { ruta: 'chat-bandeja' },
  });
  check(chat, { 'chat bandeja 200': (r) => r.status === 200 });

  const publish = http.post(
    `${BASE_URL}/api/v1/feed`,
    JSON.stringify({ content: `Humo del banco de carga ${Date.now()}` }),
    { ...auth, tags: { ruta: 'feed-escritura' } }
  );
  check(publish, { 'publicación 201': (r) => r.status === 201 });

  const health = http.get(`${BASE_URL}/health/ready`, { tags: { ruta: 'salud' } });
  check(health, { 'readiness 200': (r) => r.status === 200 });

  const healthCache = http.get(`${BASE_URL}/health/cache`, { tags: { ruta: 'salud-cache' } });
  check(healthCache, { 'health cache 200': (r) => r.status === 200 });

  sleep(1);
}

export function handleSummary(data) {
  return jsonSummary(data);
}

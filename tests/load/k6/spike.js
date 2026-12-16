/**
 * Prueba de pico corto (Short Spike Test): salto abrupto de 10 a 100 usuarios virtuales y retorno a 10 VU.
 *
 * Evalúa si el bucle de eventos de Node.js, el pool de PostgreSQL y la caché Redis absorben una
 * ráfaga repentina (p. ej. apertura de matrícula o anuncio universitario) sin errores 5xx ni fuga
 * de conexiones, y recuperan latencia normal inmediatamente al bajar la concurrencia.
 */
import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, accountForVu, authHeaders, jsonSummary } from './lib/common.js';

export const options = {
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  scenarios: {
    pico: {
      executor: 'ramping-vus',
      startVUs: 10,
      stages: [
        { duration: '5s', target: 10 },
        { duration: '5s', target: 100 },
        { duration: '15s', target: 100 },
        { duration: '5s', target: 10 },
        { duration: '10s', target: 10 },
      ],
      gracefulRampDown: '3s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{ruta:catalogs}': ['p(95)<500'],
    'http_req_duration{ruta:feed-lectura}': ['p(95)<1000'],
  },
};

export default function () {
  const account = accountForVu();
  const auth = authHeaders(account);

  const catalogs = http.get(`${BASE_URL}/api/v1/catalogs`, { tags: { ruta: 'catalogs' } });
  check(catalogs, { 'catálogos 200': (r) => r.status === 200 });

  const feed = http.get(`${BASE_URL}/api/v1/feed?limit=20`, { ...auth, tags: { ruta: 'feed-lectura' } });
  check(feed, { 'feed 200': (r) => r.status === 200 });

  const radar = http.get(`${BASE_URL}/api/v1/radar/status`, { ...auth, tags: { ruta: 'radar-estado' } });
  check(radar, { 'radar 200': (r) => r.status === 200 });
}

export function handleSummary(data) {
  return jsonSummary(data);
}

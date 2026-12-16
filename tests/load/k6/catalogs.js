/**
 * Catálogo institucional a tasa de llegada constante (bucle abierto).
 *
 * Es el escenario que mide el beneficio de la caché: se ejecuta dos veces, con CACHE_ENABLED=true
 * y con CACHE_ENABLED=false, contra la misma pila y el mismo volumen de datos. La tasa de llegada
 * se fija (no depende del tiempo de respuesta), de modo que ambas ejecuciones someten al sistema a
 * exactamente la misma demanda y las diferencias de latencia son atribuibles a la caché.
 */
import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL, COMMON_THRESHOLDS, jsonSummary } from './lib/common.js';

const RATE = Number(__ENV.RATE || 120);
const DURATION = __ENV.DURATION || '60s';

export const options = {
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  scenarios: {
    catalogos: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: DURATION,
      preAllocatedVUs: Number(__ENV.PRE_VUS || 50),
      maxVUs: Number(__ENV.MAX_VUS || 200),
    },
  },
  thresholds: COMMON_THRESHOLDS,
};

export default function () {
  const res = http.get(`${BASE_URL}/api/v1/catalogs`, { tags: { ruta: 'catalogs' } });
  check(res, {
    'catálogos 200': (r) => r.status === 200,
    'catálogos completos': (r) => (r.json('data.schools') || []).length > 0,
  });
}

export function handleSummary(data) {
  return jsonSummary(data);
}

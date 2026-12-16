import { SharedArray } from 'k6/data';

/**
 * Salvaguarda obligatoria anti-producción: rechaza en fase de inicialización de k6 cualquier
 * URL que no apunte estrictamente a localhost / 127.0.0.1 o que coincida con dominios remotos.
 */
function assertStrictlyLocalBaseUrl(rawUrl) {
  const forbidden = /(socialunsch\.me|onrender\.com|supabase\.co|upstash\.io|vercel\.app)/i;
  const localMatch = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/.*)?$/i;
  if (!localMatch.test(rawUrl) || forbidden.test(rawUrl)) {
    throw new Error(
      `SEGURIDAD: k6 rechazó BASE_URL="${rawUrl}". Las campañas de carga están permitidas exclusivamente contra http://127.0.0.1 o http://localhost aislados.`
    );
  }
  return rawUrl;
}

/** URL base de la API bajo prueba. El orquestador siempre apunta a 127.0.0.1. */
export const BASE_URL = assertStrictlyLocalBaseUrl(__ENV.BASE_URL || 'http://127.0.0.1:3610');

/** Etiqueta del escenario, usada en el nombre del archivo de resultados. */
export const SCENARIO_LABEL = __ENV.SCENARIO_LABEL || 'sin-etiqueta';

/** Ruta del archivo JSON temporal con las cuentas sintéticas sembradas (correo + token aceptado). */
const TOKENS_FILE = __ENV.TOKENS_FILE || './accounts.json';

export const accounts = new SharedArray('cuentas', () => JSON.parse(open(TOKENS_FILE)));

export function authHeaders(account) {
  return {
    headers: {
      Authorization: `Bearer ${account.token}`,
      'Content-Type': 'application/json',
    },
  };
}

/** Reparte las cuentas entre usuarios virtuales de forma determinista. */
export function accountForVu() {
  return accounts[(__VU - 1) % accounts.length];
}

/**
 * Umbrales comunes de ingeniería propuestos para validación normal en entorno aislado.
 */
export const COMMON_THRESHOLDS = {
  http_req_failed: ['rate<0.01'],
  http_req_duration: ['p(95)<500', 'p(99)<1500'],
  checks: ['rate>0.99'],
};

/** Escribe el resumen completo de k6 en JSON junto a un resumen legible en stdout. */
export function jsonSummary(data) {
  return {
    stdout: textLine(data),
    [`${__ENV.SUMMARY_PATH || 'summary'}.json`]: JSON.stringify(data, null, 2),
  };
}

function textLine(data) {
  const m = data.metrics || {};
  const dur = m.http_req_duration ? m.http_req_duration.values : {};
  const reqs = m.http_reqs ? m.http_reqs.values : {};
  const failed = m.http_req_failed ? m.http_req_failed.values : {};
  const dropped = m.dropped_iterations ? m.dropped_iterations.values : {};
  return [
    '',
    `[${SCENARIO_LABEL}] solicitudes=${reqs.count ?? 0} rps=${(reqs.rate ?? 0).toFixed(2)} descartadas=${dropped.count ?? 0}`,
    `[${SCENARIO_LABEL}] p50=${fmt(dur.med)} p90=${fmt(dur['p(90)'])} p95=${fmt(dur['p(95)'])} p99=${fmt(dur['p(99)'])} max=${fmt(dur.max)}`,
    `[${SCENARIO_LABEL}] tasa de error=${((failed.rate ?? 0) * 100).toFixed(3)}%`,
    '',
  ].join('\n');
}

function fmt(v) {
  return typeof v === 'number' ? `${v.toFixed(2)}ms` : 'n/d';
}

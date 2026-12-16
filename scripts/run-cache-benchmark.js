#!/usr/bin/env node
'use strict';
/**
 * Medición del beneficio de la caché del catálogo institucional.
 *
 * La primera campaña comparó caché activa frente a desactivada a 400 solicitudes/s y el resultado
 * no fue concluyente en latencia: a esa tasa el **generador** se quedó corto (k6 descartó 2 564 y
 * 2 179 iteraciones respectivamente, con el grupo de usuarios virtuales agotado en 200), de modo
 * que ambas ejecuciones midieron el límite del banco y no el del sistema.
 *
 * Este script repite la comparación como un barrido de tasas que la máquina sí sostiene
 * (50, 100 y 200 solicitudes/s por omisión) y registra, para cada punto y cada configuración:
 * latencia, errores, iteraciones descartadas, CPU y memoria del proceso de la API, y —lo más
 * importante— las conexiones abiertas contra PostgreSQL, que es lo que la caché debe evitar.
 *
 * Uso: npm run load:cache   (variable opcional CACHE_BENCH_RATES)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { LoadEnvironment, seedAccounts, ROOT } = require('../tests/load/lib/load-stack');

const K6_DIR = path.join(ROOT, 'tests', 'load', 'k6');
const OUT_DIR = path.join(ROOT, 'docs', '08-rendimiento', 'evidencias');
const CACHE_DOC_DIR = path.join(ROOT, 'docs', '08-rendimiento', 'cache');

function resolveK6Bin() {
  if (process.env.K6_BIN) return process.env.K6_BIN;
  const userBin = path.join(os.homedir(), 'bin', process.platform === 'win32' ? 'k6.exe' : 'k6');
  if (fs.existsSync(userBin)) return userBin;
  return 'k6';
}

const cfg = {
  tasas: (process.env.CACHE_BENCH_RATES || '50,100,200').split(',').map((n) => Number(n.trim())),
  duracion: process.env.CACHE_BENCH_DURATION || '40s',
  cuentas: Number(process.env.CACHE_BENCH_ACCOUNTS || 3),
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function gitInfo() {
  const sh = (a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
  try {
    return { commit: sh(['rev-parse', 'HEAD']), commitCorto: sh(['rev-parse', '--short', 'HEAD']), rama: sh(['rev-parse', '--abbrev-ref', 'HEAD']) };
  } catch {
    return { commit: 'desconocido', commitCorto: 'desconocido', rama: 'desconocida' };
  }
}

function runK6(nombre, env) {
  const base = path.join(CACHE_DOC_DIR, 'k6-resumenes', nombre);
  fs.mkdirSync(path.dirname(base), { recursive: true });
  const child = spawn(resolveK6Bin(), ['run', '--quiet', '--no-usage-report', path.join(K6_DIR, 'catalogs.js')], {
    cwd: path.dirname(base),
    env: { ...process.env, ...env, SCENARIO_LABEL: nombre, SUMMARY_PATH: nombre, K6_NO_USAGE_REPORT: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (c) => process.stdout.write(c));
  child.stderr.on('data', (c) => process.stderr.write(c));
  return new Promise((resolve) => {
    child.once('exit', (code) => {
      let resumen = null;
      try {
        resumen = JSON.parse(fs.readFileSync(`${base}.json`, 'utf8'));
      } catch { /* sin resumen */ }
      resolve({ exitCode: code, umbralesCumplidos: code === 0, resumen });
    });
  });
}

function muestrear(env, intervalMs = 2000) {
  const muestras = [];
  let activo = true;
  const bucle = (async () => {
    while (activo) {
      try {
        muestras.push(await env.connectionStats());
      } catch { /* instante sin lectura */ }
      await sleep(intervalMs);
    }
  })();
  return {
    async stop() {
      activo = false;
      await bucle;
      const totales = muestras.map((m) => m.total);
      const activas = muestras.map((m) => m.byState.active || 0);
      const prom = (a) => (a.length ? Number((a.reduce((x, y) => x + y, 0) / a.length).toFixed(2)) : null);
      return {
        muestras: muestras.length,
        conexionesMedia: prom(totales),
        conexionesMax: totales.length ? Math.max(...totales) : null,
        conexionesActivasMedia: prom(activas),
      };
    },
  };
}

function resumirRecursos(telemetria, desde, hasta) {
  const v = telemetria.filter((t) => t.at >= desde && t.at <= hasta);
  if (!v.length) return null;
  const prom = (k) => Number((v.reduce((a, t) => a + (t[k] || 0), 0) / v.length).toFixed(2));
  return {
    muestras: v.length,
    cpuPctMedia: prom('cpuPct'),
    rssMbMedia: prom('rssMb'),
    bucleEventosP95MsMax: Number(Math.max(...v.map((t) => t.eventLoopP95Ms || 0)).toFixed(3)),
  };
}

function extraer(resumen) {
  if (!resumen) return null;
  const m = resumen.metrics;
  const d = m.http_req_duration?.values ?? {};
  const n = (x) => (typeof x === 'number' ? Number(x.toFixed(3)) : null);
  return {
    solicitudes: m.http_reqs?.values.count ?? null,
    rpsLogrado: n(m.http_reqs?.values.rate),
    iteracionesDescartadas: m.dropped_iterations?.values.count ?? 0,
    tasaErrorPct: n((m.http_req_failed?.values.rate ?? 0) * 100),
    latenciaMs: { media: n(d.avg), p50: n(d.med), p90: n(d['p(90)']), p95: n(d['p(95)']), p99: n(d['p(99)']), max: n(d.max) },
  };
}

async function leerEstadisticasMotores(env) {
  const pgRow = await env.withDb(async (c) => {
    const r = await c.query(
      'SELECT xact_commit::bigint AS tx, tup_returned::bigint AS filas FROM pg_stat_database WHERE datname = current_database()'
    );
    return r.rows[0] || { tx: 0, filas: 0 };
  });
  const infoRaw = env.infra.redisCli('INFO', 'stats') || '';
  const parseInfo = (key) => {
    const m = infoRaw.match(new RegExp(`^${key}:(\\d+)`, 'm'));
    return m ? Number(m[1]) : 0;
  };
  return {
    pgTx: Number(pgRow.tx),
    pgFilasDevueltas: Number(pgRow.filas),
    redisComandos: parseInfo('total_commands_processed'),
    redisHits: parseInfo('keyspace_hits'),
    redisMisses: parseInfo('keyspace_misses'),
  };
}

async function medirConfiguracion({ cacheActiva, puerto, cuentasFile }) {
  const env = new LoadEnvironment({ cacheEnabled: cacheActiva, apiPort: puerto });
  const puntos = [];
  try {
    await env.startInfra();
    await env.startApi();
    const escuela = await env.withDb(async (c) => (await c.query('SELECT id FROM professional_schools ORDER BY id LIMIT 1')).rows[0]);
    await seedAccounts(env.baseUrl, cfg.cuentas, { schoolId: escuela.id, prefix: cacheActiva ? 'cacheon' : 'cacheoff' });

    const saludArranque = cacheActiva ? await (await fetch(`${env.baseUrl}/health/cache`)).json() : null;
    // Calentamiento: puebla la caché para medir operación estable sin mezclar la primera consulta en frío.
    for (let i = 0; i < 15; i += 1) await fetch(`${env.baseUrl}/api/v1/catalogs`).catch(() => {});
    await sleep(1000);
    const saludPostCalentamiento = cacheActiva ? await (await fetch(`${env.baseUrl}/health/cache`)).json() : null;

    for (const tasa of cfg.tasas) {
      const etiqueta = `catalogos-${cacheActiva ? 'con' : 'sin'}-cache-${tasa}rps`;
      console.log(`  · ${etiqueta}`);
      const cacheAntes = cacheActiva ? await (await fetch(`${env.baseUrl}/health/cache`)).json() : null;
      const motoresAntes = await leerEstadisticasMotores(env);
      const sonda = muestrear(env);
      const t0 = Date.now();
      const r = await runK6(etiqueta, {
        BASE_URL: env.baseUrl,
        TOKENS_FILE: cuentasFile,
        RATE: String(tasa),
        DURATION: cfg.duracion,
        PRE_VUS: String(Math.max(40, tasa)),
        MAX_VUS: String(Math.max(200, tasa * 4)),
      });
      const t1 = Date.now();
      const conexiones = await sonda.stop();
      const motoresDespues = await leerEstadisticasMotores(env);
      const cacheDespues = cacheActiva ? await (await fetch(`${env.baseUrl}/health/cache`)).json() : null;

      puntos.push({
        tasaObjetivo: tasa,
        cacheActiva,
        arranqueLimpioP30: saludArranque && saludPostCalentamiento
          ? {
              estadoInicial: saludArranque.status,
              erroresArranque: saludPostCalentamiento.metrics.errors,
              fallbacksArranque: saludPostCalentamiento.metrics.fallbacks,
              cortacircuitosAbierto: saludPostCalentamiento.metrics.circuitOpen,
            }
          : null,
        umbralesCumplidos: r.umbralesCumplidos,
        metricas: extraer(r.resumen),
        recursosApi: resumirRecursos(env.telemetry(), t0, t1),
        postgres: {
          ...conexiones,
          consultasTxDelta: Math.max(0, motoresDespues.pgTx - motoresAntes.pgTx - conexiones.muestras * 2 - 2),
          filasDevueltasDelta: Math.max(0, motoresDespues.pgFilasDevueltas - motoresAntes.pgFilasDevueltas),
        },
        redisOperaciones: {
          comandosProcesadosDelta: Math.max(0, motoresDespues.redisComandos - motoresAntes.redisComandos - 1),
          keyspaceHitsDelta: Math.max(0, motoresDespues.redisHits - motoresAntes.redisHits),
          keyspaceMissesDelta: Math.max(0, motoresDespues.redisMisses - motoresAntes.redisMisses),
        },
        cacheDelta: cacheAntes && cacheDespues
          ? {
              aciertos: cacheDespues.metrics.hits - cacheAntes.metrics.hits,
              fallos: cacheDespues.metrics.misses - cacheAntes.metrics.misses,
              errores: cacheDespues.metrics.errors - cacheAntes.metrics.errors,
              omitidas: cacheDespues.metrics.bypassed - cacheAntes.metrics.bypassed,
            }
          : null,
      });
      await sleep(4000);
    }
  } finally {
    await env.stop().catch(() => {});
  }
  return puntos;
}

async function main() {
  console.log('=== SOCIAL-UNSCH · Beneficio medido de la caché del catálogo institucional ===');
  const cuentasFile = path.join(os.tmpdir(), `social-unsch-k6-cache-accounts-${process.pid}.json`).replace(/\\/g, '/');
  fs.writeFileSync(cuentasFile, '[{"token":"sin-uso"}]');

  let conCache;
  let sinCache;
  try {
    console.log('[1/2] Con caché activa...');
    conCache = await medirConfiguracion({ cacheActiva: true, puerto: 3630, cuentasFile });
    console.log('[2/2] Con caché desactivada...');
    sinCache = await medirConfiguracion({ cacheActiva: false, puerto: 3631, cuentasFile });
  } finally {
    try { fs.unlinkSync(cuentasFile); } catch { /* temporal ya eliminado */ }
  }

  const comparacion = cfg.tasas.map((tasa) => {
    const a = conCache.find((p) => p.tasaObjetivo === tasa);
    const b = sinCache.find((p) => p.tasaObjetivo === tasa);
    // Nota: x puede ser 0 legítimamente (la caché deja la base sin conexiones abiertas),
    // así que sólo se descarta el cálculo cuando falta un dato o la referencia es 0.
    const mejora = (x, y) =>
      Number.isFinite(x) && Number.isFinite(y) && y !== 0
        ? Number((((y - x) / y) * 100).toFixed(1))
        : null;
    return {
      tasa,
      conCache: {
        p95: a?.metricas?.latenciaMs.p95,
        p50: a?.metricas?.latenciaMs.p50,
        p99: a?.metricas?.latenciaMs.p99,
        rps: a?.metricas?.rpsLogrado,
        tasaErrorPct: a?.metricas?.tasaErrorPct,
        iteracionesDescartadas: a?.metricas?.iteracionesDescartadas,
        cpuPct: a?.recursosApi?.cpuPctMedia,
        rssMb: a?.recursosApi?.rssMbMedia,
        conexionesPgMedia: a?.postgres?.conexionesMedia,
        consultasPgTxDelta: a?.postgres?.consultasTxDelta,
        filasPgDelta: a?.postgres?.filasDevueltasDelta,
        redisOpsDelta: a?.redisOperaciones?.comandosProcesadosDelta,
        aciertos: a?.cacheDelta?.aciertos,
        fallos: a?.cacheDelta?.fallos,
      },
      sinCache: {
        p95: b?.metricas?.latenciaMs.p95,
        p50: b?.metricas?.latenciaMs.p50,
        p99: b?.metricas?.latenciaMs.p99,
        rps: b?.metricas?.rpsLogrado,
        tasaErrorPct: b?.metricas?.tasaErrorPct,
        iteracionesDescartadas: b?.metricas?.iteracionesDescartadas,
        cpuPct: b?.recursosApi?.cpuPctMedia,
        rssMb: b?.recursosApi?.rssMbMedia,
        conexionesPgMedia: b?.postgres?.conexionesMedia,
        consultasPgTxDelta: b?.postgres?.consultasTxDelta,
        filasPgDelta: b?.postgres?.filasDevueltasDelta,
        redisOpsDelta: b?.redisOperaciones?.comandosProcesadosDelta,
      },
      reduccionP95Pct: mejora(a?.metricas?.latenciaMs.p95, b?.metricas?.latenciaMs.p95),
      reduccionP50Pct: mejora(a?.metricas?.latenciaMs.p50, b?.metricas?.latenciaMs.p50),
      reduccionCpuPct: mejora(a?.recursosApi?.cpuPctMedia, b?.recursosApi?.cpuPctMedia),
      reduccionConexionesPgPct: mejora(a?.postgres?.conexionesMedia, b?.postgres?.conexionesMedia),
    };
  });

  const evidencia = {
    generadoEn: new Date().toISOString(),
    git: gitInfo(),
    maquina: { plataforma: `${os.platform()} ${os.release()}`, cpuModelo: os.cpus()[0]?.model.trim(), cpuNucleosLogicos: os.cpus().length, node: process.version },
    configuracion: cfg,
    metodo: 'Tasa de llegada constante sobre GET /api/v1/catalogs, misma pila y mismo volumen, alternando CACHE_ENABLED. Se descartan los primeros segundos con un calentamiento explícito.',
    conCache,
    sinCache,
    comparacion,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(CACHE_DOC_DIR, { recursive: true });
  const fecha = new Date().toISOString().slice(0, 10);
  const salida = path.join(CACHE_DOC_DIR, `cache-beneficio-${fecha}.json`);
  fs.writeFileSync(salida, JSON.stringify(evidencia, null, 2), 'utf8');
  console.log('\nComparación:');
  for (const c of comparacion) {
    console.log(`  ${c.tasa} rps · p95 ${c.conCache.p95} ms (caché) vs ${c.sinCache.p95} ms (sin) · conexiones PG ${c.conCache.conexionesPgMedia} vs ${c.sinCache.conexionesPgMedia} · CPU ${c.conCache.cpuPct}% vs ${c.sinCache.cpuPct}%`);
  }
  console.log(`\nEvidencia escrita en ${path.relative(ROOT, salida)}`);
}

main().catch((e) => {
  console.error('La medición de caché falló:', e.message);
  process.exitCode = 1;
});

#!/usr/bin/env node
'use strict';
/**
 * Campaña integral y reproducible de pruebas de carga con Grafana k6 sobre pila local aislada (Fase 5).
 *
 * Escenarios ejecutados:
 *   1. Humo (1 VU): autenticación sintética, catálogos, feed L/E, radar, marketplace, chat y salud.
 *   2. Comparación de caché (200 req/s con CACHE_ENABLED=true vs false, PRE_VUS=200/MAX_VUS=500, 0 descartadas).
 *   3. Línea base (10 VU) y carga progresiva (25 VU, 50 VU) + estrés (100 VU).
 *   4. Pico corto (10 → 100 → 10 VU) y fase de recuperación post-pico (10 VU).
 *   5. Verificación explícita del limitador de tasa (RATE_LIMIT_ENABLED=true → HTTP 429 controlado, 0 errores 5xx).
 *
 * Salvaguardas estrictas:
 *   - Rechaza cualquier URL que no sea 127.0.0.1 o localhost (prohibido tocar Render, Supabase, Upstash, Vercel o socialunsch.me).
 *   - Guarda los tokens efímeros de cuentas sintéticas únicamente en os.tmpdir() y los elimina al terminar.
 *   - Conserva intactas las mediciones históricas de docs/08-rendimiento/evidencias/ (2026-12-10).
 *
 * Uso: npm run load
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const {
  LoadEnvironment,
  PASSWORD,
  assertIsolatedTargetUrl,
  seedAccounts,
  seedFeedPosts,
  ROOT,
} = require('../tests/load/lib/load-stack');

const K6_DIR = path.join(ROOT, 'tests', 'load', 'k6');
const K6_OUT_DIR = path.join(ROOT, 'docs', '08-rendimiento', 'k6');

const cfg = {
  accounts: Number(process.env.LOAD_ACCOUNTS || 30),
  basePosts: Number(process.env.LOAD_BASE_POSTS || 5000),
  catalogRate: Number(process.env.LOAD_CATALOG_RATE || 200),
  catalogDuration: process.env.LOAD_CATALOG_DURATION || '30s',
  catalogPreVus: Number(process.env.LOAD_CATALOG_PRE_VUS || 200),
  catalogMaxVus: Number(process.env.LOAD_CATALOG_MAX_VUS || 500),
  rampVus: (process.env.LOAD_VUS || '10,25,50,100').split(',').map((n) => Number(n.trim())),
  rampDuration: process.env.LOAD_DURATION || '30s',
  smokeDuration: process.env.LOAD_SMOKE_DURATION || '15s',
  recoveryDuration: process.env.LOAD_RECOVERY_DURATION || '20s',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function resolveK6Bin() {
  if (process.env.K6_BIN) return process.env.K6_BIN;
  const userBin = path.join(os.homedir(), 'bin', process.platform === 'win32' ? 'k6.exe' : 'k6');
  if (fs.existsSync(userBin)) return userBin;
  return 'k6';
}

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: 'utf8', ...opts }).trim();
}

function gitInfo() {
  try {
    return {
      commit: sh('git', ['rev-parse', 'HEAD'], { cwd: ROOT }),
      commitCorto: sh('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }),
      rama: sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT }),
      limpio: sh('git', ['status', '--porcelain'], { cwd: ROOT }) === '',
    };
  } catch {
    return { commit: 'desconocido', commitCorto: 'desconocido', rama: 'desconocida', limpio: false };
  }
}

function k6Version() {
  return sh(resolveK6Bin(), ['version']);
}

function maquina() {
  const cpus = os.cpus();
  return {
    plataforma: `${os.platform()} ${os.release()}`,
    arquitectura: os.arch(),
    cpuModelo: cpus.length ? cpus[0].model.trim() : 'desconocido',
    cpuNucleosLogicos: cpus.length,
    memoriaTotalGb: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
    node: process.version,
  };
}

function runK6(script, { label, env = {}, summaryName }) {
  assertIsolatedTargetUrl(env.BASE_URL || 'http://127.0.0.1:3610', 'BASE_URL');
  const summaryBase = path.join(K6_OUT_DIR, 'resumenes', summaryName);
  fs.mkdirSync(path.dirname(summaryBase), { recursive: true });
  const args = ['run', '--quiet', '--no-usage-report', path.join(K6_DIR, script)];
  const child = spawn(resolveK6Bin(), args, {
    cwd: path.dirname(summaryBase),
    env: {
      ...process.env,
      ...env,
      SCENARIO_LABEL: label,
      SUMMARY_PATH: summaryName,
      K6_NO_USAGE_REPORT: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (c) => {
    out += c.toString();
    process.stdout.write(c);
  });
  child.stderr.on('data', (c) => {
    out += c.toString();
    process.stderr.write(c);
  });
  return new Promise((resolve) => {
    child.once('exit', (code) => {
      let summary = null;
      const file = `${summaryBase}.json`;
      try {
        summary = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        /* sin resumen */
      }
      resolve({
        label,
        exitCode: code,
        umbralesCumplidos: code === 0,
        salida: out.slice(-4000),
        resumen: summary,
        archivo: path.relative(ROOT, file).replace(/\\/g, '/'),
      });
    });
  });
}

function startSampler(env, intervalMs = 2500) {
  const muestras = [];
  let activo = true;
  const bucle = (async () => {
    while (activo) {
      const t0 = Date.now();
      let conexiones = null;
      let contenedores = [];
      try {
        conexiones = await env.connectionStats();
      } catch {
        /* saturación puntual */
      }
      try {
        contenedores = env.containerStats();
      } catch {
        /* docker stats puntual */
      }
      muestras.push({ at: Date.now(), conexiones, contenedores });
      const resto = intervalMs - (Date.now() - t0);
      if (resto > 0) await sleep(resto);
    }
  })();
  return {
    async stop() {
      activo = false;
      await bucle;
      return muestras;
    },
  };
}

function resumirTelemetria(telemetria, desde, hasta) {
  const ventana = telemetria.filter((t) => t.at >= desde && t.at <= hasta);
  if (ventana.length === 0) return null;
  const serie = (clave) => ventana.map((t) => t[clave]).filter(Number.isFinite).sort((a, b) => a - b);
  const p = (arr, q) => (arr.length ? arr[Math.min(arr.length - 1, Math.ceil((q / 100) * arr.length) - 1)] : null);
  const cpu = serie('cpuPct');
  const rss = serie('rssMb');
  const loop = serie('eventLoopP95Ms');
  return {
    muestras: ventana.length,
    cpuPctMedia: Number((cpu.reduce((a, b) => a + b, 0) / (cpu.length || 1)).toFixed(2)),
    cpuPctP95: cpu.length ? Number(p(cpu, 95).toFixed(2)) : null,
    cpuPctMax: cpu.length ? Number(cpu[cpu.length - 1].toFixed(2)) : null,
    rssMbMedia: Number((rss.reduce((a, b) => a + b, 0) / (rss.length || 1)).toFixed(2)),
    rssMbMax: rss.length ? Number(rss[rss.length - 1].toFixed(2)) : null,
    bucleEventosP95Ms: loop.length ? Number(p(loop, 95).toFixed(3)) : null,
    bucleEventosMaxMs: loop.length ? Number(loop[loop.length - 1].toFixed(3)) : null,
  };
}

function resumirConexiones(muestras) {
  const totales = muestras.map((m) => (m.conexiones ? m.conexiones.total : null)).filter(Number.isFinite);
  if (totales.length === 0) return null;
  const ordenadas = [...totales].sort((a, b) => a - b);
  return {
    muestras: totales.length,
    media: Number((totales.reduce((a, b) => a + b, 0) / totales.length).toFixed(2)),
    maximo: ordenadas[ordenadas.length - 1],
    minimo: ordenadas[0],
  };
}

function extraerMetricas(resumen) {
  if (!resumen || !resumen.metrics) return null;
  const m = resumen.metrics;
  const dur = m.http_req_duration?.values ?? {};
  const reqs = m.http_reqs?.values ?? {};
  const fail = m.http_req_failed?.values ?? {};
  const iter = m.iteration_duration?.values ?? {};
  const checks = m.checks?.values ?? {};
  const dropped = m.dropped_iterations?.values ?? {};
  const num = (v) => (typeof v === 'number' ? Number(v.toFixed(3)) : null);
  return {
    solicitudes: reqs.count ?? null,
    solicitudesPorSegundo: num(reqs.rate),
    iteracionesDescartadas: dropped.count ?? 0,
    tasaErrorPct: num((fail.rate ?? 0) * 100),
    tasaChecksOkPct: num((checks.rate ?? 0) * 100),
    latenciaMs: {
      media: num(dur.avg),
      p50: num(dur.med),
      p90: num(dur['p(90)']),
      p95: num(dur['p(95)']),
      p99: num(dur['p(99)']),
      max: num(dur.max),
    },
    iteracionMsP95: num(iter['p(95)']),
    porRuta: Object.fromEntries(
      Object.entries(m)
        .filter(([k]) => k.startsWith('http_req_duration{ruta:'))
        .map(([k, v]) => [
          k.replace('http_req_duration{ruta:', '').replace('}', ''),
          {
            p50: num(v.values?.med),
            p90: num(v.values?.['p(90)']),
            p95: num(v.values?.['p(95)']),
            p99: num(v.values?.['p(99)']),
            media: num(v.values?.avg),
          },
        ])
    ),
  };
}

async function cacheStats(baseUrl) {
  const res = await fetch(`${baseUrl}/health/cache`).catch(() => null);
  if (!res || res.status !== 200) return null;
  return res.json();
}

async function verificarLimitadorTasa(env, cuentaPrueba) {
  await env.stopApi();
  env.options.apiPort += 1;
  await env.startApi({ RATE_LIMIT_ENABLED: 'true' });

  let ok200 = 0;
  let rechazadas429 = 0;
  let errores5xx = 0;

  // El limitador de login admite un umbral acotado por IP y ventana; enviamos 25 intentos seguidos
  // para comprobar que responde 429 controlado sin 5xx ni degradar /health/ready.
  for (let i = 0; i < 25; i += 1) {
    const res = await fetch(`${env.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cuentaPrueba.email, password: PASSWORD }),
    });
    if (res.status === 200) ok200 += 1;
    else if (res.status === 429) rechazadas429 += 1;
    else if (res.status >= 500) errores5xx += 1;
  }

  const ready = await fetch(`${env.baseUrl}/health/ready`);
  return {
    rateLimitEnabled: true,
    endpointProbado: 'POST /api/v1/auth/login',
    intentosEnviados: 25,
    aceptadas200: ok200,
    limitadasEsperadas429: rechazadas429,
    erroresInesperados5xx: errores5xx,
    saludPosteriorStatus: ready.status,
    verificado: rechazadas429 > 0 && errores5xx === 0 && ready.status === 200,
  };
}

async function main() {
  console.log('=== SOCIAL-UNSCH · Campaña integral k6 (entorno local aislado, anti-producción) ===');
  const inicio = Date.now();
  const accountsFile = path.join(os.tmpdir(), `social-unsch-k6-accounts-${process.pid}.json`);

  const evidencia = {
    generadoEn: new Date().toISOString(),
    herramienta: k6Version(),
    git: gitInfo(),
    maquina: maquina(),
    configuracion: cfg,
    objetivosPropuestosIngenieria: {
      nota: 'Umbrales técnicos de ingeniería propuestos para carga normal (no rúbrica oficial inventada).',
      p95CargaNormalMs: 500,
      tasaFalloInesperadoMaxPct: 1.0,
      iteracionesDescartadasCatalogos: 0,
      violacionesIntegridad: 0,
    },
    advertencias: [
      'Ejecutada exclusivamente contra 127.0.0.1 sobre contenedores desechables; bloqueada por código frente a socialunsch.me, Render, Supabase, Upstash y Vercel.',
      'En las fases de rendimiento sostenido RATE_LIMIT_ENABLED=false porque todo el tráfico sale de 127.0.0.1; el limitador se verifica de forma independiente en la fase final con RATE_LIMIT_ENABLED=true.',
      'Generador k6, API Node.js y contenedores Docker comparten la misma máquina física (12 hilos lógicos).',
    ],
    fases: [],
    verificacionRateLimit: null,
  };

  const env = new LoadEnvironment({ cacheEnabled: true });
  try {
    console.log('[1/8] Levantando PostgreSQL y Redis desechables y aplicando las 11 migraciones...');
    await env.startInfra();

    console.log('[2/8] Arrancando apps/api compilada (CACHE_ENABLED=true)...');
    const arranqueMs = await env.startApi();
    evidencia.arranqueEnFrioMs = Number(arranqueMs.toFixed(1));
    evidencia.cacheArranqueInicial = await cacheStats(env.baseUrl);

    console.log(`[3/8] Sembrando ${cfg.accounts} cuentas sintéticas y ${cfg.basePosts} publicaciones...`);
    const escuela = await env.withDb(
      async (c) => (await c.query('SELECT id, faculty_id FROM professional_schools ORDER BY id LIMIT 1')).rows[0]
    );
    const cuentas = await seedAccounts(env.baseUrl, cfg.accounts, { schoolId: escuela.id });
    fs.writeFileSync(
      accountsFile,
      JSON.stringify(
        cuentas.map((a) => ({ email: a.email, password: PASSWORD, token: a.token })),
        null,
        0
      ),
      { mode: 0o600 }
    );

    const totalPosts = await seedFeedPosts(env, {
      total: cfg.basePosts,
      authorIds: cuentas.map((a) => a.userId),
      schoolId: escuela.id,
      facultyId: escuela.faculty_id,
    });
    evidencia.volumenBase = { cuentas: cuentas.length, publicaciones: totalPosts };

    const k6Env = { BASE_URL: env.baseUrl, TOKENS_FILE: accountsFile.replace(/\\/g, '/') };

    // 1. Humo (1 VU)
    console.log('[4/8] Fase 1 · Humo (1 VU)...');
    const humo = await runK6('smoke.js', {
      label: 'humo-1vu',
      summaryName: 'humo-1vu',
      env: { ...k6Env, DURATION: cfg.smokeDuration },
    });
    evidencia.fases.push({
      fase: 'humo-1vu',
      tipo: 'smoke',
      usuariosVirtuales: 1,
      ...humo,
      resumen: undefined,
      metricas: extraerMetricas(humo.resumen),
    });
    if (!humo.umbralesCumplidos) {
      throw new Error('El humo falló: alguna ruta representativa no respondió según contrato.');
    }

    // 2. Comparación de caché a tasa sostenible sin saturación del generador
    console.log(`[5/8] Fase 2a · Catálogos CON caché (${cfg.catalogRate} req/s, 0 iteraciones descartadas)...`);
    let muestreo = startSampler(env);
    let t0 = Date.now();
    const catConCache = await runK6('catalogs.js', {
      label: `catalogos-con-cache-${cfg.catalogRate}rps`,
      summaryName: `catalogos-con-cache-${cfg.catalogRate}rps`,
      env: {
        ...k6Env,
        RATE: String(cfg.catalogRate),
        DURATION: cfg.catalogDuration,
        PRE_VUS: String(cfg.catalogPreVus),
        MAX_VUS: String(cfg.catalogMaxVus),
      },
    });
    let t1 = Date.now();
    const muestrasConCache = await muestreo.stop();
    evidencia.fases.push({
      fase: `catalogos-con-cache-${cfg.catalogRate}rps`,
      tipo: 'cache-comparison',
      tasaObjetivoRps: cfg.catalogRate,
      ...catConCache,
      resumen: undefined,
      metricas: extraerMetricas(catConCache.resumen),
      recursosApi: resumirTelemetria(env.telemetry(), t0, t1),
      conexionesPostgres: resumirConexiones(muestrasConCache),
      cache: await cacheStats(env.baseUrl),
    });

    console.log(`[5/8] Fase 2b · Catálogos SIN caché (${cfg.catalogRate} req/s)...`);
    await env.stopApi();
    env.options.cacheEnabled = false;
    env.options.apiPort += 1;
    await env.startApi();

    muestreo = startSampler(env);
    t0 = Date.now();
    const catSinCache = await runK6('catalogs.js', {
      label: `catalogos-sin-cache-${cfg.catalogRate}rps`,
      summaryName: `catalogos-sin-cache-${cfg.catalogRate}rps`,
      env: {
        ...k6Env,
        BASE_URL: env.baseUrl,
        RATE: String(cfg.catalogRate),
        DURATION: cfg.catalogDuration,
        PRE_VUS: String(cfg.catalogPreVus),
        MAX_VUS: String(cfg.catalogMaxVus),
      },
    });
    t1 = Date.now();
    const muestrasSinCache = await muestreo.stop();
    evidencia.fases.push({
      fase: `catalogos-sin-cache-${cfg.catalogRate}rps`,
      tipo: 'cache-comparison',
      tasaObjetivoRps: cfg.catalogRate,
      ...catSinCache,
      resumen: undefined,
      metricas: extraerMetricas(catSinCache.resumen),
      recursosApi: resumirTelemetria(env.telemetry(), t0, t1),
      conexionesPostgres: resumirConexiones(muestrasSinCache),
      cache: await cacheStats(env.baseUrl),
    });

    // 3. Línea base, carga progresiva y estrés (10, 25, 50, 100 VU)
    console.log('[6/8] Reiniciando API con CACHE_ENABLED=true para línea base, carga progresiva y estrés...');
    await env.stopApi();
    env.options.cacheEnabled = true;
    env.options.apiPort += 1;
    await env.startApi();
    // Calentamiento breve de caché
    await fetch(`${env.baseUrl}/api/v1/catalogs`).catch(() => {});

    for (const vus of cfg.rampVus) {
      const tipo = vus <= 10 ? 'baseline' : vus <= 50 ? 'progressive-load' : 'stress';
      console.log(`[6/8] Mezcla representativa (${tipo}) con ${vus} usuarios virtuales...`);
      muestreo = startSampler(env);
      t0 = Date.now();
      const fase = await runK6('mixed.js', {
        label: `mezcla-${vus}vu`,
        summaryName: `mezcla-${vus}vu`,
        env: { ...k6Env, BASE_URL: env.baseUrl, VUS: String(vus), DURATION: cfg.rampDuration },
      });
      t1 = Date.now();
      const muestras = await muestreo.stop();
      evidencia.fases.push({
        fase: `mezcla-${vus}vu`,
        tipo,
        usuariosVirtuales: vus,
        ...fase,
        resumen: undefined,
        metricas: extraerMetricas(fase.resumen),
        recursosApi: resumirTelemetria(env.telemetry(), t0, t1),
        conexionesPostgres: resumirConexiones(muestras),
        cache: await cacheStats(env.baseUrl),
      });
      await sleep(3000);
    }

    // 4. Pico corto (10 → 100 → 10 VU) y recuperación post-pico (10 VU)
    console.log('[7/8] Prueba de pico corto (10 → 100 → 10 VU)...');
    muestreo = startSampler(env);
    t0 = Date.now();
    const pico = await runK6('spike.js', {
      label: 'pico-corto-100vu',
      summaryName: 'pico-corto-100vu',
      env: { ...k6Env, BASE_URL: env.baseUrl },
    });
    t1 = Date.now();
    const muestrasPico = await muestreo.stop();
    evidencia.fases.push({
      fase: 'pico-corto-100vu',
      tipo: 'spike',
      usuariosVirtualesPico: 100,
      ...pico,
      resumen: undefined,
      metricas: extraerMetricas(pico.resumen),
      recursosApi: resumirTelemetria(env.telemetry(), t0, t1),
      conexionesPostgres: resumirConexiones(muestrasPico),
      cache: await cacheStats(env.baseUrl),
    });

    await sleep(3000);
    console.log('[7/8] Fase de recuperación post-pico (10 VU)...');
    muestreo = startSampler(env);
    t0 = Date.now();
    const rec = await runK6('mixed.js', {
      label: 'recuperacion-10vu',
      summaryName: 'recuperacion-10vu',
      env: { ...k6Env, BASE_URL: env.baseUrl, VUS: '10', DURATION: cfg.recoveryDuration },
    });
    t1 = Date.now();
    const muestrasRec = await muestreo.stop();
    evidencia.fases.push({
      fase: 'recuperacion-10vu',
      tipo: 'recovery',
      usuariosVirtuales: 10,
      ...rec,
      resumen: undefined,
      metricas: extraerMetricas(rec.resumen),
      recursosApi: resumirTelemetria(env.telemetry(), t0, t1),
      conexionesPostgres: resumirConexiones(muestrasRec),
      cache: await cacheStats(env.baseUrl),
    });

    evidencia.publicacionesFinales = await env.withDb(
      async (c) => (await c.query('SELECT count(*)::int AS n FROM feed_posts')).rows[0].n
    );

    // 5. Verificación explícita de Rate Limiting (HTTP 429 esperado vs 0 errores 5xx)
    console.log('[8/8] Verificando protección activa de limitación de tasa (RATE_LIMIT_ENABLED=true)...');
    evidencia.verificacionRateLimit = await verificarLimitadorTasa(env, cuentas[0]);
    console.log(
      `  · Limitador verificado: ${evidencia.verificacionRateLimit.aceptadas200} respuestas 200, ${evidencia.verificacionRateLimit.limitadasEsperadas429} respuestas 429 esperadas, ${evidencia.verificacionRateLimit.erroresInesperados5xx} errores 5xx.`
    );
  } finally {
    try {
      fs.unlinkSync(accountsFile);
    } catch {
      /* archivo temporal ya eliminado */
    }
    console.log('Deteniendo la pila y eliminando contenedores...');
    await env.stop().catch(() => {});
  }

  evidencia.duracionTotalSegundos = Math.round((Date.now() - inicio) / 1000);
  fs.mkdirSync(K6_OUT_DIR, { recursive: true });
  const fecha = new Date().toISOString().slice(0, 10);
  const salida = path.join(K6_OUT_DIR, `k6-campana-${fecha}.json`);
  fs.writeFileSync(salida, JSON.stringify(evidencia, null, 2), 'utf8');
  console.log(`\nEvidencia escrita en ${path.relative(ROOT, salida)}`);

  const fallidas = evidencia.fases.filter((f) => !f.umbralesCumplidos);
  if (fallidas.length > 0) {
    console.log(`Fases que incumplieron algún umbral: ${fallidas.map((f) => f.fase).join(', ')}`);
  }
}

main().catch((error) => {
  console.error('La campaña de carga falló:', error.message);
  process.exitCode = 1;
});

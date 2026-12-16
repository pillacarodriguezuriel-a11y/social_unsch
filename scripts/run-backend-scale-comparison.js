#!/usr/bin/env node
'use strict';
/**
 * Comparación empírica y aislada de escalabilidad horizontal del backend (Fase 7 · Criterio 08).
 *
 * Evalúa bajo carga mixta idéntica (k6 `mixed.js`, 50 VU continuos sin sleep, 5 000 posts base)
 * tres topologías locales detrás del mismo proxy inverso HTTP round-robin en 127.0.0.1:
 *   1. `1-instancia-pool-16`: 1 proceso Node.js (`apps/api`) con `DB_POOL_MAX=16`.
 *   2. `2-instancias-pool-8x2`: 2 procesos Node.js (`apps/api`) con `DB_POOL_MAX=8` cada uno
 *      (mismo presupuesto total de 16 conexiones a PostgreSQL, representativo del techo Nano Free).
 *   3. `2-instancias-pool-15x2`: 2 procesos Node.js (`apps/api`) con `DB_POOL_MAX=15` cada uno
 *      (30 conexiones totales, aislando el efecto combinado de duplicar CPU/hilos y pool de BD).
 *
 * Prohibido tocar servicios externos o de producción: todas las URL se validan como 127.0.0.1.
 */

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const st = require('./lib/radar-stack');
const {
  PASSWORD,
  assertIsolatedTargetUrl,
  seedAccounts,
  seedFeedPosts,
  ROOT,
} = require('../tests/load/lib/load-stack');

const API_DIR = path.join(ROOT, 'apps', 'api');
const TELEMETRY_PRELOAD = path.join(ROOT, 'scripts', 'lib', 'bench-telemetry.js');
const K6_DIR = path.join(ROOT, 'tests', 'load', 'k6');
const OUT_DIR = path.join(ROOT, 'docs', '08-rendimiento', 'backend');

const PORTS = {
  pg: 55464,
  redis: 56411,
  proxy: 3620,
  api1: 3621,
  api2: 3622,
};

const VUS = Number(process.env.BACKEND_SCALE_VUS || 50);
const DURATION = process.env.BACKEND_SCALE_DURATION || '20s';
const BASE_POSTS = Number(process.env.BACKEND_SCALE_POSTS || 5000);
const ACCOUNTS = Number(process.env.BACKEND_SCALE_ACCOUNTS || 30);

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

function startRoundRobinProxy(proxyPort, targets) {
  targets.forEach((t) => assertIsolatedTargetUrl(t, 'UPSTREAM'));
  const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });
  let rr = 0;
  const stats = { totalRequests: 0, perTarget: Object.fromEntries(targets.map((t) => [t, 0])), proxyErrors: 0 };

  const server = http.createServer((req, res) => {
    const target = targets[rr % targets.length];
    rr += 1;
    stats.totalRequests += 1;
    stats.perTarget[target] += 1;
    const parsed = new URL(target);

    const upstreamReq = http.request(
      {
        hostname: parsed.hostname,
        port: Number(parsed.port),
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: `${parsed.hostname}:${parsed.port}` },
        agent,
      },
      (upRes) => {
        res.writeHead(upRes.statusCode || 502, upRes.headers);
        upRes.pipe(res);
      }
    );

    upstreamReq.on('error', (err) => {
      stats.proxyErrors += 1;
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
      }
      res.end(JSON.stringify({ error: 'proxy_error', message: err.message }));
    });

    req.pipe(upstreamReq);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(proxyPort, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${proxyPort}`,
        stats,
        close: () =>
          new Promise((r) => {
            agent.destroy();
            server.close(() => r());
          }),
      });
    });
  });
}

async function startApiInstance({ name, port, infra, keys, dbPoolMax }) {
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    NODE_ENV: 'production',
    PORT: String(port),
    DATABASE_URL: infra.databaseUrl,
    REDIS_URL: infra.redisUrl,
    JWT_PRIVATE_KEY: keys.privateKey,
    JWT_PUBLIC_KEY: keys.publicKey,
    ALLOWED_ORIGINS: 'http://localhost:3001',
    RADAR_MODE: 'local',
    FEED_MODE: 'local',
    TRUST_PROXY: 'false',
    RATE_LIMIT_ENABLED: 'false',
    CACHE_ENABLED: 'true',
    CATALOG_CACHE_TTL_SECONDS: '300',
    DB_POOL_MAX: String(dbPoolMax),
  };
  assertIsolatedTargetUrl(infra.databaseUrl, 'DATABASE_URL');
  assertIsolatedTargetUrl(infra.redisUrl, 'REDIS_URL');
  const proc = new st.AppProcess(name, API_DIR, path.join(API_DIR, 'dist', 'server.js'), env, port);
  proc.preload = TELEMETRY_PRELOAD;
  const startupMs = await proc.start({ readyPath: '/health/ready', timeoutMs: 60000 });
  return { proc, startupMs, url: `http://127.0.0.1:${port}` };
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
    rssMbMedia: Number((rss.reduce((a, b) => a + b, 0) / (rss.length || 1)).toFixed(2)),
    bucleEventosP95Ms: loop.length ? Number(p(loop, 95).toFixed(3)) : null,
    bucleEventosMaxMs: loop.length ? Number(loop[loop.length - 1].toFixed(3)) : null,
  };
}

function extraerMetricas(resumen) {
  if (!resumen || !resumen.metrics) return null;
  const m = resumen.metrics;
  const dur = m.http_req_duration?.values ?? {};
  const reqs = m.http_reqs?.values ?? {};
  const fail = m.http_req_failed?.values ?? {};
  const dropped = m.dropped_iterations?.values ?? {};
  const num = (v) => (typeof v === 'number' ? Number(v.toFixed(3)) : null);
  return {
    solicitudes: reqs.count ?? null,
    solicitudesPorSegundo: num(reqs.rate),
    iteracionesDescartadas: dropped.count ?? 0,
    tasaErrorPct: num((fail.rate ?? 0) * 100),
    latenciaMs: {
      media: num(dur.avg),
      p50: num(dur.med),
      p90: num(dur['p(90)']),
      p95: num(dur['p(95)']),
      p99: num(dur['p(99)']),
      max: num(dur.max),
    },
    porRuta: Object.fromEntries(
      Object.entries(m)
        .filter(([k]) => k.startsWith('http_req_duration{ruta:'))
        .map(([k, v]) => [
          k.replace('http_req_duration{ruta:', '').replace('}', ''),
          { p50: num(v.values?.med), p95: num(v.values?.['p(95)']), media: num(v.values?.avg) },
        ])
    ),
  };
}

function runK6Mixed({ baseUrl, accountsFile, label }) {
  assertIsolatedTargetUrl(baseUrl, 'BASE_URL');
  const resumenDir = path.join(OUT_DIR, 'k6-resumenes');
  fs.mkdirSync(resumenDir, { recursive: true });
  const summaryBase = path.join(resumenDir, label);
  const child = spawn(
    resolveK6Bin(),
    ['run', '--quiet', '--no-usage-report', path.join(K6_DIR, 'mixed.js')],
    {
      cwd: resumenDir,
      env: {
        ...process.env,
        BASE_URL: baseUrl,
        TOKENS_FILE: accountsFile,
        VUS: String(VUS),
        DURATION,
        SCENARIO_LABEL: label,
        SUMMARY_PATH: label,
        K6_NO_USAGE_REPORT: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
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
      try {
        summary = JSON.parse(fs.readFileSync(`${summaryBase}.json`, 'utf8'));
      } catch {
        /* ignore */
      }
      resolve({ exitCode: code, salida: out.slice(-2000), metricas: extraerMetricas(summary) });
    });
  });
}

async function samplePgConnections(databaseUrl, activeFlag) {
  const { Client } = require('pg');
  const samples = [];
  while (activeFlag.running) {
    const client = new Client({ connectionString: databaseUrl });
    try {
      await client.connect();
      const res = await client.query(
        `SELECT state, wait_event_type, count(*)::int AS n
           FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> pg_backend_pid()
          GROUP BY state, wait_event_type`
      );
      const total = res.rows.reduce((a, r) => a + r.n, 0);
      const active = res.rows.filter((r) => r.state === 'active').reduce((a, r) => a + r.n, 0);
      samples.push({ total, active });
    } catch {
      /* ignore sample error */
    } finally {
      await client.end().catch(() => {});
    }
    await sleep(2000);
  }
  if (!samples.length) return null;
  const avg = (arr) => Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2));
  return {
    muestras: samples.length,
    conexionesTotalesMedia: avg(samples.map((s) => s.total)),
    conexionesTotalesMax: Math.max(...samples.map((s) => s.total)),
    conexionesActivasMedia: avg(samples.map((s) => s.active)),
    conexionesActivasMax: Math.max(...samples.map((s) => s.active)),
  };
}

async function main() {
  console.log('=== SOCIAL-UNSCH · Escalabilidad Backend 1 vs 2 instancias locales ===');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const accountsFile = path.join(os.tmpdir(), `social-unsch-scale-accounts-${process.pid}.json`);

  const infra = new st.Infra({
    prefix: 'social_unsch_bscale',
    pgPort: PORTS.pg,
    redisPort: PORTS.redis,
    pgImage: 'postgres:15-alpine',
    redisImage: 'redis:7-alpine',
  });
  const keys = st.generateKeys();

  const scenarios = [
    { id: '1-instancia-pool-16', instances: 1, dbPoolMaxPerInstance: 16 },
    { id: '2-instancias-pool-8x2', instances: 2, dbPoolMaxPerInstance: 8 },
    { id: '2-instancias-pool-15x2', instances: 2, dbPoolMaxPerInstance: 15 },
  ];

  const resultados = [];

  try {
    await infra.start();
    infra.migrate();

    // Instancia temporal para sembrar cuentas y publicaciones base
    const seedInst = await startApiInstance({
      name: 'api-seed',
      port: PORTS.api1,
      infra,
      keys,
      dbPoolMax: 15,
    });
    const catRes = await fetch(`${seedInst.url}/api/v1/catalogs`).then((r) => r.json());
    const school = catRes.data.schools[0];
    const accounts = await seedAccounts(seedInst.url, ACCOUNTS, {
      schoolId: school.id,
      prefix: 'bscale',
    });
    const accountsWithPass = accounts.map((a) => ({ ...a, password: PASSWORD }));
    fs.writeFileSync(accountsFile, JSON.stringify(accountsWithPass, null, 2));

    const envStub = {
      infra,
      async withDb(fn) {
        const { Client } = require('pg');
        const c = new Client({ connectionString: infra.databaseUrl });
        await c.connect();
        try {
          return await fn(c);
        } finally {
          await c.end().catch(() => {});
        }
      },
    };
    await seedFeedPosts(envStub, {
      total: BASE_POSTS,
      authorIds: accounts.map((a) => a.userId),
      schoolId: school.id,
      facultyId: school.faculty_id,
    });
    await seedInst.proc.stop();

    for (const sc of scenarios) {
      console.log(`\n--- Evaluando ${sc.id} (${sc.instances} instancia(s), DB_POOL_MAX=${sc.dbPoolMaxPerInstance}) ---`);
      const procs = [];
      let proxy = null;
      try {
        for (let i = 0; i < sc.instances; i += 1) {
          const port = i === 0 ? PORTS.api1 : PORTS.api2;
          const inst = await startApiInstance({
            name: `${sc.id}-n${i + 1}`,
            port,
            infra,
            keys,
            dbPoolMax: sc.dbPoolMaxPerInstance,
          });
          procs.push(inst);
        }
        proxy = await startRoundRobinProxy(
          PORTS.proxy,
          procs.map((p) => p.url)
        );

        // Calentamiento corto para poblar caché y abrir conexiones del pool
        for (let w = 0; w < 10; w += 1) {
          await fetch(`${proxy.url}/api/v1/catalogs`);
          await fetch(`${proxy.url}/api/v1/feed?limit=20`, {
            headers: { Authorization: `Bearer ${accounts[0].token}` },
          });
        }

        const flag = { running: true };
        const pgPromise = samplePgConnections(infra.databaseUrl, flag);
        const t0 = Date.now();
        const k6Res = await runK6Mixed({
          baseUrl: proxy.url,
          accountsFile,
          label: sc.id,
        });
        const t1 = Date.now();
        flag.running = false;
        const pgStats = await pgPromise;

        resultados.push({
          escenario: sc.id,
          instancias: sc.instances,
          dbPoolMaxPorInstancia: sc.dbPoolMaxPerInstance,
          presupuestoConexionesTotal: sc.instances * sc.dbPoolMaxPerInstance,
          usuariosVirtuales: VUS,
          duracion: DURATION,
          proxyDistribucion: proxy.stats,
          metricasK6: k6Res.metricas,
          instanciasTelemetria: procs.map((p, idx) => ({
            instancia: idx + 1,
            arranqueMs: Number(p.startupMs.toFixed(1)),
            recursos: resumirTelemetria(p.proc.telemetry, t0, t1),
          })),
          postgresActividad: pgStats,
        });
      } finally {
        if (proxy) await proxy.close().catch(() => {});
        for (const p of procs) {
          await p.proc.stop().catch(() => {});
        }
      }
    }

    const fecha = '2026-12-14';
    const salida = {
      generadoEn: new Date().toISOString(),
      herramienta: sh(resolveK6Bin(), ['version']),
      git: {
        commit: sh('git', ['rev-parse', 'HEAD'], { cwd: ROOT }),
        rama: sh('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT }),
      },
      maquina: {
        plataforma: `${os.platform()} ${os.release()}`,
        cpuModelo: os.cpus()[0]?.model?.trim(),
        cpuNucleosLogicos: os.cpus().length,
        memoriaTotalGb: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
        node: process.version,
      },
      configuracion: {
        vus: VUS,
        duracion: DURATION,
        cuentas: ACCOUNTS,
        publicacionesBase: BASE_POSTS,
        topologiaProxy: 'Node.js http round-robin keepAlive sobre 127.0.0.1:3620',
      },
      escenarios: resultados,
    };

    const outFile = path.join(OUT_DIR, `backend-escalabilidad-1vs2-${fecha}.json`);
    fs.writeFileSync(outFile, JSON.stringify(salida, null, 2));
    console.log(`\nEvidencia escrita en: ${outFile}`);
  } finally {
    try {
      fs.unlinkSync(accountsFile);
    } catch {
      /* ignore */
    }
    infra.removeContainers();
  }
}

main().catch((err) => {
  console.error('[ERROR backend-scale]:', err);
  process.exit(1);
});

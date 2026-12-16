#!/usr/bin/env node
'use strict';
/**
 * Verificación de solo lectura (read-only) de Dominio, Subdominio, DNS, TLS, CDN y CORS en Producción
 * (Fase 10 · Criterio 10 · Resuelve P-33 sin mutar registros DNS ni configuración de proveedores).
 *
 * Restricciones estrictas:
 *   - Solo ejecuta consultas DNS públicas, apretones TLS y 1 petición HTTP puntual por URL verificada.
 *   - NO ejecuta pruebas de carga ni ráfagas contra producción.
 *   - NO modifica DNS, certificados, variables de entorno ni bases de datos.
 */

const dns = require('node:dns');
const tls = require('node:tls');
const fs = require('node:fs');
const path = require('node:path');

const OUT_FILE = path.resolve(
  __dirname,
  '..',
  'docs',
  '09-entrega-final',
  'evidencias',
  'dns-cdn-produccion-2026-12-14.json'
);

async function queryDns(hostname) {
  const resolver = new dns.promises.Resolver();
  resolver.setServers(['1.1.1.1', '8.8.8.8']);

  const safe = async (fn) => {
    try {
      return await fn();
    } catch (err) {
      return { error: err.code || err.message };
    }
  };

  const [a, aaaa, cname, ns] = await Promise.all([
    safe(() => resolver.resolve4(hostname)),
    safe(() => resolver.resolve6(hostname)),
    safe(() => resolver.resolveCname(hostname)),
    safe(() => resolver.resolveNs(hostname)),
  ]);

  return { hostname, a, aaaa, cname, ns };
}

function inspectTls(hostname) {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: hostname,
        port: 443,
        servername: hostname,
        rejectUnauthorized: true,
        timeout: 15000,
      },
      () => {
        const cert = socket.getPeerCertificate();
        const protocol = socket.getProtocol();
        const authorized = socket.authorized;
        socket.end();
        resolve({
          hostname,
          authorized,
          protocol,
          subject: cert.subject || null,
          issuer: cert.issuer || null,
          subjectAltName: cert.subjectaltname || null,
          validFrom: cert.valid_from || null,
          validTo: cert.valid_to || null,
          fingerprint256: cert.fingerprint256 || null,
        });
      }
    );
    socket.on('error', (err) => {
      resolve({ hostname, authorized: false, error: err.message });
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ hostname, authorized: false, error: 'TLS_TIMEOUT' });
    });
  });
}

function pickHeaders(headers, keys) {
  const out = {};
  for (const k of keys) {
    const v = headers.get(k);
    if (v !== null) out[k] = v;
  }
  return out;
}

async function probeHttp(url, options = {}) {
  const t0 = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 70000);
  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers: options.headers || {},
      redirect: 'manual',
      signal: controller.signal,
    });
    const elapsedMs = Number((performance.now() - t0).toFixed(1));
    const bodyText = options.readBody ? await res.text() : null;
    return {
      url,
      method: options.method || 'GET',
      status: res.status,
      elapsedMs,
      headers: pickHeaders(res.headers, [
        'location',
        'server',
        'cache-control',
        'x-vercel-cache',
        'age',
        'strict-transport-security',
        'content-type',
        'content-encoding',
        'access-control-allow-origin',
        'access-control-allow-methods',
        'access-control-allow-credentials',
        'vary',
        'x-powered-by',
      ]),
      bodyText,
    };
  } catch (err) {
    return {
      url,
      method: options.method || 'GET',
      error: err.message,
      elapsedMs: Number((performance.now() - t0).toFixed(1)),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  console.log('[dns-cdn]: ejecutando verificación de solo lectura sobre DNS, TLS, CDN y CORS...');

  const [dnsRoot, dnsWww, dnsVercelBackup, dnsRender] = await Promise.all([
    queryDns('socialunsch.me'),
    queryDns('www.socialunsch.me'),
    queryDns('social-unsch-lemon.vercel.app'),
    queryDns('social-unsch.onrender.com'),
  ]);

  const [tlsRoot, tlsWww, tlsRender] = await Promise.all([
    inspectTls('socialunsch.me'),
    inspectTls('www.socialunsch.me'),
    inspectTls('social-unsch.onrender.com'),
  ]);

  const httpRoot = await probeHttp('http://socialunsch.me/');
  const httpsRoot = await probeHttp('https://socialunsch.me/');
  const httpWww = await probeHttp('http://www.socialunsch.me/');
  const httpsWwwLogin = await probeHttp('https://www.socialunsch.me/login', { readBody: true });
  const httpsBackupLogin = await probeHttp('https://social-unsch-lemon.vercel.app/login');

  // Extraer un chunk estático real `/_next/static/...` para comprobar caché inmutable en CDN Edge
  let staticAssetProbe = null;
  if (httpsWwwLogin.bodyText) {
    const match = httpsWwwLogin.bodyText.match(/\/_next\/static\/[^"'<>]+\.js/);
    if (match) {
      const assetUrl = `https://www.socialunsch.me${match[0]}`;
      const firstHit = await probeHttp(assetUrl, { method: 'HEAD' });
      const secondHit = await probeHttp(assetUrl, { method: 'HEAD' });
      staticAssetProbe = {
        assetPath: match[0],
        primeraConsulta: firstHit,
        segundaConsulta: secondHit,
      };
    }
    delete httpsWwwLogin.bodyText;
  }

  // Verificación puntual y respetuosa del backend en Render Free (considerando cold-start de hasta ~50 s)
  const renderLive = await probeHttp('https://social-unsch.onrender.com/health/live', { readBody: true });
  const renderReady = await probeHttp('https://social-unsch.onrender.com/health/ready', { readBody: true });
  const renderCache = await probeHttp('https://social-unsch.onrender.com/health/cache', { readBody: true });
  const renderDocs = await probeHttp('https://social-unsch.onrender.com/api/docs/');
  const renderOpenApi = await probeHttp('https://social-unsch.onrender.com/api/openapi.json', { readBody: true });

  let deployedOpenApiSummary = null;
  if (renderOpenApi.status === 200 && renderOpenApi.bodyText) {
    try {
      const spec = JSON.parse(renderOpenApi.bodyText);
      const pathKeys = Object.keys(spec.paths || {});
      let opCount = 0;
      for (const p of pathKeys) {
        for (const m of Object.keys(spec.paths[p] || {})) {
          if (['get', 'post', 'put', 'patch', 'delete'].includes(m.toLowerCase())) opCount += 1;
        }
      }
      deployedOpenApiSummary = {
        version: spec.info?.version || null,
        pathsCount: pathKeys.length,
        operationsCount: opCount,
        hasHealthCachePath: Boolean(spec.paths?.['/health/cache']),
      };
    } catch {}
    delete renderOpenApi.bodyText;
  }

  // Verificación CORS: origen oficial permitido vs. origen externo no autorizado
  const corsAllowedWww = await probeHttp('https://social-unsch.onrender.com/api/v1/catalogs', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://www.socialunsch.me',
      'Access-Control-Request-Method': 'GET',
    },
  });
  const corsAllowedRoot = await probeHttp('https://social-unsch.onrender.com/api/v1/catalogs', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://socialunsch.me',
      'Access-Control-Request-Method': 'GET',
    },
  });
  const corsDisallowed = await probeHttp('https://social-unsch.onrender.com/api/v1/catalogs', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://sitio-no-autorizado.example.org',
      'Access-Control-Request-Method': 'GET',
    },
  });

  const parseJsonSafe = (txt) => {
    try {
      return txt ? JSON.parse(txt) : null;
    } catch {
      return txt;
    }
  };

  if (renderLive.bodyText !== undefined) {
    renderLive.body = parseJsonSafe(renderLive.bodyText);
    delete renderLive.bodyText;
  }
  if (renderReady.bodyText !== undefined) {
    renderReady.body = parseJsonSafe(renderReady.bodyText);
    delete renderReady.bodyText;
  }
  if (renderCache.bodyText !== undefined) {
    renderCache.body = parseJsonSafe(renderCache.bodyText);
    delete renderCache.bodyText;
  }

  const evidence = {
    generadoEn: new Date().toISOString(),
    modo: 'Verificación estrictamente de solo lectura (sin mutación de DNS, certificados ni carga sobre producción)',
    adquisicionDominio: {
      dominio: 'socialunsch.me',
      registrador: 'Namecheap (vía GitHub Student Developer Pack · Namecheap for Education)',
      costoPrimerAnioUsd: 0.0,
      autoRenewActivo: false,
      vigenciaObservadaPanel: '2026-12-11 a 2027-12-12',
      nameservers: 'Namecheap BasicDNS (dns1.registrar-servers.com, dns2.registrar-servers.com)',
    },
    dns: {
      raiz: dnsRoot,
      subdominioWww: dnsWww,
      respaldoVercel: dnsVercelBackup,
      backendRender: dnsRender,
    },
    tls: {
      raiz: tlsRoot,
      subdominioWww: tlsWww,
      backendRender: tlsRender,
    },
    redireccionesYCdn: {
      httpRaiz: httpRoot,
      httpsRaiz: httpsRoot,
      httpWww: httpWww,
      httpsWwwLogin,
      httpsVercelRespaldo: httpsBackupLogin,
      activoEstaticoNextCdn: staticAssetProbe,
    },
    backendProduccion: {
      notaSincronizacion:
        'Render Free ejecuta actualmente el commit 2577b8a hasta que el Pull Request de esta entrega sea aprobado y fusionado en main; por ello /health/cache devuelve 404 en producción antes del merge y 200 en la rama verificada localmente.',
      healthLive: renderLive,
      healthReady: renderReady,
      healthCachePreMerge: renderCache,
      swaggerDocs: renderDocs,
      openApiJson: {
        ...renderOpenApi,
        resumenEspecificacionDesplegada: deployedOpenApiSummary,
      },
    },
    cors: {
      origenOficialWww: corsAllowedWww,
      origenRaiz: corsAllowedRoot,
      origenExternoNoAutorizado: corsDisallowed,
    },
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(evidence, null, 2));
  console.log('[dns-cdn]: OK — evidencia guardada en', OUT_FILE);
}

main().catch((err) => {
  console.error('[dns-cdn]: ERROR —', err);
  process.exit(1);
});

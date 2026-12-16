# Mapa de despliegue

Dónde se ejecuta cada pieza del sistema y qué se comprobó empíricamente. Este documento separa con rigor lo **verificado** en vivo mediante sondas de solo lectura, lo **implementado en la rama candidata** y lo **diferido deliberadamente por presupuesto cero (`0,00 USD`)**.

> **Actualización de entrega final (`2026-12-14`, `P-33` resuelto):** Se incorporó y verificó en vivo el dominio oficial **`https://www.socialunsch.me`** (`https://socialunsch.me` redirige con `308 Permanent Redirect`), adquirido a costo **`0,00 USD` durante el primer año** mediante **GitHub Student Developer Pack + Namecheap for Education** (`Auto-Renew` desactivado). Evidencia completa de DNS, TLS 1.3, HSTS, caché de borde Vercel (`x-vercel-cache: HIT`) y CORS contra Render en [`05-dominio-dns-cdn.md`](05-dominio-dns-cdn.md) y [`dns-cdn-produccion-2026-12-14.json`](../09-entrega-final/evidencias/dns-cdn-produccion-2026-12-14.json). Asimismo, el respaldo lógico ahora incluye compresión `gzip`, cifrado autenticado **`AES-256-GCM`** (`SUNSCHBK`), retención configurable y programación local documentada (`P-31` resuelto).

> **Revisión histórica previa (`2026-12-10` y `2026-11-29`, [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)):** Producción opera bajo la **Opción A**: Frontend estático en **Vercel Hobby** ([`apps/web/vercel.json`](../../apps/web/vercel.json)) + una única API modular (`apps/api`) en **Render Free** ([`render.yaml`](../../render.yaml)) con `RADAR_MODE=local`, `FEED_MODE=local`, `TRUST_PROXY=1` y `DB_POOL_MAX=15`, respaldada por **Supabase Free** (PostgreSQL + Storage privado) y **Upstash Free** (Redis). Los servicios independientes `apps/radar` y `apps/feed` están implementados y validados en CI/E2E, con despliegue distribuido diferido para evitar arranques en frío encadenados.

---

## 1. Mapa vigente de despliegue en producción (`2026-12-14`)

```mermaid
flowchart TB
    DEV(["Propietario / Operador"])
    GH["GitHub + GitHub Actions<br/>5 jobs CI + k6 manual"]
    DNS["Namecheap BasicDNS<br/>socialunsch.me (A / CNAME)"]

    subgraph VERCEL["Vercel Hobby + Edge CDN"]
        WEB["Aplicación Web Estática (apps/web)<br/>https://www.socialunsch.me<br/>Respaldo: social-unsch-lemon.vercel.app"]
    end

    subgraph RENDER["Render Free"]
        API["API Modular + WebSocket (apps/api)<br/>https://social-unsch.onrender.com<br/>RADAR_MODE=local · FEED_MODE=local"]
        RSV["Servicio Radar (apps/radar)<br/>DIFERIDO EN PROD (ADR-012)"]
        FSV["Servicio Feed (apps/feed)<br/>DIFERIDO EN PROD (ADR-012)"]
    end

    subgraph DATOS["Servicios de Datos Gestionados (Capa Gratuita)"]
        PG[("Supabase PostgreSQL Free<br/>Persistencia relacional")]
        ST[("Supabase Storage Free<br/>Buckets privados media + wiki")]
        RD[("Upstash Redis Free<br/>Radar Lua + Caché Catálogos")]
    end

    NAV(["Navegador del Estudiante / Docente"])

    DEV -- "git push / Pull Request" --> GH
    GH -- "Despliegue automático (main)" --> WEB
    GH -- "Despliegue automático (main)" --> API
    NAV -- "1. Consulta DNS" --> DNS
    DNS -- "2. A / CNAME" --> WEB
    NAV -- "3. HTTPS TLS 1.3 (Brotli, CDN HIT)" --> WEB
    NAV -- "4. HTTPS REST /api/v1 + WSS /ws/chat" --> API
    API -- "pg.Pool (max=15)" --> PG
    API -- "service_role (privado)" --> ST
    API -- "ioredis (TLS)" --> RD
    API -. "Proxy desactivado en prod" .-> RSV
    API -. "Proxy desactivado en prod" .-> FSV
    DEV -. "Respaldos cifrados AES-256-GCM" .-> PG

    classDef diferido stroke-dasharray: 5 5
    class RSV,FSV diferido
```

---

## 2. Estado verificado por plataforma (`2026-12-14`)

### 2.1. Dominio oficial, Namecheap BasicDNS y Vercel Edge CDN (`apps/web`)

| Aspecto | Valor verificado | Evidencia (`2026-12-14`) |
|---|---|---|
| Dominio oficial | **`https://www.socialunsch.me`** (`socialunsch.me` → `308` hacia `www`) | `dns-cdn-produccion-2026-12-14.json` |
| Costo de adquisición | **`0,00 USD` (Año 1)** vía *GitHub Student Developer Pack + Namecheap for Education* (`Auto-Renew` desactivado) | Verificado en panel del titular |
| Registros DNS públicos | `NS`: `dns1/dns2.registrar-servers.com` · `A (@)`: `216.198.79.1` · `CNAME (www)`: `72e6ee34dba8e4ce.vercel-dns-017.com` | Consulta DNS pública de solo lectura |
| TLS y seguridad | `TLSv1.3` (`Let's Encrypt YE1/YE2`), HSTS `max-age=63072000`, `X-Content-Type-Options: nosniff` | Inspección TLS autorizada |
| Caché de borde CDN | `x-vercel-cache: HIT` en `/login` y `MISS → HIT` con `Cache-Control: public,max-age=31536000,immutable` en `/_next/static/chunks/*` | Sonda HTTP repetida sin mutación |
| Configuración versionada | [`apps/web/vercel.json`](../../apps/web/vercel.json) | En repositorio desde PR #13 |

### 2.2. Render Free (`apps/api`)

| Aspecto | Valor verificado | Evidencia (`2026-12-14`) |
|---|---|---|
| URL base | `https://social-unsch.onrender.com` | TLS 1.3 (`Google Trust Services WE1`) |
| Salud en vivo y disponibilidad | `/health/live` → `200` (`27,3 s` en arranque en frío inicial) · `/health/ready` → `200` en `509 ms` (`database: up`, `radar: up`) | Sonda de solo lectura |
| CORS con dominio oficial | `OPTIONS /api/v1/catalogs` con `Origin: https://www.socialunsch.me` → `204` (`access-control-allow-origin: https://www.socialunsch.me`); orígenes no autorizados rechazados | `verify-dns-cdn-readonly.js` |
| Versión actualmente desplegada frente a rama candidata | Render ejecuta actualmente el commit `2577b8a` (`56` rutas / `71` operaciones en `/api/openapi.json`; `/health/cache` devuelve `404` antes del merge). Al fusionar la rama `feat/final-academic-release-social-unsch` en `main`, pasará automáticamente a **`57` rutas / `72` operaciones** con `GET /health/cache` activo | Comparación directa entre producción y [`docs/api/openapi.json`](../api/openapi.json) |
| Configuración declarativa | [`render.yaml`](../../render.yaml) (`NODE_VERSION=20.14.0`, `RADAR_MODE=local`, `FEED_MODE=local`, `DB_POOL_MAX=15`, `TRUST_PROXY=1`) | Versionado en raíz del monorepo |

### 2.3. Servicios de datos gestionados y GitHub Actions

| Servicio | Rol en producción | Estado verificado |
|---|---|---|
| **Supabase PostgreSQL Free** | Base relacional (`001`..`010` activas en prod; migración aditiva `011_feed_scalability_index.sql` lista para aplicarse al fusionar el PR) | `database: up` en `/health/ready` y lectura real de `/api/v1/catalogs` |
| **Supabase Storage Free** | Buckets privados `social-unsch-media` y `social-unsch-wiki` gobernados por `service_role` | Implementado y validado E2E contra `supabase/storage-api` |
| **Upstash Redis Free** | Estado efímero de Campus Radar (`TTL 15 min`) + caché Cache-Aside de catálogos (`TTL 300 s`) | `radar: up` en `/health/ready` |
| **GitHub Actions** | Flujo [`ci.yml`](../../.github/workflows/ci.yml) de **5 trabajos** (`verify`, `test-real` con backup cifrado, `e2e-http`, `e2e-accounts`, `browser-e2e` con 16 trayectos Chromium) + [`k6-load.yml`](../../.github/workflows/k6-load.yml) manual | Versionado y verificado |

---

## 3. Límites operativos inherentes a la capa gratuita y respaldos (`P-31`)

1. **Suspensión por inactividad en Render Free:** Tras minutos sin tráfico, la primera solicitud tarda `~27–50 s` en despertar el contenedor. Por restricción ética y técnica del proyecto **no se utilizan mecanismos artificiales de *keep-alive***.
2. **Servicios extraídos no desplegados por separado (`apps/radar` y `apps/feed`):** Mantenerlos embebidos en `apps/api` evita timeouts `504` por arranques en frío encadenados y preserva las `750 h/mes` gratuitas ([ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)).
3. **Respaldos cifrados y restauración verificada (`P-31`):** [`scripts/backup-postgres.js`](../../scripts/backup-postgres.js) genera volcados comprimidos y cifrados con **`AES-256-GCM`** (`SUNSCHBK`), [`scripts/test-backup-restore.js`](../../scripts/test-backup-restore.js) valida automáticamente su restauración íntegra (11 migraciones) en cada ejecución de CI, y [`scripts/register-local-backup-task.ps1`](../../scripts/register-local-backup-task.ps1) provee la programación diaria local segura sin publicar jamás datos de producción en GitHub.

Ver también: [Dominio, DNS, HTTPS y CDN](05-dominio-dns-cdn.md) · [Configuración y entornos](02-configuracion-y-entornos.md) · [Proceso de entrega](03-proceso-de-entrega.md) · [Observabilidad y recuperación](04-observabilidad-y-recuperacion.md)

[← Índice](../README.md)

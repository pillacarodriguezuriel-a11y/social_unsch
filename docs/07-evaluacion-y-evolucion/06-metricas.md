# Métricas y Evidencias Cuantitativas

> **Estado vigente (`2026-12-14`, rama `feat/final-academic-release-social-unsch`, [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)):** Esta actualización consolida todas las mediciones reproducibles de la entrega académica final (`85` suites y `909` pruebas en verde, campaña Grafana k6 de 9 fases sin iteraciones descartadas, beneficio A/B de la caché Redis con `0` errores de arranque, escalabilidad PostgreSQL hasta `200 000` filas en 7 dominios, escalabilidad horizontal `1 vs 2` instancias de backend y sonda de solo lectura sobre el dominio oficial `https://www.socialunsch.me`). Los registros previos del `2026-11-29` y `2026-10-30` se conservan al final como trazabilidad histórica.

---

## 1. Cobertura y Pruebas Automatizadas (`2026-12-14`)

Evidencia JSON completa: [`../09-entrega-final/evidencias/resultados-pruebas-2026-12-14.json`](../09-entrega-final/evidencias/resultados-pruebas-2026-12-14.json).
Umbral bloqueante en CI: **`>= 90 %` en las cuatro dimensiones** de cada espacio de trabajo instrumentado.

| Espacio de trabajo | Sentencias | Ramas | Funciones | Líneas | Suites | Pruebas |
|---|---:|---:|---:|---:|---:|---:|
| `@social-unsch/radar-domain` | `100,00 %` | `100,00 %` | `100,00 %` | `100,00 %` | `2` | `14` |
| `@social-unsch/feed-domain` | `98,93 %` | `95,94 %` | `100,00 %` | `100,00 %` | `4` | `79` |
| `@social-unsch/api` | `96,42 %` | `90,35 %` | `97,37 %` | `97,03 %` | `43` | `564` |
| `@social-unsch/radar` | `98,63 %` | `92,92 %` | `97,05 %` | `99,05 %` | `12` | `66` |
| `@social-unsch/feed` | `98,91 %` | `94,04 %` | `95,83 %` | `99,43 %` | `5` | `59` |
| `@social-unsch/web` (Jest + Testing Library) | — | — | — | — | `3` | `20` |
| Integración real PostgreSQL 15 + Redis 7 (`test:real` + `test:real:feed`) | — | — | — | — | `8` | `46` |
| E2E HTTP (`test:e2e` + `test:e2e:feed` + `test:e2e:accounts` con Storage) | — | — | — | — | `3` | `37` |
| E2E Chromium Playwright (`test:browser` + `test:browser:accounts` 3 cuentas) | — | — | — | — | `2` | `16` |
| Gobernanza, operaciones y respaldo cifrado (`boundaries` + `operations` + `backup`) | — | — | — | — | `3` | `8` |
| **Total verificado (`100 %` en verde)** | | | | | **`85`** | **`909`** |

Contrato OpenAPI validado (`npm run openapi:validate`): **`57` rutas y `72` operaciones HTTP** sincronizadas en [`../api/openapi.json`](../api/openapi.json) + canal WebSocket `/ws/chat` ([`../api/websocket-chat.md`](../api/websocket-chat.md)).

---

## 2. Resumen de Campañas de Rendimiento y Escalabilidad (`2026-12-13` / `2026-12-14`)

Índice completo y gráficos reproducibles en [**`../08-rendimiento/README.md`**](../08-rendimiento/README.md):

| Campaña experimental (100 % aislada en `127.0.0.1`) | Resultado clave medido | Evidencia JSON |
|---|---|---|
| **Grafana k6 (9 fases + validación `429`)** | `0` iteraciones descartadas; `10 VU`: **`493,72 req/s` (`p95 = 23,96 ms`)**; `25 VU`: `382,53 req/s` (`p95 = 72,18 ms`); pico `100 VU`: `473,59 req/s` (`p95 = 434,80 ms`); saturación medida a `50/100 VU` en mezcla con `bcrypt` (`0,000 %` error) y recuperación inmediata (`p95 = 31,85 ms`) | [`k6-campana-2026-12-13.json`](../08-rendimiento/k6/k6-campana-2026-12-13.json) |
| **Caché Redis A/B en catálogos (`P-23`, `P-30`)** | `0` errores de arranque; a `200 req/s`: consultas PG **`11 786 → 0` (`-100 %`)**, conexiones PG **`15,0 → 0,0` (`-100 %`)**, CPU **`-36,8 %`**; a `100 req/s`: `p95` **`9,10 → 3,69 ms` (`-59,4 %`)** | [`cache-beneficio-2026-12-13.json`](../08-rendimiento/cache/cache-beneficio-2026-12-13.json) |
| **Escalabilidad PostgreSQL (`1k..200k` filas, 7 áreas)** | Con migración `011`, lectura del Feed a `200 000` filas baja de **`25,749 ms` a `0,992 ms` (`-96,15 %`)** y bloques de `6 136` a `17`; `50` lecturas concurrentes: **`629,59 → 18,17 ms` (`34,7×`)** | [`postgres-escalabilidad-2026-12-13.json`](../08-rendimiento/postgresql/postgres-escalabilidad-2026-12-13.json) |
| **Escalabilidad Backend (`1` vs `2` instancias)** | A `50 VU` detrás de proxy inverso: `1×16` `1 350,55 req/s` (`p95 = 85,01 ms`) → `2×15` **`1 758,40 req/s` (`+30,20 %`, `p95 = 65,50 ms`, `-23,0 %`)**, `0 %` errores | [`backend-escalabilidad-1vs2-2026-12-14.json`](../08-rendimiento/backend/backend-escalabilidad-1vs2-2026-12-14.json) |
| **Frontend estático, WebP y UI/UX (`72` vistas)** | `13/13` rutas estáticas (`87,3 kB` JS compartido), compresión `Canvas → WebP` **`-99,45 %`** (`4,05 MiB → 22,82 KiB` en `107,1 ms`), `72/72` vistas sin desbordamientos | [`frontend-rendimiento-2026-12-14.json`](../08-rendimiento/frontend/frontend-rendimiento-2026-12-14.json) |
| **Dominio oficial, DNS, TLS 1.3 y CDN (`P-33`)** | `https://www.socialunsch.me` (`TLSv1.3`, `308`, Brotli, `x-vercel-cache: HIT`), CORS `204` hacia Render, `/health/ready` en `509 ms` tras *cold start* inicial de `27,3 s` | [`dns-cdn-produccion-2026-12-14.json`](../09-entrega-final/evidencias/dns-cdn-produccion-2026-12-14.json) |

---

## 3. Registro Histórico Conservado (`2026-11-29` y etapas previas)

- **Corte `2026-11-29` (`free_tier_academic_release`, `18` rutas OpenAPI):** `709` pruebas en `npm run verify` + `38` pruebas `test:real` + `30` E2E HTTP + `4` Chromium; sonda externa registró `17 354 ms` en *cold start* de Render Free y `731 ms` en `social-unsch-lemon.vercel.app/login`.
- **Corte `2026-12-10` (`59d8913`):** `82` suites / `886` pruebas; primera campaña k6 (`7` fases, `382 s`) y primera medición PostgreSQL (`27,257 → 1,172 ms`, `-95,7 %`), conservadas íntegras en [`../08-rendimiento/evidencias/`](../08-rendimiento/evidencias/).

Ver también: [Entrega final](../09-entrega-final/README.md) · [Estado actual y evidencias](07-estado-actual-y-evidencias.md) · [Pendientes](08-pendientes.md)

[← Índice](../README.md)

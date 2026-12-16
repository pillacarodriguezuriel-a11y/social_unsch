# Caché Redis de Catálogos Institucionales y Resiliencia (`P-23` y `P-30`)

## 1. Separación de responsabilidades en Redis

SOCIAL-UNSCH emplea una única instancia de Redis (Upstash Free en producción, `redis:7-alpine` en pruebas aisladas) con dos semánticas estrictamente separadas y una sola conexión TCP/TLS compartida desde `apps/api/src/composition.ts`:

| Uso | Dominio | Patrón | Fuente de verdad | Comportamiento si Redis cae |
|---|---|---|---|---|
| **Estado efímero primario** | Campus Radar (`radar:*`) | Conjuntos y hashes con TTL de 900 s (consenso de 3 votos) | **Redis** (el estado expira por diseño y no vive en PostgreSQL) | `GET /health/ready` reporta `200 degraded` (`radar: down`); Radar devuelve `503` controlado sin bloquear la API (`commandTimeout: 1500 ms`) |
| **Caché convencional de lectura** | Catálogos institucionales (`cache:catalogs:v1:all`, `cache:catalogs:v1:schools`) | **Cache-Aside / Read-Through** con TTL configurable (`CATALOG_CACHE_TTL_SECONDS=300`) | **PostgreSQL** (`faculties`, `professional_schools`, `campus_pavilions`) | Fallback transparente a PostgreSQL (`200 OK`), protección *single-flight* en memoria y cortacircuitos temporal (`10 s` tras `3` fallos) |

## 2. Arquitectura de `RedisCacheProvider` y resolución de `P-30`

Archivo principal: [`apps/api/src/shared/cache/cache.provider.ts`](../../../apps/api/src/shared/cache/cache.provider.ts).

1. **Causa confirmada y solución de `P-30` (errores de caché al arranque):**
   - El cliente `ioredis` se configura con `enableOfflineQueue: false` para fallar rápido ante cortes de red en operación.
   - En la versión preliminar del `2026-12-10`, el servidor HTTP aceptaba tráfico mientras `ioredis` aún estaba en estado `'connecting'` negociando TCP/TLS; las 3 primeras lecturas lanzaban `Stream isn't writable`, incrementaban `errors = 3` y abrían en falso el cortacircuitos durante 10 s.
   - **Corrección implementada:**
     - `AppResources.warmup()` (`composition.ts` + `bootstrap.ts`) ejecuta `waitForRedisReady(client, 1500)` antes de abrir el socket HTTP; si Redis está sano, espera el evento `'ready'` (~15–50 ms); si Redis está caído, continúa el arranque sin fallar.
     - `RedisCacheProvider.readThrough()` verifica `client.status === 'ready'`; cualquier estado transitorio (`'connecting'`, `'reconnecting'`) delega limpiamente a PostgreSQL contabilizando `fallbacks` sin disparar `errors` ni abrir el cortacircuitos.
     - `run_catalogs.ts` espera igualmente `waitForRedisReady()` antes de ejecutar `DEL` en la invalidación explícita posterior a `npm run db:catalogs`.
2. **Protección contra estampidas (*single-flight*):**
   - Mapa en proceso `inflight` por clave: si llegan $N$ solicitudes concurrentes durante un fallo de caché (*miss*), solo la primera consulta PostgreSQL y escribe en Redis (`misses: 1`), mientras las $N - 1$ restantes comparten la misma promesa (`coalesced: N - 1`).
3. **Observabilidad segura (`GET /health/cache`):**
   - Expone únicamente estado agregado (`status`: `active | degraded | disabled`, `driver`, `enabled`, `ttlSeconds`, `hits`, `misses`, `hitRatio`, `coalesced`, `errors`, `fallbacks`, `bypassed`, `invalidations`, `circuitOpen`, `circuitState`), con `Cache-Control: no-store` y sin exponer jamás URLs, credenciales, claves internas ni cargas cacheadas.

## 3. Validación automatizada

- **Unitaria (32 pruebas):** [`apps/api/tests/unit/cache.provider.test.ts`](../../../apps/api/tests/unit/cache.provider.test.ts) — *miss*, *hit*, `hitRatio`, TTL, estampida de 20 lecturas concurrentes, limpieza tras fallo de BD, `P-30` (`connecting` → `ready`), invalidación, cortacircuitos y `waitForRedisReady`.
- **Integración HTTP (8 pruebas):** [`apps/api/tests/integration/catalogs.cache.test.ts`](../../../apps/api/tests/integration/catalogs.cache.test.ts) — paridad de contrato con/sin caché, aislamiento de claves `/catalogs` vs `/catalogs/schools`, `/health/cache` y no cacheo de errores `500`.
- **Integración real con PostgreSQL 15 + Redis 7 (3 escenarios integrales):** [`apps/api/tests/real/catalogs.cache.real.test.ts`](../../../apps/api/tests/real/catalogs.cache.real.test.ts) — expiración real por TTL en Redis, arranque limpio `P-30` con ráfaga concurrente (`0` errores) y corte/reconexión TCP real con recuperación automática.

## 4. Comparación reproducible con y sin caché (`k6` a tasa constante)

- **Script reproducible:** `CACHE_BENCH_DURATION=20s node scripts/run-cache-benchmark.js` (`npm run load:cache`).
- **Evidencia actual (`2026-12-13`):** [`cache-beneficio-2026-12-13.json`](cache-beneficio-2026-12-13.json) (resúmenes individuales k6 en [`k6-resumenes/`](k6-resumenes/)).
- **Evidencia histórica conservada (`2026-12-10`):** [`../evidencias/cache-beneficio-2026-12-10.json`](../evidencias/cache-beneficio-2026-12-10.json).
- **Entorno:** Windows 11 (`win32 10.0.26300`), Intel Core i5-12450H (12 hilos), Node `v24.11.1`, contenedores locales aislados (`postgres:15-alpine`, `redis:7-alpine`), `DB_POOL_MAX=15`, `0` iteraciones descartadas y `0 %` de errores HTTP en los 6 puntos medidos.
- **Verificación `P-30` en arranque real:** `estadoInicial: "active"`, `erroresArranque: 0`, `fallbacksArranque: 0`, `cortacircuitosAbierto: false`.

![Comparación de latencia p95 y conexiones a PostgreSQL con y sin caché Redis](./beneficio-cache-catalogos-2026-12-13.png)

| Tasa objetivo | Modo | RPS logrado | p50 (ms) | p95 (ms) | p99 (ms) | Errores / Descartadas | CPU API (%) | Memoria RSS (MB) | Conexiones PG medias | Transacciones PG (catálogo) | Operaciones Redis (`GET` hits) |
|---:|---|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|
| **50 req/s** | Con caché | 49,98 | 1,99 | **5,65** | **8,23** | 0 % / 0 | **4,53 %** | 82,87 | **3,0** | ~0 (solo sondas) | 1 000 (`100 %` hit) |
| **50 req/s** | Sin caché | 50,04 | 2,24 | 5,83 | 13,59 | 0 % / 0 | 5,69 % | 95,81 | 4,2 | 2 937 | 0 |
| **100 req/s** | Con caché | 100,00 | 1,70 | **3,69** | **6,19** | 0 % / 0 | **7,43 %** | 93,19 | **0,6** | **0** | 2 000 (`100 %` hit) |
| **100 req/s** | Sin caché | 100,00 | 1,86 | 9,10 | 37,34 | 0 % / 0 | 9,30 % | 74,51 | 14,1 | 5 821 | 0 |
| **200 req/s** | Con caché | 200,03 | **1,63** | 8,53 | 21,39 | 0 % / 0 | **11,25 %** | 131,45 | **0,0** | **0** | 4 001 (`100 %` hit) |
| **200 req/s** | Sin caché | 199,99 | 1,85 | 7,70 | 13,26 | 0 % / 0 | 17,80 % | 78,69 | **15,0 (tope pool)** | **11 786** | 0 |

### Interpretación técnica honesta

1. **Descarga total de PostgreSQL (objetivo arquitectónico principal en capa gratuita):** A `200 req/s` durante 20 s (`4 000` lecturas de `/api/v1/catalogs`), desactivar la caché obliga a ejecutar **11 786 consultas SQL** (`3` tablas por petición, `220 061` tuplas leídas) y mantiene saturadas las **15 conexiones del pool** (`100 %` del presupuesto de la instancia API frente al techo de 60 conexiones de Supabase Free Nano). Con la caché activa, las consultas al catálogo en PostgreSQL caen a **0** y las conexiones retenidas bajan de **15,0 a 0,0** (**reducción del 100 %**), liberando el pool íntegro para Auth, Feed, Chat y reservas transaccionales.
2. **Ahorro de CPU y latencia:** La CPU media del proceso Node.js disminuye un **36,8 %** a `200 req/s` (`17,80 % → 11,25 %`). A `100 req/s`, donde el pool sin caché empieza a encolar (`14,1 / 15` conexiones), la caché reduce el `p95` en **59,4 %** (`9,10 ms → 3,69 ms`) y el `p99` en **83,4 %** (`37,34 ms → 6,19 ms`). En `localhost` a `200 req/s`, ambos motores responden en `< 9 ms` `p95` porque tanto Redis como PostgreSQL corren en memoria local sin salto WAN; en producción (Render ↔ Supabase/Upstash), evitar 3 consultas SQL por petición preserva además conexiones críticas del pool compartido.

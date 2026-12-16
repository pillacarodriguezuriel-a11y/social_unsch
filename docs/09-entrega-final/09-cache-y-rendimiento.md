# 09 · Caché Resiliente en Redis y Pruebas de Carga con Grafana k6

**Criterios evaluados:** `11. Implementación de Caché` (`P-23` y `P-30` resueltos) y `13. Pruebas de Carga con Grafana k6`.

---

## 1. Doble papel arquitectónico de Redis en SOCIAL-UNSCH

Una distinción fundamental de esta entrega es separar rigurosamente los dos usos que comparten la única conexión `ioredis` gestionada por [`apps/api/src/composition.ts`](../../apps/api/src/composition.ts):

| Dimensión | 1. Campus Radar (`radar:*`) | 2. Catálogos Institucionales (`cache:catalogs:v1:*`) |
|---|---|---|
| **Rol arquitectónico** | **Almacén primario de estado efímero** (fuente de verdad) | **Caché convencional de lectura** (*Cache-Aside / Read-Through*) |
| **Fuente de verdad** | **Redis** (`TTL = 900 s`, consenso Lua de 3 votos) | **PostgreSQL** (`faculties`, `professional_schools`, `campus_pavilions`) |
| **Claves utilizadas** | `radar:{node}:status` y sets de votantes por estado | `cache:catalogs:v1:all` y `cache:catalogs:v1:schools` |
| **Política de vigencia** | Caducidad natural de 15 minutos inherente al dominio | `CATALOG_CACHE_TTL_SECONDS = 300` (configurable `1..86400 s`) + **invalidación explícita** en [`run_catalogs.ts`](../../apps/api/src/database/migrations/run_catalogs.ts) |
| **Si Redis cae** | Radar devuelve `503` controlado (`commandTimeout: 1500 ms`); `/health/ready` reporta `radar: down` sin tumbar la API | **Degradación transparente (`200 OK`)** consultando PostgreSQL, con cortacircuitos temporal de `10 s` tras `3` fallos consecutivos |

---

## 2. Diseño de `RedisCacheProvider`, Anti-Estampida y Resolución de `P-30`

Implementación en [`apps/api/src/shared/cache/cache.provider.ts`](../../apps/api/src/shared/cache/cache.provider.ts) y [`apps/api/src/modules/catalogs/catalogs.cache.ts`](../../apps/api/src/modules/catalogs/catalogs.cache.ts):

1. **Resolución definitiva de `P-30` (`0` errores de carrera en el arranque):**
   - En la medición preliminar del `2026-12-10`, `ioredis` operaba con `enableOfflineQueue: false` y el servidor HTTP recibía las primeras peticiones mientras el socket aún estaba en estado `'connecting'`, provocando `3` errores iniciales (`Stream isn't writable`).
   - Se incorporó `waitForRedisReady(client, 1500)` durante `resources.warmup()` en [`bootstrap.ts`](../../apps/api/src/bootstrap.ts) y verificación explícita `client.status === 'ready'` en `readThrough()`. Si Redis está conectando o reconectando, la lectura hace *fallback* limpio a PostgreSQL incrementando `fallbacks` sin registrar falsos errores ni abrir el cortacircuitos. En todas las campañas del `2026-12-13` se verificó **`erroresArranque: 0`**.
2. **Coalescencia *Single-Flight* contra estampidas (*cache stampede*):**
   - Si llegan $N$ solicitudes concurrentes para la misma clave mientras la entrada expiró, solo la primera ejecuta las 3 consultas `SELECT` en PostgreSQL y puebla Redis (`misses: 1`), mientras las $N - 1$ restantes aguardan la misma promesa en memoria (`coalesced: N - 1`).
3. **Observabilidad agregada y segura (`GET /health/cache`):**
   - Documentada en OpenAPI 3.0.3 (`HealthCacheResponse`, `Cache-Control: no-store`), expone `status` (`active | degraded | disabled`), `driver`, `enabled`, `ttlSeconds`, `hits`, `misses`, `hitRatio`, `coalesced`, `errors`, `fallbacks`, `bypassed`, `invalidations`, `circuitOpen` y `circuitState`, sin revelar credenciales ni cadenas de conexión.

---

## 3. Medición Experimental A/B del Beneficio de la Caché

Evidencia completa en [`../08-rendimiento/cache/README.md`](../08-rendimiento/cache/README.md) y [`../08-rendimiento/cache/cache-beneficio-2026-12-13.json`](../08-rendimiento/cache/cache-beneficio-2026-12-13.json) (`0` iteraciones descartadas, `0 %` de errores HTTP):

![Beneficio medido de la caché Redis en catálogos](../08-rendimiento/cache/beneficio-cache-catalogos-2026-12-13.png)

| Tasa sostenida | Configuración | `p50` (ms) | `p95` (ms) | `p99` (ms) | CPU media API | Conexiones PG medias | Consultas SQL de catálogo | Aciertos Redis |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| **`50 req/s`** | Con caché | `1,99` | **`5,65`** | **`8,23`** | `4,53 %` | **`3,0`** | `~0` | `1 000` (`100 %`) |
| **`50 req/s`** | Sin caché | `2,24` | `5,83` | `13,59` | `5,69 %` | `4,2` | `2 937` | `0` |
| **`100 req/s`** | Con caché | `1,70` | **`3,69`** | **`6,19`** | `7,43 %` | **`0,6`** | **`0`** | `2 000` (`100 %`) |
| **`100 req/s`** | Sin caché | `1,86` | `9,10` | `37,34` | `9,30 %` | `14,1` | `5 821` | `0` |
| **`200 req/s`** | Con caché | **`1,63`** | `8,53` | `21,39` | **`11,25 %`** | **`0,0`** | **`0`** | `4 001` (`100 %`) |
| **`200 req/s`** | Sin caché | `1,85` | `7,70` | `13,26` | `17,80 %` | **`15,0` (tope)** | **`11 786`** | `0` |

**Resultado clave:** a `200 req/s` la caché elimina el **`100 %` de las `11 786` consultas SQL** del catálogo, libera el **`100 %` del pool de `15` conexiones de PostgreSQL** (`15,0 → 0,0`) y reduce un **`36,8 %` la CPU** de la API (`17,80 % → 11,25 %`); a `100 req/s`, donde el pool sin caché ya roza la saturación (`14,1 / 15`), reduce la latencia `p95` en **`-59,4 %` (`9,10 → 3,69 ms`)**.

---

## 4. Campaña Integral de Carga con Grafana k6 (9 Fases + Verificación HTTP 429)

Evidencia completa en [`../08-rendimiento/k6/README.md`](../08-rendimiento/k6/README.md) y [`../08-rendimiento/k6/k6-campana-2026-12-13.json`](../08-rendimiento/k6/k6-campana-2026-12-13.json) (conservando además la línea base histórica del `2026-12-10` en [`../08-rendimiento/evidencias/k6-campana-2026-12-10.json`](../08-rendimiento/evidencias/k6-campana-2026-12-10.json)).

![Caudal y latencia por escenario en la campaña Grafana k6](../08-rendimiento/k6/caudal-y-latencia-2026-12-13.png)

| Fase | Escenario | Carga / Duración | Solicitudes | Caudal (`req/s`) | Descartadas | `p50` (ms) | `p95` (ms) | `p99` (ms) | Fallos HTTP | Veredicto SLO (`p95 < 500 ms`) |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| `humo-1vu` | Humo integral | `1 VU` (`15 s`) | `108` | `6,70` | `0` | `3,51` | **`265,64`** | `275,31` | `0,000 %` | **CUMPLE** |
| `catalogos-con-cache-200rps` | Tasa fija Caché ON | `200 req/s` (`30 s`) | `6 002` | `199,97` | `0` | `2,00` | **`16,94`** | `351,10` | `0,000 %` | **CUMPLE** (pool PG `1,85/15`) |
| `catalogos-sin-cache-200rps` | Tasa fija Caché OFF | `200 req/s` (`30 s`) | `6 001` | `200,01` | `0` | `2,27` | **`32,11`** | `326,56` | `0,000 %` | **CUMPLE** (pool PG `13,92/15`) |
| `mezcla-10vu` | Línea base multi-dominio | `10 VU` (`30 s`) | `14 947` | **`493,72`** | `0` | `7,53` | **`23,96`** | `387,24` | `0,007 %` | **CUMPLE** |
| `mezcla-25vu` | Carga progresiva | `25 VU` (`30 s`) | `11 674` | `382,53` | `0` | `19,73` | **`72,18`** | `1 630,96` | `0,000 %` | **CUMPLE `p95`** (rebasa `p99`) |
| `mezcla-50vu` | Carga alta sin `sleep` | `50 VU` (`30 s`) | `10 089` | `329,69` | `0` | `39,07` | `891,64` | `1 859,41` | `0,000 %` | **SATURACIÓN MEDIDA** (`0 %` error) |
| `mezcla-100vu` | Estrés | `100 VU` (`30 s`) | `11 285` | `373,31` | `0` | `55,70` | `1 486,41` | `2 110,90` | `0,000 %` | **SATURACIÓN MEDIDA** (`0 %` error) |
| `pico-corto-100vu` | Pico súbito (`spike`) | `10→100→10 VU` (`40 s`) | `18 951` | `473,59` | `0` | `16,97` | **`434,80`** | `1 588,37` | `0,000 %` | **CUMPLE `p95`** |
| `recuperacion-10vu` | Recuperación post-estrés | `10 VU` (`20 s`) | `6 990` | `342,59` | `0` | `8,27` | **`31,85`** | `801,54` | `0,000 %` | **CUMPLE** (recuperación inmediata) |

- **Corrección de generador verificada:** Se eliminaron al `100 %` las `dropped_iterations` (`2 564` y `2 179`) que afectaron a los escenarios de catálogos a `400 req/s` en la corrida histórica del `2026-12-10`.
- **Verificación dedicada del limitador de tasa (`RATE_LIMIT_ENABLED=true`):** Ráfaga de `25` intentos contra `POST /api/v1/auth/login` → exactamente **`15` respuestas `200 OK`**, **`10` respuestas `429 Too Many Requests`** y **`0` errores `5xx`**.

[← Volver al índice de entrega final](README.md)

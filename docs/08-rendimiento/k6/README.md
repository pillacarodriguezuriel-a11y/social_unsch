# Pruebas de Carga con Grafana k6 (Criterio 13)

Campaña integral, aislada y reproducible de pruebas de carga sobre SOCIAL-UNSCH utilizando **Grafana k6**, ejecutada exclusivamente contra infraestructura local desechable (`127.0.0.1`) con guardas explícitas en código que bloquean cualquier ejecución contra `socialunsch.me`, Render, Supabase, Upstash o Vercel.

- **Fecha de ejecución corregida:** `2026-12-13T20:52:54.013Z`
- **Herramienta:** `k6.exe v2.4.0 (commit/dd9395906d, go1.26.11, windows/amd64)`
- **Rama y commit base:** `feat/final-academic-release-social-unsch` (sobre `eb05358`)
- **Hardware local compartido:** Intel Core i5-12450H (12 hilos lógicos), 15,63 GB RAM, Windows 11 x64, Node.js `v24.11.1`, contenedores `postgres:15-alpine` + `redis:7-alpine`
- **Volumen sembrado:** `30` cuentas institucionales autenticadas (con aceptación real de términos vía API), `5 000` publicaciones iniciales en `feed_posts` (`6 413` al cierre tras escrituras reales), `DB_POOL_MAX = 15`, `CACHE_ENABLED = true` (`TTL = 300 s`)
- **Evidencia JSON consolidada:** [`k6-campana-2026-12-13.json`](./k6-campana-2026-12-13.json) y resúmenes por fase en [`resumenes/`](./resumenes/)
- **Evidencia histórica conservada (`2026-12-10`):** [`../evidencias/k6-campana-2026-12-10.json`](../evidencias/k6-campana-2026-12-10.json)

![Caudal sostenido y latencias p50/p95 por escenario en Grafana k6](./caudal-y-latencia-2026-12-13.png)

---

## 1. Objetivos de ingeniería evaluados

> **Nota metodológica:** Los siguientes valores son **umbrales técnicos de ingeniería propuestos** para validar el sistema bajo carga controlada; no se presentan como puntajes oficiales de rúbrica universitaria.

- Latencia `p95 < 500 ms` en escenarios de carga operativa normal (`1 VU`, `10 VU`, `25 VU`, `catálogos 200 req/s` y recuperación post-pico).
- Tasa de fallos HTTP inesperados `< 1 %` en todas las fases.
- **`0` iteraciones descartadas (`dropped_iterations = 0`)**, garantizando que el generador de carga k6 nunca sea el cuello de botella ni invalide los percentiles medidos.
- **`0` errores de caché en el arranque (`P-30` corregido):** `cacheArranqueInicial.metrics.errors = 0`, `status = "active"`.
- Verificación explícita e independiente del limitador de tasa (`RATE_LIMIT_ENABLED = true`, respuestas `429` controladas sin errores `5xx`).

---

## 2. Resultados consolidados por fase (`2026-12-13`)

| Fase | Tipo | Carga / Tasa | Solicitudes | Caudal (`req/s`) | Descartadas | `p50` (ms) | `p90` (ms) | `p95` (ms) | `p99` (ms) | Fallos HTTP | CPU API media / `p95` | RSS media | Event Loop `p95` | Pool PG medio |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `humo-1vu` | Humo | 1 VU (15 s) | 108 | 6,70 | **0** | 3,51 | 256,72 | **265,64** | 275,31 | **0,000 %** | — | — | — | — |
| `catalogos-con-cache-200rps` | Caché ON | 200 req/s (30 s) | 6 002 | 199,97 | **0** | 2,00 | 7,26 | **16,94** | 351,10 | **0,000 %** | 19,8 % / 31,3 % | 121,6 MB | 19,5 ms | **1,85** / 15 |
| `catalogos-sin-cache-200rps` | Caché OFF | 200 req/s (30 s) | 6 001 | 200,01 | **0** | 2,27 | 6,66 | **32,11** | 326,56 | **0,000 %** | 22,8 % / 32,9 % | 95,7 MB | 16,5 ms | **13,92** / 15 |
| `mezcla-10vu` | Línea base | 10 VU (30 s) | 14 947 | **493,72** | **0** | 7,53 | 20,48 | **23,96** | 387,24 | **0,007 %** | 121,8 % / 231,2 % | 170,5 MB | 18,9 ms | 9,31 / 15 |
| `mezcla-25vu` | Rampa | 25 VU (30 s) | 11 674 | 382,53 | **0** | 19,73 | 54,89 | **72,18** | 1 630,96 | **0,000 %** | 97,2 % / 220,5 % | 217,0 MB | 825,2 ms | 14,62 / 15 |
| `mezcla-50vu` | Rampa alta | 50 VU (30 s) | 10 089 | 329,69 | **0** | 39,07 | 224,51 | **891,64** | 1 859,41 | **0,000 %** | 79,9 % / 237,2 % | 217,5 MB | 896,0 ms | **15,00** / 15 |
| `mezcla-100vu` | Estrés | 100 VU (30 s) | 11 285 | 373,31 | **0** | 55,70 | 493,80 | **1 486,41** | 2 110,90 | **0,000 %** | 123,0 % / 249,1 % | 219,8 MB | 51,0 ms | **15,00** / 15 |
| `pico-corto-100vu` | Pico (`spike`) | 10→100→10 VU (40 s) | 18 951 | **473,59** | **0** | 16,97 | 278,80 | **434,80** | 1 588,37 | **0,000 %** | 46,2 % / 90,3 % | 227,2 MB | 36,8 ms | **15,00** / 15 |
| `recuperacion-10vu` | Recuperación | 10 VU (20 s) | 6 990 | 342,59 | **0** | 8,27 | 22,97 | **31,85** | 801,54 | **0,000 %** | 83,5 % / 237,3 % | 237,9 MB | 26,6 ms | 13,33 / 15 |

> **Nota sobre CPU > 100 %:** En Node.js `process.cpuUsage()` suma el hilo principal V8 más los hilos del *threadpool* `libuv` (usados intensivamente por `bcrypt.compare` durante las solicitudes concurrentes de `POST /api/v1/auth/login` incluidas en `mixed.js`). Un `p95` de ~237 % equivale a ~2,4 núcleos lógicos de los 12 disponibles.

![Latencia p95 por ruta a 50 VU y ocupación del pool PostgreSQL](./recursos-y-rutas-2026-12-13.png)

---

## 3. Corrección de las iteraciones descartadas de la campaña histórica (`2026-12-10`)

En la campaña inicial del `2026-12-10` ([`../evidencias/k6-campana-2026-12-10.json`](../evidencias/k6-campana-2026-12-10.json)), los escenarios `catalogos-con-cache` y `catalogos-sin-cache` se configuraron a `400 req/s` con `preAllocatedVUs = 60` y `maxVUs = 200`, provocando **`2 564` y `2 179` iteraciones descartadas (`dropped_iterations`)** por saturación del propio generador en Windows.

En la campaña corregida (`2026-12-13`):
1. Se ajustó la tasa sostenida a `200 req/s` con `preAllocatedVUs = 200` y `maxVUs = 500` (además del estudio dedicado en [`../cache/cache-beneficio-2026-12-13.json`](../cache/cache-beneficio-2026-12-13.json) para `50`, `100` y `200 req/s`).
2. Se obtuvieron **`0` iteraciones descartadas (`6 002` y `6 001` solicitudes efectivas en 30 s)**, reduciendo `p95` de **`32,11 ms` (sin caché)** a **`16,94 ms` (con caché, `-47,2 %`)** y bajando la ocupación media del pool PostgreSQL de **`13,92` a `1,85` conexiones (`-86,7 %`)**.
3. Ambas mediciones (la histórica fallida y la corregida) se conservan íntegras en el repositorio para trazabilidad académica.

---

## 4. Interpretación técnica de la saturación en `mezcla-50vu` y `mezcla-100vu`

Siguiendo la política de integridad científica del proyecto, **no se relajaron los umbrales de `mixed.js` después de medir**. El cruce de umbral (`p95 = 891,64 ms` a `50 VU` y `1 486,41 ms` a `100 VU`, con **`0,000 %` de fallos HTTP**) responde a tres causas medidas simultáneamente:

1. **Modelo de lazo cerrado sin tiempo de reflexión (`sleep = 0`):** Cada usuario virtual lanza una nueva solicitud en el mismo milisegundo en que recibe la anterior. Así, `10 VU` ya generan **`493,72 req/s`** (equivalente a cientos de estudiantes humanos activos con tiempos reales de lectura de 3 a 10 segundos por pantalla).
2. **Costo deliberado de `bcrypt` y consultas multi-tabla en `mixed.js`:** La carga mixta combina lectura/escritura de Feed, lectura de catálogos, estado de Radar, bandeja de Chat, listado de Marketplace (`COUNT(*) OVER()`) y autenticaciones periódicas `POST /api/v1/auth/login` (`bcrypt` intensivo en CPU y *threadpool* `libuv`). En contraste, `pico-corto-100vu` (`spike.js`, centrado en lectura de Feed, Catálogos y Radar sin `bcrypt`) sostuvo un pico de **100 VU a `473,59 req/s` con `p95` global de `434,80 ms` (`p50 = 16,97 ms`)**.
3. **Techo de `DB_POOL_MAX = 15` conexiones a PostgreSQL:** A partir de `25-50 VU` continuos, las 15 conexiones del pool único quedan ocupadas al 100 % (`media = 15,00`). Como muestra el gráfico por ruta a `50 VU`, las rutas servidas desde memoria permanecen rápidas (`radar-estado p95 = 77,54 ms`, `catalogs p95 = 101,61 ms`), mientras que las rutas que esperan un cliente libre del pool PostgreSQL absorben la cola (`chat-bandeja 674,00 ms`, `marketplace-lectura 835,42 ms`, `feed-escritura 950,36 ms`, `feed-lectura 1 411,10 ms`).
4. **Resiliencia y recuperación limpia:** Ni a `50 VU` ni a `100 VU` se produjo una sola respuesta `5xx` (`0,000 %` de error), la memoria RSS permaneció estable (`~217–227 MB`, sin fugas), y al bajar la carga en `recuperacion-10vu` el sistema regresó de inmediato a **`p95 = 31,85 ms` (`p50 = 8,27 ms`)**. En [`../backend/README.md`](../backend/README.md) se evalúa empíricamente cómo se comporta esta misma carga al escalar de 1 a 2 procesos locales detrás de un proxy inverso.

---

## 5. Verificación independiente de Rate Limiting (`RATE_LIMIT_ENABLED=true`)

En las fases de caudal sostenido se desactiva `RATE_LIMIT_ENABLED` porque todas las conexiones provienen de la misma IP loopback (`127.0.0.1`). Al finalizar la campaña, `scripts/run-load-tests.js` reinicia `apps/api` con `RATE_LIMIT_ENABLED=true` y lanza una ráfaga de 25 intentos seguidos contra `POST /api/v1/auth/login`:

- **Solicitudes aceptadas (`200 OK`):** `15` (exactamente la ventana configurada en [`auth.routes.ts`](../../../apps/api/src/modules/auth/auth.routes.ts))
- **Solicitudes limitadas (`429 Too Many Requests`):** `10`
- **Errores inesperados (`5xx`):** `0`
- **Estado posterior de `/health/ready`:** `200 OK`

---

## 6. Scripts k6 y reproducción local

| Archivo | Escenario |
|---|---|
| [`tests/load/k6/smoke.js`](../../../tests/load/k6/smoke.js) | Humo (`1 VU`): salud, catálogos, caché, login, feed, radar, marketplace, wiki, carpooling y bandeja de chat |
| [`tests/load/k6/catalogs.js`](../../../tests/load/k6/catalogs.js) | Tasa de llegada constante (`constant-arrival-rate`) sobre `GET /api/v1/catalogs` (con y sin caché Redis) |
| [`tests/load/k6/mixed.js`](../../../tests/load/k6/mixed.js) | Mezcla realista multi-dominio (`10`, `25`, `50`, `100 VU`) + fase de recuperación (`10 VU`) |
| [`tests/load/k6/spike.js`](../../../tests/load/k6/spike.js) | Pico súbito (`ramping-vus`: `10 → 100 → 10 VU`) |
| [`tests/load/k6/lib/common.js`](../../../tests/load/k6/lib/common.js) | Guardas anti-producción (`assertLocalBaseUrl`) y utilidades de resumen |

Comando reproducible (compila contratos y API, levanta contenedores aislados en `55462`/`56409`, ejecuta las 9 fases + verificación `429` y limpia todo al terminar):

```powershell
npm run load
python scripts/generate-performance-charts.py
```

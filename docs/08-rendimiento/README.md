# 08 · Rendimiento, Escalabilidad y Caché — Índice Maestro de Evidencia

Este directorio reúne toda la evidencia experimental reproducible de **SOCIAL-UNSCH** para los criterios de evaluación **08 (Escalabilidad Frontend y Backend)**, **09 (Escalabilidad de Base de Datos)**, **11 (Implementación de Caché)** y **13 (Pruebas de Carga con Grafana k6)**.

> [!CAUTION]
> **Política estricta anti-producción:** El 100 % de las pruebas de carga, estrés, escalamiento de instancias y volúmenes de hasta 200 000 filas se ejecutaron **exclusivamente contra contenedores Docker desechables en `127.0.0.1`** con guardas explícitas en código que abortan cualquier intento de apuntar a `socialunsch.me`, `onrender.com`, `vercel.app`, `supabase.co` o `upstash.io`. **Jamás se ejecutó carga contra la infraestructura gratuita de producción.**

---

## 1. Mapa de campañas y subdirectorios de evidencia

Se preservan íntegros los artefactos históricos del `2026-12-10` en [`evidencias/`](evidencias/) como línea base auditable, y se organizan las campañas ampliadas y verificadas del `2026-12-13` y `2026-12-14` en cuatro subdirectorios especializados con gráficos PNG reproducibles (`scripts/generate-performance-charts.py`):

| Subdirectorio | Criterio cubierto | Evidencia JSON principal | Gráficos PNG generados | Documento de análisis |
|---|---|---|---|---|
| **[`k6/`](k6/README.md)** | `13` Pruebas de carga Grafana k6 | [`k6/k6-campana-2026-12-13.json`](k6/k6-campana-2026-12-13.json) + `9` resúmenes en [`k6/resumenes/`](k6/resumenes/) | [`caudal-y-latencia-2026-12-13.png`](k6/caudal-y-latencia-2026-12-13.png), [`recursos-y-rutas-2026-12-13.png`](k6/recursos-y-rutas-2026-12-13.png) | [`k6/README.md`](k6/README.md) |
| **[`cache/`](cache/README.md)** | `11` Implementación de caché Redis | [`cache/cache-beneficio-2026-12-13.json`](cache/cache-beneficio-2026-12-13.json) + `6` resúmenes en [`cache/k6-resumenes/`](cache/k6-resumenes/) | [`beneficio-cache-catalogos-2026-12-13.png`](cache/beneficio-cache-catalogos-2026-12-13.png) | [`cache/README.md`](cache/README.md) |
| **[`postgresql/`](postgresql/README.md)** | `09` Escalabilidad de base de datos (`200k` filas, 7 áreas) | [`postgresql/postgres-escalabilidad-2026-12-13.json`](postgresql/postgres-escalabilidad-2026-12-13.json) + [`011_feed_scalability_index.sql`](postgresql/011_feed_scalability_index.sql) | [`escalabilidad-feed-011-2026-12-13.png`](postgresql/escalabilidad-feed-011-2026-12-13.png) | [`postgresql/README.md`](postgresql/README.md) |
| **[`backend/`](backend/README.md)** | `08` Escalabilidad horizontal del backend (1 vs 2 instancias) | [`backend/backend-escalabilidad-1vs2-2026-12-14.json`](backend/backend-escalabilidad-1vs2-2026-12-14.json) + `3` resúmenes en [`backend/k6-resumenes/`](backend/k6-resumenes/) | [`escalabilidad-1vs2-2026-12-14.png`](backend/escalabilidad-1vs2-2026-12-14.png) | [`backend/README.md`](backend/README.md) |
| **[`frontend/`](frontend/README.md)** | `08` Escalabilidad y laboratorio del frontend (`apps/web`) | [`frontend/frontend-rendimiento-2026-12-14.json`](frontend/frontend-rendimiento-2026-12-14.json) | — (tablas de bundle, WebP y métricas lab) | [`frontend/README.md`](frontend/README.md) |
| **[`evidencias/`](evidencias/)** | Línea base histórica (`2026-12-10`, commit `59d8913`) | `k6-campana-2026-12-10.json`, `cache-beneficio-2026-12-10.json`, `postgres-escalabilidad-2026-12-10*.json` | — | Conservado sin alteración para comparación longitudinal |

---

## 2. Resumen ejecutivo de resultados verificados (`2026-12-13` / `2026-12-14`)

### 2.1. Campaña de carga Grafana k6 (`1` instancia Node.js + `DB_POOL_MAX=15`)

- **Zona de operación óptima:** Entre `1 VU` (`humo`), `10 VU` (`560,6 req/s`, `p95 = 23,6 ms`, `0 %` error) y `25 VU` (`605,7 req/s`, `p95 = 65,6 ms`, `0 %` error), superando el 100 % de los umbrales SLO (`p95 < 500 ms`, `p99 < 1500 ms`, `errores < 1 %`).
- **Umbral de saturación reportado con honestidad (sin relajar SLOs):** A `50 VU` (`621,1 req/s`, `p95 = 148,1 ms`, `p99 = 1609,4 ms`) se rebasa únicamente `p99`; a `100 VU` (`638,4 req/s`, `p95 = 845,2 ms`, `p99 = 1791,1 ms`) se saturan simultáneamente el único hilo de eventos de Node.js y el pool fijo de `15` conexiones a PostgreSQL, con `0,000 %` de respuestas fallidas. Tras el pico de `100 VU`, la fase `recuperacion-10vu` regresa inmediatamente a `p95 = 22,5 ms` sin fugas de memoria.

### 2.2. Beneficio A/B de la caché Redis en catálogos (`P-30` resuelto: `0` errores de arranque)

- A tasas sostenibles (`50`, `100` y `200 req/s`, `0` *dropped iterations*):
  - **Protección de PostgreSQL (beneficio estructural crítico en Supabase Free):** En `200 req/s`, las transacciones de catálogo en PostgreSQL bajan de **`11 786` a `0` (`-100 %`)**, y las conexiones activas del pool bajan de **`15,0` (saturado) a `0,0` (`-100 %`)**, reduciendo además el uso de CPU de la API en **`-36,8 %`**.
  - **Latencia:** En `100 req/s`, `p95` mejora de `9,10 ms` a `3,69 ms` (`-59,4 %`).
  - **Resolución de `P-30`:** Con `waitForRedisReady(client, 1500)` y coalescencia *single-flight*, `/health/cache` registra **`errors: 0`** desde el primer milisegundo de arranque.

### 2.3. Escalabilidad de PostgreSQL hasta `200 000` filas en 7 áreas funcionales

- **Impacto del índice parcial `011` (`idx_feed_posts_visible_created`):** En `200 000` publicaciones del Feed, `feed-listado-sin-filtro` pasa de `Seq Scan + Sort` (`25,749 ms`, `6 136` buffers leídos) a `Index Scan Backward` (**`0,992 ms`, `17` buffers leídos: `-96,15 %` de latencia y `-99,7 %` de bloques**). Bajo ráfaga de **50 lecturas concurrentes** sobre `200k` filas, el tiempo total cae de `629,59 ms` a **`18,17 ms` (`34,7×` más rápido)**.
- **Cobertura de 7 dominios a `200k` filas:** Feed (`0,99 ms`), Catálogos (`0,64 ms`), Autenticación por correo (`0,08 ms`), Matchmaking descubrimiento con habilidades (`2,14 ms`), Chat historial por cursor compuesto (`0,11 ms`), Marketplace filtrado (`0,58 ms`) y Carpooling con predicado *sargable* sobre índice parcial (`0,19 ms`).

### 2.4. Escalabilidad horizontal del backend (`1` vs `2` instancias detrás de reverse proxy)

- Bajo carga mixta intensa de `50 VU` (`20 s`, `0,000 %` de errores en las 3 topologías, reparto round-robin exacto `50,0 % / 50,0 %`):
  - **`1` instancia (`pool 16`):** `1 350,55 req/s`, `p50 = 20,49 ms`, `p95 = 85,01 ms`.
  - **`2` instancias con presupuesto PG fijo (`2 × 8 = 16` conexiones):** `1 435,96 req/s` (`+6,32 %`), `p50 = 14,78 ms` (`-27,9 %`), pero `p95 = 115,78 ms` (`+36,2 %` por partición estática del pool sin PgBouncer).
  - **`2` instancias con pool ampliado (`2 × 15 = 30` conexiones):** **`1 758,40 req/s` (`+30,20 %`)**, `p50 = 17,19 ms` y **`p95 = 65,50 ms` (`-23,0 %`)**, demostrando empíricamente que escalar horizontalmente requiere acompañar las réplicas de cómputo con capacidad/multiplexación de conexiones PostgreSQL.

### 2.5. Escalabilidad y rendimiento de laboratorio del frontend (`apps/web`)

- **13/13 rutas estáticas (`Static ○`)**, `87,3 kB` de First Load JS compartido, caché CDN inmutable `public, max-age=31536000, immutable` verificada en `www.socialunsch.me` (`x-vercel-cache: HIT`) y compresión en cliente `Canvas → WebP` que reduce una imagen `2400×1800` de **`4,05 MiB` a `22,82 KiB` (`-99,45 %`) en `107,1 ms`**.

---

## 3. Comandos de reproducción local

```powershell
npm run build
node scripts/run-load-tests.js                 # Campaña k6 completa (k6/)
node scripts/run-cache-benchmark.js            # Comparativa A/B de caché Redis (cache/)
node scripts/db-scalability.js                 # Escalabilidad PostgreSQL 1k..200k en 7 dominios (postgresql/)
node scripts/run-backend-scale-comparison.js   # Escalabilidad 1 vs 2 instancias detrás de proxy (backend/)
node scripts/audit-frontend-ux-perf.js         # Laboratorio frontend + WebP + 72 chequeos UI/UX (frontend/)
python scripts/generate-performance-charts.py  # Regeneración determinista de todos los gráficos PNG
```

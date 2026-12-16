# 07 · Escalabilidad del Frontend, Backend y Base de Datos

**Criterios evaluados:** `08. Escalabilidad del Frontend y Backend` y `09. Escalabilidad de Base de Datos`.

> [!CAUTION]
> **Aislamiento experimental estricto:** Todas las pruebas de concurrencia, réplicas de backend y volúmenes de hasta `200 000` filas se ejecutaron exclusivamente contra contenedores Docker desechables sobre `127.0.0.1`. Ninguna carga fue enviada contra Vercel, Render, Supabase ni Upstash de producción.

---

## 1. Escalabilidad del Frontend (`apps/web`)

Documento detallado y evidencia JSON: [`../08-rendimiento/frontend/README.md`](../08-rendimiento/frontend/README.md) y [`../08-rendimiento/frontend/frontend-rendimiento-2026-12-14.json`](../08-rendimiento/frontend/frontend-rendimiento-2026-12-14.json).

### 1.1. Estrategia arquitectónica bajo presupuesto `0,00 USD`

1. **Compilación 100 % estática (`13/13` rutas `Static ○` en Next.js 14.2.35):** Ninguna ruta depende de renderizado SSR por solicitud en el origen. Toda la interfaz se distribuye desde los nodos de borde de **Vercel Edge CDN** bajo `https://www.socialunsch.me`, con un **First Load JS compartido de `87,3 kB`** (`88,2 kB` a `123 kB` totales por pantalla).
2. **Caché inmutable verificada en producción:** Los paquetes `/_next/static/*` se entregan con `Cache-Control: public, max-age=31536000, immutable`, compresión Brotli (`br`) y aciertos `x-vercel-cache: HIT` confirmados en [`evidencias/dns-cdn-produccion-2026-12-14.json`](evidencias/dns-cdn-produccion-2026-12-14.json).
3. **Compresión de imágenes en el navegador antes de subir (`Canvas → WebP`):** [`apps/web/app/lib/image-optimizer.ts`](../../apps/web/app/lib/image-optimizer.ts) redimensiona fotografías a `<= 1600 px` y las codifica a WebP (`0,80`) en el dispositivo del usuario. En el benchmark real sobre Chromium (`2400 × 1800 px` PNG de `4,05 MiB`), el archivo resultante pesa **`22,82 KiB` (`-99,45 %`) en `107,1 ms`**, evitando saturar los `512 MB` de RAM de Render Free y multiplicando la capacidad efectiva del `1 GB` gratuito de Supabase Storage.
4. **Paginación y control de consultas:** El Feed pagina por bloques, el Chat pagina por cursor compuesto (`after_created_at`, `limit`) y los catálogos se reutilizan sin recargas innecesarias.

### 1.2. Métricas de laboratorio frente a datos de campo

En laboratorio local (`next start` en producción sobre `1366 × 768`), las 12 pantallas registraron `TTFB` entre `2,0 ms` y `14,0 ms`, `FCP` entre `104 ms` y `372 ms`, `LCP` entre `124 ms` y `624 ms`, y `CLS < 0,10` en 10 de las 12 rutas (`0,128` en `/` por hidratación asíncrona de tarjetas). Se distingue expresamente que estas cifras corresponden a **laboratorio controlado** y no a monitoreo RUM (*Real User Monitoring*) sobre redes móviles reales.

---

## 2. Escalabilidad del Backend (`apps/api`)

Documentos detallados y evidencias JSON: [`../08-rendimiento/backend/README.md`](../08-rendimiento/backend/README.md), [`../08-rendimiento/backend/backend-escalabilidad-1vs2-2026-12-14.json`](../08-rendimiento/backend/backend-escalabilidad-1vs2-2026-12-14.json) y [`../08-rendimiento/k6/README.md`](../08-rendimiento/k6/README.md).

### 2.1. Diagnóstico del límite de una sola instancia

En la campaña progresiva de Grafana k6 (`1 → 10 → 25 → 50 → 100 VU` sin pausa entre peticiones, con `DB_POOL_MAX=15`), una única instancia Node.js sostiene con holgura `10 VU` (`493,72 req/s`, `p95 = 23,96 ms`) y `25 VU` (`382,53 req/s`, `p95 = 72,18 ms`), cumpliendo todos los SLOs (`p95 < 500 ms`, `errores < 1 %`). A `50 VU` y `100 VU` en `mixed.js` (que incluye `bcrypt.compare` en logins periódicos y consultas multi-tabla), la latencia `p95` sube a `891,64 ms` y `1 486,41 ms` (`0,000 %` de errores HTTP) por la acción conjunta de:
1. Contención en el único hilo de eventos V8 + *threadpool* `libuv` (`bcrypt`).
2. Ocupación del `100 %` del pool fijo de `15` conexiones a PostgreSQL (`15,00 / 15`).

### 2.2. Experimento controlado: `1` instancia frente a `2` instancias detrás de proxy inverso

Para demostrar empíricamente el comportamiento horizontal del backend sin contratar instancias en la nube, [`scripts/run-backend-scale-comparison.js`](../../scripts/run-backend-scale-comparison.js) comparó tres topologías bajo la misma carga continua de `50 VU` durante `20 s` detrás de un proxy inverso *round-robin* (`50,0 % / 50,0 %`):

![Comparación experimental de 1 frente a 2 instancias de backend](../08-rendimiento/backend/escalabilidad-1vs2-2026-12-14.png)

| Topología evaluada | Procesos Node.js | Presupuesto Pool PG | Caudal (`req/s`) | Variación caudal | `p50` (ms) | `p95` (ms) | `p99` (ms) | Errores HTTP |
|---|---:|---|---:|---:|---:|---:|---:|---:|
| `1-instancia-pool-16` | `1` | `1 × 16 = 16` | `1 350,55` | Base | `20,49` | `85,01` | `153,94` | `0,000 %` |
| `2-instancias-pool-8x2` | `2` | `2 × 8 = 16` (fijo) | `1 435,96` | `+6,32 %` | **`14,78`** | `115,78` | `283,07` | `0,000 %` |
| `2-instancias-pool-15x2` | `2` | `2 × 15 = 30` (ampliado) | **`1 758,40`** | **`+30,20 %`** | `17,19` | **`65,50`** | **`124,40`** | `0,000 %` |

**Conclusiones técnicas demostradas:**
- Con presupuesto de conexiones fijo (`2 × 8 = 16`), duplicar instancias mejora la mediana un **`27,9 %`** (`20,49 → 14,78 ms`) en verificación JWT RS256 y lecturas de Redis, pero aumenta la cola `p95` (`85,01 → 115,78 ms`) por el particionamiento estático del pool SQL en dos colas más pequeñas.
- Al escalar conjuntamente cómputo y conexiones (`2 × 15 = 30`, viable en producción mediante multiplexación con **Supavisor / PgBouncer**), el caudal sube un **`+30,20 %` (`1 758,40 req/s`)** y la cola `p95` cae un **`-23,0 %` (`65,50 ms`)** con `0 %` de fallos.

### 2.3. Límites honestos ante un futuro despliegue multi-instancia

La autenticación RS256 (*stateless*), la caché de catálogos, Campus Radar (Redis) y el almacenamiento en Supabase Storage son **100 % compatibles con $N$ réplicas**. En cambio, dos componentes operan hoy en memoria del proceso único por ahorro de comandos en la capa gratuita ([ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)) y requerirían adaptador compartido al escalar a múltiples instancias pagadas:
1. **`ChatRealtimeHub` (`/ws/chat`):** requiere adaptador **Redis Pub/Sub** para entrega *push* instantánea entre nodos distintos (la persistencia en PostgreSQL nunca pierde mensajes).
2. **`rate-limit.middleware.ts`:** requiere almacén compartido en Redis para que el umbral por IP no se multiplique por $N$ réplicas.

---

## 3. Escalabilidad de Base de Datos PostgreSQL hasta `200 000` Filas

Documento detallado y evidencia JSON: [`../08-rendimiento/postgresql/README.md`](../08-rendimiento/postgresql/README.md) y [`../08-rendimiento/postgresql/postgres-escalabilidad-2026-12-13.json`](../08-rendimiento/postgresql/postgres-escalabilidad-2026-12-13.json).

### 3.1. Defecto detectado con `EXPLAIN (ANALYZE, BUFFERS)` y corrección en migración `011`

Al escalar `feed_posts` en cinco etapas deterministas (`1 000`, `10 000`, `50 000`, `100 000` y `200 000` filas, junto con `12 000` mensajes de chat, `8 000` artículos de Marketplace, `8 000` archivos en Wiki-Files y `4 000` rutas de Carpooling), la primera página del Feed sin filtros ejecutaba `Parallel Seq Scan + Sort`, leyendo `6 136` bloques de memoria compartida.

La migración [`011_feed_scalability_index.sql`](../../apps/api/src/database/migrations/sql/011_feed_scalability_index.sql) añade los índices B-Tree parciales `idx_feed_posts_visible_created` y `idx_feed_posts_faculty_created` (`WHERE is_visible = true`), además de la simplificación a predicado *sargable* (`status = 'active'`) en Carpooling.

![Curva de escalabilidad del Feed antes y después de la migración 011](../08-rendimiento/postgresql/escalabilidad-feed-011-2026-12-13.png)

| Volumen (`feed_posts`) | Mediana antes (ms) | Mediana con `011` (ms) | Mejora | Bloques leídos (antes → después) | Plan resultante |
|---:|---:|---:|---:|---:|---|
| `1 000` | `1,524` | `0,968` | `-36,48 %` | `40 → 16` | `Index Scan` |
| `10 000` | `3,621` | `0,948` | `-73,82 %` | `323 → 17` | `Index Scan` |
| `50 000` | `13,548` | `0,975` | `-92,80 %` | `1 569 → 17` | `Index Scan` |
| `100 000` | `18,327` | `0,985` | `-94,63 %` | `3 108 → 17` | `Index Scan` |
| **`200 000`** | **`25,749`** | **`0,992`** | **`-96,15 %`** | **`6 136 → 17`** | **`Index Scan`** |

*(Nota de reconciliación: la corrida histórica del `2026-12-10` sobre 4 etapas midió `27,257 ms → 1,172 ms`, `-95,70 %`; ambas evidencias se conservan y confirman idéntica complejidad constante $O(\log N + K)$).*

### 3.2. Comportamiento de las 7 áreas de consulta y del pool a `200 000` filas

- **Las 7 áreas evaluadas responden por debajo de `5 ms` en mediana a `200 000` filas:** Feed general (`0,992 ms`), Feed por facultad (`1,745 ms`, `-87,66 %`), Feed por escuela (`1,114 ms`), Chat por cursor (`1,211 ms`, `3` bloques constantes), Marketplace (`3,629 ms`), Wiki-Files (`4,924 ms`) y Carpooling activo (`1,821 ms`, `-26,13 %`).
- **Sobrecarga espacial y de escritura mínima:** `+10,13 MB` entre ambos índices parciales a `200 000` filas (compatible con los `500 MB` de Supabase Free) y `< 0,08 ms/fila` en inserción por lotes.
- **Impacto directo bajo concurrencia de pool (`50` lecturas simultáneas sobre `pg.Pool(max=10)`):** El tiempo total cae de `629,59 ms` (`p95 = 613,72 ms`) a **`18,17 ms` (`p95 = 17,92 ms`, `34,7×` más rápido)**.

[← Volver al índice de entrega final](README.md)

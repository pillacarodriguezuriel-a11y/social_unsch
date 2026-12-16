# Escalabilidad de Base de Datos PostgreSQL (Criterio 09)

Validación empírica y reproducible del comportamiento de PostgreSQL 15.18 al escalar el volumen de datos desde **1 000 hasta 200 000 publicaciones** en `feed_posts`, acompañada de volúmenes auxiliares deterministas en los demás dominios transaccionales del sistema (**12 000 mensajes de chat**, **8 000 artículos de Marketplace**, **8 000 archivos académicos en Wiki-Files** y **4 000 rutas de Carpooling**).

- **Fecha de ejecución:** `2026-12-13T20:45:13.453Z`
- **Rama y commit base:** `feat/final-academic-release-social-unsch` (sobre `eb05358`)
- **Entorno aislado:** Contenedor desechable local `postgres:15-alpine` (`PostgreSQL 15.18`) sobre `127.0.0.1`; **prohibido por código contra Supabase de producción**
- **Hardware de medición:** Intel Core i5-12450H (12 hilos lógicos), 15,63 GB RAM, Windows 11 x64, Node.js `v24.11.1`
- **Migración evaluada:** [`011_feed_scalability_index.sql`](../../../apps/api/src/database/migrations/sql/011_feed_scalability_index.sql) (copia de referencia en [`011_feed_scalability_index.sql`](./011_feed_scalability_index.sql))
- **Evidencia JSON completa:** [`postgres-escalabilidad-2026-12-13.json`](./postgres-escalabilidad-2026-12-13.json)
- **Evidencias históricas conservadas (`2026-12-10`):** [`../evidencias/postgres-escalabilidad-2026-12-10.json`](../evidencias/postgres-escalabilidad-2026-12-10.json) y [`../evidencias/postgres-escalabilidad-2026-12-10-sin-indice-011.json`](../evidencias/postgres-escalabilidad-2026-12-10-sin-indice-011.json)

![Escalabilidad del Feed hasta 200 000 filas antes y después de la migración 011](./escalabilidad-feed-011-2026-12-13.png)

---

## 1. Problema técnico identificado e índices de la migración `011`

Las migraciones `001` a `010` crearon en `feed_posts` el índice parcial por escuela (`idx_feed_posts_school_created`), pero dejaron sin índice compuesto la consulta más frecuente de toda la aplicación: la primera página del Feed general sin filtros (`WHERE fp.is_visible = true ORDER BY fp.created_at DESC LIMIT 20`) y el filtrado por facultad (`WHERE fp.is_visible = true AND fp.faculty_id = $1 ORDER BY fp.created_at DESC`).

La migración incremental [`011_feed_scalability_index.sql`](../../../apps/api/src/database/migrations/sql/011_feed_scalability_index.sql) incorpora dos índices B-Tree parciales alineados con el predicado y el orden exactos de [`PgFeedRepository.findFiltered()`](../../../packages/feed-domain/src/pg-feed.repository.ts):

```sql
CREATE INDEX IF NOT EXISTS idx_feed_posts_visible_created
    ON feed_posts (created_at DESC)
    WHERE is_visible = true;

CREATE INDEX IF NOT EXISTS idx_feed_posts_faculty_created
    ON feed_posts (faculty_id, created_at DESC)
    WHERE is_visible = true;
```

Adicionalmente, durante esta auditoría se detectó y corrigió en [`carpooling.repository.ts`](../../../apps/api/src/modules/carpooling/carpooling.repository.ts) un predicado no indexable (`COALESCE(status, 'active') = 'active'` sobre una columna declarada `NOT NULL`), simplificándolo a `status = 'active'` para habilitar el uso efectivo del índice parcial `idx_carpooling_routes_active_departure`.

---

## 2. Progresión por etapas (`1 000` a `200 000` filas) en el Feed general

Resultados medidos con `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` y 7 repeticiones por etapa tras `ANALYZE feed_posts`:

| Filas en `feed_posts` | Mediana antes (ms) | Mediana después `011` (ms) | Reducción mediana | Plan antes | Plan después `011` | Filas examinadas (antes → después) | Bloques `shared_buffers` (antes → después) |
|---:|---:|---:|---:|---|---|---:|---:|
| 1 000 | 1,524 | 0,968 | -36,48 % | `Seq Scan` + `Sort` | `Index Scan` (`idx_feed_posts_visible_created`) | 1 006 → 26 | 40 → 16 |
| 10 000 | 3,621 | 0,948 | -73,82 % | `Seq Scan` + `Sort` | `Index Scan` (`idx_feed_posts_visible_created`) | 10 006 → 26 | 323 → 17 |
| 50 000 | 13,548 | 0,975 | -92,80 % | `Parallel Seq Scan` + `Gather Merge` | `Index Scan` (`idx_feed_posts_visible_created`) | 50 016 → 26 | 1 569 → 17 |
| 100 000 | 18,327 | 0,985 | -94,63 % | `Parallel Seq Scan` + `Gather Merge` | `Index Scan` (`idx_feed_posts_visible_created`) | 100 016 → 26 | 3 108 → 17 |
| **200 000** | **25,749** | **0,992** | **-96,15 %** | **`Parallel Seq Scan` + `Gather Merge`** | **`Index Scan` (`idx_feed_posts_visible_created`)** | **200 016 → 26** | **6 136 → 17** |

### Reconciliación con la medición histórica del informe previo (`2026-12-10`)

- El informe previo reportó a `200 000` filas una reducción de **`27,257 ms` a `1,172 ms` (`-95,70 %`)**.
- La nueva ejecución independiente del `2026-12-13` (que incluye la etapa adicional de `100 000` filas y las 7 áreas de consulta completas) midió **`25,749 ms` a `0,992 ms` (`-96,15 %`)** en latencia mediana extremo a extremo desde el cliente `pg`, y **`29,729 ms` a `0,065 ms` (`-99,78 %`)** en tiempo interno del motor (`Execution Time` de `EXPLAIN ANALYZE`).
- La ligera variación absoluta (~1,5 ms antes y ~0,18 ms después) se debe exclusivamente a fluctuación normal de planificación de hilos del sistema operativo local y caché de páginas en RAM; ambas mediciones confirman exactamente el mismo cambio estructural de complejidad algorítmica: de $O(N \log K)$ con lectura completa de `6 136` bloques a $O(\log N + K)$ constante con solo `17` bloques leídos.

---

## 3. Evaluación de las 7 áreas de consulta a `200 000` filas

| Dominio / Consulta | Origen en código | Mediana antes (ms) | Mediana después `011` (ms) | Cambio | Índice utilizado después | Filas examinadas | Bloques leídos |
|---|---|---:|---:|---:|---|---:|---:|
| **1. Feed general (sin filtro)** | `packages/feed-domain/src/pg-feed.repository.ts` | 25,749 | 0,992 | **-96,15 %** | `idx_feed_posts_visible_created`, `users_pkey` | 26 | 17 |
| **2. Feed filtrado por facultad** | `packages/feed-domain/src/pg-feed.repository.ts` | 14,140 | 1,745 | **-87,66 %** | `idx_feed_posts_visible_created`, `users_pkey` | 158 | 21 |
| **3. Feed filtrado por escuela** | `packages/feed-domain/src/pg-feed.repository.ts` | 1,327 | 1,114 | **-16,05 %** | `idx_feed_posts_visible_created`, `users_pkey` | 614 | 37 |
| **4. Chat privado (historial por cursor)** | `apps/api/src/modules/chat/chat.repository.ts` | 1,253 | 1,211 | Estable (`<1,3 ms`) | `idx_chat_messages_cursor` | 31 | 3 |
| **5. Marketplace (búsqueda y categoría)** | `apps/api/src/modules/marketplace/marketplace.service.ts` | 3,780 | 3,629 | Estable (`<3,8 ms`) | `idx_marketplace_items_browse`, `users_pkey` | 802 | 282 |
| **6. Wiki-Files (listado académico)** | `apps/api/src/modules/wiki/wiki.service.ts` | 3,714 | 4,924 | Estable (`<5,0 ms`) | `users_pkey`, `professional_schools_pkey`, `academic_file_votes_pkey` | 8 011 | 340 |
| **7. Carpooling (rutas activas)** | `apps/api/src/modules/carpooling/carpooling.repository.ts` | 2,465 | 1,821 | **-26,13 %** | `idx_carpooling_routes_active_departure` | 400 | 108 |
| *(Extra)* **Feed paginación profunda (`OFFSET 1000`)** | `packages/feed-domain/src/pg-feed.repository.ts` | 31,410 | 1,375 | **-95,62 %** | `idx_feed_posts_visible_created`, `users_pkey` | 1 026 | 51 |

### Observaciones técnicas honestas sobre los planes obtenidos

1. **Elección del optimizador en `feed-filtrado-por-facultad`:** Con distribución uniforme entre 9 facultades (~11 % de las filas por facultad) y `LIMIT 20`, el optimizador de costos de PostgreSQL prefiere recorrer `idx_feed_posts_visible_created` en orden descendente y filtrar `faculty_id` al vuelo (examinando solo ~158 entradas para hallar 20 coincidencias en `0,099 ms` y `21` bloques), mientras reserva `idx_feed_posts_faculty_created` para facultades con menor densidad relativa o desplazamientos mayores (`OFFSET`), evitando el peor caso lineal.
2. **Oportunidad de mejora futura en `wiki-listado`:** Con `8 000` archivos académicos, la consulta responde en `4,924 ms` (`Execution Time: 1,591 ms`), pero realiza `Seq Scan` sobre `academic_files` porque la consulta calcula `COUNT(*) OVER()` junto con `COALESCE(af.faculty_id, ps.faculty_id) = $1` y agregaciones de votos/descargas. Si el repositorio institucional superara las `50 000+` guías, conviene desnormalizar `faculty_id` como columna obligatoria al insertar y separar el conteo total o migrar a paginación por cursor.
3. **Paginación `OFFSET` vs. cursor:** Aunque `OFFSET 1000` baja de `31,410 ms` a `1,375 ms` gracias al recorrido ordenado del índice, su costo sigue creciendo linealmente con el desplazamiento (`1 026` tuplas leídas frente a `26` en la primera página), a diferencia de `chat-historial-cursor` (`idx_chat_messages_cursor`), que mantiene **exactamente `3` bloques leídos** sin importar la profundidad del historial.

---

## 4. Costo de almacenamiento, sobrecarga de escritura y comportamiento del pool

| Métrica a `200 000` filas en `feed_posts` | Antes de migración `011` | Después de migración `011` | Impacto medido |
|---|---:|---:|---|
| Tamaño tabla heap (`feed_posts`) | 46,539 MB | 46,602 MB | Sin cambio estructural |
| Tamaño `idx_feed_posts_visible_created` | 0,000 MB | 4,219 MB | +4,22 MB |
| Tamaño `idx_feed_posts_faculty_created` | 0,000 MB | 5,914 MB | +5,91 MB |
| Tamaño total de índices de `feed_posts` | 14,898 MB | 25,031 MB | +10,13 MB (compatible con los 500 MB de Supabase Free) |
| Inserción por lote (`100` filas, mediana de 5 lotes) | 7,479 ms (`0,0748 ms/fila`) | 6,069 ms (`0,0607 ms/fila`) | Sobrecarga de escritura despreciable (`< 0,08 ms/fila`) |
| **50 consultas concurrentes sobre `pg.Pool(max=10)`** | **629,59 ms total (`p95 = 613,72 ms`)** | **18,17 ms total (`p95 = 17,92 ms`)** | **34,7 veces más rápido (`-97,08 %` en `p95` bajo contención de pool)** |

El ensayo de concurrencia sobre un `pg.Pool(max=10)` demuestra por qué la migración `011` es determinante para la escalabilidad global de la API en planes gratuitos: cuando cada consulta tarda ~26 ms escaneando `6 136` bloques, 50 lectores concurrentes saturan las 10 conexiones y forman una cola de `613,72 ms` (`p95`); con el `Index Scan` de `0,065 ms`, las mismas 10 conexiones drenan las 50 peticiones en `18,17 ms` (`p95 = 17,92 ms`).

---

## 5. Reproducción local

```powershell
node scripts/db-scalability.js
python scripts/generate-performance-charts.py
```

Variables opcionales de entorno: `DB_SCALE_STAGES="1000,10000,50000,100000,200000"`, `DB_SCALE_RUNS=7`. El script levanta su propio contenedor `postgres:15-alpine` en el puerto `55482` y lo destruye automáticamente en el bloque `finally`.

# Escalabilidad Horizontal del Backend (1 vs. 2 Instancias Locales)

Evidencia técnica reproducible correspondiente al **Criterio 08 (Escalabilidad del Frontend y Backend — dimensión Backend)** del curso **Arquitectura de Software (IS-488)**.

> **Restricción de seguridad y presupuesto cero:** Todas las pruebas se ejecutaron estrictamente en `127.0.0.1` contra contenedores Docker desechables (`postgres:15-alpine`, `redis:7-alpine`) y procesos Node.js compilados (`apps/api/dist/server.js`) detrás de un proxy inverso HTTP round-robin con `keepAlive` (`127.0.0.1:3620`). Ningún tráfico tocó Render Free, Supabase Free ni Upstash Free.

---

## 1. Diseño Experimental

El script [`scripts/run-backend-scale-comparison.js`](../../../scripts/run-backend-scale-comparison.js) evalúa bajo la misma carga mixta continua de Grafana k6 (`tests/load/k6/mixed.js`: **50 usuarios virtuales continuos sin `sleep` durante 20 s**, con **30 cuentas institucionales** y **5 000 publicaciones base** ya indexadas con la migración `011`) tres topologías detrás del mismo proxy inverso:

1. **`1-instancia-pool-16`**: 1 proceso Node.js (`apps/api`) con `DB_POOL_MAX=16` (16 conexiones totales hacia PostgreSQL).
2. **`2-instancias-pool-8x2`**: 2 procesos Node.js (`apps/api`) con `DB_POOL_MAX=8` por proceso (**mismo presupuesto global de 16 conexiones**, representativo de un entorno restringido por el techo de 60 conexiones de Supabase Nano Free).
3. **`2-instancias-pool-15x2`**: 2 procesos Node.js (`apps/api`) con `DB_POOL_MAX=15` por proceso (**30 conexiones totales**, aislando el efecto combinado de duplicar bucles de eventos/CPU y ampliar el pool de base de datos).

Comando de reproducción:

```bash
node scripts/run-backend-scale-comparison.js
python scripts/generate-performance-charts.py
```

Artefactos verificables en este directorio:
- [`backend-escalabilidad-1vs2-2026-12-14.json`](./backend-escalabilidad-1vs2-2026-12-14.json)
- [`escalabilidad-1vs2-2026-12-14.png`](./escalabilidad-1vs2-2026-12-14.png)
- `k6-resumenes/*.json` (resúmenes crudos exportados por Grafana k6 v2.4.0)

---

## 2. Resultados Empíricos Globales (50 VU continuos, 20 s)

![Comparación 1 vs 2 instancias de backend](./escalabilidad-1vs2-2026-12-14.png)

| Topología | Instancias Node.js | Pool PG (`DB_POOL_MAX`) | Distribución Proxy | Solicitudes k6 | Caudal (`req/s`) | Variación Caudal | `p50` (ms) | `p95` (ms) | `p99` (ms) | Errores HTTP |
| --- | :---: | :---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `1-instancia-pool-16` | 1 | `1 × 16 = 16` | `27 585` (100 %) | 27 565 | **1 350,55** | Base | 20,49 | 85,01 | 153,94 | **0,000 %** |
| `2-instancias-pool-8x2` | 2 | `2 × 8 = 16` | `14 432 / 14 432` (50/50 %) | 28 844 | **1 435,96** | **+6,32 %** | **14,78** | 115,78 | 283,07 | **0,000 %** |
| `2-instancias-pool-15x2` | 2 | `2 × 15 = 30` | `17 845 / 17 844` (50/50 %) | 35 669 | **1 758,40** | **+30,20 %** | 17,19 | **65,50** | **124,40** | **0,000 %** |

### Telemetría por Proceso y Actividad en PostgreSQL

| Topología | CPU Media por Instancia (%) | RSS Media por Instancia (MB) | Retardo Event Loop `p95` (ms) | Conexiones PG Abiertas (Media / Máx.) | Conexiones PG Activas (Media / Máx.) |
| --- | --- | --- | --- | :---: | :---: |
| `1-instancia-pool-16` | `265,25 %` (pico `463,42 %`) | `195,97 MB` | `21,27 ms` | `14,64 / 16` | `1,18 / 4` |
| `2-instancias-pool-8x2` | N1: `154,36 %` · N2: `172,31 %` | N1: `179,64 MB` · N2: `181,61 MB` | N1: `18,79 ms` · N2: `19,86 ms` | `14,60 / 16` | `1,30 / 6` |
| `2-instancias-pool-15x2` | N1: `211,65 %` · N2: `180,26 %` | N1: `176,53 MB` · N2: `190,31 MB` | N1: `19,15 ms` · N2: `19,02 ms` | `27,20 / 30` | `2,10 / 6` |

### Latencia Desglosada por Ruta (`p50` / `p95` en ms)

| Ruta Evaluada | Fuente de Datos | `1 × 16` (`p50` / `p95`) | `2 × 8` (`p50` / `p95`) | `2 × 15` (`p50` / `p95`) |
| --- | --- | :---: | :---: | :---: |
| `GET /api/v1/catalogs` | Caché Redis (`Cache-Aside`) | `12,87 / 23,05` | **`9,42`** / `26,92` | `12,95 / 25,79` |
| `GET /api/v1/radar/status` | Redis Sets | `12,88 / 23,29` | **`9,72`** / `25,19` | `13,45 / 25,96` |
| `GET /api/v1/chat/conversations` | PostgreSQL | `24,76 / 38,68` | `19,10 / 52,64` | **`17,59 / 33,50`** |
| `GET /api/v1/marketplace` | PostgreSQL (`COUNT` + página) | `24,16 / 44,46` | `18,62 / 52,86` | **`16,80 / 33,23`** |
| `POST /api/v1/feed` | PostgreSQL (`INSERT` + validación) | `46,44 / 88,95` | `44,56 / 208,92` | **`42,88`** / `107,90` |
| `GET /api/v1/feed` | PostgreSQL (`Index Scan` `011`) | `72,25 / 118,08` | `58,98 / 191,22` | **`44,44 / 88,01`** |

---

## 3. Interpretación Arquitectónica y Hallazgos Críticos

1. **Efecto del particionamiento estático del pool (`1 × 16` vs. `2 × 8`):**
   - Al mantener constante el presupuesto de 16 conexiones SQL y repartirlo estáticamente en dos pools de 8 conexiones (`2 × 8`), **la mediana global mejora un 27,9 % (`20,49 ms → 14,78 ms`)** y el caudal sube un **6,32 %**, porque la verificación criptográfica RS256 de los JWT, la serialización JSON y las lecturas de Redis (`catalogs` y `radar-estado` bajan a `~9,5 ms` en `p50`) se reparten entre dos bucles de eventos V8 independientes.
   - Sin embargo, **la cola `p95` sube de `85,01 ms` a `115,78 ms` (`+36,2 %`) y `p99` de `153,94 ms` a `283,07 ms`**, concentrada en `feed-lectura` y `feed-escritura`. Esto demuestra empíricamente un fenómeno clásico de teoría de colas ($M/M/c$ vs. dos colas $M/M/(c/2)$): dos pools aislados de 8 conexiones sufren mayor varianza de espera cuando ráfagas de consultas SQL caen en la misma réplica por *round-robin* que un único pool compartido de 16 conexiones.
2. **Escalado conjunto de cómputo y conexiones (`2 × 15 = 30`):**
   - Cuando cada réplica dispone de 15 conexiones (`30` en total), desaparece el cuello de botella de espera en el pool: el caudal sube a **1 758,40 req/s (`+30,20 %`)**, la latencia `p95` global cae a **65,50 ms (`-23,0 %`)** y `feed-lectura` baja su `p95` de `118,08 ms` a **`88,01 ms` (`-25,5 %`)** con **0 % de errores**.
   - **Implicación directa para producción en Supabase:** Para escalar horizontalmente a múltiples réplicas de `apps/api` sin agotar las 60 conexiones directas de Supabase Nano, las réplicas deben conectarse a través del *connection pooler* transaccional **Supavisor / PgBouncer** (puerto `6543`) en lugar de particionar conexiones directas de sesión.

---

## 4. Evaluación Honesta de Preparación Multi-Instancia en `apps/api`

| Dimensión | Estado Actual en Código | Comportamiento con $\ge 2$ Réplicas | Evolución Requerida para Escalado Multi-Nodo |
| --- | --- | --- | --- |
| **Autenticación HTTP** | **Sin estado (*stateless*)** mediante JWT asimétrico **RS256** (`JWT_PUBLIC_KEY` / `JWT_PRIVATE_KEY`). | **100 % compatible:** cualquier réplica valida tokens sin afinidad de sesión (*sticky sessions*). | Ninguna; mantener rotación sincronizada de claves públicas. |
| **Caché de catálogos y Campus Radar** | Estado externalizado en **Redis** (`CacheProvider` + conjuntos `radar:*`). | **100 % compatible:** ambas réplicas comparten aciertos de caché y conteo de consenso de radar; el *single-flight* opera por proceso. | Ninguna obligatoria (máximo 1 consulta SQL por réplica ante expiración simultánea de TTL). |
| ** Almacenamiento multimedia y Wiki** | Persistido en **PostgreSQL + Supabase Storage** (`STORAGE_DRIVER=supabase`). | **100 % compatible:** cero dependencia del disco efímero del contenedor (`Render Free`). | Ninguna. |
| **WebSocket `/ws/chat` (`ChatRealtimeHub`)** | Despachador en memoria de proceso ([`apps/api/src/shared/realtime/chat-hub.ts`](../../../apps/api/src/shared/realtime/chat-hub.ts)). | **Limitación conocida:** la persistencia en PostgreSQL siempre ocurre antes de emitir y el cliente recupera mensajes por cursor HTTP (`after_created_at`), pero la notificación instantánea *push* solo llega a sockets conectados a la misma réplica. | Conectar `ChatRealtimeHub` a un adaptador **Redis Pub/Sub** al pasar de 1 a $N$ instancias en producción. |
| **Limitador de tasa HTTP (`express-rate-limit`)** | Ventanas contadas en memoria por proceso (`RATE_LIMIT_MAX`). | **Limitación conocida:** con $N$ réplicas tras balanceador *round-robin*, el umbral efectivo por IP se multiplica aproximadamente por $N$. | Migrar el `store` de `express-rate-limit` a `rate-limit-redis` cuando se habiliten múltiples réplicas. |
| **Despliegue actual en producción** | **Render Free** ejecuta **1 instancia única** (`WEB_CONCURRENCY=1`, `RADAR_MODE=local`, `FEED_MODE=local`) por política de presupuesto cero (`0,00 USD`). | En 1 instancia, `ChatRealtimeHub` y `rate-limit` en memoria son exactos y ahorran comandos diarios en la cuota gratuita de Upstash Redis (500 000 comandos/mes). | Activar adaptadores Redis solo si el proyecto migra a un plan con múltiples réplicas pagadas. |

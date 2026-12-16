# 12 · Guion de Sustentación Académica y Demostración Técnica

**Criterio evaluado:** `16. Presentación y Dominio del Tema`.

- **Estudiante:** Uriel Carlos Pillaca Rodríguez (`Código: 27222120`)
- **Universidad:** Universidad Nacional de San Cristóbal de Huamanga (UNSCH)
- **Escuela Profesional:** Ingeniería de Sistemas
- **Asignatura:** Arquitectura de Software (`IS-488`)
- **Presentación visual base (Canva):** https://canva.link/b26bvy2rx25ldmx
- **Aplicación oficial en vivo:** https://www.socialunsch.me
- **Documentación interactiva API (Swagger UI):** https://social-unsch.onrender.com/api/docs/

---

## 1. Preparación previa (10 minutos antes de iniciar la defensa)

1. **Despertar el contenedor de Render Free (evitar arranque en frío en vivo):**
   - Abrir en una pestaña `https://social-unsch.onrender.com/health/ready` unos 3 minutos antes de exponer. En la sonda verificada ([`evidencias/dns-cdn-produccion-2026-12-14.json`](evidencias/dns-cdn-produccion-2026-12-14.json)), el primer *cold start* tras inactividad tarda `~27 s` y las respuestas subsiguientes caen a `~500 ms`.
2. **Tener abiertas dos ventanas independientes del navegador (o perfil normal + ventana privada):**
   - **Ventana A (Estudiante A — Ana):** sesión autenticada en `https://www.socialunsch.me`.
   - **Ventana B (Estudiante B — Bruno):** sesión autenticada en `https://www.socialunsch.me` para demostrar interacción recíproca en vivo (Feed, Campus Radar, Matchmaking → Chat WebSocket, Marketplace, Wiki-Files y Carpooling).
   - **Plan de contingencia sin red / caída de Internet del salón:** mantener levantado en local `npm run dev:all` con PostgreSQL y Redis locales (`http://localhost:3001` y `http://localhost:3000/api/docs`), listo para conmutar en 5 segundos sin interrumpir la exposición.
3. **Pestañas de evidencia técnica listas en el editor o GitHub:**
   - [`02-matriz-de-evaluacion.md`](02-matriz-de-evaluacion.md) (matriz maestra de los 16 criterios).
   - [`03-arquitectura-final.md`](03-arquitectura-final.md) (diagramas C4 Niveles 1–4 y las 10 secuencias).
   - [`../03-diseño-de-software/07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md) (`SDD-01` a `SDD-11`).
   - [`../../scripts/check-boundaries.js`](../../scripts/check-boundaries.js) (reglas automáticas de fronteras arquitectónicas).
   - [`../../apps/api/src/database/migrations/sql/011_feed_scalability_index.sql`](../../apps/api/src/database/migrations/sql/011_feed_scalability_index.sql) y [`../08-rendimiento/postgresql/README.md`](../08-rendimiento/postgresql/README.md).
   - [`../../apps/api/src/shared/cache/cache.provider.ts`](../../apps/api/src/shared/cache/cache.provider.ts) y [`../08-rendimiento/cache/README.md`](../08-rendimiento/cache/README.md).
   - [`../08-rendimiento/k6/README.md`](../08-rendimiento/k6/README.md) y [`../08-rendimiento/backend/README.md`](../08-rendimiento/backend/README.md).

---

## 2. Estructura de Diapositivas Recomendada para Canva y Guion de 15 Minutos

| Bloque y Tiempo | Diapositivas sugeridas en Canva | Mensaje técnico central que debe transmitir el expositor | Evidencia directa a señalar |
|---|---|---|---|
| **1. Problema e Identidad Institucional**<br/>`00:00 – 02:00` | **Slide 1:** Portada institucional UNSCH · IS-488.<br/>**Slide 2:** Fragmentación de la vida universitaria vs. espacio con identidad `@unsch.edu.pe` y memoria persistente. | El problema real en la UNSCH no es falta de chats informales, sino ausencia de **confianza institucional verificada** y **trazabilidad persistente**. Por eso el dominio `@unsch.edu.pe` se impone en dos capas: validación Zod en el borde HTTP y restricción `CHECK` + índice único en PostgreSQL. | [`docs/01-analisis-de-sistema/`](../01-analisis-de-sistema/03-requisitos-funcionales.md) (`23` RF, `15` HU, `Ley N° 29733`). |
| **2. Arquitectura C4 y Decisiones ADR-012**<br/>`02:00 – 05:00` | **Slide 3:** C1/C2 — Topología en producción (`www.socialunsch.me`, Vercel CDN, Render Free, Supabase PG + Storage, Upstash Redis).<br/>**Slide 4:** C3/C4 — Monolito modular (`11` módulos), Puertos y Adaptadores y extracción selectiva de Radar/Feed. | **Honestidad arquitectónica:** en producción operamos como un **monolito modular** (`RADAR_MODE=local`, `FEED_MODE=local`, costo `0,00 USD`) por decisión explícita de `ADR-012` para evitar cascadas de *cold starts* en Render Free. Sin embargo, Radar y Feed están extraídos en paquetes puros (`@social-unsch/radar-domain`, `@social-unsch/feed-domain`) y sus ejecutables independientes se prueban en cada corrida de CI, vigilados por `scripts/check-boundaries.js`. | [`03-arquitectura-final.md`](03-arquitectura-final.md), [`ADR-012`](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md), [`check-boundaries.js`](../../scripts/check-boundaries.js). |
| **3. SDD Completo, Seguridad, Transacciones y Storage**<br/>`05:00 – 07:30` | **Slide 5:** Cobertura `SDD-01`..`SDD-11` (`11/11` áreas) + OpenAPI 3.0.3 (`57` rutas / `72` ops) + `/ws/chat`.<br/>**Slide 6:** Mecanismos críticos: consenso Lua (Radar), `FOR UPDATE` (Carpooling), créditos idempotentes (Wiki) y compresión WebP + *magic bytes* (Storage). | Ninguna operación crítica confía solo en la interfaz: el último asiento de Carpooling usa bloqueo pesimista `SELECT ... FOR UPDATE`; Wiki-Files cobra `-1` crédito de forma transaccional e idempotente (`402` sin saldo); las imágenes se comprimen un **`-99,45 %` en el navegador (`Canvas → WebP`)** antes de validarse por *magic bytes* en un bucket privado de Supabase Storage. | [`07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md), [`docs/api/openapi.json`](../api/openapi.json), [`websocket-chat.md`](../api/websocket-chat.md). |
| **4. Pirámide de Pruebas Reales y UI/UX Accesible**<br/>`07:30 – 09:30` | **Slide 7:** Cobertura `>= 90 %` en los 4 ejes + suites contra PostgreSQL, Redis, `supabase/storage-api` y `3` navegadores Chromium simultáneos (`12/12` trayectos).<br/>**Slide 8:** Auditoría UI/UX en `72/72` combinaciones (`360 px` a `1920 px`, `0` desbordamientos) y `3` prototipos declarados con `PrototypeNotice`. | No nos quedamos en *mocks*: levantamos contenedores reales de PostgreSQL 15, Redis 7 y el servidor oficial `supabase/storage-api`, verificando incluso que lecturas anónimas o con rol `anon` sean rechazadas y que un tercer estudiante reciba `403 ERR_CHAT_FORBIDDEN` en una conversación privada ajena. | [`05-pruebas-y-cobertura.md`](05-pruebas-y-cobertura.md), [`06-validacion-ui-ux.md`](06-validacion-ui-ux.md), [`tests/browser/two-accounts.e2e.test.js`](../../tests/browser/two-accounts.e2e.test.js). |
| **5. Caché Redis, k6 y Escalabilidad Medida**<br/>`09:30 – 13:00` | **Slide 9:** Doble rol de Redis + beneficio A/B de caché (`15,0 → 0,0` conexiones PG, `-100 %`, `0` errores de arranque `P-30`).<br/>**Slide 10:** Escalabilidad PostgreSQL hasta `200 000` filas (`25,75 ms → 0,99 ms`, `-96,15 %`, migración `011`).<br/>**Slide 11:** Campaña k6 (9 fases, `0` *dropped iterations*) y escalado `1 vs 2` instancias (`1 350 → 1 758 req/s`, `+30,2 %`). | **Medir antes de afirmar y nunca ocultar saturaciones:** (1) La caché de catálogos libera el `100 %` del pool SQL a `200 req/s`; (2) `EXPLAIN ANALYZE` a `200k` filas descubrió un `Seq Scan` en el Feed y la migración `011` aceleró `34,7×` las ráfagas concurrentes; (3) k6 identifica dónde satura `1` instancia (`50-100 VU`, `0 %` error) y el experimento `1 vs 2` instancias demuestra `+30,2 %` de caudal cuando se acompaña de conexiones SQL. | Gráficos PNG en [`docs/08-rendimiento/`](../08-rendimiento/README.md). |
| **6. Dominio DNS/CDN, CI/CD, Respaldos y Cierre**<br/>`13:00 – 15:00` | **Slide 12:** Dominio oficial `socialunsch.me` (`0,00 USD` Año 1 vía GitHub Student Pack), TLS 1.3, CDN `HIT`, 5 jobs CI y respaldos cifrados `AES-256-GCM` (`P-31`).<br/>**Slide 13:** Matriz final de los 16 criterios, limitaciones honestas y evolución futura con presupuesto. | El proyecto cierra los pendientes técnicos `P-30`, `P-31`, `P-32` y `P-33` manteniendo gasto **`0,00 USD`**, código y esquema 100 % reproducibles en GitHub y separación transparente entre lo operativo hoy y lo que requeriría infraestructura de pago (PgBouncer + Redis Pub/Sub para multi-réplica). | [`08-dominio-dns-cdn.md`](08-dominio-dns-cdn.md), [`10-ci-cd-y-recuperacion.md`](10-ci-cd-y-recuperacion.md), [`02-matriz-de-evaluacion.md`](02-matriz-de-evaluacion.md). |

---

## 3. Guion Cronometrado de Demostración Funcional en Vivo (5 Minutos)

| Minuto | Acción en pantalla (Ventana A = Ana, Ventana B = Bruno) | Qué debe observar el jurado |
|---|---|---|
| **`00:00 – 01:00`**<br/>Dominio, CDN y Feed con WebP | Mostrar candado TLS 1.3 en `https://www.socialunsch.me` y pestaña Network (`x-vercel-cache: HIT`). En **Ventana A**, publicar en el Feed adjuntando una fotografía grande. Recargar **Ventana B** y abrir el visor de la imagen. | Compresión instantánea a WebP en el navegador antes de subir, persistencia real en PostgreSQL + Supabase Storage privado y entrega mediante URL firmada HMAC (`?sig=`). |
| **`01:00 – 02:00`**<br/>Campus Radar y Swagger OpenAPI | Mostrar el panel derecho fijo de **Campus Radar** al desplazar el Feed y emitir un reporte. Cambiar brevemente a `https://social-unsch.onrender.com/api/docs/` y `/health/ready`. | Explicar que Redis exige consenso de **3 cuentas distintas** en script Lua (`TTL 15 min`) para evitar vandalismo de un solo voto, y mostrar las rutas sincronizadas con Zod en Swagger. |
| **`02:00 – 03:30`**<br/>Matchmaking Recíproco y Chat WebSocket | En `/matchmaking`, mostrar compatibilidad de habilidades y dar interés mutuo entre **A** y **B** (o abrir su match activo). Pasar a `/chat`, enviar un mensaje desde **A** y verlo aparecer al instante en **B** sin recargar. | Privacidad por diseño (sin contacto hasta que el interés es bilateral) y transporte WebSocket `/ws/chat` con persistencia previa al ACK e idempotencia `client_message_id`. |
| **`03:30 – 05:00`**<br/>Marketplace, Wiki-Files y Carpooling | Recorrer en **Ventana B**: (1) `/marketplace` pulsando *Contactar por Chat*; (2) `/wiki-files` mostrando el saldo de créditos (`+2` por aporte, `-1` por descarga única sin doble cobro); (3) `/carpooling` mostrando asientos disponibles protegidos con `FOR UPDATE` (y señalar con transparencia el aviso `PrototypeNotice` en `/jobs`). | Cobertura integral de las áreas colaborativas universitarias con reglas transaccionales reales en PostgreSQL y distinción honesta frente a las 3 vistas prototipo. |

---

## 4. Guía para Defensa Técnica Extendida (30 Minutos)

Si el jurado solicita profundización técnica de código, pruebas y mediciones (formato de 30 minutos: `15 min` exposición + `5 min` demo + `10 min` auditoría en vivo de repositorio):

1. **Demostración inmediata de gobernanza arquitectónica (`30 segundos` en terminal):**
   - Ejecutar `npm run check:boundaries` y `npm run openapi:validate` → muestra en vivo que ningún módulo viola sus fronteras y que `docs/api/openapi.json` (`57` rutas / `72` operaciones) coincide byte a byte con el código TypeScript.
2. **Inspección de los dos artefactos SQL y de caché de mayor impacto:**
   - Abrir [`011_feed_scalability_index.sql`](../../apps/api/src/database/migrations/sql/011_feed_scalability_index.sql) junto a la figura [`escalabilidad-feed-011-2026-12-13.png`](../08-rendimiento/postgresql/escalabilidad-feed-011-2026-12-13.png) (`6 136 → 17` bloques leídos a `200 000` filas).
   - Abrir [`cache.provider.ts`](../../apps/api/src/shared/cache/cache.provider.ts) mostrando el mapa `inFlight` (*single-flight*), la guarda `client.status === 'ready'` (`P-30`) y el cortacircuitos junto a [`beneficio-cache-catalogos-2026-12-13.png`](../08-rendimiento/cache/beneficio-cache-catalogos-2026-12-13.png).
3. **Respaldo de respuestas ante preguntas difíciles:**
   - Consultar el banco de **28 preguntas y respuestas técnicas** preparadas en [`13-preguntas-y-respuestas.md`](13-preguntas-y-respuestas.md).

[← Volver al índice de entrega final](README.md)

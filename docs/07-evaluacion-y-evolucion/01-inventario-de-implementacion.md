# Inventario de implementación

Estado de cada funcionalidad, revisado el **2026-12-14 en la rama `feat/final-academic-release-social-unsch`** (sobre `origin/main` `eb05358`), capa por capa. Una funcionalidad solo se considera **Implementada** si sus cuatro columnas lo están: pantalla, API, datos y pruebas de servidor.

> **Corrección de fondo (2026-12-10).** La revisión anterior de este documento era del 2026-10-30 sobre `b763885` y describía Marketplace, Wiki-banco, Chat y Media como «Simulado» o «No implementado». Esa foto dejó de ser cierta con los commits `62dd810`, `f44a460`, `5c2bf9b`, `5c892c5` y `c7bb13d`, integrados en `main` por el PR #16 el 2026-12-07. Las tablas siguientes están reescritas sobre el estado actual; donde se conserva una afirmación histórica se indica su fecha.

## Lectura rápida

| Funcionalidad | Pantalla | API | Datos | Pruebas de servidor | Estado global |
|---|---|---|---|---|---|
| Registro | Conectada | Sí | `users` | U, I, R, E2 | **Implementado** |
| Inicio de sesión | Conectada | Sí | `users` | U, I, R, E2 | **Implementado** |
| Aceptación de términos | Conectada (actualiza JWT) | Sí, exigida en rutas de negocio (`ERR_TERMS_NOT_ACCEPTED`) | `users` | U, I, R, E, Nav, E2 | **Implementado** |
| Catálogos | Conectada (registro y ajustes) | Sí | Tablas de catálogo | U, I, R, Nav | **Implementado** |
| Caché del catálogo en Redis (TTL, invalidación, cortacircuitos) | No aplica | `GET /health/cache` | Claves `cache:catalogs:v1:*` | U, I, Carga | **Implementado** |
| Radar: consulta y reporte | Conectada | Sí, en la API (`@social-unsch/radar-domain`) | Redis | U, I, C, R, E, Nav | **Implementado** |
| Radar como servicio independiente | Sin cambios | `apps/radar` y proxy; lógica en `packages/radar-domain` | Redis **propio del dominio** | U, I, C, E | **Parcial:** validado en local, **sin desplegar (ADR-012)** |
| Feed: lectura, publicación, edición y borrado | Conectada | Sí, con filtros y paginación | `feed_posts` | U, I, C, R, E, Nav, E2 | **Implementado** |
| Feed: adjuntos, reacciones y comentarios | Conectada (`PostPublisher`, `FeedList`) | Sí (`feed.extras`) | `feed_post_media`, `feed_reactions`, `feed_comments` | U, I, R, E2 | **Implementado** |
| Feed como servicio independiente | Sin cambios | `apps/feed` y proxy; lógica en `packages/feed-domain` | `feed_posts` y lectura de `users` en la **misma** base que la API | U, I, C, R, E | **Parcial:** validado en local, **sin desplegar (ADR-012)** |
| Matchmaking: perfiles, habilidades y afinidad | Conectada | Sí (11 operaciones) | `matchmaking_*` | U, I, R, E2 | **Implementado** |
| Matchmaking: reciprocidad y matches | Conectada | Sí (`/interact`, `/matches*`) | `matchmaking_matches` con restricción única | U, I, R, E2 | **Implementado** |
| Chat privado 1 a 1 | Conectada | Sí (11 operaciones) | `chat_*` | U, I, R, E2 | **Implementado** |
| Chat por WebSocket autenticado | Conectada | `WS /ws/chat` | En memoria + `chat_messages` | U, I | **Implementado** |
| Media: cuotas, inspección de bytes y URL firmadas | Conectada (`media-upload.ts`) | Sí (6 operaciones) | `media_objects` + Supabase Storage | U, I, R, **E2 con almacenamiento real** | **Implementado** |
| Marketplace | Conectada | Sí (6 operaciones) | `marketplace_items` | U, I, R, E2 | **Implementado** |
| Wiki-banco de archivos y créditos | Conectada | Sí (7 operaciones) | `wiki_files`, `wiki_credits_log` | U, I, R, E2 | **Implementado** |
| Carpooling: ciclo de vida completo | Conectada (`CarpoolingDashboard`) | Sí (11 operaciones) | `carpooling_*` | U, I, R, E2 | **Implementado** |
| Moderación | Simulada con aviso (`PrototypeNotice`) | No | Tablas y disparador sin uso | Ninguna | **Simulado** |
| Empleo | Datos fijos con aviso (`PrototypeNotice`) | No | No | Ninguna | **Simulado** |
| Ajustes de perfil | Simulada en `localStorage` con aviso (`PrototypeNotice`) | No | Columnas en `users` | Ninguna | **Simulado** |
| Alertas de campus persistentes | No | Solo como nodo de Radar (`campus_alert`) | Tabla `campus_alerts` sin uso | Ninguna | **No implementado** |

Pruebas: **U**, unitarias; **I**, de rutas con dobles; **C**, de contrato contra los esquemas Zod; **R**, contra PostgreSQL y Redis reales; **E**, de extremo a extremo HTTP con procesos compilados y separados; **E2**, extremo a extremo con **dos cuentas reales y Supabase Storage real** ([tests/e2e/two-accounts.e2e.test.js](../../tests/e2e/two-accounts.e2e.test.js)); **Nav**, componentes React Testing Library + trayectos en navegador Chromium headless; **Carga**, campaña k6 sobre pila aislada ([docs/08-rendimiento](../08-rendimiento/README.md)). Además la API expone OpenAPI 3.0.3 y Swagger UI (`/api/openapi.json`, `/api/docs`).

## Por capa

### Pantallas

| Pantalla | Archivo | Fuente de datos |
|---|---|---|
| Inicio de sesión | [login/page.tsx](../../apps/web/app/%28auth%29/login/page.tsx) | API |
| Registro | [register/page.tsx](../../apps/web/app/%28auth%29/register/page.tsx) | API |
| Inicio (feed) | [page.tsx](../../apps/web/app/%28dashboard%29/page.tsx) | API |
| Radar | [radar/page.tsx](../../apps/web/app/%28dashboard%29/radar/page.tsx) | API |
| Matchmaking | [matchmaking/page.tsx](../../apps/web/app/%28dashboard%29/matchmaking/page.tsx) | API y datos generados |
| Carpooling | [carpooling/page.tsx](../../apps/web/app/%28dashboard%29/carpooling/page.tsx) → `CarpoolingDashboard` | API |
| Chat | [chat/page.tsx](../../apps/web/app/%28dashboard%29/chat/page.tsx) | API + WebSocket |
| Banco de archivos | [wiki-files/page.tsx](../../apps/web/app/%28dashboard%29/wiki-files/page.tsx) | API |
| Marketplace | [marketplace/page.tsx](../../apps/web/app/%28dashboard%29/marketplace/page.tsx) | API |
| Moderación | [moderation/page.tsx](../../apps/web/app/%28dashboard%29/moderation/page.tsx) → `ModerationConsole` | `localStorage` (prototipo) |
| Empleo | [jobs/page.tsx](../../apps/web/app/%28dashboard%29/jobs/page.tsx) | Lista fija en el código (prototipo) |
| Ajustes | [settings/page.tsx](../../apps/web/app/%28dashboard%29/settings/page.tsx) | `localStorage`; catálogo desde la API (prototipo) |

Nueve pantallas trabajan contra la API y tres siguen siendo prototipos, cada una con su `PrototypeNotice` visible. La revisión del 2026-10-30 decía «cinco contra la API y seis no»: esa proporción corresponde a `b763885` y ya no es válida.

### API

**57 rutas y 72 operaciones en 13 grupos**, según [`docs/api/openapi.json`](../api/openapi.json) (verificado el 2026-12-10). Reparto por grupo: Matchmaking 11, Carpooling 11, Chat 11, Feed 8, Wiki-Files 7, Media 6, Marketplace 6, Auth 3, Health 3, Catalogs 2, Radar 2, Users 1, Documentation 1.

La revisión anterior hablaba de «16 rutas en 7 módulos»; ese recuento corresponde a `b763885`. La lista completa está en [Contratos e integraciones](../02-arquitectura-software/07-contratos-e-integraciones.md).

Rutas implementadas que ninguna pantalla usa hoy: `GET /auth/profile-me`, `GET /catalogs/schools`, `POST /matchmaking/score` y `GET /health/cache` (las tres primeras son de servicio; la cuarta es de operación).

### Datos

| Grupo de tablas | Usado por la API |
|---|---|
| `users`, catálogos, `feed_posts` y tablas de Feed enriquecido | Sí |
| `matchmaking_*` (perfiles, habilidades, interacciones, matches) | Sí |
| `carpooling_*` (rutas, solicitudes, estados) | Sí |
| `chat_*` (conversaciones, contextos, mensajes, bloqueos, reportes) | Sí |
| `media_objects` y cuotas | Sí |
| `marketplace_items` | Sí |
| `wiki_files`, `wiki_credits_log`, descargas idempotentes | Sí |
| `moderation_reports`, `moderation_audit_log` | **No** |
| `campus_alerts` | **No** |

Tras las migraciones 006 a 011, las únicas tablas de negocio sin módulo que las use son las de moderación y `campus_alerts`, coherente con que moderación siga siendo un prototipo.

### Pruebas

| Suite | Archivos | Alcance |
|---|---|---|
| Unitarias, API | 15 en [tests/unit](../../apps/api/tests/unit/auth.service.test.ts) | Servicios, repositorios, validadores y configuración con dobles |
| De rutas, API | 10 en [tests/integration](../../apps/api/tests/integration/auth.routes.test.ts) | Rutas HTTP con dobles. A pesar del nombre del directorio, no integran con servicios reales |
| Contrato, API | 2 en [tests/contract](../../apps/api/tests/contract/radar.contract.test.ts) | Respuestas de Radar y de Feed contra sus esquemas |
| Dominio compartido de Feed | 4 en [packages/feed-domain/tests](../../packages/feed-domain/tests/http.test.ts) | Reglas, SQL y manejadores HTTP que usan los dos modos; 100 % de cobertura |
| Radar | 11 en [apps/radar/tests](../../apps/radar/tests/unit/radar.service.test.ts) | Unitarias, contrato, paridad y proxy, con Redis simulado |
| Feed, servicio | 4 en [apps/feed/tests](../../apps/feed/tests/integration/feed.app.test.ts) | Configuración, guardia RS256, aplicación completa y contrato, con PostgreSQL simulado |
| Reales | 7 en [tests/real](../../apps/api/tests/real) | PostgreSQL y Redis en contenedores desechables |
| Frontend | 2 en [apps/web/tests](../../apps/web/tests/catalogs.test.ts) | Lógica de catálogos y tipos del contrato |
| Extremo a extremo | 3 en [tests/e2e](../../tests/e2e) | Procesos compilados y separados con infraestructura real: [Radar](../../tests/e2e/radar.e2e.test.js), [Feed](../../tests/e2e/feed.e2e.test.js) y [dos cuentas con almacenamiento real](../../tests/e2e/two-accounts.e2e.test.js) |
| Navegador | 2 en [tests/browser](../../tests/browser/journeys.e2e.test.js) | Trayectos críticos base (4) y suite multi-cuenta con 3 contextos Chromium, WebSocket y Supabase Storage real ([12 trayectos](../../tests/browser/two-accounts.e2e.test.js)) |
| Carga y escalabilidad | [tests/load](../../tests/load) + [scripts](../../scripts) | k6 sobre pila aislada y `EXPLAIN ANALYZE` a volúmenes crecientes ([evidencias](../08-rendimiento/README.md)) |

Los resultados de ejecución, con su fecha y procedencia, están en el [informe de documentación](../INFORME_DOCUMENTACION.md).

## Operación

| Capacidad | Estado | Evidencia |
|---|---|---|
| Migraciones versionadas con registro y bloqueo | Implementado | [migrator.ts](../../apps/api/src/database/migrations/migrator.ts) |
| Carga de catálogos que conserva identificadores | Implementado | [load_catalogs.ts](../../apps/api/src/database/migrations/load_catalogs.ts) |
| Seed de demostración restringido a local | Implementado | [load_demo_seed.ts](../../apps/api/src/database/migrations/load_demo_seed.ts) |
| Diagnóstico de conexiones de solo lectura | Implementado | [diagnostico-conexiones.js](../../apps/api/scripts/diagnostico-conexiones.js) |
| Reversión de migraciones | No implementado | — |
| Integración continua | Implementado | [ci.yml](../../.github/workflows/ci.yml): 5 trabajos (`verify`, `test-real` con respaldo cifrado, `e2e-http`, `e2e-accounts` y `browser-e2e`) + [k6-load.yml](../../.github/workflows/k6-load.yml) manual |
| Rutas de salud | Implementado en la etapa 3 | [health.routes.ts](../../apps/api/src/health/health.routes.ts) |
| Validación de configuración al arrancar | Implementado en la etapa 3 | [env.ts](../../apps/api/src/config/env.ts) |
| Comprobación de límites entre unidades | Implementado en la etapa 3 | [check-boundaries.js](../../scripts/check-boundaries.js) |
| Métricas de aplicación | Parcial | Telemetría en proceso para medición ([bench-telemetry.js](../../scripts/lib/bench-telemetry.js)) y contadores de caché en `GET /health/cache`. **Sin** métricas continuas ni alertas en producción |
| Respaldo de la base | Implementado con cifrado `AES-256-GCM` y programador local seguro (`P-31` resuelto) | [backup-postgres.js](../../scripts/backup-postgres.js), [test-backup-restore.js](../../scripts/test-backup-restore.js) (`npm run test:backup`) y [register-local-backup-task.ps1](../../scripts/register-local-backup-task.ps1) |
| Archivos de despliegue versionados | Implementado | [render.yaml](../../render.yaml) y [apps/web/vercel.json](../../apps/web/vercel.json). Corregido: la revisión del 2026-10-30 los daba por inexistentes |
| Pruebas de carga reproducibles | Implementado | [run-load-tests.js](../../scripts/run-load-tests.js), [run-cache-benchmark.js](../../scripts/run-cache-benchmark.js) y [db-scalability.js](../../scripts/db-scalability.js) |

## Evolución arquitectónica

| Etapa | Estado | Evidencia |
|---|---|---|
| 1. Línea base y recuperación de infraestructura | Línea base ejecutada. Recuperación: la base responde a la API; Redis sin verificar | [ETAPA_01_LINEA_BASE.md](../migracion/ETAPA_01_LINEA_BASE.md), [Mapa de despliegue](../05-despliegue-y-operacion/01-mapa-de-despliegue.md) |
| 2. Estabilización | Ejecutada en el código e integrada en `main`. Aplicación completa en la base remota: parcialmente verificada | [ETAPA_02_ESTABILIZACION.md](../migracion/ETAPA_02_ESTABILIZACION.md) |
| 3. Monorepo, contratos y límites | Implementada, en `main` y en producción | [ETAPA_03_PREPARACION_SEPARACION.md](../migracion/ETAPA_03_PREPARACION_SEPARACION.md) |
| 4. Extracción de Radar | Implementada parcialmente: código en `main`, servicio sin desplegar | [Extracción de Radar](../migracion/EXTRACCION_RADAR.md) |
| 5. Operación de Radar | Integrada en `main`; activación y observación pendientes | [ETAPA_05](../migracion/ETAPA_05_OPERACION_RADAR.md) |
| 6. Desacoplamiento de Feed | Implementada, en `main` | [ETAPA_06](../migracion/ETAPA_06_DESACOPLAMIENTO_DOMINIO.md) |
| 7. Extracción de Feed | Implementada parcialmente: código en `main`, servicio sin desplegar | [ETAPA_07](../migracion/ETAPA_07_EXTRACCION_FEED.md) |
| 8. Cierre de la migración | Código, pruebas y documentación completos; despliegue, activación y observación pendientes | [ETAPA_08](../migracion/ETAPA_08_CIERRE_MIGRACION.md) |
| Movilidad, Recursos | **No ejecutadas**, fuera del alcance acordado | [ADR-011](../06-decisiones-arquitectonicas/ADR-011-cierre-de-la-migracion-y-alcance-final.md) |

## Balance (2026-12-10)

- El núcleo que funciona de extremo a extremo ya no es pequeño: identidad, catálogos, radar, feed con adjuntos, matchmaking, chat, media, marketplace, wiki-banco y carpooling están implementados en las cuatro capas y cubiertos por pruebas contra infraestructura real.
- El desajuste de Carpooling señalado el 2026-10-30 está resuelto: la pantalla consume la API desde el commit `c7bb13d`.
- Lo que sigue siendo prototipo es **moderación, empleo y ajustes**, y así está etiquetado en la interfaz.
- En operación, la arquitectura sigue siendo un **monolito modular**: `apps/radar` y `apps/feed` existen, están probados y no están desplegados, por decisión explícita de presupuesto cero ([ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)).
- La medición de escalabilidad del 2026-12-10 encontró un límite real y lo corrigió: la primera página del Feed sin filtros resolvía con recorrido secuencial y su latencia crecía con el volumen; la migración `011_feed_scalability_index.sql` añade el índice parcial que faltaba. Detalle en [docs/08-rendimiento](../08-rendimiento/README.md).

[← Índice](../README.md)

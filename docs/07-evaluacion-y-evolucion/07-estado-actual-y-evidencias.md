# Estado actual y evidencias

> **Estado vigente (2026-11-29 · Release académico en capa gratuita · rama `free_tier_academic_release`).** Ver [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md) y [Cierre del release académico](../migracion/RELEASE_ACADEMICO_CAPA_GRATUITA.md).
>
> - **Topología aprobada sin presupuesto (Opción A):** `apps/web` en Vercel Hobby + una sola instancia `apps/api` en Render Free con `RADAR_MODE=local`, `FEED_MODE=local`, `TRUST_PROXY=1`, `DB_POOL_MAX=15`, `RATE_LIMIT_ENABLED=true`, conectada a Supabase Free (PostgreSQL Nano) y Upstash Free (Redis). `apps/radar` y `apps/feed` permanecen consolidados (`@social-unsch/radar-domain`, `@social-unsch/feed-domain`) y validados en desarrollo, CI y pruebas locales, con **activación distribuida en producción explícitamente diferida**.
> - **Observación de producción previa (`origin/main`, 2026-11-29):** comprobación GET de solo lectura mostró `/health/live` 200 en **17 354 ms** (arranque en frío en Render Free, con cabecera `x-request-id`), `/health/ready` 200 `{"status":"ready","checks":{"database":"up","radar":"up"}}`, `/login` en Vercel 200 en **731 ms**, y 404 en los subdominios previos de Radar y Feed.
> - **Documentación OpenAPI / Swagger UI:** `apps/api` expone `GET /api/openapi.json` y Swagger UI en `GET /api/docs` para las **18 rutas** públicas implementadas ([openapi.json](../api/openapi.json)), verificadas mediante `npm run openapi:validate` y pruebas automáticas de alineamiento (`apps/api/tests/integration/openapi.test.ts`).
>
> Las tablas inferiores posteriores a 2026-11-29 conservan el registro histórico de etapas previas con su fecha explícita.

Fotografía actualizada del release académico al 2026-11-29 (verificación local + CI + infraestructura desechable Docker). No incluye credenciales ni archivos `.env`.

## Repositorio

| Dato | Valor |
|---|---|
| Rama candidata del release académico | `free_tier_academic_release` (sobre `origin/main` `03726a9`) |
| Decisión arquitectónica vigente | [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md) (Opción A: capa gratuita 0 USD) |
| Workspaces | `packages/contracts`, `packages/radar-domain`, `packages/feed-domain`, `apps/api`, `apps/radar`, `apps/feed`, `apps/web` |
| Documentación API | 18 rutas en `/api/openapi.json` + Swagger UI `/api/docs` ([openapi.json](../api/openapi.json)) |
| Auditoría de dependencias (`npm audit fix` aplicado sin `--force`) | En producción (`--omit=dev`): **6 vulnerabilidades** (4 altas, 2 críticas: `next@14.2.35`/`postcss`, `zod <4.6.6`, `tar` bajo `@mapbox/node-pre-gyp`); total con devDependencies: **24** (18 moderadas, 4 altas, 2 críticas) por requerir saltos mayores incompatibles (`next@16`, `zod@4`, `jest@29.7.0`) |

Archivos sin seguimiento presentes al revisar, ajenos a este trabajo: `Social_UNSCH_Propuesta_Tecnica_y_Arquitectura.docx`, `TEST_REPORT.md`, `documento_qa/`, `reporte_despliegue_y_pendientes.md` y `skill/Social_unsch_informe/`. Los dos informes en Markdown se leyeron como contexto; describen estados antiguos, anteriores al monorepo.

## Módulos y rutas

| Módulo | Rutas | Almacén | Autenticación |
|---|---|---|---|
| `auth` | `POST /register`, `POST /login`, `GET /profile-me` | PostgreSQL | Solo `profile-me` |
| `users` | `PATCH /accept-terms` | PostgreSQL | Sí |
| `catalogs` | `GET /`, `GET /schools` | PostgreSQL | No |
| `radar` | `GET /status`, `POST /report` | Redis | Sí |
| `feed` | `GET /`, `POST /` | PostgreSQL | Sí |
| `matchmaking` | `POST /score`, `GET /profiles`, `POST /interact` | PostgreSQL | Sí |
| `carpooling` | `GET /`, `POST /:route_id/request`, `PATCH /:route_id/confirm` | PostgreSQL | Sí |

Son 16 rutas bajo `/api/v1`, más `/health/live` y `/health/ready`. Definición: [app.ts](../../apps/api/src/app.ts).

## Migraciones

| Elemento | Valor |
|---|---|
| Migraciones versionadas | 5 archivos en [sql/](../../apps/api/src/database/migrations/sql/001_base_schema.sql) |
| Tablas de negocio | 16, más `schema_migrations` |
| Registro y bloqueo | [migrator.ts](../../apps/api/src/database/migrations/migrator.ts) |
| Aplicación en producción | Parcialmente verificada: tablas de catálogo operativas; `schema_migrations` e índice de carpooling sin comprobar |

## Pruebas y compilación

> **Actualización 2026-11-23.** Resultados del [cierre de la etapa 4](../migracion/ETAPA_04_CIERRE_VALIDACION_RADAR.md), en la rama `feat/etapa-5-validacion-radar`:
>
> | Comprobación | Local | CI |
> |---|---|---|
> | `npm run verify` | Correcto: 452 + 61 + 14 pruebas | Correcto, [45215241769](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/45215241769) |
> | `npm run test:real` | 36 de 36 | 36 de 36, [45215241769](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/45215241769) |
> | `npm run test:e2e` | 14 de 14 | 14 de 14, [45215241769](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/45215241769) |
>
> La tabla siguiente conserva la comprobación del 2026-10-30.


| Comprobación | Resultado | Procedencia |
|---|---|---|
| Límites (`check:boundaries`) | Sin infracciones | Local, 2026-10-30 |
| API | 448 de 448 | Local, 2026-10-30 |
| Radar | 59 de 59 | Local, 2026-10-30 |
| Web | 14 de 14 | Local, 2026-10-30 |
| Tipos, cobertura y compilación (`npm run verify`) | Correcto | CI, job `verify`, 2026-10-23 y 2026-10-30 |
| Pruebas reales (`test:real`) | **Fallido** en CI, también en `main`. No ejecutadas en local: Docker no estaba activo | CI, job `test-real`, 2026-10-23 y 2026-10-30 |

Cobertura en [Métricas](06-metricas.md). Ejecuciones: [39985651148](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/39985651148) en el PR y [41060703064](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/41060703064) en `main`.

## Producción y salud

> **Actualización 2026-11-23.** `GET /health/ready` respondió **503 con `database: down` y `radar: up`**, y `GET /health/live` no respondió en 70 s. PostgreSQL de producción no estaba disponible; el panel de Supabase no es accesible desde este trabajo. El servicio Radar previsto seguía respondiendo 404.


Solicitudes GET de solo lectura, 2026-10-30, 12:51 y 13:10 UTC. La tabla muestra la primera; la segunda, tras la fusión, repitió los resultados de salud y de Radar.

| Comprobación | Resultado | Qué demuestra |
|---|---|---|
| API `/health/live` | 200 en 32,6 s | La API opera y se suspende por inactividad |
| API `/health/ready` | `ready`, `database: up`, `radar: up` | Incluye la etapa 3; PostgreSQL y Redis responden |
| `/api/v1/catalogs/schools` | 200 con datos | Catálogos cargados |
| `/api/v1/radar/status` sin token | 401 `ERR_AUTH_TOKEN_MISSING` | Guarda activa |
| Radar `social-unsch-radar.onrender.com/health/live` | 404 | El servicio no existe con ese nombre |
| Cabecera `x-request-id` en la API, 13:10 UTC | Presente | La API desplegada incluye código de la etapa 4 |
| Vercel `/login` | 200 | Frontend operativo |
| Último despliegue de producción en GitHub | `b763885` | La web corresponde a `main` |

No se usó ninguna cuenta ni se escribió en producción. El commit exacto de la API en Render no se pudo determinar.

## Infraestructura documentada (al 2026-11-29)

| Pieza | Estado |
|---|---|
| `docker-compose.yml` | PostgreSQL 15 y Redis 7 para desarrollo |
| CI ([ci.yml](../../.github/workflows/ci.yml)) | Unificación costo-consciente sobre Node `20.14.0` LTS con caché `npm`, cancelación de corridas previas (`concurrency.cancel-in-progress`), retención de 7 días y jobs `verify` (incluye `openapi:validate`), `test-real` (`api` + `feed`), `e2e-http`, y `browser-e2e` (`workflow_dispatch` / push a `main` / PR) |
| Despliegue declarativo ([render.yaml](../../render.yaml) y [vercel.json](../../apps/web/vercel.json)) | Definidos para la Opción A gratuita: `apps/api` Web Service (`plan: free`) en Render con `RADAR_MODE=local` y `FEED_MODE=local`, y `apps/web` en Vercel |
| Respaldos locales ([backup-postgres.js](../../scripts/backup-postgres.js)) | Respaldo lógico (`pg_dump` vía cliente local o Docker) y prueba automatizada de restauración e integridad (`npm run test:backup`) |
| Paneles de Vercel, Render, Supabase y Upstash | Sin acceso a las cuentas del propietario desde el repositorio; ver [Mapa de despliegue](../05-despliegue-y-operacion/01-mapa-de-despliegue.md) |

## Estado por ámbito (al 2026-11-29)

| Ámbito | Estado |
|---|---|
| Etapas 1 a 3 (API modular + Redis/PG + migraciones) | **IMPLEMENTADO Y ACTIVO** en producción (`origin/main`) |
| Dominios extraídos (`@social-unsch/radar-domain`, `@social-unsch/feed-domain`, `apps/radar`, `apps/feed`) | **IMPLEMENTADOS, CONSOLIDADOS Y VALIDADOS EN LOCAL**; despliegue distribuido en Render Free **DIFERIDO EXPLÍCITAMENTE** ([ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)) |
| Documentación OpenAPI 3.0.3 y Swagger UI (`/api/docs`) | **IMPLEMENTADO Y VERIFICADO** (`18` rutas sincronizadas con `openapi:validate`) |
| Endurecimiento de seguridad, términos y limitación de tasa | **IMPLEMENTADO Y PROBADO** (normalización de correo, 400 en entradas inválidas, `requireTermsAccepted` + JWT renovado, `TRUST_PROXY=1`, 429 en memoria, eliminación de scripts heredados riesgosos) |
| Release académico en capa gratuita (`0 USD`) | **LISTO PARA CANDIDATO DE LIBERACIÓN** en rama `free_tier_academic_release` (pendiente aprobación/despliegue en Render y Vercel) |

Ver también: [Pendientes](08-pendientes.md) · [Métricas](06-metricas.md) · [Plan de migración](03-plan-de-migracion.md)

[← Índice](../README.md)

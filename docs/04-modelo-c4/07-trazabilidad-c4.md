# Trazabilidad C4

Relaciona cada funcionalidad del sistema con su especificación formal SDD, su representación en los cuatro niveles del Modelo C4 y su ubicación real en el código fuente (`2026-12-14`).

```text
Requisito → Especificación SDD → Contenedor (C2) → Componente (C3) → Código (C4)
```

> **Nota histórica:** en la revisión del `2026-10-30` (`b763885`), Marketplace, Wiki-Files, Chat privado, Media y la interfaz de Carpooling figuraban como «Simulado» o «Sin backend». Todos ellos cuentan hoy con módulos completos en `apps/api`, migraciones `006` a `011`, especificaciones formales `SDD-01`..`SDD-11` ([`07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md)) y pruebas E2E multi-cuenta sobre infraestructura real.

## 1. Funcionalidades implementadas de extremo a extremo (con backend y persistencia)

| Funcionalidad y Requisitos | SDD | Nivel 1 (Contexto) | Nivel 2 (Contenedores) | Nivel 3 (Componentes) | Nivel 4 (Clases / Funciones clave) | Código principal |
|---|---|---|---|---|---|---|
| Registro institucional, login RS256 y términos (`RF-001`..`RF-005`) | `SDD-01` | SOCIAL-UNSCH, PostgreSQL | `apps/web`, `apps/api`, PostgreSQL | `auth`, `users`, `requireAuth`, `requireTermsAccepted`, `RouteGuard` | `AuthService.register`, `AuthService.login`, `UsersService.acceptTerms`, `signAccessToken` | [`apps/api/src/modules/auth`](../../apps/api/src/modules/auth/auth.service.ts), [`users.service.ts`](../../apps/api/src/modules/users/users.service.ts) |
| Catálogos institucionales y caché resiliente (`RF-006`, `P-23`, `P-30`) | `SDD-02` | SOCIAL-UNSCH, PostgreSQL, Redis | `apps/web`, `apps/api`, Redis, PostgreSQL | `catalogs`, `CacheProvider`, `/health/cache` | `CatalogsController`, `RedisCacheProvider.readThrough`, `invalidateCatalogCache`, `loadCatalogs` | [`catalogs.cache.ts`](../../apps/api/src/modules/catalogs/catalogs.cache.ts), [`cache.provider.ts`](../../apps/api/src/shared/cache/cache.provider.ts) |
| Campus Radar por consenso (`RF-007`, `RF-008`) | `SDD-03` | SOCIAL-UNSCH, Redis | `apps/web`, `apps/api` (o `apps/radar` en transición), Redis | `radar`, `@social-unsch/radar-domain` | `RadarService`, `RadarStore`, `RadarRepository` (script Lua + pipeline) | [`packages/radar-domain`](../../packages/radar-domain/src/index.ts), [`radar.module.ts`](../../apps/api/src/modules/radar/radar.module.ts) |
| Feed académico enriquecido e índice `011` (`RF-009`..`RF-012`) | `SDD-04` | SOCIAL-UNSCH, PostgreSQL, Storage | `apps/web`, `apps/api` (o `apps/feed` en transición), PostgreSQL, Storage | `feed`, `@social-unsch/feed-domain`, `feed.extras` | `FeedHttpHandlers`, `FeedService`, `PgFeedRepository`, `idx_feed_posts_visible_created` | [`packages/feed-domain`](../../packages/feed-domain/src/index.ts), [`011_feed_scalability_index.sql`](../../apps/api/src/database/migrations/sql/011_feed_scalability_index.sql) |
| Matchmaking académico y habilidades (`RF-013`..`RF-015`) | `SDD-05` | SOCIAL-UNSCH, PostgreSQL | `apps/web`, `apps/api`, PostgreSQL | `matchmaking` | `MatchmakingService`, normalización Unicode de skills, índice `LEAST/GREATEST` | [`apps/api/src/modules/matchmaking`](../../apps/api/src/modules/matchmaking/matchmaking.service.ts) |
| Ruta Sancristobalina / Carpooling (`RF-022`, `RF-023`) | `SDD-06` | SOCIAL-UNSCH, PostgreSQL | `apps/web`, `apps/api`, PostgreSQL | `carpooling`, `CarpoolingDashboard` | `CarpoolingService`, `CarpoolingRepository` (`SELECT ... FOR UPDATE`) | [`apps/api/src/modules/carpooling`](../../apps/api/src/modules/carpooling/carpooling.repository.ts) |
| Salud, observabilidad y OpenAPI 3.0.3 | `SDD-07` | Render, Operador | `apps/api`, `apps/radar`, `apps/feed` | `health`, `docs/openapi` | `createHealthRouter` (`/live`, `/ready`, `/cache`), `buildOpenApiDocument` (`57` rutas / `72` ops) | [`health.routes.ts`](../../apps/api/src/health/health.routes.ts), [`openapi.ts`](../../apps/api/src/docs/openapi.ts) |
| Chat privado 1:1 y WebSocket (`/ws/chat`) (`RF-016`, `RF-017`) | `SDD-08` | SOCIAL-UNSCH, PostgreSQL | `apps/web`, `apps/api` (REST + WSS), PostgreSQL | `chat`, `attachChatWebSocketServer` | `ChatService`, `ChatRealtimeHub`, cursores e idempotencia `client_message_id` | [`apps/api/src/modules/chat`](../../apps/api/src/modules/chat/chat.service.ts) |
| Marketplace estudiantil (`RF-018`, `RF-019`) | `SDD-09` | SOCIAL-UNSCH, PostgreSQL, Storage | `apps/web`, `apps/api`, PostgreSQL, Storage | `marketplace` | `MarketplaceService` (`price_cents`, `is_barter`, contacto contextual por chat) | [`apps/api/src/modules/marketplace`](../../apps/api/src/modules/marketplace/marketplace.service.ts) |
| Wiki-Files y economía de créditos (`RF-020`, `RF-021`) | `SDD-10` | SOCIAL-UNSCH, PostgreSQL, Storage | `apps/web`, `apps/api`, PostgreSQL, Storage | `wiki`, `StorageProvider` | `WikiService` (SHA-256, `+2` cr aporte, `-1` cr descarga idempotente, `402` sin saldo) | [`apps/api/src/modules/wiki`](../../apps/api/src/modules/wiki/wiki.service.ts) |
| Medios, cuotas y almacenamiento privado | `SDD-11` | SOCIAL-UNSCH, PostgreSQL, Storage | `apps/web` (Canvas WebP), `apps/api`, PostgreSQL, Storage | `media`, `StorageProvider` | `optimizeImageBeforeUpload`, `MediaService` (`pg_advisory_xact_lock`, *magic bytes*, firma HMAC) | [`apps/api/src/modules/media`](../../apps/api/src/modules/media/media.service.ts), [`image-optimizer.ts`](../../apps/web/app/lib/image-optimizer.ts) |
| Migraciones DDL y respaldos cifrados (`RO-001`..`RO-003`, `P-31`) | Transversal | Operador, PostgreSQL | Herramientas CLI, PostgreSQL | `migrator`, `backup-postgres` | `runMigrations` (11 archivos SQL con SHA-256), volcado gzip + `AES-256-GCM` (`SUNSCHBK`) | [`migrator.ts`](../../apps/api/src/database/migrations/migrator.ts), [`backup-postgres.js`](../../scripts/backup-postgres.js) |

## 2. Pantallas prototipo declaradas honestamente (sin módulo de backend)

Estas tres pantallas muestran de forma explícita el componente `PrototypeNotice` en la interfaz para no inducir a error al usuario ni al evaluador:

| Pantalla | Ruta web | Nivel 2 (Contenedor) | Código | Estado real |
|---|---|---|---|---|
| Consola de moderación | `/moderation` | `apps/web` (`localStorage`) | [`ModerationConsole.tsx`](../../apps/web/components/ui/ModerationConsole.tsx) | Prototipo UI señalizado (tablas SQL reservadas sin endpoints HTTP) |
| Bolsa de trabajo (*Job Board*) | `/jobs` | `apps/web` (catálogo estático) | [`jobs/page.tsx`](../../apps/web/app/%28dashboard%29/jobs/page.tsx) | Prototipo UI señalizado |
| Ajustes extendidos de cuenta | `/settings` | `apps/web` (`localStorage` + lectura real de catálogos) | [`settings/page.tsx`](../../apps/web/app/%28dashboard%29/settings/page.tsx) | Prototipo UI señalizado |

## 3. Dominios y contenedores: producción frente a transición

| Dominio | En producción hoy ([ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)) | Separación en código y CI | Propiedad de datos |
|---|---|---|---|
| Identidad y Catálogos | Módulos `auth`, `users`, `catalogs` dentro de `apps/api` | Aislamiento modular verificado por `check-boundaries` | `users` y tablas de catálogo en PostgreSQL + caché `cache:catalogs:v1:*` en Redis |
| Campus Radar | Módulo `radar` en `apps/api` (`RADAR_MODE=local`) | `packages/radar-domain` + servicio `apps/radar` probados en CI | **Separación total de datos:** usa exclusivamente claves `radar:*` en Redis |
| Comunidad · Feed | Módulo `feed` en `apps/api` (`FEED_MODE=local`) | `packages/feed-domain` + servicio `apps/feed` probados en CI | **Datos compartidos:** `feed_posts` en el mismo PostgreSQL con `JOIN` de lectura a `users` |
| Interacción y Colaboración (`matchmaking`, `chat`, `marketplace`, `wiki`, `media`, `carpooling`) | Módulos aislados en `apps/api` + `/ws/chat` | Permanecen en `apps/api` por cierre explícito de alcance ([ADR-011](../06-decisiones-arquitectonicas/ADR-011-cierre-de-la-migracion-y-alcance-final.md)) | Tablas relacionales en PostgreSQL + buckets privados en Supabase Storage |

Más detalle en [Dominios del sistema](../02-arquitectura-software/08-dominios-del-sistema.md) y en la matriz completa de trazabilidad SDD [`04-especificaciones-sdd.md`](../09-entrega-final/04-especificaciones-sdd.md).

[← Guía del modelo C4](README.md) · [← Índice](../README.md)

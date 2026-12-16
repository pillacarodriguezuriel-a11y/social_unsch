# C3 · Componentes del backend y la aplicación web

**Pregunta:** ¿cómo se dividen internamente el contenedor «API Modular + WebSocket», los servicios extraídos «Radar» y «Feed» y la aplicación web?
**Describe:** el código vigente de la rama de cierre académico (`2026-12-14`), con **11 módulos de dominio** en `apps/api/src/modules/*`, **57 rutas y 72 operaciones HTTP**, servidor WebSocket `/ws/chat`, caché resiliente de catálogos y almacenamiento privado en Supabase Storage.

Los componentes son agrupaciones modulares dentro de un mismo proceso. Sus fronteras de importación se verifican automáticamente en cada compilación y en CI mediante [`scripts/check-boundaries.js`](../../scripts/check-boundaries.js).

## Diagrama general de componentes de `apps/api`

```mermaid
flowchart TB
    WEB["Aplicación web (apps/web)<br/>www.socialunsch.me"]

    subgraph API["Contenedor: API Modular + WebSocket (apps/api)"]
        direction TB
        BOOT["Arranque y composición<br/>server.ts · bootstrap.ts · composition.ts"]
        ENT["Pipeline HTTP (app.ts)<br/>Helmet · CORS · Request-ID · Rate Limit · JSON"]
        WSS["Transporte Tiempo Real<br/>attachChatWebSocketServer (/ws/chat)<br/>ChatRealtimeHub"]
        HEALTH["Salud y Contratos<br/>/health/live · /health/ready · /health/cache<br/>/api/openapi.json · /api/docs"]
        GUARD["Guardas de Seguridad<br/>requireAuth (RS256) · requireTermsAccepted"]

        subgraph MODS["Módulos de Dominio Aislados (apps/api/src/modules/*)"]
            AUTH["auth"]
            USERS["users"]
            CAT["catalogs"]
            RADAR["radar<br/>(local o proxy)"]
            FEED["feed<br/>(local o proxy + extras)"]
            MATCH["matchmaking"]
            CHAT["chat"]
            MKT["marketplace"]
            WIKI["wiki"]
            CARP["carpooling"]
            MEDIA["media"]
        end

        subgraph INFRA["Puertos e Infraestructura Compartida"]
            CACHEP["CacheProvider<br/>RedisCacheProvider (Single-Flight + Circuit Breaker)"]
            STOREP["StorageProvider<br/>SupabaseStorageProvider / MemoryStorageProvider"]
            JWT["config/jwt (RS256)"]
            DBC["config/database (pg.Pool max=15)"]
            RDC["config/redis (ioredis)"]
            ERR["errorMiddleware (AppError / Zod)"]
        end
    end

    PG[("PostgreSQL")]
    ST[("Supabase Storage")]
    RD[("Redis")]
    RSV["Servicio Radar (apps/radar)"]
    FSV["Servicio Feed (apps/feed)"]

    BOOT --> ENT & WSS & RDC & CACHEP & STOREP
    WEB -- "HTTPS REST" --> ENT
    WEB -- "WSS /ws/chat" --> WSS
    ENT --> HEALTH
    ENT --> AUTH & CAT
    ENT --> GUARD
    GUARD --> USERS & RADAR & FEED & MATCH & CHAT & MKT & WIKI & CARP & MEDIA
    WSS --> JWT & CHAT
    GUARD & AUTH --> JWT
    CAT --> CACHEP --> RDC
    CAT --> DBC
    RADAR --> RDC
    RADAR -. "RADAR_MODE=proxy" .-> RSV
    FEED -. "FEED_MODE=proxy" .-> FSV
    AUTH & USERS & FEED & MATCH & CHAT & MKT & WIKI & CARP & MEDIA --> DBC
    MEDIA & WIKI --> STOREP --> ST
    MODS --> ERR
    DBC --> PG
    RDC --> RD
```

Lectura arquitectónica:

- **Cero importaciones cruzadas entre módulos de `apps/api/src/modules/*`:** la regla `modulos-aislados` de `scripts/check-boundaries.js` falla si un módulo importa directamente archivos internos de otro. La coordinación ocurre mediante contratos de base de datos bien delimitados o inyección en `composition.ts`.
- **Doble uso explícito de Redis:** `radar` lo consume como almacén primario de consenso efímero (`@social-unsch/radar-domain`), mientras que `catalogs` lo consume a través de `CacheProvider` (`catalogs.cache.ts`) con respaldo automático a PostgreSQL si Redis no está disponible.
- **Almacenamiento desacoplado por puerto (`StorageProvider`):** `media` y `wiki` operan contra `SupabaseStorageProvider` en producción y en las suites E2E con contenedor `storage-api`, o contra `MemoryStorageProvider` en pruebas unitarias aisladas.

## Catálogo completo de componentes de `apps/api`

| Componente | Responsabilidad principal | Rutas / Operaciones | Persistencia |
|---|---|---|---|
| Arranque y composición (`server.ts`, `bootstrap.ts`, `composition.ts`) | Validar entorno, esperar disponibilidad acotada de Redis (`waitForRedisReady`), instanciar proveedores (`CacheProvider`, `StorageProvider`, modos `RADAR_MODE`/`FEED_MODE`), adjuntar `/ws/chat` y gestionar apagado limpio (`SIGTERM`) | — | Pool `pg` y cliente `ioredis` |
| Salud y documentación (`health.routes.ts`, `docs/openapi.ts`) | Exponer vida, disponibilidad de dependencias críticas, telemetría agregada de caché y especificación OpenAPI 3.0.3 sincronizada con Swagger UI | `3` rutas de salud + `2` de documentación (`4` ops en OpenAPI + UI) | Sin escritura |
| Guardas y middlewares (`auth.middleware.ts`, `terms.middleware.ts`, `rate-limit.middleware.ts`, `error.middleware.ts`) | Verificar firma RS256, exigir aceptación de términos institucionales (`403 ERR_TERMS_NOT_ACCEPTED`), limitar ráfagas por IP en memoria acotada (`10 000` entradas) y normalizar errores sin filtrar trazas | Transversal | Memoria del proceso |
| `auth` | Registro restringido a `@unsch.edu.pe`, inicio de sesión con `bcrypt`, emisión de JWT RS256 (24 h) y consulta de perfil propio | `3` operaciones (`/auth/register`, `/auth/login`, `/auth/profile-me`) | `users`, `professional_schools` |
| `users` | Aceptación verificable de términos (`Ley N° 29733`) con reemisión inmediata de JWT actualizado | `1` operación (`PATCH /users/accept-terms`) | `users` |
| `catalogs` | Lectura pública de las 9 facultades, 31 escuelas y 15 pabellones mediante estrategia *Cache-Aside* + *Single-Flight* + *Circuit Breaker* | `2` operaciones (`GET /catalogs`, `GET /catalogs/schools`) | `cache:catalogs:v1:*` (Redis) + `faculties`, `professional_schools`, `campus_pavilions` (PG) |
| `radar` | Estado de 7 nodos del campus y votación con consenso de 3 cuentas en ventana de 15 minutos (`@social-unsch/radar-domain` o proxy) | `2` operaciones (`GET /radar/status`, `POST /radar/report`) | Claves `radar:*` en Redis (sin SQL) |
| `feed` | Publicaciones paginadas y filtrables (`@social-unsch/feed-domain`), adjuntos multimedia (hasta 4 imágenes), edición/borrado por autor, reacciones y comentarios (`feed.extras`) | `8` operaciones (`/feed*`) | `feed_posts`, `feed_post_media`, `feed_reactions`, `feed_comments` |
| `matchmaking` | Perfil de proyectos, catálogo de habilidades con normalización Unicode, puntaje determinista de afinidad, interacciones, detección concurrente de match recíproco (`LEAST/GREATEST`) y bloqueos | `11` operaciones (`/matchmaking*`) | `matchmaking_profiles`, `matchmaking_skills`, `matchmaking_interactions`, `matchmaking_matches`, `user_blocks` |
| `chat` + WebSocket `/ws/chat` | Conversaciones privadas 1:1 habilitadas por origen (`profile`, `matchmaking`, `marketplace`, `carpooling`), solicitudes pendientes, paginación por cursor, idempotencia `client_message_id`, lectura, bloqueo, reporte y difusión WebSocket en vivo | `11` operaciones HTTP (`/chat*`) + servidor `WS /ws/chat` | `chat_conversations`, `chat_messages`, `chat_context_links`, `chat_reports` |
| `media` | Flujo de subida en dos fases, reserva transaccional de cuota (`25 MB`/usuario, `800 MB` global) con `pg_advisory_xact_lock`, inspección de *magic bytes* (WebP/JPEG/PNG), URLs firmadas HMAC-SHA256 y borrado protegido (`409 ERR_MEDIA_IN_USE`) | `6` operaciones (`/media*`) | `media_objects` + bucket privado `social-unsch-media` |
| `marketplace` | Publicación de artículos con precio exacto en céntimos (`price_cents`) o modalidad trueque (`is_barter`), hasta 4 fotografías, búsqueda/filtros, cambio de estado, favoritos, reportes y apertura contextualizada de chat | `6` operaciones (`/marketplace*`) | `marketplace_items`, `marketplace_item_media`, `marketplace_reports` |
| `wiki` | Banco cooperativo de archivos académicos con lista blanca de formatos (`<= 10 MB`), huella SHA-256 anti-duplicado, aporte (`+2` créditos) y descarga transaccional e idempotente (`-1` crédito o `0` en re-descarga; `402` sin saldo) | `7` operaciones (`/wiki*`) | `academic_files`, `file_downloads`, `wiki_credits_log`, `users.credits_balance` + bucket `social-unsch-wiki` |
| `carpooling` | Publicación de rutas entre distritos de Ayacucho y el campus con validación de zona horaria, reserva transaccional con bloqueo pesimista `SELECT ... FOR UPDATE`, confirmación, rechazo, cancelación con devolución de asiento y cierre | `11` operaciones (`/carpooling*`) | `carpooling_routes`, `carpooling_requests` |

> **Total exacto en OpenAPI (`docs/api/openapi.json`):** **57 rutas y 72 operaciones HTTP** verificadas por `npm run openapi:validate`, más el canal en tiempo real `WS /ws/chat` documentado en [`docs/api/websocket-chat.md`](../api/websocket-chat.md).

## Diagrama del servicio independiente Radar (`apps/radar`)

**Estado:** implementado, consolidado sobre `@social-unsch/radar-domain` y verificado en CI/E2E; despliegue independiente en Render Free diferido por [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md).

```mermaid
flowchart TB
    PX["Proxy HTTP de apps/api"]

    subgraph RS["Contenedor: Servicio Radar (apps/radar)"]
        BOOTR["server.ts + env.ts"]
        APPR["createRadarApp (Helmet, CORS, JSON, Request-ID)"]
        HR["Salud (/health/live, /health/ready)"]
        GR["createRadarAuthGuard (Clave pública RS256)"]
        CR["RadarController"]
    end

    subgraph RDOM["Paquete puro: packages/radar-domain"]
        SR["RadarService"]
        PR["RadarStore (Puerto)"]
        RR["RadarRepository (Pipeline + Script Lua)"]
    end

    RD[("Redis")]
    CTR["@social-unsch/contracts"]

    BOOTR --> APPR
    PX --> APPR
    APPR --> HR --> RD
    APPR --> GR --> CR --> SR --> PR
    RR -. "implementa" .-> PR
    RR --> RD
    SR -. "contratos Zod" .-> CTR
```

Nota de evolución: la duplicación histórica de la lógica de Radar señalada en revisiones tempranas (`P-06`) quedó **resuelta** al extraer la única implementación de reglas y script Lua a [`packages/radar-domain`](../../packages/radar-domain/src/index.ts), consumida tanto por `apps/api` como por `apps/radar`.

## Diagrama del servicio independiente Feed (`apps/feed`)

**Estado:** implementado sobre `@social-unsch/feed-domain` y verificado en CI/E2E (`RADAR_MODE × FEED_MODE`); despliegue independiente diferido por [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md).

```mermaid
flowchart TB
    PX["Proxy HTTP de apps/api"]

    subgraph FS["Contenedor: Servicio Feed (apps/feed)"]
        BOOTF["server.ts + env.ts"]
        APPF["createFeedApp (Helmet, CORS, JSON, Request-ID)"]
        HF["Salud (/health/live, /health/ready)"]
        GF["createFeedAuthGuard (Clave pública RS256)"]
        CF["FeedController"]
        POOL["createFeedPool (pg.Pool max=10)"]
    end

    subgraph DOM["Paquete puro: packages/feed-domain"]
        HH["FeedHttpHandlers"]
        SF["FeedService (Sanitización XSS y paginación)"]
        PF["IFeedRepository · IAuthorMetaReader · SqlQueryable"]
        RF["PgFeedRepository · PgAuthorMetaAdapter"]
    end

    PG[("PostgreSQL compartido")]
    CTR["@social-unsch/contracts"]

    BOOTF --> APPF
    PX --> APPF
    APPF --> HF --> PG
    APPF --> GF --> CF --> HH --> SF --> PF
    RF -. "implementa" .-> PF
    POOL -. "satisface SqlQueryable" .-> RF
    RF --> PG
    HH -. "contratos Zod" .-> CTR
```

## Componentes principales de la aplicación web (`apps/web`)

| Componente / Módulo | Responsabilidad | Ubicación |
|---|---|---|
| Cliente HTTP y sesión | Inyectar JWT Bearer, manejar errores de dominio y redirección ante `401` | [`apps/web/app/lib/api.ts`](../../apps/web/app/lib/api.ts) |
| Optimizador de imágenes en navegador | Redimensionar (`<= 1600 px`) y comprimir fotografías a **WebP** (`Canvas.toBlob`) antes de subir a la API | [`apps/web/app/lib/image-optimizer.ts`](../../apps/web/app/lib/image-optimizer.ts), [`media-upload.ts`](../../apps/web/app/lib/media-upload.ts) |
| Catálogos institucionales | Cargar facultades y escuelas reales validando selección antes de enviar formularios | [`apps/web/app/lib/catalogs.ts`](../../apps/web/app/lib/catalogs.ts), [`useCatalogs.ts`](../../apps/web/app/lib/useCatalogs.ts) |
| Cliente de Chat y WebSocket | Gestionar reconexión `/ws/chat`, deduplicación por `client_message_id`, cursores y estados de lectura | [`apps/web/app/(dashboard)/chat/page.tsx`](../../apps/web/app/%28dashboard%29/chat/page.tsx) |
| Guardas de ruta y disposición responsiva | Verificar sesión, bloqueo de términos (`RouteGuard`), navegación móvil/escritorio y panel derecho fijo (`CampusRadar`) | [`RouteGuard.tsx`](../../apps/web/components/ui/RouteGuard.tsx), [`CampusRadar.tsx`](../../apps/web/components/ui/CampusRadar.tsx), [`layout.tsx`](../../apps/web/app/%28dashboard%29/layout.tsx) |
| Aviso honesto de prototipos | Etiquetar explícitamente las 3 pantallas fuera del alcance de backend (`/moderation`, `/jobs`, `/settings`) | [`PrototypeNotice.tsx`](../../apps/web/components/ui/PrototypeNotice.tsx) |

**Nivel anterior:** [C2 · Contenedores actuales](Nivel2-DiagramadeContenedores.md) · **Siguiente nivel:** [C4 · Código y secuencias](Nivel4-DiagramadeCodigo.md)

[← Guía del modelo C4](README.md) · [← Índice](../README.md)

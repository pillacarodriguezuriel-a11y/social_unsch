# C2 · Contenedores actuales

**Pregunta:** ¿qué aplicaciones y almacenes de datos conforman SOCIAL-UNSCH?
**Describe:** la topología real que opera en producción bajo [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md). Los servicios extraídos `apps/radar` y `apps/feed` se mantienen consolidados y verificados en CI/E2E, pero **no se despliegan como procesos remotos independientes** en Render Free (`RADAR_MODE=local`, `FEED_MODE=local`) para evitar arranques en frío encadenados y respetar el presupuesto `0,00 USD`. Su vista dedicada es [Contenedores de transición](05-contenedores-de-transicion.md).

Recordatorio: «contenedor» en C4 significa unidad desplegable o almacén de datos independiente, no contenedor Docker.

## Diagrama

```mermaid
flowchart TB
    USR(["Miembro de la comunidad UNSCH"])
    OPE(["Operador / Desarrollador"])

    subgraph SISTEMA["Sistema SOCIAL-UNSCH"]
        WEB["Aplicación Web (apps/web)<br/>Next.js 14.2 Static + React 18 + Tailwind 4<br/>Vercel Edge CDN · www.socialunsch.me<br/>Compresión de imágenes Canvas -> WebP en cliente"]
        API["API Modular + WebSocket (apps/api)<br/>Node.js + Express 4 + ws (/ws/chat) + Zod + OpenAPI 3.0.3<br/>Render Free · social-unsch.onrender.com<br/>11 módulos · RADAR_MODE=local · FEED_MODE=local"]
        CLI["Herramientas Operativas CLI<br/>Migrador DDL (001..011), sincronización de catálogos<br/>y respaldo cifrado AES-256-GCM (backup-postgres.js)"]
    end

    PG[("PostgreSQL (Supabase Free)<br/>30 tablas · 35 índices · 11 migraciones<br/>Fuente de verdad relacional y transaccional")]
    ST[("Supabase Storage (Buckets privados)<br/>social-unsch-media (WebP/JPEG/PNG)<br/>social-unsch-wiki (PDF y material académico)")]
    RD[("Redis (Upstash Free)<br/>1) Fuente de verdad efímera de Radar (TTL 15 min, Lua)<br/>2) Caché Cache-Aside de catálogos (TTL 300 s)")]

    USR -- "HTTPS (TLS 1.3, Brotli)" --> WEB
    WEB -- "HTTPS JSON (/api/v1/*)<br/>Authorization: Bearer RS256" --> API
    WEB -- "WSS (/ws/chat)<br/>Autenticación por trama RS256" --> API
    API -- "SQL parametrizado mediante pg<br/>(DB_POOL_MAX=15, FOR UPDATE)" --> PG
    API -- "HTTPS privado (service_role)<br/>Inspección magic bytes + URL firmada HMAC" --> ST
    API -- "RESP / TLS mediante ioredis<br/>Lua + Pipelines + Circuit Breaker" --> RD
    OPE -- "npm run db:migrate / db:catalogs<br/>node scripts/backup-postgres.js" --> CLI
    CLI -- "DDL con pg_advisory_lock / pg_dump" --> PG
    CLI -. "Invalidación explícita de caché" .-> RD
```

## Contenedores

| Contenedor | Tecnología | Responsabilidad | Estado (`2026-12-14`) |
|---|---|---|---|
| Aplicación web (`apps/web`) | Next.js 14.2, React 18, Tailwind CSS v4, compresión WebP con Canvas API | Interfaz responsiva (`360 px` a `1920 px`) con 12 pantallas funcionales: **9 conectadas a la API real y WebSocket** (`/login`, `/register`, `/`, `/radar`, `/matchmaking`, `/chat`, `/marketplace`, `/wiki-files`, `/carpooling`) y **3 prototipos señalizados con `PrototypeNotice`** (`/moderation`, `/jobs`, `/settings`) | **IMPLEMENTADO Y DESPLEGADO** (`https://www.socialunsch.me`) |
| API modular y WebSocket (`apps/api`) | Express 4, `ws`, TypeScript, Zod, `pg`, `ioredis`, `jsonwebtoken` (RS256), `bcrypt`, `swagger-ui-express` | Autenticación institucional, verificación de términos (`Ley N° 29733`), **57 rutas y 72 operaciones HTTP**, mensajería en tiempo real (`/ws/chat`), cuotas e inspección binaria de archivos, caché resiliente de catálogos (`/health/cache`), limitación de tasa en memoria y Swagger UI (`/api/docs/`) | **IMPLEMENTADO Y DESPLEGADO** (`https://social-unsch.onrender.com`; `/health/cache` y migración `011` listos en rama para merge) |
| Herramientas operativas CLI | TypeScript / Node.js (`migrator.ts`, `load_catalogs.ts`, `backup-postgres.js`, `test-backup-restore.js`) | Evolución determinista del esquema con suma SHA-256, carga idempotente de las 9 facultades y 31 escuelas invalidando caché, y respaldos lógicos comprimidos y cifrados con **AES-256-GCM** | **IMPLEMENTADO Y VERIFICADO** |
| PostgreSQL | PostgreSQL 15 en suites locales Docker; Supabase Free Nano en producción | Almacén transaccional de usuarios, catálogos, feed enriquecido, matchmaking, chat privado, marketplace, wiki-files con créditos, medios y carpooling | **IMPLEMENTADO Y OPERATIVO** |
| Supabase Storage | `supabase/storage-api` en suites E2E locales; Supabase Storage Free en producción | Almacenamiento binario privado (`social-unsch-media` y `social-unsch-wiki`) aislado del acceso público directo y gobernado exclusivamente por la API | **IMPLEMENTADO Y VERIFICADO** |
| Redis | Redis 7 en suites locales Docker; Upstash Free en producción | Cumple **doble función**: estado primario efímero del consenso de Campus Radar (`radar:*`, `TTL 900 s`) y caché de lectura de catálogos (`cache:catalogs:v1:*`, `TTL 300 s`, *single-flight* y *circuit breaker*) | **IMPLEMENTADO Y OPERATIVO** |

`packages/contracts`, `packages/radar-domain` y `packages/feed-domain` son bibliotecas internas de dominio y contratos compartidos que se compilan junto con las aplicaciones; no son contenedores C4. `apps/radar` y `apps/feed` sí constituyen contenedores desplegables de forma independiente y se describen en [Contenedores de transición](05-contenedores-de-transicion.md).

## Relaciones y protocolos

| Origen | Destino | Protocolo | Detalle técnico |
|---|---|---|---|
| Navegador del usuario | Aplicación web (`www.socialunsch.me`) | HTTPS (`TLSv1.3`) | Resuelto vía Namecheap BasicDNS hacia Vercel Edge CDN; activos estáticos inmutables cacheados por 1 año (`max-age=31536000,immutable`) |
| Aplicación web | API (`apps/api`) | HTTPS JSON + `Authorization: Bearer` | Peticiones REST hacia `/api/v1/*` protegidas por CORS estricto (`Origin: https://www.socialunsch.me`) y tokens JWT RS256 de 24 h; imágenes servidas mediante URLs firmadas HMAC con `Cross-Origin-Resource-Policy: cross-origin` |
| Aplicación web | Servidor WebSocket (`apps/api`) | WSS (`/ws/chat`) | Canal bidireccional autenticado mediante trama inicial `{ type: "auth", token }`, límite de `16 KiB` por carga, `40 msg/min` y cierre automático `4401` al expirar el JWT |
| API (`apps/api`) | PostgreSQL | Protocolo TCP PostgreSQL / TLS | Pool compartido acotado (`DB_POOL_MAX=15`) para respetar el presupuesto de conexiones de Supabase Free Nano |
| API (`apps/api`) | Supabase Storage | HTTPS REST (`/storage/v1/object/*`) | Credencial `service_role` exclusiva del backend; validación previa de *magic bytes* y cuotas por usuario (`25 MB`) y global (`800 MB`) |
| API (`apps/api`) | Redis | Protocolo RESP / TLS (`ioredis`) | Arranque controlado con espera acotada (`waitForRedisReady`) que evita errores tempranos (`P-30`), scripts Lua atómicos para Radar y degradación transparente a PostgreSQL en catálogos si Redis cae |
| Herramientas CLI | PostgreSQL y Redis | TCP PostgreSQL / RESP | Bloqueo consultivo `pg_advisory_lock` durante migraciones, invalidación explícita de claves `cache:catalogs:v1:*` tras recargar catálogos y volcado cifrado `SUNSCHBK` |

## Características arquitectónicas clave

- **Dos unidades de cómputo desplegadas en producción** (`apps/web` y `apps/api`) apoyadas sobre **tres servicios de datos gestionados** (PostgreSQL, Storage y Redis): el servidor opera deliberadamente como un **monolito modular**.
- **Aislamiento total de los almacenes:** el navegador nunca se comunica de forma directa con PostgreSQL, Redis ni los buckets privados de Supabase Storage; toda autorización, cuota y firma pasa por `apps/api`.

**Nivel anterior:** [C1 · Contexto](Nivel1-DiagramadeContextodelSistema.md) · **Siguiente nivel:** [C3 · Componentes](Nivel3-Diagrama-de-Componentes.md) · **Evolución:** [C2 de transición](05-contenedores-de-transicion.md)

[← Guía del modelo C4](README.md) · [← Índice](../README.md)

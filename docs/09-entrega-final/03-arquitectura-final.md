# 03 · Arquitectura de Alto y Bajo Nivel (Modelo C4 Completo y 10 Secuencias)

**Criterios evaluados:** `02. Análisis y diseño del sistema` y `03. Arquitectura de bajo y alto nivel`.

---

## 1. Síntesis arquitectónica real del sistema

**SOCIAL-UNSCH** implementa un **Monolito Modular con Fronteras Hexagonales Verificadas Automáticamente**, desplegado bajo política estricta de presupuesto cero (**0,00 USD**, [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)):

- **En producción (`Opción A` vigente):**
  1. **Frontend estático (`apps/web`, Next.js 14 App Router):** `13` rutas pre-renderizadas (`Static ○`) servidas globalmente por **Vercel Edge CDN** bajo **`https://www.socialunsch.me`** (`socialunsch.me` redirige `308` → `www`).
  2. **Backend modular único (`apps/api`, Node.js + Express + WebSocket `ws`):** Desplegado en **Render Free** (`https://social-unsch.onrender.com`) con `RADAR_MODE=local` y `FEED_MODE=local`, exponiendo **57 rutas / 72 operaciones HTTP** OpenAPI 3.0.3, Swagger UI (`/api/docs/`) y el servidor WebSocket autenticado (`/ws/chat`).
  3. **Persistencia relacional (`PostgreSQL`, Supabase Free):** `11` migraciones incrementales (`001`..`011`) con transacciones ACID, bloqueos pesimistas `SELECT ... FOR UPDATE`, economía auditable de créditos e índices parciales verificados hasta `200 000` filas.
  4. **Almacenamiento binario privado (`Supabase Storage` Free, `1 GB`):** Dos buckets privados (`social-unsch-media` y `social-unsch-wiki`) accedidos exclusivamente desde el servidor con `service_role`, inspección de *magic bytes* y URLs firmadas HMAC-SHA256.
  5. **Memoria en clave-valor (`Redis`, Upstash Free):** Cumple **dos papeles arquitectónicos diferenciados**: **(a)** *fuente de verdad efímera* de **Campus Radar** (`TTL 900 s`, consenso Lua de 3 votos y lectura en pipeline) y **(b)** *caché de lectura Cache-Aside* de **Catálogos institucionales** (`TTL 300 s`, *single-flight* y *circuit breaker*).
- **En el monorepo y CI (`Transición verificada`):**
  - Los dominios **Radar** (`@social-unsch/radar-domain` + `apps/radar`) y **Feed** (`@social-unsch/feed-domain` + `apps/feed`) cuentan con paquetes puros sin acoplamiento de transporte y ejecutables independientes probados en CI en modo `local` y `proxy`. No se despliegan como servicios separados en Render Free para evitar la cascada de *cold starts* (> 50 s) y el agotamiento de las `750 h/mes` compartidas.

---

## 2. Arquitectura de Alto Nivel — Modelo C4 (Niveles 1 y 2)

### 2.1. Nivel 1 (C1) — Diagrama de Contexto del Sistema

```mermaid
flowchart TB
    EST(["Estudiante, Egresado o Docente UNSCH<br/>Cuenta institucional @unsch.edu.pe"])
    OPE(["Ingeniero / Operador del Sistema<br/>CI/CD, migraciones y respaldos cifrados"])

    SYS["SOCIAL-UNSCH<br/>Plataforma Social, Académica y Colaborativa<br/>https://www.socialunsch.me"]

    DNS["Namecheap BasicDNS<br/>Dominio socialunsch.me (0,00 USD Año 1)"]
    VERCEL["Vercel Hobby Edge CDN<br/>Alojamiento estático y TLS 1.3"]
    RENDER["Render Free<br/>Ejecución Node.js HTTPS + WSS"]
    SUPA_PG[("Supabase PostgreSQL<br/>Datos relacionales persistentes")]
    SUPA_ST[("Supabase Storage<br/>Buckets privados WebP y PDF")]
    UPSTASH[("Upstash Redis<br/>Estado efímero Radar + Caché Catálogos")]
    GH["GitHub + GitHub Actions<br/>Código fuente, 11 migraciones y 5 jobs CI"]

    EST -- "Navegador HTTPS / WSS<br/>(Móvil, Tablet, Escritorio)" --> DNS
    DNS -- "A / CNAME" --> VERCEL
    VERCEL -- "Sirve SPA estática" --> SYS
    RENDER -- "Ejecuta API y WebSocket" --> SYS
    SYS -- "SQL parametrizado (pg Pool max=15)" --> SUPA_PG
    SYS -- "API HTTP privada (service_role)" --> SUPA_ST
    SYS -- "RESP / TLS (Lua + Pipelines + Cache-Aside)" --> UPSTASH
    OPE -- "Push / Pull Request / Backups AES-256-GCM" --> GH
    GH -- "CI bloqueante y CD automático" --> VERCEL
    GH -- "CD automático rama main" --> RENDER
```

### 2.2. Nivel 2 (C2) — Diagrama de Contenedores en Operación y Transición

```mermaid
flowchart TB
    USR(["Miembro UNSCH (@unsch.edu.pe)"])

    subgraph MONOREPO["Sistema SOCIAL-UNSCH (Monorepo npm workspaces)"]
        WEB["Contenedor Web: apps/web<br/>Next.js 14.2 (Static) + React 18 + Tailwind<br/>Compresión cliente Canvas -> WebP"]
        API["Contenedor API: apps/api<br/>Express 4 + ws (/ws/chat) + Zod + OpenAPI 3.0.3<br/>RADAR_MODE=local · FEED_MODE=local"]
        RADAR_SVC["Servicio Extraído: apps/radar<br/>Verificado en CI (no desplegado en Render Free)"]
        FEED_SVC["Servicio Extraído: apps/feed<br/>Verificado en CI (no desplegado en Render Free)"]
        CLI["Herramientas CLI: migrator + load_catalogs<br/>+ backup-postgres (AES-256-GCM)"]
    end

    PG[("PostgreSQL 15 / Supabase<br/>24 tablas · 11 migraciones (001..011)")]
    ST[("Supabase Storage<br/>social-unsch-media · social-unsch-wiki")]
    RD[("Redis 7 / Upstash<br/>1) Radar Lua TTL 900s<br/>2) Caché Catálogos TTL 300s")]

    USR -- "HTTPS (TLS 1.3, Brotli)" --> WEB
    WEB -- "REST JSON (Bearer RS256)" --> API
    WEB -- "WSS (/ws/chat, Frame auth RS256)" --> API
    API -- "Pool pg (ACID / FOR UPDATE)" --> PG
    API -- "SupabaseStorageProvider" --> ST
    API -- "ioredis" --> RD
    API -. "Proxy HTTP opcional" .-> RADAR_SVC
    API -. "Proxy HTTP opcional" .-> FEED_SVC
    RADAR_SVC -.-> RD
    FEED_SVC -.-> PG
    CLI -- "DDL + Respaldo cifrado" --> PG

    classDef optional stroke-dasharray: 5 5
    class RADAR_SVC,FEED_SVC optional
```

---

## 3. Arquitectura de Bajo Nivel — Modelo C4 (Niveles 3 y 4)

### 3.1. Nivel 3 (C3) — Componentes Internos de `apps/api` (10 Módulos + Infraestructura Transversal)

Las fronteras entre módulos son impuestas de forma automática en cada build y en CI mediante [`../../scripts/check-boundaries.js`](../../scripts/check-boundaries.js) (`modulos-aislados`, `radar-sin-pg`, `radar-sin-conexiones`, `radar-domain-puro`, `feed-domain-puro`).

```mermaid
flowchart TB
    subgraph HTTP_WS["Borde de Transporte (bootstrap.ts + app.ts)"]
        HELMET["Helmet + CORS Lista Blanca + Request-ID JSON Logger"]
        RL["rate-limit.middleware.ts (Memoria acotada + TRUST_PROXY)"]
        GUARD["requireAuth (RS256) + requireTermsAccepted (Ley 29733)"]
        HEALTH["Salud y Contratos<br/>/health/live · /health/ready · /health/cache<br/>/api/openapi.json · /api/docs"]
        WSS["attachChatWebSocketServer (/ws/chat)<br/>ChatRealtimeHub en memoria"]
    end

    subgraph MODULOS["Módulos de Dominio Aislados (apps/api/src/modules/*)"]
        M_AUTH["auth + users<br/>Registro @unsch, bcrypt, JWT RS256"]
        M_CAT["catalogs<br/>Facultades, Escuelas, Pabellones"]
        M_RADAR["radar<br/>@social-unsch/radar-domain"]
        M_FEED["feed<br/>@social-unsch/feed-domain + social"]
        M_MATCH["matchmaking<br/>Perfiles, Skills normalizados, Afinidad"]
        M_CHAT["chat<br/>Hilos 1:1 por contexto, Cursores, Bloqueos"]
        M_MKT["marketplace<br/>Venta en céntimos / Trueque, Favoritos"]
        M_WIKI["wiki<br/>Repositorio PDF + Créditos (+2 / -1 / 0)"]
        M_CARP["carpooling<br/>Viajes, Reservas FOR UPDATE"]
        M_MEDIA["media<br/>Reserva 2 fases, Magic Bytes, Cuotas, HMAC"]
    end

    subgraph INFRA["Puertos y Adaptadores Compartidos"]
        CACHE_P["CacheProvider<br/>RedisCacheProvider (Single-Flight + Circuit Breaker)"]
        STORE_P["StorageProvider<br/>SupabaseStorageProvider / MemoryStorageProvider"]
        PG_POOL["pg.Pool (DB_POOL_MAX=15)"]
        REDIS_C["ioredis Client"]
    end

    HELMET --> HEALTH
    HELMET --> RL --> M_AUTH & M_CAT
    HELMET --> GUARD --> M_RADAR & M_FEED & M_MATCH & M_CHAT & M_MKT & M_WIKI & M_CARP & M_MEDIA
    WSS --> M_CHAT
    M_CAT --> CACHE_P --> REDIS_C
    M_CAT --> PG_POOL
    M_RADAR --> REDIS_C
    M_AUTH & M_FEED & M_MATCH & M_CHAT & M_MKT & M_WIKI & M_CARP & M_MEDIA --> PG_POOL
    M_MEDIA --> STORE_P
```

### 3.2. Nivel 4 (C4) — Diseño de Clases, Puertos y Adaptadores

```mermaid
classDiagram
    class CacheProvider {
        <<interface>>
        +driver: redis o noop
        +readThrough(key, ttlSeconds, loader) Promise
        +invalidatePrefix(prefix) Promise
        +stats() CacheStats
        +status() CacheHealthStatus
    }
    class RedisCacheProvider {
        -inflight: Map
        -consecutiveFailures: number
        -circuitOpenUntil: number
        +readThrough(key, ttlSeconds, loader) Promise
        +invalidatePrefix(prefix) Promise
    }
    class StorageProvider {
        <<interface>>
        +putObject(bucket, key, buffer, mimeType) Promise
        +getObject(bucket, key) Promise
        +deleteObject(bucket, key) Promise
    }
    class SupabaseStorageProvider {
        -supabaseUrl: string
        -serviceRoleKey: string
        +putObject(bucket, key, buffer, mimeType) Promise
        +getObject(bucket, key) Promise
        +deleteObject(bucket, key) Promise
    }
    class RadarStore {
        <<interface>>
        +getStatus() Promise
        +submitReport(node, status, userId, ...) Promise
    }
    class RedisRadarRepository {
        -luaVoteScript: string
        +getStatus() Promise
        +submitReport(...) Promise
    }
    class IFeedRepository {
        <<interface>>
        +findFiltered(facultyId, schoolId, limit, offset) Promise
        +create(input) Promise
    }
    class PgFeedRepository {
        -db: SqlQueryable
        +findFiltered(...) Promise
        +create(input) Promise
    }

    RedisCacheProvider ..|> CacheProvider : implementa
    SupabaseStorageProvider ..|> StorageProvider : implementa
    RedisRadarRepository ..|> RadarStore : implementa
    PgFeedRepository ..|> IFeedRepository : implementa
```

---

## 4. Inventario de las 12 áreas funcionales (9 con backend persistente + 3 prototipos locales)

| N.° | Área funcional | Ruta UI | Módulo Backend / Paquete | Persistencia real | Estado |
|---:|---|---|---|---|---|
| 1 | Autenticación y Términos | `/login`, `/register` | `auth`, `users` | PostgreSQL (`users`) + JWT RS256 | Producción (`CUMPLE`) |
| 2 | Catálogos Institucionales | Transversal | `catalogs` + `CacheProvider` | PostgreSQL (`9`/`31`/`15`) + Caché Redis (`300 s`) | Producción (`CUMPLE`) |
| 3 | Campus Radar (7 nodos) | `/`, `/radar` | `radar` (`@social-unsch/radar-domain`) | Redis (`TTL 900 s`, script Lua 3 votos) | Producción (`CUMPLE`) |
| 4 | Feed Social + Multimedia | `/` | `feed` (`@social-unsch/feed-domain`) + `media` | PostgreSQL (`feed_posts*`, índice `011`) + Supabase Storage | Producción (`CUMPLE`) |
| 5 | Matchmaking y Habilidades | `/matchmaking` | `matchmaking` | PostgreSQL (`matchmaking_*`, `skills_catalog`) | Producción (`CUMPLE`) |
| 6 | Mensajería Privada + WS | `/chat` | `chat` + `chat.ws.ts` (`/ws/chat`) | PostgreSQL (`conversations*`, `chat_messages`) + Hub WS | Producción (`CUMPLE`) |
| 7 | Marketplace Estudiantil | `/marketplace` | `marketplace` + `media` | PostgreSQL (`marketplace_*`) + Supabase Storage | Producción (`CUMPLE`) |
| 8 | Wiki-Banco de Archivos PDF | `/wiki-files` | `wiki` + `media` | PostgreSQL (`academic_files`, `wiki_credits_log`) + Storage | Producción (`CUMPLE`) |
| 9 | Carpooling Universitario | `/carpooling` | `carpooling` | PostgreSQL (`carpooling_routes`, `carpooling_requests`) | Producción (`CUMPLE`) |
| 10 | Ajustes Visuales | `/settings` | Solo lectura de `catalogs` | `localStorage` (`PrototypeNotice` explícito) | Prototipo cliente honesto |
| 11 | Bolsa de Empleo | `/jobs` | — | Catálogo demostrativo + `localStorage` (`PrototypeNotice`) | Prototipo cliente honesto |
| 12 | Consola de Moderación | `/moderation` | — | `localStorage` (`PrototypeNotice` explícito) | Prototipo cliente honesto |

---

## 5. Los 10 Diagramas de Secuencia de Bajo Nivel

### Secuencia 01 · Registro institucional `@unsch.edu.pe`, Login RS256 y Aceptación de Términos

```mermaid
sequenceDiagram
    autonumber
    actor U as Estudiante UNSCH
    participant W as apps/web (/register, /login)
    participant A as AuthController / UsersController
    participant S as AuthService / UsersService
    participant PG as PostgreSQL (users)

    U->>W: Completa registro con correo @unsch.edu.pe y escuela real
    W->>A: POST /api/v1/auth/register
    A->>S: Validar Zod + normalizar email a minúsculas + bcrypt.hash
    S->>PG: INSERT INTO users (has_accepted_terms = false)
    PG-->>S: Usuario creado (201)
    S-->>W: 201 Created

    U->>W: Inicia sesión
    W->>A: POST /api/v1/auth/login
    A->>S: bcrypt.compare + signAccessToken(RS256, has_accepted_terms=false)
    S-->>W: 200 OK (JWT inicial + user)
    W->>W: Muestra TermsAgreementModal (Ley N° 29733)
    U->>W: Acepta términos institucionales
    W->>A: PATCH /api/v1/users/accept-terms (Bearer JWT)
    A->>PG: UPDATE users SET has_accepted_terms = true WHERE id = $1
    PG-->>A: Confirmado
    A-->>W: 200 OK (Nuevo JWT RS256 con has_accepted_terms = true)
```

### Secuencia 02 · Catálogos con Caché Redis (*Cache-Aside*, *Single-Flight* y *Circuit Breaker*)

```mermaid
sequenceDiagram
    autonumber
    participant W1 as Petición Concurrente 1
    participant W2 as Petición Concurrente 2
    participant CC as CatalogsController
    participant CP as RedisCacheProvider
    participant RD as Redis (Upstash / Local)
    participant PG as PostgreSQL (Catálogos)

    W1->>CC: GET /api/v1/catalogs
    W2->>CC: GET /api/v1/catalogs (simultánea)
    CC->>CP: readThrough("cache:catalogs:v1:all", 300, loader)
    CP->>CP: waitForRedisReady(1500 ms) si status == "connecting"
    CP->>RD: GET cache:catalogs:v1:all
    alt Acierto de caché (HIT)
        RD-->>CP: JSON serializado
        CP-->>W1: 200 OK (0 consultas a PostgreSQL)
    else Fallo de caché (MISS) con coalescencia Single-Flight
        RD-->>CP: null
        Note over CP: W2 se une a la promesa en vuelo de W1 (coalesced++)
        CP->>PG: SELECT faculties, professional_schools, campus_pavilions
        PG-->>CP: 9 facultades, 31 escuelas, 15 pabellones
        CP->>RD: SET cache:catalogs:v1:all EX 300
        CP-->>W1: 200 OK
        CP-->>W2: 200 OK (misma lectura compartida)
    else Redis caído (3 fallos -> abre Circuit Breaker por 10 s)
        CP->>PG: Fallback directo a PostgreSQL sin error visible
        PG-->>CP: Datos canónicos
        CP-->>W1: 200 OK
    end
```

### Secuencia 03 · Campus Radar y Consenso Atómico de 3 Cuentas mediante Script Lua

```mermaid
sequenceDiagram
    autonumber
    actor U1 as Usuario A / B / C
    participant W as CampusRadar.tsx
    participant G as requireAuth + requireTermsAccepted
    participant RS as RadarService (@social-unsch/radar-domain)
    participant RR as RedisRadarRepository
    participant RD as Redis (Lua Engine)

    U1->>W: Pulsa estado "Colapsado" en Rectorado
    W->>G: POST /api/v1/radar/report {node: "rectorado", status: "collapsed"}
    G->>RS: submitReport("rectorado", "collapsed", req.user.userId)
    RS->>RR: Validar nodo/estado contra @social-unsch/contracts
    RR->>RD: EVAL luaVoteScript (KEYS: votes_set, status_hash; ARGV: userId, TTL=900, umbral=3)
    alt Usuario ya votó ese estado en los últimos 15 min
        RD-->>RR: {0, -1, "Ya reportaste este estado"}
        RR-->>W: 200 OK (updated: false)
    else Votos acumulados < 3 (ej. Usuario A y Usuario B)
        RD-->>RR: {0, vote_count, "Esperando más confirmaciones"}
        RR-->>W: 200 OK (updated: false, current_votes: 1..2)
    else Tercer voto distinto alcanzado (Usuario C -> SCARD == 3)
        Note over RD: HSET radar:rectorado:status = collapsed (TTL 900s)<br/>+ DEL sets de votos competidores
        RD-->>RR: {1, 3, "Estado actualizado"}
        RR-->>W: 200 OK (updated: true, current_votes: 3)
    end
```

### Secuencia 04 · Compresión WebP en Navegador, Subida Verificada a Supabase Storage y Publicación en Feed

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario A
    participant W as PostPublisher + image-optimizer.ts
    participant M as MediaService (apps/api)
    participant PG as PostgreSQL (media_objects, feed_posts)
    participant ST as Supabase Storage (social-unsch-media)
    participant F as FeedService

    U->>W: Selecciona fotografía PNG alta resolución (2400x1800, 4,05 MiB)
    W->>W: Canvas redimensiona a <=1600px y codifica image/webp (~23 KiB, -99,45%)
    W->>M: POST /api/v1/media/reserve {purpose: "feed_image", size_bytes}
    M->>PG: Verificar cuota usuario + INSERT media_objects (status = "reserved")
    PG-->>W: 201 Created {id: mediaId}

    W->>M: PUT /api/v1/media/{mediaId}/content (bytes WebP)
    M->>M: Inspeccionar magic bytes RIFF..WEBP + SHA-256 + dimensiones
    M->>ST: POST /storage/v1/object/social-unsch-media/... (Bearer service_role)
    ST-->>M: Objeto persistido en bucket privado
    M->>PG: UPDATE media_objects SET status = "ready"
    M-->>W: 200 OK {id: mediaId, url firmada HMAC}

    W->>F: POST /api/v1/feed {content, media_ids: [mediaId], client_request_id}
    F->>PG: Transacción INSERT feed_posts + post_media (idempotente por client_request_id)
    PG-->>W: 201 Created
```

### Secuencia 05 · Lectura Escalable del Feed (`200 000` Filas con Índice Parcial `011`) y Reacciones

```mermaid
sequenceDiagram
    autonumber
    participant W as FeedList.tsx
    participant F as FeedHttpHandlers / FeedExtras
    participant PG as PostgreSQL (idx_feed_posts_visible_created)

    W->>F: GET /api/v1/feed?page=1&limit=20 (Bearer JWT)
    F->>PG: SELECT f.*, u.* FROM feed_posts f JOIN users u<br/>WHERE f.is_visible = true ORDER BY f.created_at DESC LIMIT 20
    Note over PG: Index Scan Backward sobre idx_feed_posts_visible_created<br/>(~0,99 ms de mediana en 200 000 filas, 17 buffers)
    PG-->>F: 20 publicaciones + contadores + media firmada
    F-->>W: 200 OK

    W->>F: POST /api/v1/feed/{postId}/reactions
    F->>PG: Transacción toggle INSERT/DELETE feed_post_reactions + COUNT(*)
    PG-->>W: 200 OK {liked: true, likes_count}
```

### Secuencia 06 · Matchmaking Académico: Habilidades Normalizadas, Privacidad y *Doble Opt-In*

```mermaid
sequenceDiagram
    autonumber
    actor A as Usuario A
    actor B as Usuario B
    participant API as MatchmakingService + ChatService
    participant PG as PostgreSQL (matchmaking_*, skills_catalog)

    A->>API: POST /api/v1/matchmaking/skills {name: "Hidrología Andina"}
    API->>PG: INSERT skills_catalog ON CONFLICT (normalized_key) DO UPDATE
    A->>API: PUT /api/v1/matchmaking/profile/me (skills_offered, skills_needed)
    B->>API: PUT /api/v1/matchmaking/profile/me (perfil complementario)

    A->>API: GET /api/v1/matchmaking/profiles
    API->>PG: Calcular intersección determinista de habilidades (sin exponer email)
    PG-->>A: Tarjeta de B con afinidad %

    A->>API: POST /api/v1/matchmaking/interact {receiver: B, action: "like"}
    API->>PG: INSERT matchmaking_interactions (status = "pending")
    PG-->>A: {match: false, status: "pending"}

    A->>API: POST /api/v1/chat/conversations {peer: B, origin: "matchmaking"}
    API-->>A: 403 ERR_CHAT_MATCH_REQUIRED (interés unilateral no abre chat)

    B->>API: POST /api/v1/matchmaking/interact {receiver: A, action: "like"}
    API->>PG: Transacción detecta like inverso -> UPDATE status = "accepted"
    PG-->>B: 200 OK {match: true, status: "accepted", chat_channel_id, contact_info}
```

### Secuencia 07 · Mensajería Privada en Tiempo Real (`/ws/chat`), *Persist-Before-Ack* y Reconexión

```mermaid
sequenceDiagram
    autonumber
    participant CA as Navegador A
    participant WS as /ws/chat + ChatRealtimeHub
    participant CS as ChatService
    participant PG as PostgreSQL (chat_messages)
    participant CB as Navegador B

    CA->>WS: Upgrade /ws/chat + {"type":"auth","token":"<JWT_A>"} (<=5 s)
    WS-->>CA: {"type":"auth.ok"}
    CB->>WS: Upgrade /ws/chat + {"type":"auth","token":"<JWT_B>"}
    WS-->>CB: {"type":"auth.ok"}

    CB->>WS: {"type":"message.send","conversation_id":"C1","body":"Hola","client_message_id":"m-1"}
    WS->>CS: Verificar participante + ausencia de bloqueo + contexto activo
    CS->>PG: INSERT INTO chat_messages ON CONFLICT (client_message_id) idempotente
    PG-->>CS: Mensaje confirmado en disco (id, created_at)
    WS-->>CB: {"type":"message.ack","client_message_id":"m-1","deduplicated":false}
    WS-->>CA: {"type":"message.new","conversation_id":"C1","message":{...}}

    Note over CA,WS: Si la red cae o Render suspende, al reconectar:
    CA->>CS: GET /api/v1/chat/conversations/C1/messages?after_created_at=...&after_id=...
    CS->>PG: Index Scan (conversation_id, created_at, id)
    PG-->>CA: Mensajes faltantes sin pérdida ni duplicados
```

### Secuencia 08 · Publicación en Marketplace y Apertura de Chat Contextualizado

```mermaid
sequenceDiagram
    autonumber
    actor A as Vendedora (Ana)
    actor B as Comprador (Bruno)
    participant MKT as MarketplaceService
    participant CHAT as ChatService
    participant PG as PostgreSQL (marketplace_listings, conversations)

    A->>MKT: POST /api/v1/marketplace {title, price_cents: 4500, currency: "PEN", media_ids}
    MKT->>PG: Validar propiedad de media_ids + INSERT marketplace_listings (céntimos enteros)
    PG-->>A: 201 Created {id: listingId}

    B->>MKT: GET /api/v1/marketplace?category=...
    MKT->>PG: SELECT anuncios activos + imágenes firmadas
    PG-->>B: Catálogo con artículo de Ana

    B->>CHAT: POST /api/v1/chat/conversations {peer_user_id: Ana, origin: "marketplace", reference_id: listingId}
    CHAT->>PG: Crear/reusar hilo canónico (user_low_id, user_high_id) + activar contexto marketplace
    PG-->>B: 201 Created {conversation_id} (habilitado sin exigir match de tesis)
```

### Secuencia 09 · Wiki-Banco de Archivos PDF y Economía Transaccional de Créditos (`+2 / -1 / 0`)

```mermaid
sequenceDiagram
    autonumber
    actor A as Autora (Ana)
    actor B as Estudiante (Bruno, saldo inicial 0 cr)
    participant WIKI as WikiService
    participant PG as PostgreSQL (users, academic_files, wiki_credits_log)
    participant MEDIA as MediaService + Supabase Storage (social-unsch-wiki)

    A->>MEDIA: Reserva + PUT contenido PDF (%PDF- magic bytes verificados)
    MEDIA-->>A: mediaId (status = "ready" en bucket privado social-unsch-wiki)
    A->>WIKI: POST /api/v1/wiki/files {title, course_name, media_id: mediaId}
    WIKI->>PG: BEGIN -> INSERT academic_files + UPDATE users SET credits_balance = credits_balance + 2 + INSERT wiki_credits_log -> COMMIT
    PG-->>A: 201 Created (saldo Ana = 2 cr)

    B->>WIKI: POST /api/v1/wiki/files/{docA}/download (saldo Bruno = 0 cr)
    WIKI->>PG: SELECT credits_balance FROM users WHERE id = Bruno FOR UPDATE
    WIKI-->>B: 402 ERR_WIKI_INSUFFICIENT_CREDITS (sin acceso al PDF)

    Note over B,PG: Bruno aporta un PDF propio y obtiene +2 créditos
    B->>WIKI: POST /api/v1/wiki/files/{docA}/download (1.ª descarga)
    WIKI->>PG: BEGIN -> SELECT FOR UPDATE -> descuenta -1 cr (saldo=1) + INSERT file_downloads + log -> COMMIT
    WIKI->>MEDIA: Emitir URL firmada HMAC temporal para docA
    WIKI-->>B: 200 OK {charged_credits: 1, balance: 1, download_url}

    B->>WIKI: POST /api/v1/wiki/files/{docA}/download (redescarga posterior)
    WIKI->>PG: Detecta registro previo en file_downloads -> cobro 0 cr
    WIKI-->>B: 200 OK {charged_credits: 0, balance: 1, download_url}
```

### Secuencia 10 · Carpooling con Bloqueo Pesimista `SELECT ... FOR UPDATE` contra Sobreventa

```mermaid
sequenceDiagram
    autonumber
    actor A as Conductora (Ana, 1 asiento disponible)
    actor B as Pasajero 1 (Bruno)
    actor C as Pasajera 2 (Carla)
    participant CARP as CarpoolingService / CarpoolingRepository
    participant PG as PostgreSQL (carpooling_routes, carpooling_requests)

    A->>CARP: POST /api/v1/carpooling {available_seats: 1, destination: "Pabellón W"}
    CARP->>PG: INSERT carpooling_routes (available_seats = 1, status = "active")

    B->>CARP: POST /api/v1/carpooling/{routeId}/request
    CARP->>PG: INSERT carpooling_requests (SEAT_REQUESTED, índice único uq_active_carpooling_request)
    C->>CARP: POST /api/v1/carpooling/{routeId}/request
    CARP->>PG: INSERT carpooling_requests (SEAT_REQUESTED)

    A->>CARP: PATCH /api/v1/carpooling/{routeId}/confirm {passenger_id: Bruno}
    CARP->>PG: BEGIN -> SELECT carpooling_routes FOR UPDATE (seats = 1)
    CARP->>PG: UPDATE carpooling_requests SET status = "SEAT_CONFIRMED" (Bruno)
    CARP->>PG: UPDATE carpooling_routes SET available_seats = 0 -> COMMIT
    PG-->>A: 200 OK (cupos libres = 0, contactos revelados a Bruno)

    A->>CARP: PATCH /api/v1/carpooling/{routeId}/confirm {passenger_id: Carla}
    CARP->>PG: BEGIN -> SELECT carpooling_routes FOR UPDATE (seats = 0) -> ROLLBACK
    CARP-->>A: 400 ERR_CARPOOLING_NO_SEATS (cero sobreventa garantizada)
```

---

## 6. Documentación detallada vinculada

- Modelo C4 completo por archivo: [`../04-modelo-c4/README.md`](../04-modelo-c4/README.md), [`Nivel 1`](../04-modelo-c4/Nivel1-DiagramadeContextodelSistema.md), [`Nivel 2`](../04-modelo-c4/Nivel2-DiagramadeContenedores.md), [`Nivel 3`](../04-modelo-c4/Nivel3-Diagrama-de-Componentes.md), [`Nivel 4`](../04-modelo-c4/Nivel4-DiagramadeCodigo.md) y [`Trazabilidad C4`](../04-modelo-c4/07-trazabilidad-c4.md).
- Decisiones arquitectónicas (`ADR-001` a `ADR-012`): [`../06-decisiones-arquitectonicas/README.md`](../06-decisiones-arquitectonicas/README.md).

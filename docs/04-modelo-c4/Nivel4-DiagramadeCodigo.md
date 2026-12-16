# C4 · Código, puertos, adaptadores y secuencias

**Pregunta:** ¿qué clases, interfaces, transacciones y scripts realizan los flujos arquitectónicamente críticos?
**Describe:** la implementación vigente en la rama de entrega final (`2026-12-14`).

> **Catálogo completo de las 10 secuencias del sistema:** además de las vistas de clases y secuencias base de este documento, el entregable [`03-arquitectura-final.md`](../09-entrega-final/03-arquitectura-final.md) reúne en un solo archivo validado las **10 secuencias exigidas por la evaluación académica**:
> 1. Registro institucional y autenticación RS256.
> 2. Publicación en Feed con imagen comprimida a WebP en cliente y validación binaria en Supabase Storage.
> 3. Matchmaking académico recíproco sin fuga unilateral de contacto.
> 4. Mensajería privada 1:1 por WebSocket (`/ws/chat`) con persistencia previa al ACK e idempotencia.
> 5. Publicación en Marketplace y apertura contextualizada de conversación con el vendedor.
> 6. Subida y descarga transaccional/idempotente de documentos académicos en Wiki-Files (`+2` / `-1` / `0` créditos).
> 7. Reserva concurrente del último asiento en Carpooling protegida con `SELECT ... FOR UPDATE`.
> 8. Votación y consenso atómico de 3 cuentas en Campus Radar mediante script Lua en Redis.
> 9. Lectura de catálogos institucionales con *Cache-Aside* (*cache miss*, coalescencia *single-flight* y *cache hit*).
> 10. Degradación transparente (*fallback* a PostgreSQL y *circuit breaker*) cuando Redis no está disponible.

---

## 1. Puertos y adaptadores en el código vigente

El sistema aplica inversión de dependencias explícita en cuatro puntos estratégicos donde el comportamiento debe intercambiarse entre producción, pruebas unitarias y suites E2E:

```mermaid
classDiagram
    class CacheProvider {
        <<interface>>
        +driver: redis o disabled
        +readThrough(key, ttlSeconds, loader) Promise
        +invalidate(keys) Promise
        +status() CacheHealthSnapshot
    }
    class RedisCacheProvider {
        -inFlight: Map
        -consecutiveFailures: number
        -circuitOpenUntil: number
        +readThrough(key, ttlSeconds, loader) Promise
        +invalidate(keys) Promise
        +status() CacheHealthSnapshot
    }
    class DisabledCacheProvider {
        +readThrough(key, ttlSeconds, loader) Promise
        +status() CacheHealthSnapshot
    }

    class StorageProvider {
        <<interface>>
        +driver: supabase o memory
        +putObject(bucket, key, bytes, contentType) Promise
        +getObject(bucket, key) Promise
        +deleteObject(bucket, key) Promise
    }
    class SupabaseStorageProvider {
        +putObject(bucket, key, bytes, contentType) Promise
        +getObject(bucket, key) Promise
        +deleteObject(bucket, key) Promise
    }
    class MemoryStorageProvider {
        +putObject(bucket, key, bytes, contentType) Promise
        +getObject(bucket, key) Promise
        +deleteObject(bucket, key) Promise
    }

    class RadarStore {
        <<interface>>
        +getStatus() Promise
        +submitReport(...) Promise
    }
    class RadarRepository {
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
        +findFiltered(facultyId, schoolId, limit, offset) Promise
        +create(input) Promise
    }

    RedisCacheProvider ..|> CacheProvider : implementa
    DisabledCacheProvider ..|> CacheProvider : implementa
    SupabaseStorageProvider ..|> StorageProvider : implementa
    MemoryStorageProvider ..|> StorageProvider : implementa
    RadarRepository ..|> RadarStore : implementa
    PgFeedRepository ..|> IFeedRepository : implementa
```

| Puerto / Abstracción | Ubicación | Implementaciones reales | Verificado por |
|---|---|---|---|
| `CacheProvider` | [`apps/api/src/shared/cache/cache.provider.ts`](../../apps/api/src/shared/cache/cache.provider.ts) | `RedisCacheProvider` (con *single-flight* y *circuit breaker*) y `DisabledCacheProvider` | `cache.provider.test.ts`, `catalogs.cache.test.ts` |
| `StorageProvider` | [`apps/api/src/shared/storage/storage.provider.ts`](../../apps/api/src/shared/storage/storage.provider.ts) | `SupabaseStorageProvider` y `MemoryStorageProvider` | `media.routes.test.ts`, `tests/e2e/two-accounts.e2e.test.js`, `tests/browser/two-accounts.e2e.test.js` |
| `RadarStore` | [`packages/radar-domain`](../../packages/radar-domain/src/index.ts) | `RadarRepository` (pipeline Redis + script Lua) consumido por `apps/api` y `apps/radar` | `packages/radar-domain/tests`, `radar.e2e.test.js` |
| `IFeedRepository` y `SqlQueryable` | [`packages/feed-domain`](../../packages/feed-domain/src/index.ts) | `PgFeedRepository` y `PgAuthorMetaAdapter` sin dependencia de ejecución de `pg` ni `express` | `packages/feed-domain/tests`, `feed.e2e.test.js` |

---

## 2. Secuencia A · Campus Radar: consenso atómico con script Lua

`POST /api/v1/radar/report` procesa el voto en una única evaluación atómica dentro de Redis (`EVAL`), garantizando que un mismo estudiante no duplique su voto y que el estado público solo cambie al alcanzar 3 cuentas distintas en la ventana de 15 minutos.

```mermaid
sequenceDiagram
    autonumber
    actor U as Estudiante (@unsch.edu.pe)
    participant W as CampusRadar.tsx
    participant G as requireAuth + requireTerms
    participant C as RadarController
    participant S as RadarService (@social-unsch/radar-domain)
    participant R as RadarRepository
    participant D as Redis (Upstash / Local)

    U->>W: Selecciona estado en pabellón o servicio
    W->>G: POST /api/v1/radar/report (Bearer RS256)
    G->>C: req.user verificado
    C->>S: submitReport(node, status, userId)
    S->>R: submitReport(node, status, userId, sets)
    R->>D: EVAL luaVoteScript (SREM previos, SADD actual, SCARD, EXPIRE 900s)
    alt SCARD >= 3 (Consenso alcanzado)
        D->>D: HSET radar:{node}:status + EXPIRE 900s
        D-->>R: [1, votos, "Consenso alcanzado"]
        C-->>W: 200 { updated: true, current_votes }
    else SCARD < 3 (Aún sin consenso)
        D-->>R: [0, votos, "Voto registrado"]
        C-->>W: 200 { updated: false, current_votes }
    end
```

---

## 3. Secuencia B · Caché de catálogos: Cache-Aside, Single-Flight y Fallback

Resuelve `P-23` y `P-30`: elimina la carrera de arranque comprobando `client.status === 'ready'`, agrupa peticiones concurrentes idénticas en una sola promesa en vuelo (*single-flight*) para evitar estampidas sobre PostgreSQL y abre el cortacircuitos durante `10 s` tras `3` fallos consecutivos de Redis.

```mermaid
sequenceDiagram
    autonumber
    participant W as Cliente Web (useCatalogs)
    participant C as CatalogsController
    participant K as RedisCacheProvider
    participant R as Redis
    participant P as PostgreSQL (pg.Pool)

    W->>C: GET /api/v1/catalogs
    C->>K: readThrough("cache:catalogs:v1:all", 300, loader)
    alt Cortacircuitos cerrado y Redis ready
        K->>R: GET cache:catalogs:v1:all
        alt Cache HIT
            R-->>K: JSON serializado
            K-->>C: Datos desde Redis (0 consultas a PG)
            C-->>W: 200 OK
        else Cache MISS (con coalescencia Single-Flight)
            R-->>K: null
            K->>P: 3 SELECT en paralelo (faculties, schools, pavilions)
            P-->>K: Filas institucionales
            K->>R: SET cache:catalogs:v1:all EX 300
            K-->>C: Datos frescos
            C-->>W: 200 OK
        else Error o timeout en Redis
            K->>K: Incrementa fallos / abre Circuit Breaker (10s si >= 3) + fallbacks++
            K->>P: Fallback transparente (3 SELECT)
            P-->>K: Filas institucionales
            K-->>C: Datos desde PostgreSQL sin error HTTP
            C-->>W: 200 OK
        end
    else Cortacircuitos abierto o Redis conectando
        K->>P: Lectura directa (fallbacks++)
        P-->>K: Filas institucionales
        K-->>C: Datos desde PostgreSQL
        C-->>W: 200 OK
    end
```

---

## 4. Secuencia C · Subida de imagen comprimida a WebP y firma HMAC

```mermaid
sequenceDiagram
    autonumber
    actor A as Usuario A
    participant W as Navegador (optimizeImageBeforeUpload)
    participant M as MediaController / MediaService
    participant P as PostgreSQL (media_objects)
    participant S as SupabaseStorageProvider
    actor B as Usuario B

    A->>W: Adjunta fotografía PNG/JPEG de alta resolución
    W->>W: Redimensiona (<=1600px) y codifica a WebP en Canvas
    W->>M: POST /api/v1/media/upload-intent (filename, mimeType, sizeBytes)
    M->>P: pg_advisory_xact_lock + verifica cuota usuario (25MB) y global (800MB)
    P-->>M: Reserva creada (status = pending)
    M-->>W: 201 { mediaId, uploadUrl }
    W->>M: PUT /api/v1/media/:id/upload (bytes binarios WebP)
    M->>M: Inspecciona magic bytes reales (RIFF....WEBP)
    M->>S: putObject("social-unsch-media", storageKey, bytes, "image/webp")
    S-->>M: 200 almacenado en bucket privado
    M->>P: UPDATE media_objects SET status = 'ready', sha256 = ...
    W->>M: POST /api/v1/feed (content, mediaIds: [mediaId])
    B->>M: GET /api/v1/feed -> recibe URL firmada /api/v1/media/:id/content?expires=...&sig=HMAC
    B->>M: GET /api/v1/media/:id/content?sig=...
    M->>S: getObject con service_role
    M-->>B: 200 image/webp (Cache-Control: private, max-age=300; CORP: cross-origin)
```

---

## 5. Secuencia D · Carpooling: control transaccional del último asiento

```mermaid
sequenceDiagram
    autonumber
    actor D as Conductor (Usuario A)
    participant C as CarpoolingService / Repository
    participant P as PostgreSQL

    D->>C: PATCH /api/v1/carpooling/:routeId/requests/:reqId (action: accept)
    C->>P: BEGIN
    C->>P: SELECT available_seats, driver_id, status FROM carpooling_routes WHERE id = $1 FOR UPDATE
    C->>P: SELECT status, passenger_id FROM carpooling_requests WHERE id = $2 FOR UPDATE
    alt available_seats >= 1 y solicitud pendiente
        C->>P: UPDATE carpooling_requests SET status = 'accepted'
        C->>P: UPDATE carpooling_routes SET available_seats = available_seats - 1
        C->>P: COMMIT
        C-->>D: 200 Reserva confirmada (sin sobreventa posible)
    else available_seats == 0 (otro pasajero obtuvo el último asiento)
        C->>P: ROLLBACK
        C-->>D: 409 / 400 ERR_CARPOOLING_NO_SEATS_AVAILABLE
    end
```

---

## 6. Secuencia E · Chat privado en tiempo real (`/ws/chat`) e idempotencia

```mermaid
sequenceDiagram
    autonumber
    actor A as Usuario A
    participant WSA as Cliente WS A
    participant HUB as ChatWebSocketServer + ChatService
    participant PG as PostgreSQL (chat_messages)
    participant WSB as Cliente WS B
    actor B as Usuario B

    WSA->>HUB: Conexión WSS /ws/chat + trama { type: "auth", token: JWT_RS256 }
    HUB->>HUB: Verifica firma RS256 y programa expiración exacta del socket (exp -> close 4401)
    HUB-->>WSA: { type: "auth:ok", userId }
    A->>WSA: Envía mensaje con client_message_id (UUID)
    WSA->>HUB: { type: "message:send", conversationId, content, clientMessageId }
    HUB->>PG: Verifica membresía 1:1, ausencia de bloqueo e INSERT ON CONFLICT (conversation_id, sender_id, client_message_id)
    PG-->>HUB: Fila persistida (deduplicated: false o true)
    HUB-->>WSA: ACK { type: "message:ack", message, deduplicated }
    HUB-->>WSB: Push { type: "message:new", message }
    WSB-->>B: Renderiza mensaje instantáneamente sin duplicados
```

> **Nota sobre corrección de deuda histórica:** la sensibilidad a mayúsculas en el correo electrónico mencionada en la revisión temprana del `2026-10-30` (`DT-47` / `P-17`) fue **corregida** en `auth.validators.ts` y `auth.repository.ts` (`.trim().toLowerCase()` + `LOWER(u.email)`), cubierta por pruebas unitarias y reales.

**Nivel anterior:** [C3 · Componentes](Nivel3-Diagrama-de-Componentes.md) · **Trazabilidad:** [Trazabilidad C4](07-trazabilidad-c4.md) · **Las 10 secuencias completas:** [03 · Arquitectura final](../09-entrega-final/03-arquitectura-final.md)

[← Guía del modelo C4](README.md) · [← Índice](../README.md)

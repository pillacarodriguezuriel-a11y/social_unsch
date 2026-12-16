# Especificación de Diseño de Software y Desarrollo Guiado por Especificaciones (SDD-01 .. SDD-11)

Este documento constituye el catálogo integral de especificaciones formales (**Specification-Driven Development — SDD**) de **SOCIAL-UNSCH** (resolviendo el hallazgo `P-32`). Alinea las **11 capacidades con backend real** (`57` rutas y `72` operaciones HTTP en [`../api/openapi.json`](../api/openapi.json) más el canal WebSocket [`../api/websocket-chat.md`](../api/websocket-chat.md)) y delimita explícitamente las **3 pantallas prototipo de cliente** (`/settings`, `/jobs`, `/moderation`).

---

## 1. Declaración de cronología honesta en Git y metodología SDD

Para preservar la trazabilidad académica verificable en el historial de Git:

1. **Contratos como fuente única de verdad ejecutable:** Los esquemas de validación `Zod`, tipos de `@social-unsch/contracts` y el generador OpenAPI [`apps/api/src/docs/openapi.ts`](../../apps/api/src/docs/openapi.ts) se validan de forma bloqueante en CI (`npm run openapi:validate` y `openapi.test.ts`), garantizando cero deriva entre especificación y rutas Express montadas.
2. **Cronología real de las especificaciones:**
   - **`SDD-01` a `SDD-07`:** Especificados y evolucionados durante las etapas de estabilización, extracción modular (`@social-unsch/radar-domain`, `@social-unsch/feed-domain`) e incorporación de caché de catálogos (`commits d779bdc` .. `59d8913`). En esta entrega se enriquecen con la extensión completa del Feed (`reacciones`, `comentarios`, `edición`), perfiles completos de Matchmaking, CRUD completo de Carpooling y la espera acotada de conexión Redis (`P-30`).
   - **`SDD-08` a `SDD-11` (`chat` + `/ws/chat`, `marketplace`, `wiki-files`, `media`/Supabase Storage):** Implementados en código, migraciones `008`–`010` y OpenAPI durante el ciclo `03726a9` → `2577b8a`, con contratos previos en [`../funcionalidades/`](../funcionalidades/MATRIZ_TRAZABILIDAD.md), y **consolidados formalmente bajo la plantilla unificada de 17 puntos en esta entrega final** (`P-32`) sin afirmar retroactivamente que este archivo Markdown antecediera a dichos commits.

---

## 2. Plantilla estructural de 17 dimensiones por especificación

Cada unidad `SDD-XX` documenta: **(1)** Propósito · **(2)** Actores y permisos · **(3)** Precondiciones · **(4)** Entradas y validación Zod · **(5)** Reglas de negocio e invariantes · **(6)** Operaciones HTTP / WebSocket · **(7)** Esquema de carga útil y respuesta · **(8)** Catálogo de errores (`HTTP` + `ERR_*`) · **(9)** Persistencia PostgreSQL e índices · **(10)** Claves y TTL en Redis · **(11)** Almacenamiento binario (Supabase Storage) · **(12)** Concurrencia e idempotencia · **(13)** Controles de seguridad · **(14)** Criterios de aceptación (*Dado / Cuando / Entonces*) · **(15)** Casos negativos y de borde · **(16)** Pruebas automatizadas vinculadas · **(17)** Estado e historial en Git.

---

## 3. Catálogo completo de especificaciones (`SDD-01` .. `SDD-11`)

### SDD-01 · Autenticación Institucional, Registro y Términos (`auth`, `users`)

1. **Propósito:** Garantizar que únicamente miembros verificables de la comunidad UNSCH (`@unsch.edu.pe`) accedan a la plataforma bajo consentimiento explícito de la Ley N.° 29733.
2. **Actores y permisos:** Público anónimo en registro/login; usuarios autenticados (`student`, `alumni`, `faculty`, `administrator`) en `profile-me` y `accept-terms`. El autorregistro rechaza el rol `administrator`.
3. **Precondiciones:** Catálogo `professional_schools` sembrado (`31` escuelas); par RSA-2048 (`JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY`) cargado.
4. **Entradas y validación Zod:** `full_name` (`3..120`), `email` (`.trim().toLowerCase()`, sufijo `@unsch.edu.pe`), `password` (`>= 8`), `role` (`student|alumni|faculty`), `professional_school_id` (`int > 0`), `current_academic_cycle` (`1..14` opcional).
5. **Reglas de negocio e invariantes:** Hash `bcrypt` (`12` rondas en producción/estándar); unicidad insensible a mayúsculas; emisión de JWT RS256 con vigencia `24h` y claims `user_id`, `role`, `school_id`, `has_accepted_terms`.
6. **Operaciones HTTP:** `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/auth/profile-me`, `PATCH /api/v1/users/accept-terms`.
7. **Esquema de respuesta:** `{ message, access_token, user: { id, full_name, email, role, school_id, has_accepted_terms } }`.
8. **Catálogo de errores:** `400 ERR_VALIDATION_INVALID_FIELDS`, `400 ERR_AUTH_EMAIL_EXISTS`, `401 ERR_AUTH_INVALID_CREDENTIALS`, `401 ERR_AUTH_TOKEN_MISSING`, `401 ERR_AUTH_TOKEN_EXPIRED`, `403 ERR_TERMS_NOT_ACCEPTED`, `429 ERR_RATE_LIMIT_EXCEEDED`.
9. **Persistencia PostgreSQL:** Tabla `users` (`001`..`005`), restricción `chk_users_institutional_email`, índice único sobre `LOWER(email)` y FK hacia `professional_schools(id)`.
10. **Redis:** No utiliza Redis (limitador de fuerza bruta en memoria acotada del proceso para proteger cuota de Upstash).
11. **Supabase Storage:** No aplica.
12. **Concurrencia e idempotencia:** Captura atómica de violación `23505` ante registros simultáneos con el mismo correo; `PATCH /users/accept-terms` es idempotente y reemite JWT actualizado.
13. **Seguridad:** Firma asimétrica RS256 (los servicios extraídos verifican solo con clave pública); nunca se retorna `password_hash`; limitación de tasa por IP real (`TRUST_PROXY`).
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* un correo `ana@unsch.edu.pe` y `school_id` válido, *cuando* envía `POST /api/v1/auth/register`, *entonces* recibe `201` con `has_accepted_terms: false`.
    - *Dado* un usuario recién autenticado sin términos aceptados, *cuando* invoca una ruta protegida de negocio, *entonces* `requireTermsAccepted` responde `403 ERR_TERMS_NOT_ACCEPTED`.
    - *Dado* un usuario autenticado, *cuando* ejecuta `PATCH /api/v1/users/accept-terms`, *entonces* PostgreSQL persiste `has_accepted_terms = true` y devuelve un nuevo `access_token` habilitado.
15. **Casos negativos y de borde:** Correo `@gmail.com` rechazado (`400`); intento de escalamiento `role: "administrator"` en registro rechazado (`400`); ráfaga de logins fallidos contenida con `429` y cabecera `Retry-After`.
16. **Pruebas vinculadas:** `auth.validators.test.ts`, `auth.service.test.ts`, `auth.routes.test.ts`, `users.routes.test.ts`, `rate-limit.middleware.test.ts`, `auth.real.test.ts`, `tests/browser/journeys.e2e.test.js` y casos `01–02` de `tests/browser/two-accounts.e2e.test.js`.
17. **Estado en Git:** Implementado y verificado (`CUMPLE`).

---

### SDD-02 · Catálogos Institucionales UNSCH y Caché Resiliente (`catalogs`)

1. **Propósito:** Proveer los identificadores canónicos de las `9` facultades, `31` escuelas profesionales y `15` pabellones de la UNSCH sin saturar el pool de conexiones de PostgreSQL.
2. **Actores y permisos:** Lectura pública (`GET`); carga administrativa por CLI (`npm run db:catalogs`).
3. **Precondiciones:** Tablas `faculties`, `professional_schools` y `campus_pavilions` migradas y pobladas por clave natural.
4. **Entradas y validación Zod:** Rutas sin parámetros mutables; el cliente valida estructura con `parseCatalogResponse`.
5. **Reglas de negocio e invariantes:** PostgreSQL es la fuente de verdad; Redis actúa como caché *Cache-Aside* con TTL `300 s` (`CATALOG_CACHE_TTL_SECONDS`). Si Redis falla o aún conecta, el sistema degrada silenciosamente a PostgreSQL sin propagar errores HTTP.
6. **Operaciones HTTP:** `GET /api/v1/catalogs`, `GET /api/v1/catalogs/schools`, `GET /health/cache`.
7. **Esquema de respuesta:** `{ status: "success", data: { faculties: [...], schools: [...], pavilions: [...] } }`.
8. **Catálogo de errores:** `500 ERR_SERVER_INTERNAL_ERROR` únicamente si tanto la caché como PostgreSQL están caídos simultáneamente.
9. **Persistencia PostgreSQL:** `faculties` (`9`), `professional_schools` (`31`), `campus_pavilions` (`15`); bloqueo `SHARE ROW EXCLUSIVE` durante sincronización `load_catalogs.ts`.
10. **Redis:** Claves `cache:catalogs:v1:all` y `cache:catalogs:v1:schools` (`TTL = 300 s`). Incluye espera inicial `waitForRedisReady(1500 ms)` que resuelve `P-30` (`0` errores de arranque), coalescencia *single-flight* en memoria contra estampidas y cortacircuitos (*circuit breaker* de `10 s` tras `3` errores).
11. **Supabase Storage:** No aplica.
12. **Concurrencia e idempotencia:** `100–200 req/s` concurrentes durante un *cache miss* se colapsan en `1` sola lectura a PostgreSQL mediante el mapa `inflight` en `RedisCacheProvider`.
13. **Seguridad:** Rutas de solo lectura sin exposición de cadenas de conexión; `/health/cache` publica contadores agregados con `Cache-Control: no-store`.
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* Redis vacío y `CACHE_ENABLED=true`, *cuando* llegan 50 peticiones concurrentes a `GET /api/v1/catalogs`, *entonces* se ejecuta una única lectura SQL, se almacena en Redis con TTL `300 s` y las siguientes lecturas producen `0` consultas a PostgreSQL.
    - *Dado* Redis detenido o inalcanzable, *cuando* se solicita `GET /api/v1/catalogs`, *entonces* el cortacircuitos abre tras 3 fallos y la API responde `200 OK` leyendo desde PostgreSQL.
15. **Casos negativos y de borde:** Arranque en frío de `ioredis` (`status = connecting`) sin falsos errores (`P-30`); PostgreSQL detenido temporalmente mientras la entrada de Redis sigue vigente (`200 OK` desde caché).
16. **Pruebas vinculadas:** `cache.provider.test.ts`, `catalogs.cache.test.ts`, `catalogs.routes.test.ts`, `catalogs.real.test.ts`, `catalogs.cache.real.test.ts` y benchmark [`../08-rendimiento/cache/README.md`](../08-rendimiento/cache/README.md).
17. **Estado en Git:** Implementado y optimizado en esta rama (`CUMPLE`, resuelve `P-23` y `P-30`).

---

### SDD-03 · Campus Radar y Consenso Atómico en Redis (`radar`, `@social-unsch/radar-domain`)

1. **Propósito:** Reportar y consultar en tiempo casi real el estado operativo de **7 nodos críticos del campus** (Comedor Universitario, Rectorado, Alertas de Campus y 4 niveles de la Biblioteca Central) mediante consenso ciudadano resistente a reportes aislados falsos.
2. **Actores y permisos:** Usuarios autenticados con términos aceptados (`requireAuth` + `requireTermsAccepted`).
3. **Precondiciones:** Cliente Redis activo (en `RADAR_MODE=local`) o servicio `apps/radar` accesible (en `RADAR_MODE=proxy`).
4. **Entradas y validación Zod:** `node` perteneciente al catálogo cerrado de 7 nodos y `status` válido para dicho nodo (enteros exactos `25|50|80` en aforo de biblioteca o enumerados válidos en comedor/rectorado/alertas).
5. **Reglas de negocio e invariantes:** Un usuario solo puede registrar 1 voto por estado/nodo en la ventana de `900 s` (`15 min`). El estado oficial del nodo solo cambia cuando **`>= 3` cuentas distintas** coinciden (`RADAR_VOTE_THRESHOLD = 3`), limpiando atómicamente los conjuntos de votos competidores.
6. **Operaciones HTTP:** `GET /api/v1/radar/status`, `POST /api/v1/radar/report`.
7. **Esquema de respuesta:** Estado de los 7 nodos con `{ status | occupancy, is_definite }` y respuesta de voto `{ updated: boolean, current_votes: number, message: string }`.
8. **Catálogo de errores:** `400 ERR_RADAR_INVALID_NODE`, `400 ERR_RADAR_INVALID_STATUS`, `401 ERR_AUTH_*`, `403 ERR_TERMS_NOT_ACCEPTED`, `429 ERR_RATE_LIMIT_EXCEEDED`, `502 ERR_RADAR_UPSTREAM_UNAVAILABLE`, `504 ERR_RADAR_UPSTREAM_TIMEOUT`.
9. **Persistencia PostgreSQL:** **Cero acceso a PostgreSQL** (aislamiento verificado estáticamente por `scripts/check-boundaries.js`: reglas `radar-sin-pg` y `radar-sin-conexiones`).
10. **Redis:** Hashes `radar:<nodo>:status` / `radar:biblioteca:floor:<1..4>:occupancy` y sets `radar:<nodo>:votes:<estado>` con `TTL = 900 s`. Lectura en 1 solo *pipeline* de 7 `HGETALL`; escritura mediante script **Lua atómico** (`EVAL`).
11. **Supabase Storage:** No aplica.
12. **Concurrencia e idempotencia:** El script Lua se ejecuta de forma serializada en Redis: dos votos simultáneos del mismo usuario no duplican conteo (`SISMEMBER`), y el tercer voto distinto promueve el hash y purga sets rivales en un solo paso atómico.
13. **Seguridad:** Identidad extraída exclusivamente del JWT verificado (ignora `x-user-id` falsificado); proxy sin reintentos automáticos en `POST`.
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* el nodo `rectorado` sin consenso previo, *cuando* los usuarios A y B reportan `collapsed`, *entonces* reciben `200` con `updated: false` y `is_definite` permanece `false`.
    - *Dado* `2` votos previos para `collapsed`, *cuando* el usuario C reporta `collapsed`, *entonces* el script Lua actualiza `radar:rectorado:status` a `collapsed` (`report_count = 3`, `TTL = 900 s`) y `GET /api/v1/radar/status` retorna `is_definite: true`.
15. **Casos negativos y de borde:** Reenvío repetido del mismo usuario devuelve `updated: false` sin incrementar `SCARD`; valores decimales (`50.5`) rechazados con `400`; caída de Redis reportada sin derribar el resto de módulos SQL.
16. **Pruebas vinculadas:** `packages/radar-domain` (`100 %` cobertura), `apps/radar` (`12` suites), `radar.real.test.ts`, `tests/e2e/radar.e2e.test.js` (`14` casos) y caso `04` de `tests/browser/two-accounts.e2e.test.js`.
17. **Estado en Git:** Implementado en paquete compartido + modo local/proxy (`CUMPLE`).

---

### SDD-04 · Feed Académico Social, Interacciones y Multimedia (`feed`, `@social-unsch/feed-domain`)

1. **Propósito:** Permitir publicaciones institucionales filtrables por facultad/escuela con soporte de hasta 4 fotografías optimizadas, reacciones (*me gusta*), comentarios y edición/eliminación por el autor.
2. **Actores y permisos:** Miembros autenticados con términos aceptados; solo el autor puede editar (`PATCH /feed/{postId}`) o ocultar/eliminar (`DELETE /feed/{postId}`) su publicación o eliminar su comentario.
3. **Precondiciones:** Usuario activo; si adjunta `media_ids`, los objetos deben pertenecer al autor, estar en estado `ready` y tener propósito `feed_image`.
4. **Entradas y validación Zod:** `content` (`1..2000` caracteres, o opcional si `media_ids.length > 0`), `faculty_id` y `school_id` (`int > 0` opcionales), `media_ids` (`0..4` UUID), `client_request_id` (`4..64` opcional), paginación `page >= 1`, `limit 1..50`.
5. **Reglas de negocio e invariantes:** Sanitización XSS del contenido; idempotencia de creación por `(user_id, client_request_id)`; alternancia transaccional de reacciones (`liked_by_me`, `likes_count`); paginación ordenada por `created_at DESC`.
6. **Operaciones HTTP:** `GET /api/v1/feed`, `POST /api/v1/feed`, `GET /api/v1/feed/{postId}`, `PATCH /api/v1/feed/{postId}`, `DELETE /api/v1/feed/{postId}`, `POST /api/v1/feed/{postId}/reactions`, `GET /api/v1/feed/{postId}/comments`, `POST /api/v1/feed/{postId}/comments`, `DELETE /api/v1/feed/{postId}/comments/{commentId}`.
7. **Esquema de respuesta:** Lista paginada de publicaciones enriquecida con autor, escuela, contadores (`likes_count`, `comments_count`), `liked_by_me` y arreglo `media` con URLs firmadas.
8. **Catálogo de errores:** `400 ERR_FEED_INVALID_INPUT`, `403 ERR_FEED_FORBIDDEN`, `404 ERR_FEED_NOT_FOUND`, `502/504 ERR_FEED_UPSTREAM_*` (en modo proxy).
9. **Persistencia PostgreSQL:** Tablas `feed_posts`, `post_media`, `feed_post_reactions`, `feed_post_comments` (`001`..`010`) e **índices parciales de escalabilidad `011`** (`idx_feed_posts_visible_created` y `idx_feed_posts_faculty_created` con `WHERE is_visible = true`).
10. **Redis:** No utiliza Redis.
11. **Supabase Storage:** Lectura de adjuntos referenciados en `post_media` desde el bucket privado `social-unsch-media` a través de URLs firmadas de la API.
12. **Concurrencia e idempotencia:** Restricción única `(user_id, client_request_id)` evita publicaciones duplicadas ante doble clic o reconexión; `feed_post_reactions` usa clave primaria compuesta `(post_id, user_id)` dentro de transacción.
13. **Seguridad:** Sanitización de etiquetas HTML peligrosas; `packages/feed-domain` se mantiene libre de dependencias de transporte (`feed-domain-puro` en `check-boundaries.js`).
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* `200 000` filas en `feed_posts`, *cuando* se consulta `GET /api/v1/feed?limit=20`, *entonces* PostgreSQL utiliza `Index Scan` sobre `idx_feed_posts_visible_created` en `~0,99 ms` de mediana sin `Seq Scan`.
    - *Dado* una publicación de Ana con imagen WebP, *cuando* Bruno abre el Feed, *entonces* visualiza el texto y la imagen servida mediante URL firmada, y no puede editar ni borrar la publicación (`403`).
15. **Casos negativos y de borde:** Publicación vacía sin texto ni imagen (`400`); más de 4 imágenes (`400`); intento de adjuntar `media_id` de otro usuario (`403`); parámetros `page`/`limit` decimales (`400`).
16. **Pruebas vinculadas:** `packages/feed-domain` (`100 %` líneas/funciones), `apps/feed` + `feed.pool.real.test.ts`, `feed.social.routes.test.ts`, `feed_matchmaking.real.test.ts`, `tests/e2e/feed.e2e.test.js` (`16` casos) y casos `03` y `08` de `tests/browser/two-accounts.e2e.test.js`.
17. **Estado en Git:** Implementado + optimizado con migración `011` (`CUMPLE`).

---

### SDD-05 · Matchmaking Académico, Catálogo de Habilidades y Afinidad (`matchmaking`)

1. **Propósito:** Conectar estudiantes, egresados y docentes para tesis, investigación o proyectos mediante habilidades reales normalizadas, protegiendo la privacidad de contacto hasta que exista interés mutuo (*doble opt-in*).
2. **Actores y permisos:** Usuarios autenticados con términos aceptados.
3. **Precondiciones:** Catálogos académicos cargados; perfil propio configurable desde `/api/v1/matchmaking/profile/me`.
4. **Entradas y validación Zod:** Perfil (`title 4..200`, `description 10..1500`, `project_type`, `availability 2..120`, `skills_offered 0..20`, `skills_needed 0..20`); habilidad (`name 2..60`); interacción (`receiver_profile_id: uuid`, `action: "like"|"dislike"`).
5. **Reglas de negocio e invariantes:**
   - Normalización canónica de habilidades (`normalized_key` sin tildes/espacios duplicados) evitando duplicados en `skills_catalog`.
   - Cálculo determinista y explicable de afinidad por intersección de habilidades (`Alta >= 75 %`, `Media >= 40 %`, `Baja < 40 %` o `Información insuficiente`).
   - Un `dislike` aplica enfriamiento (*cooldown*) de `30 días`; un `like` unilateral permanece `pending` sin revelar correo ni habilitar chat (`403 ERR_CHAT_MATCH_REQUIRED`).
   - El `like` recíproco promueve el par a `accepted`, habilita el contexto `matchmaking` en mensajería privada y permite `unmatch` o `block` posterior (revocando inmediatamente el permiso de envío en el chat de Matchmaking).
6. **Operaciones HTTP:** `GET /api/v1/matchmaking/skills`, `POST /api/v1/matchmaking/skills`, `GET /api/v1/matchmaking/profile/me`, `PUT /api/v1/matchmaking/profile/me`, `PATCH /api/v1/matchmaking/profile/me/status`, `POST /api/v1/matchmaking/score`, `GET /api/v1/matchmaking/profiles`, `POST /api/v1/matchmaking/interact`, `GET /api/v1/matchmaking/matches`, `DELETE /api/v1/matchmaking/matches/{matchId}`, `POST /api/v1/matchmaking/matches/{matchId}/block`.
7. **Esquema de respuesta:** Tarjetas sin correo institucional en descubrimiento; al coincidir devuelve `{ match: true, status: "accepted", chat_channel_id, contact_info }`.
8. **Catálogo de errores:** `400 ERR_VALIDATION_INVALID_FIELDS`, `400 ERR_MATCH_SELF_INTERACTION`, `404 ERR_MATCH_PROFILE_NOT_FOUND`, `409 ERR_MATCH_COOLDOWN_ACTIVE`.
9. **Persistencia PostgreSQL:** `matchmaking_profiles`, `matchmaking_projects`, `matchmaking_interactions`, `skills_catalog`, `profile_skills`, `user_blocks` (`002`..`008`).
10. **Redis:** No utiliza Redis.
11. **Supabase Storage:** No aplica.
12. **Concurrencia e idempotencia:** `PUT /profile/me` reemplaza habilidades dentro de una transacción ACID; `POST /skills` usa `ON CONFLICT (normalized_key)` idempotente; `interact` bloquea el par de perfiles para evitar carreras en likes simultáneos.
13. **Seguridad:** Privacidad por diseño (Ley N.° 29733): el correo `@unsch.edu.pe` jamás viaja en `/matchmaking/profiles` hasta confirmarse `status = 'accepted'`.
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* que Ana da `like` a Bruno sin reciprocidad aún, *cuando* Ana intenta abrir conversación con `origin: "matchmaking"`, *entonces* la API rechaza con `403 ERR_CHAT_MATCH_REQUIRED`.
    - *Dado* el `like` previo de Ana, *cuando* Bruno da `like` al perfil de Ana, *entonces* la interacción pasa a `accepted`, se celebra el match mutuo y ambos pueden conversar en privado.
15. **Casos negativos y de borde:** Interacción consigo mismo (`400`); perfil cerrado (`status = 'closed'`) oculto del descubrimiento; retiro de match (`DELETE /matches/{id}`) revoca nuevos mensajes bajo origen `matchmaking`.
16. **Pruebas vinculadas:** `matchmaking.routes.test.ts`, `matchmaking.extended.routes.test.ts`, `feed_matchmaking.real.test.ts`, caso `1` de `tests/e2e/two-accounts.e2e.test.js` y casos `05–06` de `tests/browser/two-accounts.e2e.test.js`.
17. **Estado en Git:** Implementado y verificado de extremo a extremo (`CUMPLE`).

---

### SDD-06 · Movilidad Compartida Universitaria (`carpooling`)

1. **Propósito:** Coordinar rutas de transporte compartido entre distritos de Ayacucho y la Ciudad Universitaria UNSCH con control transaccional estricto de asientos disponibles.
2. **Actores y permisos:** Cualquier miembro autenticado con términos aceptados puede publicar viajes o solicitar asientos; solo el conductor propietario puede aceptar/rechazar solicitudes, completar o cancelar la ruta; solo el pasajero puede cancelar su propia reserva.
3. **Precondiciones:** `departure_time` futuro al publicar; `available_seats` entre `1` y `8`.
4. **Entradas y validación Zod:** `origin_district`, `destination` (`3..160`), `departure_time` (ISO-8601), `available_seats` (`int 1..8`), `price_soles` (`0..50`), `driver_alias` (`2..60`), `notes` (`<= 500`), UUID estrictos en `route_id`, `passenger_id` y `request_id`.
5. **Reglas de negocio e invariantes:**
   - Un conductor no puede reservar asiento en su propio viaje.
   - Un pasajero solo puede tener una solicitud activa por ruta (`uq_active_carpooling_request`).
   - `available_seats` jamás puede ser `< 0`; al confirmar una reserva se bloquea la fila de la ruta con `SELECT ... FOR UPDATE` y se descuenta `1` asiento en la misma transacción.
6. **Operaciones HTTP:** `GET /api/v1/carpooling`, `POST /api/v1/carpooling`, `GET /api/v1/carpooling/my/trips`, `GET /api/v1/carpooling/my/bookings`, `GET /api/v1/carpooling/{route_id}`, `PATCH /api/v1/carpooling/{route_id}/cancel`, `PATCH /api/v1/carpooling/{route_id}/complete`, `POST /api/v1/carpooling/{route_id}/request`, `PATCH /api/v1/carpooling/{route_id}/confirm`, `PATCH /api/v1/carpooling/{route_id}/reject`, `DELETE /api/v1/carpooling/requests/{request_id}`.
7. **Esquema de respuesta:** Listado de rutas activas con `available_seats` actualizado y detalle de solicitudes/contactos únicamente para las partes confirmadas.
8. **Catálogo de errores:** `400 ERR_CARPOOLING_NO_SEATS`, `400 ERR_CARPOOLING_SELF_REQUEST`, `403 ERR_CARPOOLING_FORBIDDEN`, `404 ERR_CARPOOLING_ROUTE_NOT_FOUND`, `409 ERR_CARPOOLING_DUPLICATE_REQUEST`.
9. **Persistencia PostgreSQL:** `carpooling_routes` (con predicado *sargable* `departure_time >= NOW() - INTERVAL '30 minutes'` aprovechando `idx_carpooling_routes_active_departure`) y `carpooling_requests` (`uq_active_carpooling_request`).
10. **Redis:** No utiliza Redis.
11. **Supabase Storage:** No aplica.
12. **Concurrencia e idempotencia:** Bloqueo pesimista de fila `SELECT ... FOR UPDATE` sobre `carpooling_routes` y `carpooling_requests` durante `confirmBookingTransaction`, impidiendo sobreventa bajo confirmaciones concurrentes del último asiento.
13. **Seguridad:** Verificación de propiedad `route.driver_id === req.user.userId` antes de mutar estado de viaje o solicitudes.
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* un viaje con `available_seats = 1` y solicitudes pendientes de Bruno y Carla, *cuando* Ana confirma a Bruno, *entonces* `available_seats` pasa a `0` y cualquier intento posterior o simultáneo de confirmar a Carla es rechazado con `400 ERR_CARPOOLING_NO_SEATS` y `ROLLBACK`.
15. **Casos negativos y de borde:** Conductor solicitando su propio viaje (`400`); doble solicitud del mismo pasajero (`409`); cancelación de reserva confirmada restituye el asiento si la ruta sigue activa.
16. **Pruebas vinculadas:** `carpooling.routes.test.ts`, `carpooling.extended.routes.test.ts`, `carpooling.real.test.ts`, caso `5` de `tests/e2e/two-accounts.e2e.test.js` y caso `11` de `tests/browser/two-accounts.e2e.test.js`.
17. **Estado en Git:** Implementado completo (API + UI real conectada, `CUMPLE`).

---

### SDD-07 · Salud Operativa, Observabilidad y Contrato OpenAPI (`health`, `docs`)

1. **Propósito:** Exponer sondas deterministas de vida, disponibilidad de dependencias y telemetría de caché, junto con la especificación OpenAPI 3.0.3 verificada automáticamente.
2. **Actores y permisos:** Orquestadores (Render healthcheck, CI, operadores) y desarrolladores vía Swagger UI.
3. **Precondiciones:** Proceso Express inicializado (`createApp`).
4. **Entradas y validación Zod:** Rutas `GET` sin cuerpo; esquema `HealthCacheResponse` registrado en OpenAPI.
5. **Reglas de negocio e invariantes:**
   - `/health/live` responde `200 { status: "ok" }` sin tocar red ni bases de datos.
   - `/health/ready` verifica PostgreSQL (`SELECT 1`) y estado del módulo Radar/Feed: devuelve `503` si PostgreSQL cae y `200 { status: "degraded" }` si falla un upstream no crítico de Radar, evitando reinicios en cascada.
   - `/health/cache` informa driver (`redis`|`noop`), `enabled`, `connected`, `circuitOpen`, `ttlSeconds` y métricas acumuladas (`hits`, `misses`, `sets`, `invalidations`, `errors`, `bypasses`, `coalesced`).
6. **Operaciones HTTP:** `GET /health/live`, `GET /health/ready`, `GET /health/cache`, `GET /api/openapi.json`, `GET /api/docs/`.
7. **Esquema de respuesta:** JSON estructurado con `Cache-Control: no-store` en sondas dinámicas.
8. **Catálogo de errores:** `503` en `/health/ready` cuando `database: "down"`.
9. **Persistencia PostgreSQL:** Solo `SELECT 1` de verificación en `/health/ready`.
10. **Redis:** `PING` indirecto en `/health/ready` y lectura de estado sin comandos extra en `/health/cache`.
11. **Supabase Storage:** No se sondea en cada healthcheck para no consumir cuota.
12. **Concurrencia e idempotencia:** Operaciones `GET` puras y sin estado mutable.
13. **Seguridad:** Ninguna sonda expone variables de entorno, URLs de conexión ni secretos; trazabilidad por `x-request-id` en cada respuesta.
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* el árbol de rutas de `apps/api`, *cuando* se ejecuta `npm run openapi:validate`, *entonces* valida que las **57 rutas y 72 operaciones HTTP** coinciden exactamente con `docs/api/openapi.json`.
15. **Casos negativos y de borde:** PostgreSQL inalcanzable (`503` en `< 5 s`); caché deshabilitada (`CACHE_ENABLED=false` → `/health/cache` responde `200` con `driver: "noop"`).
16. **Pruebas vinculadas:** `health.routes.test.ts`, `openapi.test.ts`, `logging.middleware.test.ts`, `npm run openapi:validate`.
17. **Estado en Git:** Implementado y actualizado a `57` rutas / `72` operaciones (`CUMPLE`).

---

### SDD-08 · Mensajería Privada Contextualizada y Tiempo Real (`chat`, `/ws/chat`)

1. **Propósito:** Proveer comunicación privada 1 a 1 persistente y en tiempo real entre miembros de la UNSCH, gobernada por permisos contextuales según el origen de la conversación (`profile`, `matchmaking`, `marketplace`, `carpooling`).
2. **Actores y permisos:** Exclusivamente los **2 participantes** registrados en `conversation_participants` (con términos aceptados y sin bloqueo mutuo en `user_blocks`). Cualquier tercer usuario recibe `403 ERR_CHAT_FORBIDDEN`.
3. **Precondiciones:** Para `origin = "matchmaking"`, debe existir un match en estado `accepted` entre ambos usuarios; para `marketplace` o `carpooling`, la referencia asociada debe existir.
4. **Entradas y validación Zod:** Apertura (`peer_user_id: uuid`, `origin`, `reference_id?`, `intro_message? 1..2000`); envío (`body: 1..2000`, `client_message_id?: 4..64`); historial con cursores (`before_created_at`/`before_id` o `after_created_at`/`after_id`, `limit 1..100`); moderación (`reason` en reporte).
5. **Reglas de negocio e invariantes:**
   - **Unicidad de hilo por par de usuarios:** Dos usuarios comparten un único registro `conversations` canónico (`user_low_id < user_high_id`), acumulando contextos autorizados en `conversation_contexts`.
   - **Persistencia antes de confirmación (*Persist-Before-Ack*):** Ningún mensaje WebSocket recibe `message.ack` ni se difunde por `message.new` antes de confirmarse el `INSERT` en PostgreSQL.
   - **Revocación granular:** Si un match se retira (`unmatch`), el contexto `matchmaking` queda revocado, pero si ambos usuarios tienen otro contexto válido activo (por ejemplo, una transacción de `marketplace`), este se evalúa independientemente; un bloqueo (`block`) corta toda comunicación entre el par.
6. **Operaciones HTTP y WebSocket:**
   - REST (`8` operaciones): `GET /api/v1/chat/conversations`, `POST /api/v1/chat/conversations`, `GET /api/v1/chat/conversations/{id}`, `GET /api/v1/chat/conversations/{id}/messages`, `POST /api/v1/chat/conversations/{id}/messages`, `POST /api/v1/chat/conversations/{id}/read`, `POST /api/v1/chat/users/{userId}/block`, `DELETE /api/v1/chat/users/{userId}/block`, `POST /api/v1/chat/conversations/{id}/report`.
   - WebSocket (`/ws/chat`): `auth`, `subscribe`, `unsubscribe`, `message.send` → `auth.ok`, `subscribed`, `message.ack`, `message.new`, `conversation.read`, `error` (detalle en [`../api/websocket-chat.md`](../api/websocket-chat.md)).
7. **Esquema de respuesta:** Mensajes `{ id, conversation_id, sender_id, body, client_message_id, created_at }` y metadatos de no leídos (`unread_count`, `last_read_at`).
8. **Catálogo de errores:** `400 ERR_CHAT_SELF_CONVERSATION`, `403 ERR_CHAT_FORBIDDEN`, `403 ERR_CHAT_MATCH_REQUIRED`, `403 ERR_CHAT_BLOCKED`, `404 ERR_CHAT_NOT_FOUND`, WebSocket close `4401` / `4403` y `ERR_WS_RATE_LIMIT`.
9. **Persistencia PostgreSQL:** Tablas `conversations`, `conversation_participants`, `conversation_contexts`, `chat_messages`, `user_blocks`, `chat_reports` (`008_chat_and_matchmaking_real.sql`), índice compuesto `(conversation_id, created_at DESC, id DESC)` e índice único parcial `(conversation_id, sender_id, client_message_id)`.
10. **Redis:** No almacena mensajes ni sesiones WS en Redis (`ChatRealtimeHub` opera en memoria del proceso para preservar la cuota de Upstash en instancia única).
11. **Supabase Storage:** No aplica (v1 soporta texto plano 1 a 1 sin adjuntos en chat).
12. **Concurrencia e idempotencia:** `ON CONFLICT` sobre `(user_low_id, user_high_id)` al abrir conversaciones simultáneas y sobre `(conversation_id, sender_id, client_message_id)` al reintentar mensajes tras corte de red (`deduplicated: true`).
13. **Seguridad:** Prohibición de JWT en query string WebSocket; validación de `Origin`; expiración activa del socket al vencer `exp` del JWT (`4401`); límite de `16 KiB` por trama y `40 msg/min` por socket.
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* un match confirmado entre Ana y Bruno con ambos conectados a `/ws/chat`, *cuando* Bruno envía `message.send`, *entonces* PostgreSQL persiste el mensaje, Bruno recibe `message.ack` y Ana recibe `message.new` en tiempo real sin recargar.
    - *Dado* la conversación privada entre Ana y Bruno, *cuando* Carla (tercera cuenta autenticada) intenta leer o publicar en ese `conversation_id`, *entonces* recibe `403 ERR_CHAT_FORBIDDEN`.
15. **Casos negativos y de borde:** Socket sin `auth` en `5 s` cerrado con `4401`; reconexión tras caída recupera mensajes faltantes vía cursor `after_created_at` + `after_id`; reenvío con igual `client_message_id` no duplica fila.
16. **Pruebas vinculadas:** `chat.routes.test.ts`, `chat.ws.test.ts`, caso `1` de `tests/e2e/two-accounts.e2e.test.js` y casos `06`, `07` y `12` de `tests/browser/two-accounts.e2e.test.js`.
17. **Estado en Git:** Implementado en `008`..`2577b8a` y especificado integralmente en `SDD-08` (`CUMPLE`).

---

### SDD-09 · Marketplace Sancristobalino (`marketplace`)

1. **Propósito:** Facilitar la compraventa responsable y el trueque académico (libros, calculadoras, componentes electrónicos, material de laboratorio) dentro del campus UNSCH con fotografías reales y contacto directo por chat.
2. **Actores y permisos:** Cualquier miembro autenticado con términos aceptados puede listar, filtrar, publicar, guardar favoritos y reportar publicaciones; solo el vendedor propietario puede editar (`PATCH`), cambiar estado (`active|reserved|sold`) o retirar (`DELETE`) su artículo.
3. **Precondiciones:** Si el artículo incluye imágenes (`media_ids`), deben estar confirmadas (`ready`) con propósito `marketplace_image`.
4. **Entradas y validación Zod:** `title` (`4..140`), `description` (`10..2000`), `category` (catálogo cerrado), `condition` (`new|like_new|good|fair`), `is_barter` (`boolean`), `price_cents` (`0` si es trueque puros o entero `0..5000000` en `PEN`), `delivery_location` (`3..140`), `media_ids` (`0..4` UUID).
5. **Reglas de negocio e invariantes:**
   - Si `is_barter = false`, `price_cents` debe ser `> 0`; los importes se almacenan en **céntimos enteros (`INTEGER`)** para evitar errores de redondeo en coma flotante.
   - El contacto entre comprador y vendedor abre una conversación privada con `origin: "marketplace"` y `reference_id: listing_id`, sin exigir match previo en Matchmaking.
6. **Operaciones HTTP:** `GET /api/v1/marketplace`, `POST /api/v1/marketplace`, `GET /api/v1/marketplace/favorites`, `GET /api/v1/marketplace/{id}`, `PATCH /api/v1/marketplace/{id}`, `DELETE /api/v1/marketplace/{id}`, `POST /api/v1/marketplace/{id}/favorite`, `POST /api/v1/marketplace/{id}/report`.
7. **Esquema de respuesta:** Tarjetas con precio en céntimos, moneda `PEN`, estado, datos básicos del vendedor, bandera `favorited_by_me` y arreglo `media` con URLs firmadas.
8. **Catálogo de errores:** `400 ERR_MARKETPLACE_INVALID_PRICE`, `403 ERR_MARKETPLACE_FORBIDDEN`, `404 ERR_MARKETPLACE_NOT_FOUND`.
9. **Persistencia PostgreSQL:** Tablas `marketplace_listings`, `marketplace_listing_media`, `marketplace_favorites`, `marketplace_reports` (`010_marketplace_wiki_carpooling_real.sql`), índices por `(status, category, created_at DESC)` y búsqueda textual.
10. **Redis:** No utiliza Redis.
11. **Supabase Storage:** Imágenes WebP en bucket privado `social-unsch-media` bajo prefijo `marketplace/`.
12. **Concurrencia e idempotencia:** Alternancia transaccional de favoritos sobre clave primaria `(listing_id, user_id)` y reporte único/acumulado controlado.
13. **Seguridad:** Verificación de propiedad del vendedor en edición/borrado y validación de pertenencia de `media_ids` antes de asociarlos al anuncio.
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* que Ana publica una calculadora a `S/ 45,00` (`4500` céntimos), *cuando* Bruno consulta `/marketplace` y pulsa «Contactar por Chat», *entonces* visualiza el artículo persistido en PostgreSQL y abre un hilo privado contextualizado con Ana.
15. **Casos negativos y de borde:** Venta no-trueque con precio `0` rechazada (`400`); intento de Bruno de editar o borrar el anuncio de Ana rechazado (`403`); anuncio eliminado (`deleted`) desaparece del catálogo activo.
16. **Pruebas vinculadas:** `marketplace.routes.test.ts`, caso `3` de `tests/e2e/two-accounts.e2e.test.js` y caso `09` de `tests/browser/two-accounts.e2e.test.js`.
17. **Estado en Git:** Implementado en `010`..`2577b8a` y formalizado en `SDD-09` (`CUMPLE`).

---

### SDD-10 · Wiki-Banco de Archivos Académicos y Economía de Créditos (`wiki`)

1. **Propósito:** Fomentar el intercambio recíproco de apuntes, guías, sílabos y exámenes pasados en formato PDF mediante una economía auditable de créditos académicos.
2. **Actores y permisos:** Miembros autenticados con términos aceptados; el autor puede descargar siempre su propio documento sin costo y eliminarlo (`DELETE`).
3. **Precondiciones:** Documento PDF previamente reservado y verificado por *magic bytes* (`%PDF-`) en `media` con propósito `wiki_document` (`<= 10 MiB`).
4. **Entradas y validación Zod:** `title` (`4..180`), `course_name` (`2..120`), `academic_cycle` (`1..14` opcional), `school_id` (`int > 0` opcional), `document_type` (`notes|exam|syllabus|guide|paper`), `semester_tag` (`<= 20`), `description` (`<= 1000`), `media_id` (`uuid`).
5. **Reglas de negocio e invariantes:**
   - **Aporte verificado (`POST /wiki/files`):** Otorga **`+2` créditos** al autor en la misma transacción en que se registra el recurso y el asiento en `wiki_credits_log`.
   - **Descarga por terceros (`POST /wiki/files/{id}/download`):** Si el usuario no es el autor y no ha descargado ese archivo previamente, requiere `credits_balance >= 1`, descuenta **`-1` crédito**, registra el asiento en `wiki_credits_log` y `file_downloads`, e incrementa `downloads_count`.
   - **Idempotencia de redescarga:** Si el estudiante ya descargó ese mismo archivo anteriormente, las descargas subsecuentes cuestan **`0` créditos** y emiten una nueva URL firmada temporal sin doble cobro.
6. **Operaciones HTTP:** `GET /api/v1/wiki/files`, `POST /api/v1/wiki/files`, `GET /api/v1/wiki/me/balance`, `GET /api/v1/wiki/files/{id}`, `DELETE /api/v1/wiki/files/{id}`, `POST /api/v1/wiki/files/{id}/download`, `POST /api/v1/wiki/files/{id}/report`.
7. **Esquema de respuesta:** Metadatos del archivo, escuela/curso, `credits_balance` actual del usuario y `{ download_url, charged_credits, balance }` al autorizar descarga.
8. **Catálogo de errores:** `400 ERR_WIKI_INVALID_MEDIA`, `402 ERR_WIKI_INSUFFICIENT_CREDITS`, `403 ERR_WIKI_FORBIDDEN`, `404 ERR_WIKI_FILE_NOT_FOUND`, `409 ERR_WIKI_DUPLICATE_MEDIA`.
9. **Persistencia PostgreSQL:** Tablas `academic_files`, `file_downloads`, `wiki_credits_log`, `wiki_file_reports` y columna `users.credits_balance` (`CHECK (credits_balance >= 0)`).
10. **Redis:** No utiliza Redis.
11. **Supabase Storage:** Bucket privado dedicado `social-unsch-wiki`; los navegadores jamás acceden directamente a Supabase sin pasar por la validación transaccional de créditos y firma temporal de la API.
12. **Concurrencia e idempotencia:** `SELECT credits_balance FROM users WHERE id = $1 FOR UPDATE` serializa descargas simultáneas de una misma cuenta, impidiendo saldos negativos o doble cobro ante clics concurrentes (`UNIQUE (file_id, user_id)` en `file_downloads`).
13. **Seguridad:** Validación de cabecera binaria `%PDF-`; prohibición de ejecutables/scripts; URLs de descarga firmadas con HMAC-SHA256 y expiración corta.
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* Bruno con `0` créditos, *cuando* invoca `POST /api/v1/wiki/files/{id}/download` sobre el PDF de Ana, *entonces* recibe `402 ERR_WIKI_INSUFFICIENT_CREDITS` y no obtiene URL firmada.
    - *Dado* que Bruno sube un PDF propio (`+2 cr`), *cuando* descarga el PDF de Ana por primera vez, *entonces* su saldo queda en `1 cr` y obtiene el PDF exacto; al volver a descargarlo, su saldo permanece en `1 cr` (`charged_credits: 0`).
15. **Casos negativos y de borde:** Reutilización del mismo `media_id` en dos registros Wiki (`409`); archivo con extensión `.pdf` pero contenido no PDF rechazado en `media` (`400`); autor descargando su propio aporte (`0 cr`).
16. **Pruebas vinculadas:** `wiki.routes.test.ts`, caso `4` de `tests/e2e/two-accounts.e2e.test.js` y caso `10` de `tests/browser/two-accounts.e2e.test.js`.
17. **Estado en Git:** Implementado en `010`..`2577b8a` y formalizado en `SDD-10` (`CUMPLE`).

---

### SDD-11 · Almacenamiento Binario Compartido, Cuotas y URLs Firmadas (`media`, Supabase Storage)

1. **Propósito:** Gestionar de forma segura y ahorrativa la reserva, inspección binaria, almacenamiento en buckets privados y entrega autenticada/firmada de imágenes (`feed`, `marketplace`) y documentos PDF (`wiki-files`) dentro del límite gratuito de **1 GB en Supabase Storage**.
2. **Actores y permisos:** Reserva y subida requieren usuario autenticado con términos aceptados y propiedad sobre el `mediaId`; la lectura `/api/v1/media/{id}/file` exige firma HMAC-SHA256 vigente (`exp` + `sig`), bloqueando el acceso directo a documentos de `wiki_document` salvo emisión explícita tras validar créditos.
3. **Precondiciones:** Proveedor `StorageProvider` configurado (`SupabaseStorageProvider` en producción/E2E contra buckets privados `social-unsch-media` y `social-unsch-wiki`, o `MemoryStorageProvider` en pruebas unitarias rápidas).
4. **Entradas y validación Zod:** `POST /media/reserve`: `purpose` (`feed_image|marketplace_image|wiki_document`), `original_filename` (`1..180`), `declared_size_bytes` (`<= 1 048 576` B / `1 MiB` para imágenes ya optimizadas; `<= 10 485 760` B / `10 MiB` para PDFs).
5. **Reglas de negocio e invariantes:**
   - **Flujo en dos fases:** `1)` Reserva de cuota y clave de objeto (`status = 'reserved'`); `2)` Subida binaria `PUT /media/{id}/content` con inspección de **bytes mágicos reales** (`RIFF....WEBP`, `89 50 4E 47` PNG, `FF D8 FF` JPEG o `25 50 44 46 2D` PDF), cálculo de `sha256_hash`, extracción de dimensiones y transición a `status = 'ready'`.
   - **Cuotas por usuario y globales:** Control en PostgreSQL del volumen diario/total por estudiante para impedir que una sola cuenta agote el `1 GB` gratuito.
   - **Optimización previa en cliente:** `apps/web` comprime imágenes mediante `Canvas → WebP` (`<= 1600 px`, calidad `0,80`, reducción medida del `-99,45 %`) antes de llamar a `/media/reserve`.
6. **Operaciones HTTP:** `POST /api/v1/media/reserve`, `PUT /api/v1/media/{id}/content`, `GET /api/v1/media/{id}/file`, `DELETE /api/v1/media/{id}`.
7. **Esquema de respuesta:** `{ id, purpose, mime_type, size_bytes, width, height, sha256_hash, status, url }`.
8. **Catálogo de errores:** `400 ERR_MEDIA_UNSUPPORTED_FORMAT`, `400 ERR_MEDIA_SIZE_EXCEEDED`, `403 ERR_MEDIA_FORBIDDEN`, `403 ERR_MEDIA_INVALID_SIGNATURE`, `404 ERR_MEDIA_NOT_FOUND`, `413 ERR_MEDIA_QUOTA_EXCEEDED`.
9. **Persistencia PostgreSQL:** Tabla `media_objects` (`009_media_storage.sql`) con índices por `(owner_id, created_at)` y `(status, created_at)`.
10. **Redis:** No utiliza Redis.
11. **Supabase Storage:** Buckets **privados** (`public: false`) `social-unsch-media` y `social-unsch-wiki` consumidos exclusivamente por el backend con `SUPABASE_SERVICE_ROLE_KEY`; acceso anónimo o con `anon_key` es rechazado (`400/403`).
12. **Concurrencia e idempotencia:** Transición atómica `reserved → ready` bloqueando el registro `media_objects`; si falla la escritura en Supabase Storage, el registro no pasa a `ready` y no puede vincularse a publicaciones.
13. **Seguridad:** Inspección de *magic bytes* (ignora `Content-Type` o extensión falsificada); cabeceras `Content-Security-Policy: default-src 'none'`, `X-Content-Type-Options: nosniff` y `Content-Disposition` seguro al servir binarios; firmas temporales HMAC-SHA256 con `MEDIA_SIGNING_SECRET`.
14. **Criterios de aceptación (*Dado / Cuando / Entonces*):**
    - *Dado* un archivo ejecutable o texto renombrado como `foto.webp`, *cuando* se envía a `PUT /api/v1/media/{id}/content`, *entonces* el inspector de bytes mágicos rechaza con `400 ERR_MEDIA_UNSUPPORTED_FORMAT` sin persistir objeto válido.
    - *Dado* un objeto almacenado en `social-unsch-media`, *cuando* un cliente intenta leerlo directamente en Supabase Storage sin `service_role` o con firma expirada en `/media/{id}/file`, *entonces* recibe `>= 400 / 403`.
15. **Casos negativos y de borde:** Imagen `> 1 MiB` tras cliente o PDF `> 10 MiB` rechazados (`400/413`); intento de subir contenido a una reserva de otro usuario (`403`); firma URL adulterada en 1 carácter (`403`).
16. **Pruebas vinculadas:** `media.inspector.test.ts`, `media.routes.test.ts`, `supabase.storage.test.ts`, `image-optimizer.test.ts`, casos `0`, `2` y `4` de `tests/e2e/two-accounts.e2e.test.js` y casos `08` y `10` de `tests/browser/two-accounts.e2e.test.js`.
17. **Estado en Git:** Implementado en `009`..`2577b8a` y formalizado en `SDD-11` (`CUMPLE`).

---

## 4. Módulos de alcance exclusivamente local en navegador (No reclamados como SDD de backend)

| Ruta en `apps/web` | Rol funcional | Persistencia real | Señalización en UI |
|---|---|---|---|
| `/settings` | Preferencias visuales y privacidad local | `localStorage` (lee escuelas desde `SDD-02`) | `PrototypeNotice` visible |
| `/jobs` | Bolsa de prácticas y convocatorias demostrativas | Catálogo estático local + guardados en `localStorage` | `PrototypeNotice` visible |
| `/moderation` | Simulación de cola de moderación administrativa | `localStorage` | `PrototypeNotice` visible |

---

## 5. Matriz de trazabilidad integral SDD (`SDD-01` .. `SDD-11`)

| ID SDD | Dominio / Módulo | Rutas OpenAPI / WS | Migraciones SQL / Almacén | Suite Unitaria / Integración | Suite Real / E2E / Navegador |
|---|---|---|---|---|---|
| `SDD-01` | `auth` + `users` | `4` rutas HTTP | `001`..`005` (`users`) | `auth.*.test.ts`, `users.routes.test.ts` | `auth.real.test.ts`, `journeys.e2e`, `two-accounts` (`01–02`) |
| `SDD-02` | `catalogs` + caché | `2` rutas + `/health/cache` | `002` (`faculties`, `schools`, `pavilions`) + Redis | `cache.provider.test.ts`, `catalogs.*.test.ts` | `catalogs.real.test.ts`, `catalogs.cache.real.test.ts`, k6 caché |
| `SDD-03` | `radar` (`local`/`proxy`) | `2` rutas HTTP | Redis `radar:*` (`TTL 900 s`, Lua) | `packages/radar-domain`, `apps/radar` | `radar.real.test.ts`, `radar.e2e.test.js`, `two-accounts` (`04`) |
| `SDD-04` | `feed` (`local`/`proxy`) | `7` rutas (`9` ops) | `001`..`011` (`feed_posts*`, índice `011`) | `packages/feed-domain`, `apps/feed`, `feed.social.*` | `feed.pool.real`, `feed.e2e.test.js`, `two-accounts` (`03`, `08`) |
| `SDD-05` | `matchmaking` | `9` rutas (`11` ops) | `002`..`008` (`matchmaking_*`, `skills_catalog`) | `matchmaking.routes.test.ts`, `matchmaking.extended.*` | `feed_matchmaking.real`, `two-accounts` HTTP & Browser (`05–06`) |
| `SDD-06` | `carpooling` | `11` rutas (`12` ops) | `003`..`010` (`carpooling_routes`, `requests`) | `carpooling.routes.test.ts`, `carpooling.extended.*` | `carpooling.real.test.ts`, `two-accounts` HTTP & Browser (`11`) |
| `SDD-07` | `health` + `openapi` | `4` rutas (`4` ops) + Swagger | `SELECT 1` PG + `PING`/estado Redis | `health.routes.test.ts`, `openapi.test.ts` | `npm run openapi:validate`, sonda DNS/CDN |
| `SDD-08` | `chat` + `/ws/chat` | `7` rutas (`9` ops) + WS | `008` (`conversations*`, `chat_messages`, `blocks`) | `chat.routes.test.ts`, `chat.ws.test.ts` | `two-accounts` HTTP (`1`) & Browser (`06`, `07`, `12`) |
| `SDD-09` | `marketplace` | `6` rutas (`8` ops) | `010` (`marketplace_listings*`, `favorites`) | `marketplace.routes.test.ts` | `two-accounts` HTTP (`3`) & Browser (`09`) |
| `SDD-10` | `wiki-files` | `6` rutas (`7` ops) | `004`..`010` (`academic_files`, `wiki_credits_log`) | `wiki.routes.test.ts` | `two-accounts` HTTP (`4`) & Browser (`10`) |
| `SDD-11` | `media` + Storage | `4` rutas (`4` ops) | `009` (`media_objects`) + Supabase Storage | `media.*.test.ts`, `supabase.storage.test.ts`, `image-optimizer` | `two-accounts` HTTP (`0`, `2`, `4`) & Browser (`08`, `10`) |

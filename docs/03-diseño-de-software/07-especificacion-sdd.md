# Especificación de Diseño de Software (SDD) — Funcionalidades Implementadas

Este documento consolida la especificación funcional y técnica (*Software Design Description*) de cada módulo implementado y verificado en **SOCIAL-UNSCH**, alineando contratos HTTP ([openapi.json](../api/openapi.json)), reglas de negocio, comportamiento de PostgreSQL y caché Redis, patrones/SOLID aplicados y pruebas automatizadas.

---

## 1. Arquitectura y patrones transversales

- **Estilo:** Monolito modular en producción ([ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md): `RADAR_MODE=local`, `FEED_MODE=local`) con dos dominios desacoplados en paquetes compartidos (`@social-unsch/radar-domain`, `@social-unsch/feed-domain`) capaces de ejecutarse en local o como servicios HTTP independientes (`apps/radar`, `apps/feed`) en desarrollo, pruebas reales y CI.
- **Enfoque por capas:** `Rutas → Validadores Zod / Middlewares → Controladores → Servicios de dominio → Repositorios / Clientes Redis/PG`, con inyección explícita de dependencias en [composition.ts](../../apps/api/src/composition.ts).
- **Principios SOLID y patrones:**
  - **SRP / DIP:** Puertos e interfaces sin acoplamiento a infraestructura (`RadarRedisPort`, `FeedRepositoryPort`); validación de entradas en bordes HTTP con `Zod` y `@social-unsch/contracts`.
  - **Strategy / Adapter:** Selección transparente en tiempo de arranque entre adaptadores locales y clientes proxy HTTP (`local` vs `proxy`) sin alterar rutas públicas ni contratos JSON.
  - **Guardas transversales:** `requireAuth` (JWT + `jti`), `requireTermsAccepted` (`403 ERR_TERMS_NOT_ACCEPTED`), `rate-limit.middleware.ts` (`429 ERR_RATE_LIMIT_EXCEEDED` con `TRUST_PROXY=1`), Helmet, CORS por lista permitida y `errorMiddleware` sin exposición de trazas ni credenciales.

---

## 2. Especificación por capacidad implementada

### SDD-01 · Autenticación, registro y términos (`auth`, `users`)

- **Endpoints OpenAPI:** `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/auth/profile-me`, `PATCH /api/v1/users/accept-terms`.
- **Criterios de aceptación:**
  1. Solo correos institucionales `@unsch.edu.pe` normalizados (`.trim().toLowerCase()`) y roles públicos permitidos (`student`, `alumni`, `faculty`), rechazando roles privilegiados con `400`.
  2. Contraseña hasheada con `bcrypt`; duplicados detectados por búsqueda insensible a mayúsculas y restricción única de PostgreSQL (`23505` → `400 ERR_AUTH_EMAIL_EXISTS`).
  3. Protección contra fuerza bruta mediante limitador acotado en memoria por IP (`429`, `Retry-After`) respetando `TRUST_PROXY=1`.
  4. Al aceptar términos en `PATCH /api/v1/users/accept-terms`, PostgreSQL actualiza `terms_accepted = true` y la API emite un nuevo JWT (`access_token`) con el claim actualizado.
- **Persistencia:** Tabla `users` en PostgreSQL (`DB_POOL_MAX=15`, consulta `LOWER(email)`), índice único por correo y restricción `chk_users_institutional_email`.
- **Tareas y verificación:** `auth.validators.test.ts`, `auth.service.test.ts`, `auth.routes.test.ts`, `users.routes.test.ts`, `rate-limit.middleware.test.ts`, `auth.real.test.ts` (PG real) y trayectos 1–2 en `tests/browser/journeys.e2e.test.js`.

### SDD-02 · Catálogos institucionales (`catalogs`)

- **Endpoints OpenAPI:** `GET /api/v1/catalogs`, `GET /api/v1/catalogs/schools`.
- **Criterios de aceptación:**
  1. Rutas públicas de solo lectura que retornan facultades, escuelas profesionales y pabellones con IDs estables cargados mediante `npm run db:catalogs`.
  2. Errores inesperados de base de datos devuelven `500` controlado con `ERR_SERVER_INTERNAL_ERROR` sin exponer SQL ni credenciales.
- **Persistencia:** Tablas `faculties` (9), `professional_schools` (31) y `campus_pavilions` (15) en PostgreSQL.
- **Tareas y verificación:** `catalogs.routes.test.ts`, `catalogs.real.test.ts`, carga inicial en registro del navegador (`tests/browser/journeys.e2e.test.js`).

### SDD-03 · Campus Radar y estrategia de caché Redis (`radar`)

- **Endpoints OpenAPI:** `GET /api/v1/radar/status`, `POST /api/v1/radar/report`.
- **Comportamiento de caché Redis (estrategia y mitigación de cuota):**
  - El estado del radar no consulta PostgreSQL en tiempo de lectura: se almacena exclusivamente en **Upstash Redis** con estructuras por nodo (`radar:votes:<node>:<status>` y conjuntos de usuarios votantes) bajo **TTL de 900 segundos (15 minutos)**.
  - Las escrituras ejecutan un script/operación atómica en Redis que garantiza **idempotencia por usuario en la ventana** (un voto por usuario y estado) y **consenso a partir de 3 usuarios distintos**, tras lo cual promueve el estado vigente del nodo sin condiciones de carrera.
  - Las lecturas (`GET /radar/status`) usan *pipelines* de Redis (`PING`/lectura en lote) minimizando viajes de red (*round-trips*) y comandos consumidos de la cuota gratuita (500 000 comandos/mes).
  - La limitación de tasa en `POST /radar/report` se ejecuta en **memoria del proceso API** (`rate-limit.middleware.ts`) por `user_id` verificado del JWT precisamente para **evitar consumo adicional de comandos en Upstash**.
- **Criterios de aceptación:** Rechazo estricto de `status` decimal o no entero y nodos fuera de catálogo (`400`), ignorar cabeceras `x-user-id` falsificadas, rechazo `403` sin términos aceptados, consenso atómico ante concurrencia y paridad completa entre `RADAR_MODE=local` y `RADAR_MODE=proxy`.
- **Tareas y verificación:** `packages/radar-domain` (100 % cobertura), `apps/radar` (12 suites), `radar.real.test.ts` (Redis 7 real), `radar.e2e.test.js` (14 casos incl. Redis caído/pausado y `504`), trayecto 4 en navegador real.

### SDD-04 · Feed académico (`feed`)

- **Endpoints OpenAPI:** `GET /api/v1/feed`, `POST /api/v1/feed`.
- **Criterios de aceptación:**
  1. Creación autenticada con términos aceptados, validación estricta de `content` (cadena de 1–2000 caracteres) y enteros positivos en `faculty_id`, `school_id`, `page` y `limit` (`max 50`), evitando `500` ante decimales o tipos inválidos.
  2. Sanitización XSS antes de persistir/exponer y trazabilidad mediante `x-request-id`.
  3. Paginación y filtrado opcional por facultad (`faculty_id`) o escuela (`school_id`), devolviendo metadatos del autor desde `users`.
- **Comportamiento de base de datos:** Consultas parametrizadas sobre `feed_posts JOIN users` en PostgreSQL; el servicio independiente `apps/feed` usa pool dedicado `createFeedPool(max=10)` y verifica `SELECT 1` en `/health/ready`, funcionando incluso con rol restringido (`SELECT/INSERT feed_posts` + `SELECT` parcial sobre `users`).
- **Tareas y verificación:** `packages/feed-domain` (4 suites, 100 % líneas/funciones), `apps/feed` (5 suites + `feed.pool.real.test.ts`), `feed_matchmaking.real.test.ts`, `feed.e2e.test.js` (16 casos incl. 10 escrituras concurrentes y permisos mínimos), trayecto 3 en navegador real.

### SDD-05 · Emparejamiento académico (`matchmaking`)

- **Endpoints OpenAPI:** `POST /api/v1/matchmaking/score`, `GET /api/v1/matchmaking/profiles`, `POST /api/v1/matchmaking/interact`.
- **Criterios de aceptación:**
  1. Excluye el perfil propio y descarta perfiles con enfriamiento activo de 30 días o interacción aceptada/pendiente según la máquina de estados.
  2. La transición `pending → accepted` por doble interés revela información de contacto únicamente entre las partes con coincidencia aceptada.
  3. Cálculo de afinidad por porcentaje de habilidades coincidentes (`alta >= 75`, `media >= 40`).
- **Persistencia:** Transacciones ACID en PostgreSQL sobre `matchmaking_profiles`, `matchmaking_projects` y `matchmaking_interactions`.
- **Tareas y verificación:** `matchmaking.validators.ts`, pruebas de rutas/servicio y `feed_matchmaking.real.test.ts` en PostgreSQL real.

### SDD-06 · Viajes compartidos (`carpooling`)

- **Endpoints OpenAPI:** `GET /api/v1/carpooling`, `POST /api/v1/carpooling/{route_id}/request`, `PATCH /api/v1/carpooling/{route_id}/confirm`.
- **Criterios de aceptación:**
  1. Validación estricta de UUID en `route_id` y `passenger_id` (`400`, nunca `500`).
  2. Un conductor no puede solicitar asiento en su propia ruta; un pasajero solo mantiene una solicitud activa por ruta garantizada por el índice parcial `uq_active_carpooling_request`.
  3. Solo el dueño de la ruta confirma solicitudes dentro de una transacción con bloqueo de fila (`SELECT ... FOR UPDATE`), descontando `available_seats` sin permitir saldos negativos y revelando datos de contacto solo al confirmar.
- **Persistencia:** `carpooling_routes` y `carpooling_requests` en PostgreSQL con restricciones de integridad e índice único parcial (`005_canonical_extensions.sql`).
- **Tareas y verificación:** `carpooling.validators.ts`, `carpooling.routes.test.ts`, `carpooling.real.test.ts` (concurrencia de último asiento y solicitud duplicada).

### SDD-07 · Salud, observabilidad y OpenAPI (`/health/*`, `/api/docs`, `/api/openapi.json`)

- **Endpoints OpenAPI:** `GET /health/live`, `GET /health/ready`, `GET /api/openapi.json`, más Swagger UI en `GET /api/docs/`.
- **Criterios de aceptación:**
  1. `/health/live` responde `200` sin dependencias externas; `/health/ready` comprueba PostgreSQL y modo activo de Radar/Feed con tiempos límite acotados (`503` si cae PostgreSQL, `200 degraded` si falla solo el proxy externo de Radar/Feed sin tumbar el resto de la API).
  2. Especificación generada desde una fuente única (`Zod` + `contracts`) y verificada automáticamente contra las rutas montadas en Express (`npm run openapi:validate` + `openapi.test.ts`).

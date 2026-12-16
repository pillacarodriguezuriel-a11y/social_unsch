# 13 · Banco de Preguntas y Respuestas para la Defensa Técnica (28 Preguntas)

**Criterio evaluado:** `16. Presentación y Dominio del Tema`.

Todas las respuestas siguientes están fundamentadas estrictamente en el código real, los contratos verificados y las mediciones reproducibles del repositorio **SOCIAL-UNSCH**.

---

### 1. ¿Qué estilo arquitectónico utiliza realmente SOCIAL-UNSCH?
Utiliza un **Monolito Modular con Fronteras Verificadas Automáticamente y Dominios Extraídos Selectivamente**. En producción opera como dos contenedores de aplicación desplegados (`apps/web` estático en Vercel Edge CDN y `apps/api` modular con Express + WebSocket en Render Free) sobre tres almacenes gestionados (PostgreSQL, Supabase Storage y Redis). Internamente, `apps/api` divide el negocio en 11 módulos aislados sin importaciones cruzadas, mientras que la lógica de Campus Radar y del Feed vive en paquetes de dominio puros (`@social-unsch/radar-domain` y `@social-unsch/feed-domain`).

### 2. ¿Por qué se eligió una arquitectura modular en lugar de microservicios distribuidos?
Por adecuación técnica al equipo (un solo ingeniero), coherencia transaccional y **restricción estricta de presupuesto cero (`0,00 USD`, ADR-012)**. Nueve de los diez dominios persistentes comparten relaciones de integridad con la tabla `users` o transacciones ACID (por ejemplo, cobro de créditos en Wiki-Files o verificación de match previo al chat). Un monolito modular conserva transacciones locales simples, despliegues atómicos y baja latencia interna, sin renunciar al desacoplamiento lógico verificado por `scripts/check-boundaries.js`.

### 3. ¿Por qué los servicios `apps/radar` y `apps/feed` no están desplegados por separado en producción si ya existen en el código?
Porque en **Render Free** los servicios gratuitos se suspenden tras minutos de inactividad y comparten una bolsa mensual de `750 horas-instancia`. Si `apps/api` hiciera proxy hacia dos servicios gratuitos suspendidos, una petición sufriría **arranques en frío encadenados de `50 a 90 segundos`**, superando el timeout de `30 s` del proxy (`504 Gateway Timeout`). Por eso `ADR-012` mantiene `RADAR_MODE=local` y `FEED_MODE=local` en producción, mientras GitHub Actions valida ambos servicios como procesos independientes en cada integración continua (`e2e-http`). Además, `apps/feed` comparte PostgreSQL con la API, por lo que nunca lo llamamos "microservicio con base propia".

### 4. ¿Dónde y cómo se aplica el patrón de Puertos y Adaptadores (Arquitectura Hexagonal)?
En cuatro fronteras concretas:
1. **`packages/feed-domain`:** define los puertos puros `IFeedRepository`, `IAuthorMetaReader` y `SqlQueryable` sin importar `express` ni `pg`; la regla `feed-domain-puro` falla si se añade una dependencia externa.
2. **`packages/radar-domain`:** define el puerto `RadarStore` implementado por `RadarRepository` (pipeline Redis + script Lua), consumido tanto por `apps/api` como por `apps/radar`.
3. **`CacheProvider` (`apps/api/src/shared/cache/cache.provider.ts`):** abstrae `RedisCacheProvider` y `DisabledCacheProvider`.
4. **`StorageProvider` (`apps/api/src/shared/storage/storage.provider.ts`):** abstrae `SupabaseStorageProvider` (producción y E2E real) y `MemoryStorageProvider` (pruebas unitarias rápidas).

### 5. ¿Cuál es la diferencia entre arquitectura de software y diseño de software en este proyecto?
La **arquitectura** abarca las decisiones estructurales difíciles de cambiar que determinan los atributos de calidad globales: topología de contenedores C1–C3, límites entre workspaces impuestos por `check-boundaries.js`, elección de JWT asimétrico RS256, separación entre estado efímero en Redis y estado transaccional en PostgreSQL, y presupuesto de conexiones `DB_POOL_MAX=15`. El **diseño de software** (`docs/03-diseño-de-software/`) detalla cómo cada módulo realiza internamente sus reglas: contratos Zod, máquinas de estado de reservas, algoritmos de normalización Unicode en Matchmaking, formato binario `SUNSCHBK` de respaldos y secuencias C4 Nivel 4.

### 6. ¿Cómo se aplicó el Desarrollo Basado en Especificaciones (SDD) y qué tan honesta es su cronología?
El documento [`docs/03-diseño-de-software/07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md) formaliza las **11 áreas funcionales implementadas (`SDD-01` a `SDD-11`)** en 17 dimensiones cada una (precondiciones, reglas, flujos, errores, contratos OpenAPI, tablas, criterios *Given/When/Then* y pruebas automatizadas), resolviendo la brecha previa `P-32`. Con total transparencia metodológica, documentamos que varios módulos iniciales se codificaron antes de consolidar el formato actual de 17 puntos, mientras que las mejoras de esta entrega (caché resiliente, `P-30`, respaldos cifrados y `SDD-08..11`) fijaron criterios de aceptación verificables vinculados directamente a suites automatizadas y a `npm run openapi:validate`.

### 7. ¿Qué diferencia práctica aportan las pruebas unitarias, de integración, reales y End-to-End en el repositorio?
- **Unitarias:** validan lógica pura en milisegundos con dobles en memoria (por ejemplo, cálculo de afinidad, coalescencia *single-flight* o validación Zod).
- **Integración HTTP con dobles (`apps/api/tests/integration`):** montan Express completo para verificar códigos HTTP, middlewares (`requireAuth`, `requireTermsAccepted`), CORS y paridad con OpenAPI.
- **Infraestructura real (`test:real`, `test:real:feed`, `test:backup`):** levantan contenedores Docker desechables de PostgreSQL 15 y Redis 7 para probar las 11 migraciones, bloqueos `FOR UPDATE`, expiración real de TTL y cifrado/restauración `AES-256-GCM`.
- **End-to-End (`test:e2e*` y `test:browser*`):** levantan procesos compilados independientes (`next start`, `apps/api`, `supabase/storage-api` y `3` contextos reales de Chromium con Playwright) probando el sistema completo como lo usan estudiantes reales.

### 8. ¿Qué significa exactamente exigir `>= 90 %` de cobertura y qué NO garantiza ese número?
En Jest exigimos `>= 90 %` simultáneamente en las **cuatro dimensiones** (`statements`, `branches`, `functions` y `lines`) en los cinco workspaces instrumentados (`radar-domain`, `feed-domain`, `api`, `radar` y `feed`). Si cualquier dimensión cae a `89,99 %`, CI aborta el build. Sin embargo, `>= 90 %` significa que al menos nueve de cada diez rutas lógicas se ejecutaron durante las pruebas, **no** que un sistema con mocks funcione en producción; por eso complementamos la cobertura con pruebas contra PostgreSQL, Redis, Supabase Storage y Chromium reales.

### 9. ¿Qué es el percentil `p95` y por qué lo usamos en lugar del promedio?
El percentil `p95` es el tiempo de respuesta por debajo del cual se completa el **95 % de las solicitudes** (solo el 5 % más lento lo supera). El promedio oculta colas severas: por ejemplo, en `mezcla-25vu` de nuestra campaña k6 la mediana (`p50`) es `19,73 ms`, pero `p95` es `72,18 ms` y `p99` sube a `1 630,96 ms` por espera en el pool de conexiones. Evaluar `p95` y `p99` permite detectar cuellos de botella en la cola antes de que la mayoría de usuarios perciba bloqueos.

### 10. ¿Cuántos usuarios concurrentes se probaron realmente y por qué no afirmamos soportar 2 000 usuarios simultáneos?
Evaluamos progresivamente **`1`, `10`, `25`, `50` y `100` usuarios virtuales continuos (`sleep = 0`)** en Grafana k6 sobre un entorno local aislado. Como cada usuario virtual encadena peticiones sin pausa humana de lectura, `10 VU` ya generan **`493,72 req/s`** (equivalente a varios cientos de estudiantes leyendo pantallas cada 5–10 segundos). No afirmamos soportar `2 000` usuarios simultáneos porque no fue medido y porque nuestra propia rampa demuestra que `1` instancia Node.js con `DB_POOL_MAX=15` ya satura sus colas a partir de `50 VU` continuos; inventar esa cifra violaría el rigor ingenieril del proyecto.

### 11. ¿Cuál es el cuello de botella exacto del sistema bajo carga intensa y cómo se demostró?
Son **dos cuellos de botella acoplados**, medidos con telemetría en proceso:
1. **Agotamiento del pool de PostgreSQL (`DB_POOL_MAX=15`):** a partir de `25-50 VU` continuos, las 15 conexiones permanecen ocupadas al `100 %` (`15,00 / 15`); en `50 VU`, las rutas en Redis responden con `p95 <= 102 ms` mientras las rutas SQL (`feed-lectura`) esperan turno hasta `1 411 ms`.
2. **Cómputo en una sola instancia Node.js (`V8` + `bcrypt` en `libuv`):** demostrado en el experimento [`1 vs 2` instancias](../08-rendimiento/backend/README.md), donde pasar a `2` procesos locales con `15` conexiones cada uno (`2 × 15 = 30`) elevó el caudal de `1 350,55` a **`1 758,40 req/s` (`+30,20 %`)** y redujo el `p95` global de `85,01 ms` a **`65,50 ms` (`-23,0 %`)**.

### 12. ¿Qué ocurrió con las iteraciones descartadas (`dropped_iterations`) de la campaña inicial de k6 y cómo se corrigió?
En la corrida histórica del `2026-12-10`, los escenarios de catálogos a `400 req/s` configuraron `preAllocatedVUs=60` y `maxVUs=200`, provocando `2 564` y `2 179` iteraciones descartadas porque el propio generador k6 agotó sus VUs en Windows, invalidando esa latencia. Conservamos aquel archivo JSON intacto como registro histórico y reejecutamos la campaña corregida (`2026-12-13`) a tasas sostenibles (`50`, `100` y `200 req/s` con `preAllocatedVUs=200`, `maxVUs=500`), logrando **`0` iteraciones descartadas** en las 9 fases.

### 13. ¿Cómo funciona Redis en el sistema y por qué distinguimos dos roles distintos?
Redis cumple dos papeles con garantías opuestas:
1. **En Campus Radar (`radar:*`):** es la **fuente de verdad efímera** (`TTL 15 min`), donde un script Lua cuenta votos únicos por pabellón y publica el estado al llegar a 3 cuentas; esos datos no existen en PostgreSQL.
2. **En Catálogos Institucionales (`cache:catalogs:v1:*`):** es una **caché convencional Cache-Aside / Read-Through** (`TTL 300 s`) cuya fuente de verdad es PostgreSQL, equipada con coalescencia *single-flight* contra estampidas y observabilidad en `GET /health/cache`.

### 14. ¿Qué sucede exactamente si Redis falla o no está disponible al arrancar?
- **Durante el arranque (`P-30` resuelto):** `bootstrap.ts` espera hasta `1 500 ms` (`waitForRedisReady`) sin abortar si Redis está caído, y `RedisCacheProvider` comprueba `client.status === 'ready'` para no lanzar errores mientras el socket negocia TLS (`0` errores de arranque medidos).
- **En operación:** si Redis cae, **Catálogos sigue respondiendo `200 OK`** leyendo directamente desde PostgreSQL; tras `3` fallos seguidos, el **cortacircuitos (*circuit breaker*)** se abre durante `10 s` para evitar latencias de espera en cada petición. En paralelo, **Campus Radar** responde `503` controlado en `<= 1,5 s` y `/health/ready` reporta `radar: down` sin derribar el resto de la API.

### 15. ¿Cómo se invalida la caché de catálogos?
Combina dos mecanismos: **(1) expiración automática por tiempo (`TTL = 300 s`**, configurable mediante `CATALOG_CACHE_TTL_SECONDS`) y **(2) invalidación explícita inmediata** al ejecutar `npm run db:catalogs` (`run_catalogs.ts`), que tras actualizar las tablas en PostgreSQL elimina las claves versionadas `cache:catalogs:v1:all` y `cache:catalogs:v1:schools` en Redis.

### 16. ¿Cuál es el beneficio real medido de la caché si en `localhost` PostgreSQL ya responde en pocos milisegundos?
El beneficio crítico en capa gratuita **no es solo recortar milisegundos en loopback, sino proteger el pool de conexiones de PostgreSQL**: a `200 req/s` sostenidos, sin caché el catálogo ejecuta **`11 786` consultas SQL** y mantiene saturadas las **`15,0` conexiones del pool**; con caché activa, las consultas SQL caen a **`0` (`-100 %`)**, las conexiones ocupadas en PostgreSQL caen a **`0,0` (`-100 %`)** y la CPU de la API baja un **`36,8 %`** (además de reducir un **`59,4 %` el `p95`** a `100 req/s`: `9,10 → 3,69 ms`).

### 17. ¿Cómo se evaluaron y optimizaron los índices de PostgreSQL hasta `200 000` filas?
Sembramos cinco escalones deterministas (`1k`, `10k`, `50k`, `100k` y `200k` publicaciones en `feed_posts`, más miles de registros en Chat, Marketplace, Wiki y Carpooling), ejecutamos `ANALYZE` y medimos 7 repeticiones por consulta con `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`. Detectamos un `Parallel Seq Scan + Sort` en la portada del Feed (`25,749 ms`, `6 136` buffers a `200k` filas). Creamos la migración `011_feed_scalability_index.sql` con dos índices parciales (`WHERE is_visible = true`), reduciendo la mediana a **`0,992 ms` (`-96,15 %`)** con solo **`17` buffers leídos** y acelerando **`34,7 veces`** (`629,59 ms → 18,17 ms`) una ráfaga de 50 lecturas concurrentes sobre el pool.

### 18. ¿Cómo impide la aplicación reservas duplicadas o sobreventa del último asiento en Carpooling?
Mediante dos defensas transaccionales en PostgreSQL:
1. Un índice único parcial (`uq_active_carpooling_request`) impide que el mismo pasajero registre dos solicitudes activas para la misma ruta (`23505 → ERR_CARPOOLING_DUPLICATE_REQUEST`).
2. Al aceptar una reserva, `CarpoolingRepository` abre una transacción `BEGIN` y bloquea la fila de la ruta y la solicitud con **`SELECT ... FOR UPDATE`**. Si dos solicitudes compiten por el último asiento (`available_seats = 1`), PostgreSQL serializa los bloqueos: la primera descuenta el asiento a `0` y confirma; la segunda lee `0`, hace `ROLLBACK` y rechaza sin sobreventa. Esto está verificado en el trayecto 11 de Playwright con 3 cuentas reales.

### 19. ¿Cómo funciona la autorización del chat privado y cómo se evita que un tercero espíe o escriba?
Ningún usuario puede abrir ni leer arbitrariamente un `conversationId`:
- La creación de conversación exige una precondición verificada en servidor según su origen: **match mutuo confirmado** (`matchmaking`), **artículo activo** (`marketplace`), **ruta/reserva vinculada** (`carpooling`) o **solicitud previa pendiente de aceptación** (`profile`).
- Toda operación REST (`/api/v1/chat/*`) y toda trama WebSocket (`/ws/chat`) comprueba que `req.user.userId` sea `participant_one_id` o `participant_two_id` y que no exista bloqueo bilateral. En el trayecto E2E 12 verificamos que un tercer estudiante autenticado (Usuario C) recibe inmediatamente **`403 ERR_CHAT_FORBIDDEN`**.

### 20. ¿Cómo garantiza el WebSocket `/ws/chat` que no se pierdan ni dupliquen mensajes ante reconexiones?
Aplica dos reglas: **(1) Persistencia previa al ACK (*Persist-Before-Ack*):** el servidor inserta primero el mensaje en `chat_messages` y solo después emite `message:ack` al emisor y `message:new` al receptor; **(2) Idempotencia por `client_message_id`:** cada mensaje lleva un UUID generado por el cliente respaldado por una restricción única `(conversation_id, sender_id, client_message_id)`, de modo que si la red cae y el cliente reintenta, el servidor devuelve el mensaje existente con `deduplicated: true` sin duplicar filas. Al reconectar, el cliente sincroniza por cursor HTTP.

### 21. ¿Cómo se comprimen las imágenes y por qué se hace en el navegador?
El módulo [`image-optimizer.ts`](../../apps/web/app/lib/image-optimizer.ts) decodifica la imagen seleccionada en un elemento `Canvas` del navegador, limita su lado mayor a `1 600 px` manteniendo proporción y la exporta a **`image/webp` (`calidad 0,80`)**. En nuestro benchmark sobre Chromium, un PNG de `2400 × 1800 px` (`4,05 MiB`) pasa a **`22,82 KiB` (`-99,45 %`) en `107,1 ms`**. Hacerlo en el cliente ahorra ancho de banda móvil del estudiante, evita picos de memoria en los `512 MB` de Render Free y multiplica por decenas la capacidad útil del `1 GB` gratuito de Supabase Storage.

### 22. ¿Cómo se protege Supabase Storage contra archivos maliciosos, abusos de cuota y accesos anónimos?
1. **Buckets privados (`public: false`):** `social-unsch-media` y `social-unsch-wiki` rechazan lecturas anónimas o con clave `anon` (`HTTP 400/403` verificado en E2E); solo el backend accede con `service_role`.
2. **Inspección binaria (*magic bytes*):** el backend no confía en la extensión ni en el header `Content-Type`; verifica las firmas binarias reales (`RIFF....WEBP`, `FF D8 FF`, `89 50 4E 47`, `%PDF-`), rechazando HTML, SVG o ejecutables renombrados.
3. **Cuotas transaccionales y entrega firmada:** `pg_advisory_xact_lock` impone `25 MB` por usuario y `800 MB` globales preventivos; las imágenes solo se leen mediante URLs temporales firmadas con **HMAC-SHA256** (`?expires=...&sig=...`).

### 23. ¿Cómo funcionan el dominio oficial, el DNS, el HTTPS y la CDN en producción?
El dominio **`socialunsch.me`** fue obtenido a costo **`0,00 USD` durante el primer año** mediante **GitHub Student Developer Pack + Namecheap for Education** (`Auto-Renew` desactivado). **Namecheap BasicDNS** publica el registro `A` (`@ → 216.198.79.1`) y el `CNAME` (`www → 72e6ee34dba8e4ce.vercel-dns-017.com`). **Vercel Edge CDN** termina TLS 1.3 (`Let's Encrypt`), aplica HSTS, redirige `http://` y el dominio raíz hacia `https://www.socialunsch.me` (`308 Permanent Redirect`) y sirve los chunks estáticos con Brotli y `Cache-Control: public, max-age=31536000, immutable` (`x-vercel-cache: HIT`). La API en Render valida estrictamente `Origin: https://www.socialunsch.me` en CORS.

### 24. ¿Cómo opera el pipeline de CI/CD y qué impide publicar código defectuoso?
En cada push o Pull Request, [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) ejecuta **5 trabajos**: `verify` (fronteras arquitectónicas, TypeScript en los 7 workspaces, cobertura `>= 90 %` en 4 dimensiones, pruebas React, `openapi:validate` y compilación total) y, si pasa, lanza en paralelo 4 trabajos con contenedores Docker reales: `test-real` (PG + Redis + respaldo cifrado), `e2e-http` (Radar y Feed en local/proxy), `e2e-accounts` (Storage real) y `browser-e2e` (Chromium Playwright 4 + 12 trayectos multi-cuenta). Solo tras fusionar a `main`, Vercel y Render despliegan automáticamente producción.

### 25. ¿Cómo se respalda y restaura la base de datos sin exponer datos en GitHub (`P-31`)?
[`scripts/backup-postgres.js`](../../scripts/backup-postgres.js) extrae el volcado lógico con `pg_dump`, lo comprime con `gzip`, deriva una clave de 256 bits con `scrypt` y lo cifra con **`AES-256-GCM`** en formato autenticado `SUNSCHBK`, aplicando permisos restringidos y poda por retención (`--retain-days`). En cada corrida de CI, `npm run test:backup` prueba el ciclo completo (volcado, cifrado, rechazo de clave errónea, detección de 1 byte adulterado y restauración de las 11 migraciones en un contenedor PostgreSQL limpio). Para el operador se incluye [`scripts/register-local-backup-task.ps1`](../../scripts/register-local-backup-task.ps1), que programa respaldos locales fuera del repositorio sin subir jamás datos de usuarios a GitHub.

### 26. ¿Qué funcionalidades permanecen como prototipos y por qué es importante declararlo?
De las 12 pantallas de `apps/web`, **9 están 100 % conectadas a la API y persistencia real**, mientras que **3 permanecen como prototipos de interfaz** fuera del alcance de backend: **Moderación (`/moderation`)**, **Bolsa de trabajo (`/jobs`)** y **Ajustes extendidos (`/settings`)**. Cada una renderiza visiblemente el componente `PrototypeNotice` advirtiendo al usuario que opera en modo demostrativo local (`localStorage`), evitando cualquier apariencia engañosa de funcionalidad persistida.

### 27. ¿Cómo escalaría la arquitectura si la universidad asignara presupuesto operativo en el futuro?
En cuatro pasos incrementales ya preparados por el diseño actual:
1. Migrar Render Free a **2 o más réplicas sin suspensión** conectadas a PostgreSQL mediante **Supavisor / PgBouncer** (cuyo salto de `+30,2 %` en caudal y `-23,0 %` en `p95` ya demostramos localmente).
2. Conectar `ChatRealtimeHub` a **Redis Pub/Sub** y `rate-limit.middleware.ts` a un store en Redis para sincronizar WebSockets y límites de tasa entre réplicas.
3. Unificar bajo subdominio **`api.socialunsch.me`** para migrar el JWT de `localStorage` a cookies `HttpOnly; Secure; SameSite=Strict`.
4. Si un dominio específico (como Campus Radar) recibiera tráfico desproporcionado respecto al resto, activar `RADAR_MODE=proxy` desplegando `apps/radar` sin tocar una sola línea del frontend.

### 28. ¿Cuáles son las limitaciones técnicas actuales más importantes que el informe reconoce abiertamente?
1. **Arranque en frío en Render Free (`~27–50 s`)** tras periodos de inactividad por operar con presupuesto `0,00 USD` sin mecanismos artificiales de *keep-alive*.
2. **Instancia única en producción:** `ChatRealtimeHub` y `rate-limit` viven en memoria del proceso único (óptimo hoy para ahorrar comandos en Upstash Free, pero requiere Redis Pub/Sub antes de escalar a múltiples nodos).
3. **JWT en `localStorage`:** necesario hoy por la topología *cross-origin* entre `www.socialunsch.me` y `social-unsch.onrender.com`, mitigado con sanitización XSS estricta y cabeceras `Helmet`.
4. **Alcance de validación Storage y UI:** las suites E2E validan el contenedor oficial `supabase/storage-api` (buckets privados y `service_role`, sin emular políticas RLS de la nube alojada) y la validación responsive/accesibilidad (`72/72` vistas) se ejecutó por emulación automatizada en Chromium sin estudio formal con participantes externos en dispositivos físicos.

[← Volver al índice de entrega final](README.md)

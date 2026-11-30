# Integración y Despliegue — Sprint 3

Este documento explica la topología real desplegada en capa gratuita (`0 USD`), las rutas de comunicación entre componentes, los comandos de compilación/arranque, la separación entre configuración declarada, confirmada e inferida, y los procedimientos seguros de despliegue y reversión.

Referencias base que no se duplican aquí: [Nivel 2 C4 (Contenedores)](../../04-modelo-c4/Nivel2-DiagramadeContenedores.md) · [SDD](../../03-diseño-de-software/07-especificacion-sdd.md) · [Configuración y entornos](../../05-despliegue-y-operacion/02-configuracion-y-entornos.md) · [Proceso de entrega](../../05-despliegue-y-operacion/03-proceso-de-entrega.md) · [ADR-012](../../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md).

---

## 1. Topología real desplegada y componentes por proveedor

| Proveedor | Servicio / Plan (`0 USD`) | Componente desplegado | Rol en producción |
|---|---|---|---|
| **Vercel** | Hobby | `apps/web` (`@social-unsch/web`, Next.js 14) | Sirve la interfaz web prerenderizada (`14/14` rutas) en `https://social-unsch-lemon.vercel.app`; llama vía HTTPS a `NEXT_PUBLIC_API_URL` |
| **Render** | Web Service Free (`512 MB RAM`, CPU compartida, `750 h/mes`) | `apps/api` (`@social-unsch/api`, Express + TypeScript compilado) | API pública única (`https://social-unsch.onrender.com`) con módulos internos: `auth`, `users`, `catalogs`, `radar` (`RADAR_MODE=local`), `feed` (`FEED_MODE=local`), `matchmaking`, `carpooling`, `openapi` (`/api/docs`, `/api/openapi.json`) y `/health/*` |
| **Supabase** | PostgreSQL Free (Nano, `500 MB`) | Base relacional única | Persiste usuarios, facultades/escuelas/pabellones, `feed_posts`, `matchmaking_*` y `carpooling_*` (`DB_POOL_MAX=15`) |
| **Upstash** | Redis Free (`250 MB`, `500 000 comandos/mes`) | Almacén efímero | Mantiene votos, conjuntos de votantes y consenso de Campus Radar con TTL de 900 s (15 min) |

**Capacidades implementadas, no desplegadas en producción gratuita:** `apps/radar` (`@social-unsch/radar`) y `apps/feed` (`@social-unsch/feed`) existen en el código fuente, reutilizan `@social-unsch/radar-domain` y `@social-unsch/feed-domain`, y están validados en desarrollo, Docker E2E y CI (`npm run test:e2e`, `npm run test:e2e:feed`). No se despliegan como servicios independientes en Render Free para evitar multiplicar arranques en frío y agotar las 750 horas mensuales compartidas ([ADR-012](../../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)). Asimismo, `apps/feed` comparte PostgreSQL y lee `users`, por lo que no existe independencia total de datos.

```mermaid
flowchart LR
    U["Navegador del usuario"] -->|"HTTPS GET páginas estáticas"| WEB["Vercel Hobby\napps/web (Next.js 14)"]
    U -->|"HTTPS JSON API + Bearer JWT\n(CORS ALLOWED_ORIGINS)"| API["Render Free\napps/api (Express)\nRADAR_MODE=local · FEED_MODE=local\nRate Limit en memoria · Swagger /api/docs"]
    API -->|"PostgreSQL TLS (pg, DB_POOL_MAX=15)\nAuth, Catalogs, Feed, Matchmaking, Carpooling"| PG[("Supabase Free Nano\nPostgreSQL")]
    API -->|"Redis TLS rediss:// (ioredis)\nPipelines y consenso TTL 900 s"| RD[("Upstash Free\nRedis")]
```

---

## 2. Comunicación, autenticación, persistencia y límites gratuitos

- **Interacción HTTPS / CORS:** El navegador descarga la aplicación desde Vercel y realiza peticiones directas (`axios`) hacia `NEXT_PUBLIC_API_URL` en Render (`https://social-unsch.onrender.com/api/v1`). La API valida el origen exacto en `ALLOWED_ORIGINS` (comprobado en `GET /api/v1/catalogs` con cabecera `access-control-allow-origin: https://social-unsch-lemon.vercel.app`).
- **Flujo de autenticación y términos:** `POST /api/v1/auth/register` y `POST /api/v1/auth/login` normalizan el correo `@unsch.edu.pe` (`.trim().toLowerCase()`), validan credenciales contra `bcrypt` en PostgreSQL y firman un JWT `RS256` (`24 h`, con identificador `jti`). Los módulos protegidos exigen `requireAuth` (`401` si falta o es inválido) y `requireTermsAccepted` (`403 ERR_TERMS_NOT_ACCEPTED` hasta confirmar `PATCH /api/v1/users/accept-terms`, que devuelve un nuevo JWT).
- **Persistencia PostgreSQL (`Supabase`):** Pool configurado con `DB_POOL_MAX=15` (rango `1..50`) para evitar saturar conexiones en tier Nano. Las operaciones críticas (`confirmBookingTransaction` en `carpooling` y doble coincidencia en `matchmaking`) usan transacciones ACID, bloqueo de fila e índice único parcial `uq_active_carpooling_request`.
- **Uso de Redis en Radar (`Upstash`):** `Campus Radar` consulta y actualiza el estado de los 7 puntos del campus mediante operaciones atómicas (consenso a partir de 3 usuarios distintos, idempotencia por usuario en ventana y TTL de 900 s) y *pipelines* en lectura. La limitación de tasa (`POST /auth/register`, `POST /auth/login`, `POST /radar/report`) opera en **memoria del proceso** (`rate-limit.middleware.ts`, tope `maxEntries=10000`, `TRUST_PROXY=1`) para proteger la cuota mensual de 500 000 comandos de Upstash.
- **Restricciones operativas en capa gratuita que afectan la demostración:**
  1. **Render Free** suspende el servicio tras 15 minutos sin tráfico HTTP entrante (~50–60 s teóricos; medido en `17,35 s` el `2026-11-29` y `32,67 s` el `2026-10-30`). No se usa tráfico *keep-alive* artificial; basta realizar una comprobación manual única minutos antes de la demo.
  2. **Supabase Free** pausa bases tras 7 días continuos de inactividad (reactivable desde el panel web sin pérdida de datos en &lt; 30 min).
  3. **Upstash / Render** limitan comandos y RAM (`512 MB`), por lo que no deben ejecutarse pruebas de carga masiva contra producción.

---

## 3. Estructura, versiones requeridas y comandos reales del repositorio

| Elemento | Valor exacto tomado del repositorio |
|---|---|
| **Workspaces raíz (`package.json`)** | `packages/contracts`, `packages/radar-domain`, `packages/feed-domain`, `apps/api`, `apps/web`, `apps/radar`, `apps/feed` |
| **Versiones requeridas (`engines`)** | `node`: `^20.14.0 \|\| ^22.11.0 \|\| ^24.0.0` · `npm`: `>=10.8.0` (CI usa `20.14.0` LTS) |
| **Instalación reproducible** | `npm ci` |
| **Compilación API (producción)** | `npm run build:contracts && npm run build:radar-domain && npm run build:feed-domain && npm run build:api` (ver [`render.yaml`](../../../render.yaml)) |
| **Arranque API (producción)** | `npm run start` (ejecuta `node dist/server.js` en `apps/api`) |
| **Compilación Web (`apps/web/vercel.json`)** | Instalación `cd ../.. && npm ci`, compilación `npm run build` (`npm run build --prefix ../../packages/contracts && next build`) |
| **Desarrollo local conjunto** | `npm run dev:all` (`apps/api` en `:3000` + `apps/web` en `:3001`; opcionales `npm run dev:radar` y `npm run dev:feed`) |
| **Migraciones y catálogos** | `npm run db:migrate:status`, `npm run db:migrate`, `npm run db:catalogs`, `npm run db:migrate:all` |
| **Respaldo y validación** | `node scripts/backup-postgres.js`, `npm run test:backup`, `npm run openapi:validate`, `npm run verify` |

### Variables de entorno (ejemplos ficticios, nunca secretos reales)

```env
# apps/api/.env (referencia ficticia basada en apps/api/.env.example)
NODE_ENV=production
APP_PORT=3000
ALLOWED_ORIGINS=https://frontend-ejemplo.vercel.app
TRUST_PROXY=1
RADAR_MODE=local
FEED_MODE=local
RATE_LIMIT_ENABLED=true
DB_POOL_MAX=15
DATABASE_URL=postgresql://<USUARIO>:<CONTRASENA>@<HOST_SUPAVISOR>:5432/postgres?sslmode=require
REDIS_URL=rediss://default:<CONTRASENA>@<HOST_UPSTASH>:6379
JWT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n<CLAVE_PRIVADA_FICTICIA>\n-----END PRIVATE KEY-----\n"
JWT_PUBLIC_KEY="-----BEGIN PUBLIC KEY-----\n<CLAVE_PUBLICA_FICTICIA>\n-----END PUBLIC KEY-----\n"

# apps/web/.env.local (referencia ficticia basada en apps/web/.env.example)
NEXT_PUBLIC_API_URL=https://api-ejemplo.onrender.com/api/v1
```

---

## 4. Declarado vs. confirmado vs. inferido (estado real al 2026-11-29)

| Categoría | Qué incluye exactamente | Alcance |
|---|---|---|
| **Declarado en archivos versionados** | [`render.yaml`](../../../render.yaml) (`plan: free`, `RADAR_MODE=local`, `FEED_MODE=local`, `TRUST_PROXY=1`, `DB_POOL_MAX=15`, `RATE_LIMIT_ENABLED=true`, `healthCheckPath: /health/ready`) y [`apps/web/vercel.json`](../../../apps/web/vercel.json) (`framework: nextjs`). **No se asume que `render.yaml` haya sido sincronizado automáticamente sobre un servicio Render creado manualmente con anterioridad.** | Código fuente en `main` |
| **Confirmado en paneles de proveedores** | Sin acceso directo a los paneles privados de Vercel, Render, Supabase ni Upstash desde este trabajo automatizado (ver captura de PR #13 mostrando despliegue automático de `Vercel Bot`). Las variables secretas (`DATABASE_URL`, `REDIS_URL`, `ALLOWED_ORIGINS`, `JWT_*`) deben comprobarse en el panel del propietario. | Solo propietario |
| **Inferido desde respuestas HTTP externas** | Las sondas de solo lectura del `2026-11-29` ([`produccion-readonly-2026-11-29.json`](evidencias/produccion-readonly-2026-11-29.json)) confirman: código posterior a PR #13 en Render (`GET /api/openapi.json` -> `200` `3.0.3`, `/api/docs/` -> `200`, cabecera `x-request-id`), `FEED_MODE=local` y `RADAR_MODE=local` (`GET /health/ready` devuelve `{"status":"ready","checks":{"database":"up","radar":"up"}}` sin entrada `feed` y con Redis/PG arriba), CORS activo hacia Vercel (`access-control-allow-origin: https://social-unsch-lemon.vercel.app`) y servicios independientes sin desplegar (`404`). | Comportamiento público observable |

---

## 5. Procedimiento seguro de despliegue y reversión

1. **Antes de fusionar cambios a `main`:** ejecutar en local o CI `npm run verify` (incluye `check:boundaries`, `typecheck`, cobertura >= 90 % y `build:all`) y `npm run openapi:validate`.
2. **Si existen nuevas migraciones SQL (`apps/api/src/database/migrations/sql/`):**
   - Generar primero respaldo lógico en local: `DATABASE_URL=... node scripts/backup-postgres.js`.
   - Probar restauración/migración en contenedor aislado (`npm run test:backup` / `npm run test:real`).
   - Ejecutar `npm run db:migrate:all` contra producción **antes** de desplegar código dependiente.
3. **Despliegue de código:** la fusión a `main` dispara el build automático en Vercel (`apps/web`) y Render (`apps/api`). Comprobar inmediatamente `GET /health/ready`, `GET /api/openapi.json` y carga pública en `/login`.
4. **Reversión segura:**
   - **Código:** volver al despliegue anterior en el historial de Vercel/Render (*Rollback to previous deploy*).
   - **Modos de dominio:** si alguna vez se activara `RADAR_MODE=proxy` o `FEED_MODE=proxy`, revertir a `local` desde variables de entorno sin cambiar el contrato público.
   - **Base de datos:** restaurar el archivo `.sql` generado por `scripts/backup-postgres.js` (no existen scripts de *down migration* automáticos).

[← Volver al índice del Sprint 3](README.md)

# 10 · Integración Continua, Despliegue Continuo y Recuperación Cifrada (`P-31`)

**Criterio evaluado:** `12. Integración Continua y Despliegue Continuo (CI/CD)`.

---

## 1. Arquitectura de Integración Continua en GitHub Actions

El repositorio define dos flujos de trabajo complementarios en [`.github/workflows/`](../../.github/workflows/), diseñados para maximizar la cobertura de verificación sin desperdiciar minutos gratuitos de GitHub Actions (`concurrency.cancel-in-progress: true`, caché `npm` y retención corta de artefactos de `7` días):

### 1.1. Flujo bloqueante automático: [`ci.yml`](../../.github/workflows/ci.yml) (5 trabajos)

Se ejecuta automáticamente en cada `push` a `main` / ramas `feat/**` y en cada `Pull Request` hacia `main`. El trabajo `verify` actúa como compuerta rápida; solo si pasa en verde se disparan en paralelo los cuatro trabajos con infraestructura real en contenedores Docker desechables:

```mermaid
flowchart LR
    V["1. verify<br/>Límites + TypeScript + Cobertura >= 90%<br/>+ Pruebas Web + OpenAPI + Builds"]
    R["2. test-real<br/>PostgreSQL 15 + Redis 7 reales<br/>+ Feed Pool + Respaldo AES-256-GCM"]
    EH["3. e2e-http<br/>Radar (14) y Feed (16)<br/>Matriz RADAR_MODE x FEED_MODE"]
    EA["4. e2e-accounts<br/>Dos cuentas HTTP (7)<br/>+ Supabase Storage real"]
    EB["5. browser-e2e<br/>Chromium Playwright:<br/>Base (4) + Multi-cuenta (12)"]

    V --> R & EH & EA & EB
```

| Trabajo (`job`) | Qué valida exactamente | Qué defectos bloquea antes de llegar a `main` |
|---|---|---|
| `verify` | `npm run verify` + `npm run openapi:validate` | Errores de tipos en los 7 workspaces, violaciones de fronteras modulares (`check-boundaries.js`), caída por debajo del `90 %` de cobertura en cualquiera de los 4 ejes, rotura de componentes React, desincronización entre rutas Express y `docs/api/openapi.json` o fallos de compilación |
| `test-real` | `npm run test:real` + `npm run test:real:feed` + `npm run test:backup` | Errores en las 11 migraciones SQL o sus sumas SHA-256, condiciones de carrera en PostgreSQL/Redis reales, fugas en el pool de Feed y fallos en el ciclo de respaldo/descifrado/restauración AES-256-GCM |
| `e2e-http` | `npm run test:e2e` + `npm run test:e2e:feed` | Incompatibilidades entre procesos compilados separados (`apps/api`, `apps/radar`, `apps/feed`), timeouts de proxy y degradación controlada ante caídas de PostgreSQL o Redis |
| `e2e-accounts` | `npm run test:e2e:accounts` | Fallos de autorización entre cuentas o de permisos en buckets privados contra el contenedor oficial `supabase/storage-api` |
| `browser-e2e` | `npm run test:browser` + `SKIP_E2E_SCREENSHOTS=1 npm run test:browser:accounts` | Regresiones visuales o funcionales en navegador Chromium real a lo largo de los 4 trayectos base y los **12 trayectos multi-cuenta** (incluyendo compresión WebP en cliente, WebSocket `/ws/chat`, economía de créditos y concurrencia de último asiento) |

### 1.2. Flujo manual aislado de rendimiento: [`k6-load.yml`](../../.github/workflows/k6-load.yml)

Activado exclusivamente a petición (`on: workflow_dispatch`) para no convertir mediciones sensibles al ruido de runners compartidos en puertas inestables de merge. Levanta contenedores efímeros sobre `127.0.0.1` y exporta los resúmenes JSON sanitizados como artefactos descargables.

---

## 2. Entrega Continua (CD), Verificación y Estrategia de Reversión

| Plataforma | Configuración versionada | Disparador de producción | Comprobación posterior al despliegue | Procedimiento de reversión (*Rollback*) |
|---|---|---|---|---|
| **Vercel Hobby** (`https://www.socialunsch.me`) | [`apps/web/vercel.json`](../../apps/web/vercel.json) | Fusión en rama `main` (genera *Preview Deployments* automáticos en ramas/PRs) | Sonda `GET https://www.socialunsch.me/login` (`200`, `TLSv1.3`, `x-vercel-cache`) | *Instant Rollback* en 1 clic al despliegue previo en el panel de Vercel o `git revert` en `main` |
| **Render Free** (`https://social-unsch.onrender.com`) | [`render.yaml`](../../render.yaml) (`npm ci --include=dev && npm run build`, `npm start`, `healthCheckPath: /health/live`) | Fusión en rama `main` | `/health/live` (`200`), `/health/ready` (`database: up`, `radar: up`), `/health/cache` (`200`) y `/api/openapi.json` (`57` rutas / `72` ops) | *Rollback* a imagen previa compilada en Render o `git revert`; las migraciones `011` (`CREATE INDEX IF NOT EXISTS`) son aditivas y 100 % compatibles hacia atrás con commits previos |

> **Separación rigurosa entre CI y despliegue:** un flujo de GitHub Actions en verde en una rama de Pull Request valida el código candidato sobre contenedores aislados, pero **no modifica producción**. Actualmente producción sirve el commit `2577b8a` (`eb05358` en `README.md`), por lo que `GET /health/cache` (`57.ª` ruta) y la migración `011` entrarán en producción únicamente cuando el propietario apruebe y fusione el Pull Request hacia `main`.

---

## 3. Automatización Segura de Respaldos Cifrados y Restauración (`P-31` Resuelto)

Archivos implementados y verificados:
- Motor de respaldo, compresión y cifrado: [`scripts/backup-postgres.js`](../../scripts/backup-postgres.js)
- Prueba automatizada de extremo a extremo sobre contenedores desechables: [`scripts/test-backup-restore.js`](../../scripts/test-backup-restore.js) (`npm run test:backup`)
- Asistente de programación local segura en Windows Task Scheduler: [`scripts/register-local-backup-task.ps1`](../../scripts/register-local-backup-task.ps1)

### 3.1. Formato criptográfico `SUNSCHBK` (gzip + `scrypt` + `AES-256-GCM`)

Cada respaldo cifrado comprime el volcado lógico de `pg_dump --no-owner --no-privileges` con `gzip` (`Z_BEST_COMPRESSION`), deriva una clave de `256 bits` mediante `crypto.scryptSync` (`N=16384, r=8, p=1`, sal aleatoria de `16 bytes` y frase de paso mínima de `12` caracteres) y cifra con **`AES-256-GCM`** (IV aleatorio de `12 bytes` + etiqueta de autenticación GCM de `16 bytes`):

```text
[8 B "SUNSCHBK"] [1 B versión=1] [16 B sal scrypt] [12 B IV] [16 B AuthTag GCM] [Payload .sql.gz cifrado]
```

### 3.2. Garantías verificadas automáticamente en `npm run test:backup` (incluida en CI `test-real`)

1. **Integridad completa de las 11 migraciones:** Levanta un contenedor PostgreSQL origen, aplica `001`..`011`, carga los catálogos oficiales UNSCH e inserta registros sintéticos, genera el respaldo cifrado `.sql.gz.enc`, lo descifra y lo restaura en un segundo contenedor PostgreSQL limpio verificando las `11` filas en `schema_migrations`, los catálogos, los usuarios y los **dos índices parciales de `011`** (`idx_feed_posts_visible_created` e `idx_feed_posts_faculty_created`).
2. **Autenticidad criptográfica:** Comprueba que una frase de paso incorrecta es rechazada y que **alterar 1 solo byte** del archivo cifrado dispara fallo de verificación GCM sin producir SQL corrupto.
3. **Retención y confidencialidad:** Verifica la poda automática de respaldos vencidos (`--retain-days`), permisos restringidos (`0o600`), exclusión `backups/` en `.gitignore` y ausencia total de credenciales en logs.
4. **Honestidad operativa:** [`scripts/register-local-backup-task.ps1`](../../scripts/register-local-backup-task.ps1) deja lista la programación diaria local leyendo credenciales del ámbito privado `User` del sistema operativo, pero **no se activa silenciosamente contra la base de producción** sin autorización y credenciales explícitas del propietario.

[← Volver al índice de entrega final](README.md)

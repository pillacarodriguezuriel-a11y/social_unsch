# Estado actual y evidencias

> **Estado vigente (`2026-12-14` · Liberación académica final · rama `feat/final-academic-release-social-unsch`).** Consultar el paquete centralizado [**`../09-entrega-final/README.md`**](../09-entrega-final/README.md) y la [**Matriz oficial de los 16 criterios**](../09-entrega-final/02-matriz-de-evaluacion.md).
>
> - **Dominio oficial y producción sin presupuesto (`0,00 USD`, [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)):** `apps/web` desplegada en **Vercel Hobby Edge CDN** bajo **`https://www.socialunsch.me`** (`https://socialunsch.me` → `308`, dominio adquirido a `0,00 USD` Año 1 vía *GitHub Student Developer Pack + Namecheap BasicDNS*, `P-33` resuelto) + una instancia modular `apps/api` en **Render Free** (`https://social-unsch.onrender.com`, `RADAR_MODE=local`, `FEED_MODE=local`, `DB_POOL_MAX=15`, `TRUST_PROXY=1`), conectada a **Supabase Free** (PostgreSQL + Storage privado) y **Upstash Free** (Redis: consenso Radar + caché de catálogos).
> - **Contratos y especificaciones completos (`P-32` resuelto):** **`57` rutas y `72` operaciones HTTP** sincronizadas en [`../api/openapi.json`](../api/openapi.json) (`npm run openapi:validate`), protocolo WebSocket `/ws/chat` en [`../api/websocket-chat.md`](../api/websocket-chat.md) y las **11 especificaciones formales `SDD-01`..`SDD-11`** en [`../03-diseño-de-software/07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md).
> - **Calidad verificada (`2026-12-14`):** **`85` suites y `909` pruebas automatizadas al `100 %` en verde** ([`resultados-pruebas-2026-12-14.json`](../09-entrega-final/evidencias/resultados-pruebas-2026-12-14.json)), cobertura `>= 90 %` en las 4 dimensiones, `72/72` vistas UI/UX sin desbordamientos y respaldos cifrados `AES-256-GCM` verificados (`P-31` resuelto).

---

## 1. Fotografía técnica de la rama de entrega final (`2026-12-14`)

| Dimensión | Estado verificado |
|---|---|
| Rama candidata | `feat/final-academic-release-social-unsch` (basada en `origin/main` `eb05358`; producción Render actualmente en `2577b8a` hasta fusionar el PR) |
| Workspaces npm (`7`) | `packages/contracts`, `packages/radar-domain`, `packages/feed-domain`, `apps/api`, `apps/radar`, `apps/feed`, `apps/web` |
| Módulos de dominio en `apps/api` (`11`) | `auth`, `users`, `catalogs`, `radar`, `feed`, `matchmaking`, `chat` (+ `/ws/chat`), `marketplace`, `wiki`, `carpooling`, `media` |
| Esquema PostgreSQL | **11 migraciones incrementales** (`001`..`011`), `30` tablas y `35` índices verificados por SHA-256 en `migrator.ts` |
| Pantallas de `apps/web` (`12`) | **9 conectadas a persistencia real** y **3 prototipos declarados con `PrototypeNotice`** (`/moderation`, `/jobs`, `/settings`) |
| Integración continua | [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) (**5 trabajos bloqueantes**) + [`.github/workflows/k6-load.yml`](../../.github/workflows/k6-load.yml) (manual aislado) |
| Seguridad de dependencias y secretos | `0` archivos `.env`, `0` claves privadas ni JWT publicados; se respeta estrictamente la prohibición de `npm audit fix --force` para no introducir rupturas mayores |

---

## 2. Comparación transparente: Producción actual (`2577b8a`) vs. Rama candidata

| Elemento | En producción hoy (`2577b8a` / `eb05358`) | Tras fusionar este Pull Request en `main` |
|---|---|---|
| Dominio `https://www.socialunsch.me` y CDN | **Activo** (`200`, `TLSv1.3`, `x-vercel-cache: HIT`, CORS `204`) | **Activo** (con mejoras responsivas `Button.tsx` y `aria-label` en `CampusRadar.tsx`) |
| Rutas y operaciones en `/api/openapi.json` | `56` rutas / `71` operaciones | **`57` rutas / `72` operaciones** (incorpora `GET /health/cache`) |
| Caché Redis de catálogos y `/health/cache` | `/health/cache` devuelve `404` | **Activo (`200`)** con *single-flight*, cortacircuitos y `0` errores de arranque (`P-30`) |
| Índices parciales de escalabilidad del Feed | Migraciones `001`..`010` | **Migración aditiva `011` lista** (`-96,15 %` latencia a `200 000` filas) |

---

## 3. Registro histórico resumido

- **`2026-10-30` (`b763885`):** `16` rutas en `7` módulos, `5` migraciones, `6` pantallas simuladas.
- **`2026-11-29` (`03726a9` / PR #13):** release gratuito `ADR-012`, OpenAPI inicial (`18` rutas), `render.yaml` y `vercel.json`.
- **`2026-12-07` (`5c892c5` / PR #16):** integración en `main` de Chat/WS, Media/Storage, Marketplace, Wiki-Files y Carpooling completo.
- **`2026-12-11` (`eb05358` / PR #19):** activación del dominio oficial `https://www.socialunsch.me`.

Ver también: [Auditoría y sincronización](../09-entrega-final/01-auditoria-y-sincronizacion.md) · [Métricas](06-metricas.md) · [Pendientes](08-pendientes.md)

[← Índice](../README.md)

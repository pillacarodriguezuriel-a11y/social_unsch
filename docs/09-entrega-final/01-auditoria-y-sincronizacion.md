# 01 · Auditoría Inicial, Recuperación y Sincronización del Repositorio

> **Fecha de consolidación:** `2026-12-14` · **Rama de entrega:** `feat/final-academic-release-social-unsch`
> **Commit base en `origin/main`:** `eb05358` (`Merge pull request #19 — docs(readme): renovar README principal`)
> **Commit activo en producción verificado en vivo:** `2577b8a` (Render Free y Vercel Hobby; PR #19 solo modificó `README.md`)
> **Commit citado en `SOCIAL-UNSCH_Informe_Final.docx` (v1.0):** `59d8913` (`2026-12-10`, previo al merge de PR #18 y al registro de `socialunsch.me`)

---

## 1. Diagnóstico raíz de las discrepancias previas

La auditoría integral sobre `git status`, `git log --all`, `git branch -a`, `git worktree list`, `git check-ignore`, el árbol de archivos local y las sondas HTTP de solo lectura contra producción permitió explicar con exactitud todas las diferencias observadas externamente:

1. **Trabajo de ingeniería real pero sin confirmar (`uncommitted`) en el espacio de trabajo local (`2026-12-10`):**
   - Caché Redis de catálogos institucionales (`cache.provider.ts`, `catalogs.cache.ts`) y extremo `GET /health/cache`.
   - Migración `011_feed_scalability_index.sql` e índices B-Tree parciales sobre `feed_posts`.
   - Banco aislado de pruebas de carga con Grafana k6 (`tests/load/`, `scripts/run-load-tests.js`, `scripts/run-cache-benchmark.js`) y script de escalabilidad SQL (`scripts/db-scalability.js`).
   - Suite E2E HTTP con cuentas reales y contenedor `supabase/storage-api` (`tests/e2e/two-accounts.e2e.test.js`) y quinto trabajo `e2e-accounts` en `.github/workflows/ci.yml`.
2. **Publicación parcial de `README.md` el `2026-12-11` (`eb05358`):**
   - Tras configurar el dominio oficial `https://www.socialunsch.me`, se actualizó únicamente `README.md` desde un *worktree* limpio (`PR #19`), dejando sin subir los archivos de implementación anteriores.
   - Por ello, `README.md` y el informe v1.0 citaban `57` rutas / `72` operaciones, `GET /health/cache` y la migración `011`, mientras GitHub `main` y Render (`2577b8a`) aún exponían `56` rutas / `71` operaciones, `GET /health/cache → 404` y migraciones hasta la `010`.
   - A la inversa, el informe Word del `2026-12-10` declaraba que el sistema **no tenía dominio propio** (`P-33`), porque fue generado un día antes de activar `https://www.socialunsch.me`.

---

## 2. Recuperación, saneamiento de seguridad y ampliaciones ejecutadas

Se creó la rama aislada `feat/final-academic-release-social-unsch` sobre `origin/main` (`eb05358`) sin comandos destructivos, preservando el 100 % del trabajo previo y ejecutando las mejoras completas de las Fases 1 a 16:

- **Saneamiento de seguridad y `.gitignore`:** se eliminó `docs/08-rendimiento/evidencias/k6/accounts.json` (que contenía JWT sintéticos de pruebas locales), moviendo la generación temporal de sesiones k6 a `os.tmpdir()` con borrado automático, y se bloquearon en [`.gitignore`](../../.gitignore) las rutas `backups/`, `**/accounts.json`, `apps/web/.next-e2e/`, `apps/web/.next-*/` e `informe/`. Los 6 directorios/documentos antiguos ajenos al release permanecen intactos en el disco del autor y excluidos de Git.
- **Cierre técnico de los pendientes `P-30`, `P-31`, `P-32` y `P-33`:**
  - **`P-30` resuelto:** arranque controlado de Redis (`waitForRedisReady`) + guarda `client.status === 'ready'` + coalescencia *single-flight* (`0` errores de arranque verificados).
  - **`P-31` resuelto:** respaldo lógico comprimido y cifrado con **`AES-256-GCM`** (`SUNSCHBK`), poda por retención, prueba `npm run test:backup` integrada en CI y asistente de programación local segura `scripts/register-local-backup-task.ps1`.
  - **`P-32` resuelto:** especificación formal de las **11 áreas funcionales (`SDD-01` a `SDD-11`)** en 17 dimensiones cada una.
  - **`P-33` resuelto:** verificación completa de solo lectura de `https://www.socialunsch.me` (`0,00 USD` Año 1 vía GitHub Student Pack), DNS, TLS 1.3, CDN `HIT` y CORS.

---

## 3. Matriz Maestra de Reconciliación (`Informe v1.0` vs. `Local Inicial` vs. `GitHub main` vs. `Producción` vs. `Entrega Final`)

| Componente | Reportado en Informe v1.0 (`2026-12-10`) | Local inicial recuperado | GitHub `main` (`eb05358`) | CI en `main` (`eb05358`) | Producción viva (`2577b8a`) | Evidencia verificada | Estado final en rama `feat/final-academic-release-social-unsch` (`2026-12-14`) |
|---|---|---|---|---|---|---|---|
| **Rutas y operaciones OpenAPI** | `57` rutas / `72` operaciones | `57` / `72` (sin confirmar) | `56` / `71` | Validaba `56` | **`56` rutas / `71` operaciones** | [`docs/api/openapi.json`](../api/openapi.json) y sonda a Render | **`57` rutas / `72` operaciones HTTP** sincronizadas (`openapi:validate` en verde) + [`websocket-chat.md`](../api/websocket-chat.md) |
| **Observabilidad de caché (`GET /health/cache`)** | Activo | Implementado sin `hitRatio` ni `fallbacks` | Ausente | No ejecutado | **HTTP `404`** (pre-merge) | [`health.routes.ts`](../../apps/api/src/health/health.routes.ts) | **Enriquecido, probado y documentado en OpenAPI** (`status`, `hitRatio`, `coalesced`, `fallbacks`, `circuitState`) |
| **Caché Redis de catálogos (`P-23`, `P-30`)** | Hit ratio `~99,995 %`; `3` errores al arranque (`P-30`) | Sin *single-flight* y con carrera `P-30` | Ausente | No ejecutado | No desplegada aún | [`cache-beneficio-2026-12-13.json`](../08-rendimiento/cache/cache-beneficio-2026-12-13.json) | **Resiliente con *single-flight*, `0` errores de arranque (`P-30` cerrado) y `-100 %` conexiones PG a `200 req/s`** |
| **Migraciones SQL** | `11` (`001`..`011`) | `001`..`011` en disco | `001`..`010` | Probaba `001`..`010` | `001`..`010` aplicadas | [`011_feed_scalability_index.sql`](../../apps/api/src/database/migrations/sql/011_feed_scalability_index.sql) | **`11` migraciones verificadas por SHA-256** en `migrations.real.test.ts` y `test:backup` |
| **Suites y pruebas automatizadas** | `82` suites / `886` pruebas | `82` suites / `886` pruebas | `79` suites / `~840` pruebas | `4` jobs en verde | N/A | [`evidencias/resultados-pruebas-2026-12-14.json`](evidencias/resultados-pruebas-2026-12-14.json) | **`85` suites / `909` pruebas automatizadas (`100 %` en verde)**, cobertura `>= 90 %` en los 4 ejes |
| **Jobs de GitHub Actions CI** | `5` jobs | `5` jobs en `ci.yml` sin confirmar | `4` jobs | `4/4` en verde | CD automático desde `main` | [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) | **`5` jobs bloqueantes** (incluyendo `test:backup` y `test:browser:accounts`) + [`k6-load.yml`](../../.github/workflows/k6-load.yml) manual |
| **E2E multi-cuenta y navegador** | `7` pruebas HTTP con 2 cuentas + `4` Chromium | Solo existía `tests/e2e/two-accounts.e2e.test.js` | No publicado | Solo `4` trayectos Chromium | Operativo | [`tests/browser/two-accounts.e2e.test.js`](../../tests/browser/two-accounts.e2e.test.js) | **Conservadas las `7` pruebas HTTP + nueva suite Playwright de `12` trayectos con 3 cuentas, WebSocket y Storage real (`12/12`)** |
| **Campaña Grafana k6** | `7` fases, `382 s`; `dropped_iterations` a `400 req/s` | JSON del `2026-12-10` con saturación del generador | No publicado | N/A (local aislado) | Prohibido cargar prod | [`k6-campana-2026-12-13.json`](../08-rendimiento/k6/k6-campana-2026-12-13.json) | **Conservado JSON histórico + nueva campaña de `9` fases + verificación `429` con `0` iteraciones descartadas** |
| **Escalabilidad PostgreSQL** | `200 000` filas (`27,257 → 1,172 ms`, `-95,7 %`) | `4` etapas y `5` consultas | No publicado | N/A | `001`..`010` activas | [`postgres-escalabilidad-2026-12-13.json`](../08-rendimiento/postgresql/postgres-escalabilidad-2026-12-13.json) | **Ampliada a `5` etapas (`1k..200k`) y `7` áreas (`25,749 → 0,992 ms`, `-96,15 %`, `34,7×` en pool concurrente)** |
| **Escalabilidad Backend y UI/UX** | Saturación de `1` instancia; sin auditoría UI multi-ancho | Sin comparación `1 vs 2` ni barrido responsive | Sin comparación | N/A | `1` instancia Render Free | [`backend-escalabilidad-1vs2-2026-12-14.json`](../08-rendimiento/backend/backend-escalabilidad-1vs2-2026-12-14.json) | **Medido `1 vs 2` instancias (`+30,20 %` hasta `1 758,40 req/s`) y auditadas `72/72` vistas (`0` desbordamientos)** |
| **Especificaciones SDD (`P-32`)** | `7` de `11` áreas (`64 %`) | Solo `SDD-01`..`SDD-07` | Solo `SDD-01`..`SDD-07` | N/A | `11` áreas activas | [`07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md) | **`11` de `11` áreas (`100 %`, `SDD-01`..`SDD-11`)** en 17 dimensiones + matriz completa |
| **Dominio oficial, DNS y CDN (`P-33`)** | Decía *"sin dominio propio"* | `README.md` actualizado el `2026-12-11` | Citado en `README.md` | N/A | **`https://www.socialunsch.me` activo** | [`evidencias/dns-cdn-produccion-2026-12-14.json`](evidencias/dns-cdn-produccion-2026-12-14.json) | **Verificado DNS, TLS 1.3, redirecciones `308`, CDN `HIT` y CORS (`0,00 USD` Año 1)** |
| **Respaldos cifrados (`P-31`)** | Manual sin cifrado ni programación | `test-backup-restore.js` esperaba `'5'` migraciones | Desactualizado | No corría en CI | Manual | [`scripts/backup-postgres.js`](../../scripts/backup-postgres.js) | **Cifrado `AES-256-GCM` (`SUNSCHBK`), `11` migraciones verificadas en CI y programador local seguro** |

[← Volver al índice de entrega final](README.md)

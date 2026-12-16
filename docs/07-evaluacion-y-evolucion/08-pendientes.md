# Pendientes y evolución técnica

> **Actualización de cierre académico final (`2026-12-14`, rama `feat/final-academic-release-social-unsch`):** En esta entrega se resolvieron con código, pruebas automatizadas y evidencias reproducibles los cuatro pendientes abiertos de la revisión del `2026-12-10` (**`P-30`**, **`P-31`**, **`P-32`** y **`P-33`**), además de corregir las iteraciones descartadas de k6, validar `1 vs 2` instancias de backend y auditar `72/72` vistas UI/UX. Las tablas previas del `2026-12-10`, `2026-11-29` y `2026-10-30` se conservan intactas debajo por trazabilidad histórica.
>
> | ID | Hallazgo | Estado vigente (`2026-12-14`) | Cómo se resolvió / Evidencia verificable |
> |---|---|---|---|
> | **P-30** | Errores transitorios de caché en los primeros milisegundos de arranque | **Resuelto y verificado (`0` errores)** | `waitForRedisReady(client, 1500)` en `bootstrap.ts` + guarda `client.status === 'ready'` y coalescencia *single-flight* en [`cache.provider.ts`](../../apps/api/src/shared/cache/cache.provider.ts). Confirmado con `erroresArranque: 0` en [`cache-beneficio-2026-12-13.json`](../08-rendimiento/cache/cache-beneficio-2026-12-13.json) y `catalogs.cache.real.test.ts` |
> | **P-31** | Respaldo de PostgreSQL sin cifrado ni mecanismo de programación | **Resuelto (cifrado AES-256-GCM + programación local segura)** | Formato autenticado `SUNSCHBK` (`gzip` + `scrypt` + `AES-256-GCM` + `--retain-days`) en [`backup-postgres.js`](../../scripts/backup-postgres.js), validado en CI (`npm run test:backup`, 11 migraciones + detección de adulteración) y programador local [`register-local-backup-task.ps1`](../../scripts/register-local-backup-task.ps1) (requiere activación explícita del propietario con sus credenciales) |
> | **P-32** | Especificación SDD cubría solo 7 de las 11 áreas funcionales | **Resuelto (`11/11` áreas especificadas)** | Redactadas íntegramente `SDD-08` (Chat y WebSocket), `SDD-09` (Marketplace), `SDD-10` (Wiki-Files) y `SDD-11` (Medios y Storage) con las 17 dimensiones exigidas y matriz completa en [`07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md) y [`04-especificaciones-sdd.md`](../09-entrega-final/04-especificaciones-sdd.md) |
> | **P-33** | Proyecto reportado previamente sin dominio propio ni verificación DNS/CDN | **Resuelto en producción (`https://www.socialunsch.me`)** | Dominio `socialunsch.me` activo (`0,00 USD` Año 1 vía GitHub Student Pack + Namecheap BasicDNS), TLS 1.3, redirecciones `308`, caché CDN `HIT` y CORS verificado en [`05-dominio-dns-cdn.md`](../05-despliegue-y-operacion/05-dominio-dns-cdn.md) y [`dns-cdn-produccion-2026-12-14.json`](../09-entrega-final/evidencias/dns-cdn-produccion-2026-12-14.json) |
> | **P-29** | Una sola instancia Node.js con `DB_POOL_MAX=15` satura a partir de `50 VU` continuos | **Caracterizado empíricamente y aceptado en capa gratuita** | Medido el salto `1 vs 2` instancias locales detrás de proxy ([`../08-rendimiento/backend/README.md`](../08-rendimiento/backend/README.md): `+30,20 %` en caudal hasta `1 758,40 req/s` y `-23,0 %` en `p95` con pool `2×15`). En producción se mantiene `1` instancia por restricción `0,00 USD` ([ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)) |
> | **P-14** | Tres pantallas prototipo sin módulo de backend (`/moderation`, `/jobs`, `/settings`) | **Aceptado y señalizado honestamente** | Las 9 pantallas del núcleo operan contra la API real (verificadas en 12 trayectos Playwright multi-cuenta); las 3 vistas fuera de alcance muestran `PrototypeNotice` explícito |
> | **P-15** | Token JWT almacenado en `localStorage` | **Aceptado en alcance actual** | Necesario mientras frontend (`www.socialunsch.me`) y API (`social-unsch.onrender.com`) residan en dominios raíz distintos bajo planes gratuitos; mitigado con sanitización XSS y `Helmet` |
> | **P-05 / P-26** | Despliegue separado de `apps/radar` y `apps/feed` en la nube | **Diferido explícitamente por ADR-012** | Ambos servicios están implementados y pasan en CI (`e2e-http`), pero permanecen en modo `local` en Render Free para evitar *cold starts* encadenados |

---

> **Registro histórico — Actualización del 2026-12-10 (campaña inicial de medición y corrección documental).** Esta ronda cerró cuatro hallazgos de la revisión previa y abrió `P-29..P-31`.
>
> | ID | Hallazgo | Estado (2026-12-10) | Evidencia / Nota |
> |---|---|---|---|
> | P-14 | Pantallas web simuladas | **Reducido de seis a tres** | Siguen siendo prototipo moderación, empleo y ajustes. Marketplace, wiki-banco, chat, matchmaking y carpooling consumen la API desde el PR #16 |
> | P-21 | Documentación contradictoria entre README, matriz y mapa de despliegue | **Resuelto** | README, [inventario](01-inventario-de-implementacion.md), [matriz](../funcionalidades/MATRIZ_TRAZABILIDAD.md) y [mapa de despliegue](../05-despliegue-y-operacion/01-mapa-de-despliegue.md) corregidos y fechados |
> | P-22 | Sin pruebas de carga ni criterio de rendimiento reproducible | **Resuelto** | `npm run load` sobre pila aislada; evidencia en [docs/08-rendimiento](../08-rendimiento/README.md) |
> | P-23 | Caché sin justificación ni medición | **Resuelto** | Caché del catálogo institucional con TTL, invalidación y cortacircuitos; beneficio medido en [docs/08-rendimiento](../08-rendimiento/README.md) |
> | P-24 | E2E solo con almacenamiento en memoria y una cuenta | **Resuelto** | [tests/e2e/two-accounts.e2e.test.js](../../tests/e2e/two-accounts.e2e.test.js): dos cuentas reales y `supabase/storage-api` real en contenedor |
> | P-28 | La primera página del Feed sin filtros no escalaba con el volumen | **Resuelto y re-medido** | Corregido con `011_feed_scalability_index.sql` (`Index Scan sobre idx_feed_posts_visible_created`, curva plana hasta 200k filas) |
> | P-29 | Un solo proceso de API satura en torno a 500 solicitudes/s | **Abierto (aceptado)** | Véase tabla vigente `2026-12-14` arriba |
> | P-30 | Errores de caché en los primeros ms del arranque | **Abierto en 2026-12-10 → Resuelto el 2026-12-13** | Véase tabla vigente `2026-12-14` arriba |
> | P-31 | El respaldo existe pero no está programado | **Abierto en 2026-12-10 → Resuelto el 2026-12-14** | Véase tabla vigente `2026-12-14` arriba |

> **Registro histórico — Cierre académico sin presupuesto (2026-11-29, [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)):**
>
> | ID | Hallazgo | Estado (2026-11-29) | Evidencia / Nota |
> |---|---|---|---|
> | P-01 | `test-real` en CI | **Resuelto** | En `main` (PR #12) y ampliado en `.github/workflows/ci.yml` |
> | P-02 | Sin respaldo verificado de PostgreSQL | **Resuelto** | `scripts/backup-postgres.js` + `scripts/test-backup-restore.js` |
> | P-03 | Sin rate limiting en rutas públicas ni `trust proxy` | **Resuelto** | `rate-limit.middleware.ts` + `TRUST_PROXY=1` |
> | P-04 | Scripts heredados riesgosos en `migrations/` | **Resuelto** | Eliminados los 11 ejecutores/SQL heredados inseguros |
> | P-05 | Radar/Feed sin desplegar en producción | **Diferido por ADR-012** | Producción gratuita permanece en Opción A (`RADAR_MODE=local`, `FEED_MODE=local`) |
> | P-06 / P-08 | Lógica duplicada de Radar entre API y servicio | **Resuelto** | Consolidada en `packages/radar-domain` (100 % cobertura + regla `radar-domain-puro`) |
> | P-12 | Configuración de despliegue no versionada | **Resuelto** | Añadidos `render.yaml` y `apps/web/vercel.json` |
> | P-16 | Sin pruebas de componentes web ni navegador | **Resuelto** | RTL + `jsdom` en `apps/web/tests` + Chromium Playwright en `tests/browser/` |
> | P-17 | Correo sensible a mayúsculas en login/registro | **Resuelto** | Normalización `.trim().toLowerCase()` + `LOWER(u.email)` |
> | P-18 | Validación laxa de decimales/tipos en Radar | **Resuelto** | Enteros estrictos y validación textual en `packages/radar-domain` |
> | P-19 | `apps/radar` montado en raíz y `localhost` en CORS prod | **Resuelto** | Retirado montaje `/` y limpiado CORS prod |
> | P-20 | Aceptación de términos sin exigencia en servidor | **Resuelto** | `requireTermsAccepted` (`403 ERR_TERMS_NOT_ACCEPTED`) + token renovado |
> | P-27 | `apps/feed` sin pruebas dedicadas con pool real PG | **Resuelto** | `apps/feed/tests/real/feed.pool.real.test.ts` (`npm run test:real:feed`) |

Ver también: [Estado actual y evidencias](07-estado-actual-y-evidencias.md) · [Métricas](06-metricas.md) · [Auditoría y sincronización final](../09-entrega-final/01-auditoria-y-sincronizacion.md)

[← Índice](../README.md)

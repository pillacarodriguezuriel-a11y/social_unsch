# Cierre del Release Académico en Capa Gratuita (SOCIAL-UNSCH)

**Fecha de verificación:** 2026-11-29  
**Rama candidata:** `free_tier_academic_release`  
**Decisión arquitectónica vigente:** [ADR-012: Release académico en capa gratuita sin presupuesto](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)

---

## 1. Matriz de evidencias (estado inspeccionado vs. acciones ejecutadas)

| Ítem | Evidencia actual en repositorio | Estado | Acción aplicada en este release |
|---|---|---|---|
| Rama, cambios y origen | Rama `free_tier_academic_release` sobre `origin/main` (`03726a9`), preservando trabajo local previo | Verificado | Cambios consolidados y verificados en limpio sobre la rama |
| Modos de producción y topología | Producción `origin/main` en Render responde `database: up, radar: up` (`17 354 ms` en frío); subdominios de `radar`/`feed` retornan `404` | Cerrado bajo Opción A | Formalizada Opción A (`RADAR_MODE=local`, `FEED_MODE=local` en Render Free + Vercel Hobby + Supabase Free + Upstash Free) en `ADR-012`, `render.yaml` y `apps/web/vercel.json`; despliegue distribuido diferido |
| OpenAPI 3.0.3 y Swagger UI | Faltaba especificación formal y UI | Completado | Generación desde Zod (`apps/api/src/docs/openapi.ts`), `GET /api/openapi.json`, Swagger UI en `GET /api/docs`, artefacto `docs/api/openapi.json` (18 rutas) y validación automática (`npm run openapi:validate` + `openapi.test.ts`) |
| Consolidación de dominios | `Feed` usaba `@social-unsch/feed-domain`; `Radar` duplicaba lógica HTTP/servicio/repositorio entre `apps/api` y `apps/radar` (`P-18`, `P-19`) | Completado | Creado `@social-unsch/radar-domain` (100 % cobertura, validación entera estricta), conectado a `apps/api` y `apps/radar`, con regla de frontera `radar-domain-puro`; `Feed` conserva `@social-unsch/feed-domain` y su dependencia compartida documentada de PostgreSQL/users |
| Seguridad, validación y términos | Faltaba normalización de correo en registro/búsqueda, validación estricta en Feed/Carpooling (riesgo 500), cumplimiento estricto de términos, limitación de tasa en auth/reportes y limpieza de scripts heredados | Completado | Email `.trim().toLowerCase()`, UUID/enteros estrictos (400), `requireTermsAccepted` (403) + renovación de JWT en `PATCH /users/accept-terms`, rate limit acotado con `TRUST_PROXY=1` (429), `DB_POOL_MAX=15`, eliminación de 11 scripts riesgosos heredados |
| Vulnerabilidades de dependencias | `npm audit fix` (sin `--force`) resolvió `qs`/`express@4.22.3` y redujo hallazgos sin romper compatibilidad | Parcial aceptado | Quedan 6 hallazgos en producción (`next@14`, `zod@3`, `tar` bajo `@mapbox/node-pre-gyp`) y 24 totales con `devDependencies` (requieren saltos mayores incompatibles) |
| Cobertura y pruebas reales/E2E/navegador | Worktree Windows fallaba en `testMatch` de Jest; faltaban pruebas reales del pool de `apps/feed` y trayectos reales en navegador | Completado | Corregido `testMatch` en 6 configs; `npm run verify` (709 pruebas), `test:real` (38/38), `test:real:feed` (3/3), `test:e2e` (14/14 HTTP), `test:e2e:feed` (16/16 HTTP), `test:browser` (4/4 Chromium), `test:backup` (OK) |
| Módulos prototipo en frontend | Módulos `wiki-files`, `marketplace`, `jobs`, `moderation`, `settings`, `carpooling` (reservas locales), `matchmaking` (chat local) usaban datos simulados/localStorage sin aviso uniforme | Completado | Añadido `PrototypeNotice.tsx` e indicadores explícitos de estado local/demo conservando la UX y `localStorage` |
| CI reproducible y respaldos | CI ejecutaba matriz doble de Node (`20` y `24`) consumiendo cuota gratuita; faltaba validación OpenAPI, pool real de Feed, browser E2E y script de respaldo reproducible | Completado | `ci.yml` consolidado en Node `20.14.0` LTS con `concurrency`, caché, retención 7 días, `openapi:validate`, `test:real:feed` y `browser-e2e`; creados `scripts/backup-postgres.js` y `scripts/test-backup-restore.js` |

---

## 2. Verificación de capacidades y límites en capa gratuita (al 2026-11-29)

Evaluación basada en documentación oficial pública de cada proveedor y observación directa sobre los endpoints desplegados en producción (sin acceso a facturación ni paneles privados del propietario). **Ninguno depende de créditos promocionales temporales.**

| Proveedor / Rol | Plan sin costo | Límites relevantes para SOCIAL-UNSCH | Impacto y mitigación aplicada |
|---|---|---|---|
| **Vercel** (`apps/web`) | Hobby (`0 USD/mes`) | Solo uso personal, aprendizaje o no comercial (uso académico válido); 100 GB Fast Data Transfer/mes, 1 000 000 invocaciones y tope de duración hasta 300 s en funciones, pausando si excede la ventana mensual sin cobro | Frontend Next.js prerenderizado estáticamente (`14/14` rutas) con llamadas cliente directas a `NEXT_PUBLIC_API_URL` en Render |
| **Render** (`apps/api`) | Free Web Service (`0 USD/mes`) | **750 horas de instancia/mes** por espacio, **512 MB RAM**, CPU fraccional compartida (~0,1 CPU), **suspensión automática tras 15 min sin tráfico** (~50–60 s de arranque en frío; medido en `17,35 s` el 2026-11-29 y `32,67 s` el 2026-10-30), sin disco persistente | **Opción A:** una sola instancia `apps/api` con `RADAR_MODE=local` y `FEED_MODE=local`, `TRUST_PROXY=1`; `apps/radar` y `apps/feed` no se despliegan en capa gratuita para no multiplicar arranques en frío ni agotar las 750 h/mes |
| **Supabase** (PostgreSQL) | Free (`0 USD/mes`, compute Nano) | **500 MB** de base de datos, máximo **2 proyectos activos**, 5 GB egress/mes, 1 GB File Storage, **pausa tras 7 días de inactividad** (reactivable desde panel dentro de 1 año sin pérdida de datos) | `DB_POOL_MAX=15` (rango `1..50`) para contener conexiones en Nano; respaldo lógico reproducible con `scripts/backup-postgres.js` y recuperación validada con `npm run test:backup` |
| **Upstash** (Redis) | Free (`0 USD/mes`, sin tarjeta) | **500 000 comandos/mes**, **250 MB** de almacenamiento, **10 GB** de ancho de banda mensual, tope de **10 000 comandos/s** y 1 base por cuenta | Limitación de tasa implementada en memoria en `apps/api` (`rate-limit.middleware.ts`, acotada a `maxEntries = 10000`) para **no consumir comandos Upstash** en mitigación de abuso |

---

## 3. Cómo usar Swagger UI, especificación OpenAPI y respaldos

- **Swagger UI interactivo:** levantar `apps/api` (`npm run dev -w @social-unsch/api` o `npm run start -w @social-unsch/api`) y abrir `GET /api/docs`.
- **Especificación cruda OpenAPI 3.0.3:** `GET /api/openapi.json` o archivo versionado [`docs/api/openapi.json`](../api/openapi.json).
- **Regenerar / validar alineamiento OpenAPI:** `npm run openapi:export` y `npm run openapi:validate`.
- **Respaldo y prueba de restauración PostgreSQL:** `node scripts/backup-postgres.js` (`DATABASE_URL=...`) y `npm run test:backup` sobre Docker local.

---

## 4. Limitaciones honestas y trabajo explícitamente diferido

1. **Sin despliegue distribuido en producción (`Opción B` diferida):** aunque `apps/radar` y `apps/feed` pasan paridad, aislamiento y HTTP E2E en local, activar 3 servicios Web Free en Render consumiría rápidamente las 750 h/mes y sumaría arranques en frío encadenados y latencia extra de red interna.
2. **Limitación de tasa en memoria:** no sobrevive reinicios/suspensiones de Render Free ni se comparte entre múltiples instancias; se aceptó explícitamente para proteger la cuota gratuita de Upstash Redis y corresponde a una única instancia `apps/api`.
3. **Almacenamiento de sesión en frontend (`localStorage`):** mantenido intacto para compatibilidad con despliegue cross-origin Vercel ↔ Render sin cookies de terceros bloqueadas por navegadores modernos.
4. **Umbrales de rendimiento de Feed (`P-26`):** no han sido aprobados por el propietario; toda medición de Feed permanece **EXPLORATORIA** y su repetición 1 en local (`+22,44 %`) excedió el 20 % propuesto.
5. **Dependencias npm con saltos mayores pendientes:** las 6 vulnerabilidades remanentes en producción (`next@14`, `zod@3`, `@mapbox/node-pre-gyp`/`tar`) exigen actualizaciones mayores fuera de este alcance de parches compatibles (`npm audit fix --force` prohibido explícitamente).
6. **Observación de plataforma real post-cambio:** falta desplegar este candidato de `free_tier_academic_release` y confirmar los tiempos y salud reales en los paneles de Vercel, Render, Supabase y Upstash con cuentas del propietario.

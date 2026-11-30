# Evidencias del Sprint 3

Esta carpeta reúne únicamente artefactos pequeños y sanitizados sin credenciales ni datos personales, junto con enlaces directos a los reportes de GitHub Actions.

---

## 1. Artefacto local de producción (solo lectura)

- **Archivo:** [`produccion-readonly-2026-11-29.json`](produccion-readonly-2026-11-29.json)
- **Fecha y hora:** `2026-11-29T23:11:51-05:00` (`2026-11-30T04:11:51.482Z`)
- **Commit / versión de referencia:** `5c32c0f` en `main`
- **Entorno:** `production` (Vercel Hobby + Render Free + Supabase Free Nano + Upstash Free)
- **Procedimiento:** 12 solicitudes HTTP `GET` de solo lectura sobre endpoints públicos, OpenAPI/Swagger, CORS (`Origin: https://social-unsch-lemon.vercel.app`) y rutas protegidas sin token.
- **Resultado esperado:** Frontend (`200`), `/health/live` (`200`), `/health/ready` (`200` con `database: up` y `radar: up`), `/api/docs/` (`200`), `/api/openapi.json` (`200`, `3.0.3`, `18` rutas), `/api/v1/catalogs` (`200` + `access-control-allow-origin`), rutas protegidas sin token (`401 ERR_AUTH_TOKEN_MISSING`) y servicios separados (`404`).
- **Resultado real:** Todos los códigos y cabeceras observados coincidieron con lo esperado (tiempos de respuesta cálidos entre `143 ms` y `981 ms`; en una sonda previa en frío tras inactividad ese mismo día `/health/live` tardó `17 354 ms`).
- **Limitaciones:** No ejecuta inicio de sesión ni escritura autenticada en producción; tampoco equivale a un recorrido completo de usuario en el navegador sobre la nube.

---

## 2. Ejecuciones de CI en GitHub Actions

| Fecha | Commit | Rama / Evento | Entorno | Comando / Jobs | Resultado esperado | Resultado real | Enlace |
|---|---|---|---|---|---|---|---|
| `2026-11-30T04:04Z` (`2026-11-29T23:04-05:00`) | `5c32c0f` | `main` (`PR #14`) | `CI` (GitHub Actions Ubuntu + Node `20.14.0` + PostgreSQL 15 + Redis 7 + Chromium) | Workflow [ci.yml](../../../../.github/workflows/ci.yml): `verify`, `test-real`, `e2e-http`, `browser-e2e` | `success` en los 4 jobs | **completed / success** | [Ejecución 46350871287](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46350871287) |
| `2026-11-30T03:48Z` (`2026-11-29T22:48-05:00`) | `a3dd94e` | `main` (`PR #13`) | `CI` | Mismos 4 jobs sobre el release de código (`openapi:validate`, cobertura, `test:real`, `test:real:feed`, `test:e2e`, `test:e2e:feed`, `test:browser`) | `success` en los 4 jobs | **completed / success** (4/4 jobs verificados) | [Ejecución 46349289586](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46349289586) |
| `2026-11-30T03:46Z` | `d779bdc` | `free_tier_academic_release` (`PR #13`) | `CI` | Mismos 4 jobs | `success` | **completed / success** | [Ejecución 46349269714](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46349269714) |

---

## 3. Verificación local sobre commit de código `d779bdc`

- **Entorno:** `local` (Docker PostgreSQL 15/16 + Redis 7 + Chrome headless sobre puertos aislados)
- **Procedimiento y resultados registrados en [06-metricas.md](../../../07-evaluacion-y-evolucion/06-metricas.md):**
  - `npm run openapi:validate`: `18` rutas sincronizadas (`exit 0`).
  - `npm run verify`: `709` pruebas (`682` Jest backend/dominios con cobertura >= 90 % en los 4 ejes + `20` componentes web + `7` scripts), `0` infracciones de límites, compilación completa incluyendo `14/14` rutas de Next.js.
  - `npm run test:real` (`38/38`) y `npm run test:real:feed` (`3/3`).
  - `npm run test:e2e` (`14/14` HTTP backend) y `npm run test:e2e:feed` (`16/16` HTTP backend).
  - `npm run test:browser` (`4/4` trayectos reales en Chromium headless).
  - `npm run test:backup` (respaldo y restauración PostgreSQL con integridad completa).
- **Limitaciones:** Los resultados locales y de CI demuestran el comportamiento sobre infraestructura desechable en contenedor; el flujo autenticado completo con usuario real en la nube (`Vercel ↔ Render ↔ Supabase ↔ Upstash`) se verifica en vivo durante la demostración con la cuenta autorizada.

[← Volver al índice del Sprint 3](../README.md)

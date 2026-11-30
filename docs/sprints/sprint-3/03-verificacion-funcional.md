# Verificación Funcional — Sprint 3

Este documento describe el flujo funcional reproducible para demostrar la integración real entre el navegador, el frontend en Vercel, la API en Render, PostgreSQL en Supabase y Redis en Upstash, separando con rigor lo ya verificado mediante sondas públicas o pruebas Docker/Chromium de lo que requiere ejecución manual con cuenta autorizada.

> **Distinción obligatoria de alcance:**
> - Que `GET /login` responda `200` **no demuestra** un inicio de sesión exitoso.
> - Que `GET /api/v1/catalogs` responda `200` con cabecera CORS **no demuestra** el recorrido completo de usuario en el navegador.
> - Que `GET /health/ready` responda `200` (`database: up, radar: up`) **no garantiza** por sí solo la corrección de todas las funcionalidades de negocio.
> - Las pruebas locales y de CI en Docker (`npm run test:browser`, `test:e2e`, `test:e2e:feed`) verifican el código compilado en infraestructura desechable, **no equivalen** a una verificación autenticada ejecutada contra producción.

---

## 1. Flujo funcional de demostración (Navegador → Frontend → API → PostgreSQL → respuesta)

**Política de seguridad:** no se almacenan contraseñas ni tokens de cuentas reales en el repositorio. Si durante la demostración se crea una publicación de prueba en producción, debe etiquetarse explícitamente como demostración (por ejemplo, `[DEMO SPRINT 3] ...`) y no debe intentarse eliminar mediante comandos ad hoc si no existe endpoint de borrado autorizado.

| Paso | Acción del usuario | Resultado esperado | Componentes participantes | Resultado real observado | Referencia de evidencia |
|---|---|---|---|---|---|
| **1** | Abrir https://social-unsch-lemon.vercel.app y navegar a `/login` o `/register` | La interfaz carga en español (`200`) y `/register` obtiene facultades y escuelas reales | Navegador → Vercel Hobby (`apps/web`) → Render (`GET /api/v1/catalogs`) → Supabase (`faculties`, `professional_schools`) | **VERIFICADO en producción (solo lectura):** `/`, `/login` y `/register` devuelven `200`; `GET /api/v1/catalogs` con `Origin` Vercel devuelve `200`, cabecera `access-control-allow-origin` y catálogos reales | [`produccion-readonly-2026-11-29.json`](evidencias/produccion-readonly-2026-11-29.json) |
| **2** | Iniciar sesión en `/login` con una cuenta institucional `@unsch.edu.pe` autorizada para demostración (y aceptar términos si aplica) | Autenticación `200` con token JWT `RS256` guardado para la sesión y redirección al panel principal; las rutas protegidas rechazan peticiones sin token | Navegador → Vercel → Render (`POST /api/v1/auth/login`, opcional `PATCH /api/v1/users/accept-terms`) → Supabase (`users`) | **PENDIENTE DE VERIFICACIÓN en producción** (no se dispuso de cuenta demo ni permiso de escritura en la revisión). **VERIFICADO en entorno local/CI:** guarda `401` activa en producción; flujo completo de login, aceptación de términos y renovación JWT verificado en Chromium Docker | Producción guardas `401` en [`produccion-readonly-2026-11-29.json`](evidencias/produccion-readonly-2026-11-29.json); local/CI en [`journeys.e2e.test.js`](https://github.com/pillacarodriguezuriel-a11y/social_unsch/blob/d779bdc/tests/browser/journeys.e2e.test.js) |
| **3** | Abrir la vista principal del **Feed** dentro del panel | Listado paginado de publicaciones reales provenientes de PostgreSQL | Navegador → Vercel → Render (`GET /api/v1/feed`, `requireAuth` + `requireTermsAccepted`) → Supabase (`feed_posts JOIN users`) | **PENDIENTE DE VERIFICACIÓN en producción.** **VERIFICADO en entorno local/CI:** lectura paginada validada en Chromium, E2E HTTP y pruebas reales de PostgreSQL | [`06-metricas.md`](../../07-evaluacion-y-evolucion/06-metricas.md) · [CI 46350871287](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46350871287) |
| **4** | Escribir y enviar una publicación claramente etiquetada como demostración (p. ej. `[DEMO] Verificación Sprint 3`) | Creación exitosa (`201`), entrada visible en la lista tras sanitización | Navegador → Vercel → Render (`POST /api/v1/feed` en `@social-unsch/feed-domain`) → Supabase (`INSERT INTO feed_posts`) → respuesta JSON | **PENDIENTE DE VERIFICACIÓN en producción.** **VERIFICADO en entorno local/CI** | Trayecto 3 en [`journeys.e2e.test.js`](https://github.com/pillacarodriguezuriel-a11y/social_unsch/blob/d779bdc/tests/browser/journeys.e2e.test.js) |
| **5** | Recargar la página del navegador (`F5` / *Reload*) | La sesión permanece activa y el navegador vuelve a solicitar el Feed al backend | Navegador → Vercel → Render (`GET /api/v1/auth/profile-me` y `GET /api/v1/feed`) → Supabase | **PENDIENTE DE VERIFICACIÓN en producción.** **VERIFICADO en entorno local/CI** | Trayecto 3 en [`journeys.e2e.test.js`](https://github.com/pillacarodriguezuriel-a11y/social_unsch/blob/d779bdc/tests/browser/journeys.e2e.test.js) |
| **6** | Verificar que la publicación de demostración continúa visible tras la recarga | Confirmación de persistencia real en base de datos relacional (no solo estado en memoria del navegador) | Navegador ← Render ← Supabase (`feed_posts`) | **PENDIENTE DE VERIFICACIÓN en producción.** **VERIFICADO en entorno local/CI** | Trayecto 3 en [`journeys.e2e.test.js`](https://github.com/pillacarodriguezuriel-a11y/social_unsch/blob/d779bdc/tests/browser/journeys.e2e.test.js) |
| **7** | *(Opcional si alcanza el tiempo)* Abrir **Campus Radar** (`/radar`), consultar estados y registrar un reporte válido | Lectura de los 7 nodos desde Redis y registro del voto del usuario dentro de la ventana TTL de 900 s | Navegador → Vercel → Render (`GET /api/v1/radar/status`, `POST /api/v1/radar/report` en `@social-unsch/radar-domain`) → **Upstash Redis** | **PENDIENTE DE VERIFICACIÓN autenticada en producción** (`/health/ready` sí confirma `radar: up`). **VERIFICADO en entorno local/CI** (Chromium + Redis 7 real + 3 votos de consenso) | Trayecto 4 en [`journeys.e2e.test.js`](https://github.com/pillacarodriguezuriel-a11y/social_unsch/blob/d779bdc/tests/browser/journeys.e2e.test.js) y [`radar.real.test.ts`](https://github.com/pillacarodriguezuriel-a11y/social_unsch/blob/d779bdc/apps/api/tests/real/radar.real.test.ts) |

---

## 2. Explicación técnica breve del recorrido de datos

### Flujo relacional principal (Feed / Auth / Catálogos / Carpooling / Matchmaking)
1. El **Navegador** interactúa con la UI servida por **Vercel** (`apps/web`).
2. Al ejecutar una acción (por ejemplo, publicar en el Feed), el cliente HTTP (`axios`) envía una petición `HTTPS` hacia **Render** (`apps/api`) incluyendo `Authorization: Bearer <JWT>`.
3. Express valida CORS, limitación de tasa en memoria, firma RS256 del token (`requireAuth`), aceptación de términos (`requireTermsAccepted`) y esquema Zod de entrada.
4. La lógica de dominio (`@social-unsch/feed-domain` o módulo correspondiente) ejecuta SQL parametrizado contra **Supabase PostgreSQL** usando el pool (`DB_POOL_MAX=15`) y devuelve el recurso serializado al navegador.

### Flujo de caché efímera en Redis (Campus Radar)
1. En `GET /api/v1/radar/status`, `apps/api` (mediante `@social-unsch/radar-domain`) ejecuta un *pipeline* de lectura contra **Upstash Redis** (`rediss://`) sobre las claves vigentes de cada punto del campus (comedor, rectorado, 4 pisos de biblioteca y alerta). Si no hay consenso vigente en la ventana de 15 minutos (`TTL = 900 s`), retorna `"indefinido"` sin consultar PostgreSQL.
2. En `POST /api/v1/radar/report`, un script/operación atómica en Redis impide que el mismo `user_id` del JWT vote dos veces por el mismo estado dentro de la ventana y consolida el nuevo estado cuando al menos **3 usuarios distintos** coinciden.

[← Volver al índice del Sprint 3](README.md)

# Guion de Demostración en Vivo (Máximo 5 minutos) — Sprint 3

---

## Lista de verificación previa a la exposición

Realizar estos pasos **5 minutos antes** de comenzar (no usar scripts automáticos periódicos de *keep-alive*):

- [ ] Realizar una comprobación manual única abriendo `https://social-unsch.onrender.com/health/ready` y `https://social-unsch-lemon.vercel.app/login` para confirmar disponibilidad y despertar Render Free tras suspensión.
- [ ] Tener lista e iniciable una **cuenta de demostración `@unsch.edu.pe` autorizada** en un bloque de notas fuera de pantalla (nunca escribir contraseñas en archivos del repositorio ni mostrar `Application → Local Storage` o cabeceras `Authorization` completas en *DevTools*).
- [ ] Abrir exactamente 5 pestañas en orden en el navegador:
  1. **Pestaña 1:** https://social-unsch-lemon.vercel.app (aplicación web desplegada en Vercel)
  2. **Pestaña 2:** https://social-unsch.onrender.com/health/ready (estado en tiempo real de API, PostgreSQL y Redis)
  3. **Pestaña 3:** https://social-unsch.onrender.com/api/docs/ (Swagger UI / OpenAPI 3.0.3)
  4. **Pestaña 4:** Índice del Sprint 3 y C4 en GitHub (`docs/sprints/sprint-3/README.md` y `docs/04-modelo-c4/Nivel2-DiagramadeContenedores.md`)
  5. **Pestaña 5:** GitHub Actions del repositorio (`https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions`)
- [ ] Confirmar que `devtools` (si se muestra *Network*) tenga ocultas cabeceras sensibles y no registre secretos en pantalla.

---

## Guion cronometrado (5:00 minutos)

### 0:00 – 0:30 · Propósito y URL pública de la aplicación
- **Pestaña / archivo a abrir:** **Pestaña 1** (`https://social-unsch-lemon.vercel.app`).
- **Acción a realizar:** Mostrar la pantalla de acceso en la URL pública y señalar el dominio `.vercel.app`.
- **Qué decir:** *"Buenas tardes. Presento el Sprint 3 de SOCIAL-UNSCH, plataforma web cooperativa para la comunidad de la Universidad Nacional de San Cristóbal de Huamanga. La aplicación ya se encuentra integrada y accesible públicamente mediante esta URL en Vercel, conectada a nuestra API REST en Render, PostgreSQL en Supabase y Redis en Upstash."*
- **Qué demuestra:** Aplicación desplegada y accesible desde Internet mediante URL pública real.

### 0:30 – 2:30 · Flujo funcional en vivo (2 min)
- **Pestaña / archivo a abrir:** **Pestaña 1** (`https://social-unsch-lemon.vercel.app/login` → Dashboard / Feed / opcional Radar; tener abierta la columna de *Network* filtrada por `Fetch/XHR` si se desea mostrar las respuestas `200`/`201`).
- **Acción a realizar:**
  1. Iniciar sesión con la cuenta institucional `@unsch.edu.pe` de demostración (mostrar brevemente la aceptación de términos si aparece).
  2. Entrar al **Feed**, crear una publicación corta marcada `[DEMO Sprint 3]` y enviarla.
  3. **Recargar el navegador (`F5`)** y señalar que la publicación sigue cargando desde la API.
  4. *(Si sobra tiempo dentro de los 2 min)* Abrir **Campus Radar**, mostrar los estados en tiempo real y emitir un reporte.
- **Qué decir:** *"Al iniciar sesión, el frontend en Vercel autentica contra la API en Render con JWT RS256 y valida términos de uso en el servidor. Al publicar en el Feed, la API valida con Zod, sanitiza el texto y lo persiste en PostgreSQL de Supabase. Si recargamos el navegador, la publicación vuelve desde la base de datos. En Campus Radar, los reportes se registran en Upstash Redis con TTL de 15 minutos."*
- **Qué demuestra:** Flujo funcional real de extremo a extremo (`Navegador → Frontend → API → PostgreSQL / Redis → Respuesta`), persistencia real y comunicación entre componentes.

### 2:30 – 3:15 · Proveedores de despliegue y responsabilidades (45 s)
- **Pestaña / archivo a abrir:** **Pestaña 2** (`https://social-unsch.onrender.com/health/ready`) y sección de tabla de proveedores en **Pestaña 4** (`docs/sprints/sprint-3/02-integracion-y-despliegue.md`).
- **Acción a realizar:** Mostrar la respuesta JSON `{"status":"ready","checks":{"database":"up","radar":"up"}}` de `/health/ready`.
- **Qué decir:** *"Toda la infraestructura opera en capa gratuita con presupuesto cero: Vercel Hobby sirve el frontend Next.js; Render Free ejecuta la API modular Express; Supabase Free Nano aloja PostgreSQL y Upstash Free gestiona Redis. Como vemos en `/health/ready`, la API comprueba en vivo la conexión tanto a PostgreSQL como a Redis."*
- **Qué demuestra:** Identificación precisa de proveedores, servicios desplegados y verificación en vivo de conectividad de datos.

### 3:15 – 4:15 · Arquitectura implementada y comunicación entre componentes (1 min)
- **Pestaña / archivo a abrir:** **Pestaña 4** (`docs/04-modelo-c4/Nivel2-DiagramadeContenedores.md` y diagrama de `docs/sprints/sprint-3/02-integracion-y-despliegue.md`).
- **Acción a realizar:** Señalar los contenedores del diagrama C4 Nivel 2 y la nota de `ADR-012`.
- **Qué decir:** *"En producción operamos como API modular con Radar y Feed alojados internamente (`RADAR_MODE=local`, `FEED_MODE=local`), manteniendo sus dominios desacoplados en paquetes compartidos (`@social-unsch/radar-domain` y `@social-unsch/feed-domain`). También implementamos y validamos en local/CI sus servicios independientes (`apps/radar` y `apps/feed`), pero diferimos su despliegue separado en producción para no multiplicar arranques en frío ni agotar las 750 horas mensuales gratuitas de Render."*
- **Qué demuestra:** Coherencia honesta entre diagramas C4, decisiones arquitectónicas (`ADR-012`) y topología real en producción.

### 4:15 – 5:00 · Evidencias del repositorio, Swagger UI y CI (45 s)
- **Pestaña / archivo a abrir:** **Pestaña 3** (`https://social-unsch.onrender.com/api/docs/`), **Pestaña 4** (raíz del repositorio GitHub) y **Pestaña 5** (GitHub Actions).
- **Acción a realizar:** Mostrar brevemente los 9 grupos de endpoints en Swagger UI (`/api/docs/`), la estructura del monorepo en GitHub (`apps/`, `packages/`, `docs/`, `render.yaml`, `apps/web/vercel.json`) y la última corrida en verde de `main` con sus 4 jobs.
- **Qué decir:** *"Finalmente, la API documenta sus 18 rutas en vivo con OpenAPI 3.0.3 y Swagger UI (`/api/docs/`). El repositorio público en GitHub incluye el código, diagramas C4, especificación SDD, archivos de despliegue, scripts de respaldo PostgreSQL y un pipeline en GitHub Actions en verde que ejecuta cobertura >= 90 %, pruebas reales contra Postgres/Redis, E2E HTTP y pruebas reales en Chromium. Muchas gracias."*
- **Qué demuestra:** Repositorio Git actualizado y reproducible, documentación API viva y validación automatizada continua.

---

## Plan de respaldo en local

> **Advertencia de alcance:** Usar este respaldo **únicamente** si ocurre una caída o suspensión prolongada de red/nube durante la exposición. Este procedimiento **demuestra la aplicación ejecutándose localmente en el equipo, no la disponibilidad en la nube**.

1. Requisitos activos en el equipo: Docker Desktop en ejecución, Node `>= 20.14.0` y archivos `apps/api/.env` y `apps/web/.env.local` configurados según las plantillas `.env.example`.
2. Comandos verificados del repositorio (`package.json`):
   ```bash
   docker compose up -d
   npm run db:migrate:all
   npm run dev:all
   ```
3. URLs locales resultantes:
   - Frontend: `http://localhost:3001`
   - API / Salud / Swagger UI: `http://localhost:3000/health/ready` y `http://localhost:3000/api/docs`

[← Volver al índice del Sprint 3](README.md)

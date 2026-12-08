# Despliegue, Reversión y Guía de Demostración con Dos Cuentas

> **Importante:** Las funcionalidades de esta rama (`feat/funcionalidades-persistentes-social-unsch`) **no están activadas todavía en producción**. Este documento detalla los pasos manuales exactos requeridos tras aprobar e integrar el Pull Request.

## 1. Migraciones incrementales (`006` a `010`)

Las migraciones son aditivas, idempotentes y conservan todos los IDs, claves foráneas, usuarios y catálogos existentes:

1. `006_matchmaking_skills_and_projects.sql`: catálogo `skills`, columnas de habilidades/disponibilidad en `matchmaking_profiles` y tabla `matchmaking_matches` con unicidad por par ordenado.
2. `007_private_chat.sql`: `user_blocks`, `content_reports`, `conversations`, `conversation_participants`, `conversation_contexts`, `chat_messages` con índices de cursor e idempotencia.
3. `008_media_and_feed_enhancements.sql`: `media_objects`, `media_references`, `feed_posts.client_request_id`, `feed_post_reactions`, `feed_post_comments`.
4. `009_marketplace_and_wiki.sql`: `marketplace_items`, columnas de almacenamiento y hash en `academic_files`, `academic_file_votes` e índices de idempotencia en `file_downloads` y `wiki_credits_log`.
5. `010_carpooling_enhancements.sql`: estado del viaje (`active|completed|cancelled`), `total_seats`, `notes` y estado `SEAT_CANCELLED` en `carpooling_requests`.

Comando contra PostgreSQL de producción (usando conexión directa o Supavisor **Session Mode**, puerto `5432`, **nunca** `db:migrate:all` ni seeds demo):

```bash
npm run db:migrate -w @social-unsch/api
npm run db:migrate:status -w @social-unsch/api
```

## 2. Pasos manuales indispensables en Supabase Storage y Render

### A. Supabase Storage (Panel de Supabase — Plan Free)
1. Abrir **Storage → Buckets → New bucket**.
2. Crear dos buckets **privados** (`Public bucket = OFF`):
   - `social-unsch-media` (imágenes de Feed y Marketplace; límite sugerido en bucket: `2 MB`).
   - `social-unsch-wiki` (documentos de Wiki-Files; límite sugerido en bucket: `10 MB`).
3. No activar políticas RLS abiertas al público ni servicios de transformación de imágenes de pago.

### B. Variables de entorno en Render Free (`apps/api`)
Mantener `RADAR_MODE=local`, `FEED_MODE=local`, `TRUST_PROXY=1`, `RATE_LIMIT_ENABLED=true` y agregar:

- `STORAGE_DRIVER=supabase`
- `SUPABASE_URL=https://<TU_PROYECTO>.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY=<CLAVE_SERVICE_ROLE_DE_SUPABASE>` (solo en servidor, nunca en Vercel/frontend)
- `SUPABASE_MEDIA_BUCKET=social-unsch-media`
- `SUPABASE_WIKI_BUCKET=social-unsch-wiki`
- `MEDIA_SIGNING_SECRET=<CADENA_ALEATORIA_SEGURA_32+_CHARS>`
- `MEDIA_USER_QUOTA_BYTES=26214400`
- `MEDIA_GLOBAL_QUOTA_BYTES=838860800`
- `MEDIA_MAX_IMAGE_BYTES=1048576`
- `MEDIA_MAX_WIKI_BYTES=10485760`

### C. Vercel (`apps/web`)
- Confirmar que `NEXT_PUBLIC_API_URL` apunta a `https://<TU_API_RENDER>/api/v1` (el cliente WebSocket deriva automáticamente `wss://<TU_API_RENDER>/ws/chat`).

## 3. Plan de reversión (código vs. datos)

| Componente | ¿Reversible solo con rollback de código? | Tratamiento de datos |
|---|---|---|
| Endpoints y UI de Matchmaking, Chat, Media, Feed extendido, Marketplace, Wiki-Files y Carpooling | **Sí** (redeploy del commit anterior en Render y Vercel). | Las tablas nuevas (`006`–`010`) y columnas `ADD COLUMN IF NOT EXISTS` no rompen el código anterior de `main`. |
| Objetos ya subidos a Supabase Storage | No se borran automáticamente al revertir código. | Permanecen inactivos en los buckets privados hasta reactivar o purgar manualmente. |
| Movimientos de créditos en `wiki_credits_log` / `users.credits_balance` | No revertir destructivamente con `DROP TABLE`. | Auditar mediante `wiki_credits_log` y aplicar asientos compensatorios si fuera necesario. |

## 4. Guía reproducible de demostración con dos cuentas

Requisitos: dos navegadores o una ventana normal + una ventana incógnito con dos cuentas institucionales distintas (`Cuenta A` y `Cuenta B`) que hayan aceptado términos.

1. **Matchmaking y habilidades reales:**
   - En **Cuenta A** (`/matchmaking` → *Mi Perfil*): crear perfil, agregar habilidad ofrecida `Python` y nueva habilidad `Diseño Gráfico`, guardar y recargar la página (persiste).
   - En **Cuenta B** (`/matchmaking` → *Mi Perfil*): agregar `diseno grafico` (el servidor devuelve el nombre canónico `Diseño Gráfico` sin duplicar) y buscar `Python`.
   - En **Cuenta A** (*Descubrir*): filtrar por escuela real, verificar afinidad real y explicación determinista; enviar interés a B. Comprobar que el chat de Matchmaking todavía está bloqueado (unilateral).
   - En **Cuenta B** (*Descubrir*): enviar interés a A → se confirma **Match Mutuo único** y se habilita «Abrir Chat Privado».
2. **Chat privado 1 a 1:**
   - Intercambiar mensajes entre A y B en `/chat` (llegada en vivo por WebSocket y persistencia al recargar en otro dispositivo).
   - Probar envío de solicitud desde *Perfil* hacia una Cuenta C: comprobar límite de 1 introducción hasta que C acepte; probar bloqueo desde C y comprobar que A ya no puede enviar mensajes.
3. **Feed con imágenes reales, reacciones y comentarios:**
   - En **Cuenta A** (`/`): adjuntar una imagen (< 8 MB, optimizada en cliente a WebP <= 1 MB), publicar, reaccionar y comentar.
   - En **Cuenta B** (`/`): recargar, verificar que ve la imagen, abrir vista ampliada accesible (`Escape` cierra), dar «Me gusta» y comentar.
4. **Marketplace y Wiki-Files:**
   - En **Cuenta A** (`/marketplace`): publicar artículo con fotografía y precio en soles; en **Cuenta B**: consultar detalle, abrir «Contactar por Chat» (referenciado al artículo) y verificar que B no puede editarlo; en **Cuenta A**: marcar como *Vendido*.
   - En **Cuenta A** (`/wiki-files`): subir un PDF real (<= 10 MB) y verificar `+2` créditos en el balance del servidor; en **Cuenta B**: descargar el PDF (`-1` crédito), verificar integridad del archivo y comprobar que una segunda descarga en el mismo semestre cuesta `0` créditos.
5. **Ruta Sancristobalina:**
   - En **Cuenta A** (`/carpooling`): publicar un viaje futuro con 1 asiento.
   - En **Cuenta B** (`/carpooling`): solicitar el asiento; en **Cuenta A** (*Mis Viajes*): aceptar la solicitud y abrir chat del viaje; probar cancelación desde **Cuenta B** y verificar que el asiento libre vuelve a `1`.

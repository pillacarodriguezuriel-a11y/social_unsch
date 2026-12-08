# Almacenamiento Compartido, Cuotas, Seguridad y Permisos

## 1. Interacción entre JWT RS256 propio y Supabase Storage

SOCIAL-UNSCH emite sus propios JWT firmados con **RS256** (`apps/api/src/config/jwt.ts`) y **no utiliza Supabase Auth**. Por lo tanto, un JWT de la aplicación **no** equivale a una sesión de Supabase Auth ni puede autenticarse directamente contra políticas RLS del navegador.

El diseño adoptado concentra la autorización en el servidor (`apps/api`):

1. El cliente autenticado con Bearer JWT RS256 solicita una reserva (`POST /api/v1/media/reserve`).
2. `apps/api` verifica cuotas por usuario y global bajo bloqueos transaccionales en PostgreSQL (`pg_advisory_xact_lock`) y genera una ruta inmutable en servidor (`{purpose}/{owner_id}/{media_id}`).
3. El cliente sube el binario (`PUT /api/v1/media/{media_id}/content`).
4. `apps/api` inspecciona magic bytes, dimensiones de imagen, tamaño real y SHA-256 (`src/shared/storage/file-inspector.ts`), ignorando MIME y extensión declarados por el cliente.
5. Solo tras superar la inspección, `apps/api` escribe el objeto en **Supabase Storage** usando `SUPABASE_SERVICE_ROLE_KEY` exclusivamente en servidor (`STORAGE_DRIVER=supabase`, buckets privados `social-unsch-media` y `social-unsch-wiki`) y marca `media_objects.status = 'ready'`.
6. La descarga o visualización se autoriza mediante URLs firmadas temporales (Supabase `/storage/v1/object/sign/...` en producción o firma HMAC temporal `?sig=` sobre `/api/v1/media/{id}/content` con `X-Content-Type-Options: nosniff`).
7. En desarrollo local y pruebas automatizadas se usa `MemoryStorageProvider` (`STORAGE_DRIVER=memory`). **Nunca** se almacena contenido definitivo en `localStorage`, base64 en PostgreSQL ni en el disco efímero de Render.

## 2. Límites y cuotas configurables (Presupuesto CERO)

Condiciones verificadas de **Supabase Free (\$0/mes)**: 500 MB PostgreSQL, **1 GB Storage**, 5 GB egress estándar + 5 GB cached egress/mes, 50 MB máximo por archivo.

| Parámetro | Variable de entorno | Valor inicial | Propósito |
|---|---|---|---|
| Cuota global preventiva | `MEDIA_GLOBAL_QUOTA_BYTES` | `838860800` (800 MB) | Margen de seguridad bajo 1 GB de Supabase Free |
| Cuota por usuario | `MEDIA_USER_QUOTA_BYTES` | `26214400` (25 MB) | Evitar agotamiento por una sola cuenta |
| Imagen original (navegador) | Cliente (`image-optimizer.ts`) | `8 MB` / lado máx. `1600 px` | Redimensiona y convierte a WebP (objetivo orientativo 200–400 KB) sin inflar archivos ya optimizados |
| Imagen final (servidor) | `MEDIA_MAX_IMAGE_BYTES` | `1048576` (1 MB) | Máximo final revalidado en backend; hasta 4 imágenes por post/artículo |
| Archivo Wiki-Files | `MEDIA_MAX_WIKI_BYTES` | `10485760` (10 MB) | Límite configurable de documentos académicos |

## 3. Lista blanca de formatos y política de compresión

- **Feed y Marketplace (`feed_image`, `marketplace_image`):** únicamente `image/jpeg`, `image/png` y `image/webp` verificados por cabecera binaria y dimensiones reales (`<= 4096 px`).
- **Wiki-Files (`wiki_document`):** `PDF`, `DOCX`, `PPTX`, `XLSX`, `TXT`, `MD`, `PNG`, `JPG` y `WebP`.
- **Bloqueados explícitamente:** ejecutables (`MZ`/PE, `ELF`, `Mach-O`, scripts `#!`), HTML activo (`<html`, `<script`, `<iframe`), SVG arbitrarios (`<svg`) y documentos Office con macros incrustadas (`vbaProject.bin` / `.docm`, `.xlsm`, `.pptm`).
- **Transparencia de seguridad:** la plataforma **no** realiza escaneo antivirus automático; la protección se basa en validación binaria estricta, límites de tamaño/cuota, `X-Content-Type-Options: nosniff` y `Content-Disposition: attachment` para documentos.
- **Compresión en Wiki-Files:** los documentos `PDF`, `DOCX`, `PPTX` y `XLSX` se conservan intactos dentro de la cuota de 10 MB para no degradar legibilidad, estructura ni firmas digitales.

## 4. Ciclo de vida, referencias, borrado seguro y limpieza

- Un objeto en estado `pending` o `failed` **no** puede adjuntarse a Feed, Marketplace ni Wiki-Files (`400 ERR_MEDIA_NOT_READY`).
- Un objeto en estado `ready` **no** puede sobrescribirse (`409 ERR_MEDIA_ALREADY_FINALIZED`).
- `media_references` posee `ON DELETE RESTRICT` hacia `media_objects`; eliminar un archivo aún referenciado se rechaza con `409 ERR_MEDIA_IN_USE`.
- El borrado marca `deleting`, elimina del proveedor de Storage y luego marca `deleted` (reintentable si falla Storage). `MediaService.cleanupOrphans()` limpia reservas abandonadas y objetos sin referencias.

## 5. Créditos de Wiki-Files y deduplicación SHA-256

- El saldo vive exclusivamente en PostgreSQL (`users.credits_balance` + ledger `wiki_credits_log`); nunca se acepta un saldo enviado por el navegador.
- **Acreditación (`+2` créditos):** solo al publicar un archivo `wiki_document` en estado `ready` cuyo `sha256_hash` no exista previamente en `academic_files` (idempotente por `wiki_credits_log.idempotency_key`).
- **Duplicados:** si el mismo usuario intenta subir el mismo SHA-256 -> `409 ERR_WIKI_DUPLICATE_OWN_FILE`. Si otro usuario ya subió ese contenido, se permite publicar **sin bono de créditos** y con un mensaje neutral sin revelar archivos ni identidades de terceros.
- **Descuento (`-credit_cost`):** transaccional e idempotente (`file_downloads.idempotency_key` + trigger `fn_process_file_download`). Descargas propias, gratuitas (`credit_cost = 0`) o re-descargas en el mismo semestre cuestan `0` créditos.

## 6. Política ante bloqueo o eliminación de cuenta

- **Bloqueo entre usuarios (`user_blocks` / Matchmaking `blocked`):** impide iniciar nuevas conversaciones y bloquea el envío de mensajes en ambas direcciones (`403 ERR_CHAT_BLOCKED`), conserva el historial previo para auditoría/reporte y excluye a ambos del descubrimiento en Matchmaking.
- **Eliminación de cuenta (`ON DELETE CASCADE` en `users`):** las tablas de perfiles, interacciones, participaciones, publicaciones y artículos vinculados al usuario se eliminan en cascada; los objetos en `media_objects` cuyas referencias desaparecen quedan elegibles para limpieza segura mediante `cleanupOrphans()` en Storage sin afectar recursos de terceros.

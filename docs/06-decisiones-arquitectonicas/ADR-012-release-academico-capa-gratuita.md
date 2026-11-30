# ADR-012: Topología de cierre académico sin presupuesto (Opción A en producción y dominios modulares internos)

- **Estado:** Implementada y verificada en rama `free_tier_academic_release`
- **Fecha de decisión y verificación de cuotas:** 2026-11-29

## Contexto

Las etapas 4 a 7 dejaron implementados los servicios independientes [`apps/radar`](../../apps/radar/src/app.ts) y [`apps/feed`](../../apps/feed/src/app.ts), junto con modos reversibles `RADAR_MODE=proxy` y `FEED_MODE=proxy` en [`apps/api`](../../apps/api/src/composition.ts). Sin embargo, el proyecto opera bajo una restricción estricta de **presupuesto cero**, utilizando exclusivamente planes gratuitos de Vercel, Render, Supabase y Upstash.

Al evaluar las cuotas oficiales vigentes al **2026-11-29** frente a las opciones de despliegue:

| Proveedor | Capacidades gratuitas verificadas (2026-11-29) | Restricciones operativas críticas |
|---|---|---|
| **Render Free (Web Service)** | 512 MB RAM, ~0,1 CPU, 750 h-instancia/mes por workspace, 5 GB/mes de transferencia saliente Hobby | Suspensión tras 15 min de inactividad; arranque en frío de ~30–60 s (medido en producción el 2026-11-29: `/health/live` en 17,35 s tras inactividad); sistema de archivos efímero; 1 salto proxy TLS (`X-Forwarded-For`); sin autoscaling ni SLA |
| **Supabase Free (Nano)** | PostgreSQL gestionado, 500 MB almacenamiento, hasta 60 conexiones directas (IPv6; IPv4 es add-on de pago), Supavisor pooler hasta 200 clientes | Pausa automática tras 7 días de inactividad; **sin respaldos automáticos ni PITR**; Supavisor Transaction Mode (puerto 6543) es incompatible con prepared statements nombrados de `pg`, por lo que debe usarse Session Mode (puerto 5432) o conexión directa IPv6 |
| **Upstash Free (Redis)** | 500 000 comandos/mes, 250 MB almacenamiento, 10 GB/mes transferencia, hasta 10 000 cmd/s, 1 base de datos (`PING`/`AUTH` exentos) | El exceso de comandos de aplicación agota la cuota mensual o bloquea operaciones |
| **Vercel Hobby** | 100 GB Fast Data Transfer, 10 GB Fast Origin Transfer, 1M invocaciones, 4 h CPU | Uso no comercial; la variable `NEXT_PUBLIC_API_URL` se incrusta en tiempo de compilación |
| **GitHub Actions Free (repo público)** | Runners Linux estándar incluidos, máx. 20 jobs concurrentes | Sin concurrencia cancelable ni recorte de matriz duplicada se desperdician ciclos y tiempo de espera |

Se evaluaron dos opciones:
- **Opción A:** Frontend en Vercel Hobby, una única API modular (`apps/api`) en Render Free con `RADAR_MODE=local` y `FEED_MODE=local`, Supabase Free (PostgreSQL) y Upstash Free (Redis). `apps/radar` y `apps/feed` permanecen consolidados y validados localmente en el monorepo, pero **no se despliegan** en producción.
- **Opción B:** Desplegar adicionalmente `apps/radar` y/o `apps/feed` como Web Services separados en Render Free con `RADAR_MODE=proxy` y `FEED_MODE=proxy`.

## Decisión

Se adopta la **Opción A** como arquitectura oficial de producción para el release académico sin presupuesto:

1. **Producción como API modular única (`apps/api`):**
   - En Render Free (`render.yaml`) se despliega un único servicio web con `RADAR_MODE=local` y `FEED_MODE=local`, `TRUST_PROXY=1`, `DB_POOL_MAX=15` y `RATE_LIMIT_ENABLED=true`.
   - Se descarta la Opción B en capa gratuita porque:
     1. Cada servicio adicional en Render Free sufre su propia suspensión a los 15 min y arranques en frío de 30–60 s independientes, superando los timeouts del proxy (`RADAR_PROXY_TIMEOUT_MS=5000`, `FEED_PROXY_TIMEOUT_MS=5000`) y provocando respuestas `502`/`504` en cadena.
     2. Las **750 horas-instancia gratuitas/mes se comparten por workspace**: tres servicios activos de forma continua consumirían el cupo mensual antes de terminar el mes (~10,4 días equivalentes), mientras que un único servicio cubre el mes completo.
     3. Dos procesos adicionales de backend consumen conexiones sobre el límite de 60 conexiones directas de Supabase Free y mantienen dependencias compartidas en PostgreSQL (`Feed` lee `users`).
2. **Consolidación de código sin servicios fantasma:**
   - Tanto Radar como Feed quedan consolidados en paquetes neutrales (`@social-unsch/radar-domain` y `@social-unsch/feed-domain`) con contratos compartidos (`@social-unsch/contracts`).
   - `apps/radar` y `apps/feed` continúan compilandose y probándose localmente en CI (`test:e2e`, `test:e2e:feed`, `test:real:feed`), preservando intacta la reversibilidad hacia despliegue distribuido futuro.
3. **Protección de cuota Upstash Free:**
   - La limitación de tasa de `auth/register`, `auth/login` y `radar/report` se implementa con un limitador en memoria acotado (`rate-limit.middleware.ts`), sin consumir comandos de la cuota mensual de Upstash Free (aceptando que los contadores se reinician ante spin-down o redespliegue).
4. **Respaldos manuales reproducibles:**
   - Dada la ausencia de backups automáticos en Supabase Free, se proveen scripts reproducibles (`scripts/backup-postgres.js` y `scripts/test-backup-restore.js`) para `pg_dump` manual y verificación en contenedor limpio.

## Consecuencias

- **Positivas:** Operación 100 % gratuita y reproducible dentro de cuotas verificadas; eliminación de fallos en cascada por arranques en frío entre servicios internos; menor uso de conexiones PostgreSQL; lógica de dominio única sin duplicación en Radar ni Feed.
- **Limitaciones aceptadas y documentadas:** La disponibilidad en producción gratuita está sujeta a arranques en frío de Render (~17–60 s), posible pausa de Supabase tras 7 días sin uso, ausencia de HA/réplicas y reinicio de contadores de rate limit tras suspensión.
- **Activación distribuida diferida:** La activación en producción de `apps/radar` y `apps/feed` (`RADAR_MODE=proxy`, `FEED_MODE=proxy`) queda explícitamente diferida hasta contar con instancias siempre activas (o planes dedicados), umbrales de Feed aprobados y periodo formal de observación.

## Evidencias

- Manifiesto de despliegue: [`render.yaml`](../../render.yaml) y [`apps/web/vercel.json`](../../apps/web/vercel.json).
- Dominios consolidados: [`packages/radar-domain`](../../packages/radar-domain/src/index.ts) y [`packages/feed-domain`](../../packages/feed-domain/src/index.ts).
- Pruebas de respaldo/restauración: [`scripts/test-backup-restore.js`](../../scripts/test-backup-restore.js).

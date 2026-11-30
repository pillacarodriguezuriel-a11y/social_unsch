# Proceso de entrega

Cómo llega un cambio desde el código hasta producción. Se separa lo que **existe** (comandos del repositorio) de lo que es **procedimiento propuesto**.

## Lo que existe: comandos

Todos están definidos en el [package.json](../../package.json) de la raíz, que desde la etapa 3 delega en cada workspace (`apps/api`, `apps/web`, `packages/contracts`). La lista completa está en [ETAPA_03 §8](../migracion/ETAPA_03_PREPARACION_SEPARACION.md#8-comandos).

### Desarrollo

| Comando | Qué hace |
|---|---|
| `npm ci` | Instala las dependencias exactas del lockfile |
| `npm run dev:backend` | API en modo desarrollo, puerto 3000 |
| `npm run dev` | Igual que el anterior: solo la API |
| `npm run dev:frontend` | Aplicación web en el puerto 3001 |
| `npm run dev:radar` | Servicio Radar en modo desarrollo, puerto 4001 |
| `npm run dev:feed` | Servicio Feed en modo desarrollo, puerto 4002 |
| `npm run dev:all` | API y aplicación web a la vez ([dev-all.js](../../scripts/dev-all.js)); **no levanta Radar ni Feed** |

`npm run dev` no levanta el frontend: para ambos se usa `npm run dev:all`. El [README](../../README.md) se corrigió en este punto junto con esta documentación.

### Construcción

| Comando | Qué hace | Resultado |
|---|---|---|
| `npm run build` | Compila los contratos, el dominio de Feed y la API | `packages/*/dist/`, `apps/api/dist/` |
| `npm run build:radar` | Compila el servicio Radar | `apps/radar/dist/` |
| `npm run build:feed` | Compila el dominio de Feed y el servicio | `packages/feed-domain/dist/`, `apps/feed/dist/` |
| `npm run build:frontend` | Compila el contrato y la aplicación web, y comprueba sus tipos | `apps/web/.next/` |
| `npm run build:all` | Las cuatro anteriores | — |
| `npm run typecheck` | Tipos de los seis workspaces, incluidas las pruebas | — |
| `npm start` | Ejecuta la API compilada | Proceso Node |
| `npm run start:radar`, `npm run start:feed` | Ejecutan los servicios compilados | Procesos Node |

### Pruebas y verificación

| Comando | Qué ejecuta | Requiere |
|---|---|---|
| `npm run openapi:validate` | Verifica validez OpenAPI 3.0.3 y sincronización con [openapi.json](../api/openapi.json) | Nada externo |
| `npm run check:boundaries` | Límites arquitectónicos (`web`, `contracts`, `api`, `radar-domain`, `feed-domain`, `radar`, `feed`) | Nada externo |
| `npm run verify` | Operaciones, límites, tipos, cobertura >= 90 %, componentes web y compilación completa (`build:all`) | Nada externo |
| `npm run test:real` | Pruebas de la API contra PostgreSQL 15 y Redis 7 reales | Docker |
| `npm run test:real:feed` | Pruebas reales del pool PostgreSQL de `apps/feed` (`max=10`) y recuperación ante caída | Docker |
| `npm run test:e2e` | E2E HTTP de Radar: API y Radar compilados en procesos separados | Docker |
| `npm run test:e2e:feed` | E2E HTTP de Feed en modo proxy y local, matriz de modos y permisos mínimos | Docker |
| `npm run test:browser` | 4 trayectos críticos en Chromium real (`apps/web` + `apps/api` + PG + Redis) | Docker + Chromium/Chrome |
| `npm run test:backup` | Respaldo lógico con `scripts/backup-postgres.js` y restauración con validación de integridad | Docker |
| `npm run bench:radar`, `npm run bench:feed` | Comparan local frente a proxy con aplicaciones y dependencias reales (3 repeticiones) | Docker (solo local) |

Los comandos Docker y de navegador no se ejecutan dentro de `npm run verify`. En GitHub Actions ([ci.yml](../../.github/workflows/ci.yml)) corren automáticamente `verify` (con `openapi:validate`), `test-real`, `e2e-http` y `browser-e2e` en Node `20.14.0` LTS con caché `npm`, cancelación automática de corridas obsoletas y retención de artefactos de 7 días.

### Base de datos

| Comando | Qué hace | Modifica datos |
|---|---|---|
| `npm run db:migrate:status` | Lista migraciones aplicadas y pendientes | No |
| `npm run db:migrate` | Aplica las migraciones pendientes de [sql/](../../apps/api/src/database/migrations/sql) | Sí: esquema |
| `npm run db:catalogs` | Sincroniza facultades, escuelas y pabellones sin cambiar identificadores | Sí: catálogos |
| `npm run db:migrate:all` | Los dos anteriores en orden | Sí |
| `npm run db:seed:demo` | Carga usuarios y datos de demostración; exige confirmación, base local y entorno distinto de producción | Sí: solo local |
| `node apps/api/scripts/diagnostico-conexiones.js` | Ejecuta `SELECT 1` y `PING` | No |

Todos los comandos `db:*` actúan sobre la base indicada en `DATABASE_URL`. **Conviene comprobar a qué base apunta esa variable antes de ejecutar cualquiera de ellos.**

### Retirada de scripts heredados riesgosos

En la preparación del release académico en capa gratuita (`PR #13`) se eliminaron los 11 archivos heredados anteriores a la etapa 2 (`run_seed.ts`, `seed.sql`, `run_canonical_migration.ts`, `add_canonical_data.sql`, `fix_accept_terms.ts`, `run_migration.ts`, `run_credits_migration.ts`, `run_moderation_migration.ts`, `credits_and_wiki.sql`, `matchmaking.sql` y `moderation_and_carpooling.sql`). Únicamente permanecen las migraciones versionadas de `sql/`, `migrator.ts`, `load_catalogs.ts`, `load_demo_seed.ts` (protegido) y `scripts/backup-postgres.js`.

## Lo que existe: flujo observado (actualizado al 2026-11-29)

```mermaid
flowchart LR
    A["Rama de trabajo"] --> B["Pull request + CI (.github/workflows/ci.yml)"]
    B --> C["Fusión a main"]
    C --> D["Vercel Hobby despliega apps/web (apps/web/vercel.json)"]
    C --> E["Render Free despliega apps/api (render.yaml)"]
    C -. "manual antes si cambia sql/" .-> F["Migraciones Supabase (db:migrate:all)"]
```

| Paso | Evidencia |
|---|---|
| Ramas, CI y *pull requests* | Integración continua en verde en `main` (`PR #13`, corrida [46349289586](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46349289586) con 4/4 jobs en éxito) |
| Publicación automática del frontend | Vercel Bot compila y publica `apps/web` tras push/PR a `main` (`https://social-unsch-lemon.vercel.app`) |
| Publicación de la API | Render publica `apps/api` desde `main` (`https://social-unsch.onrender.com`, verificado `/api/openapi.json` y `/api/docs/` en 200 tras el PR #13) |
| Migraciones y respaldos | Manual mediante `npm run db:migrate:all` tras respaldo previo con `node scripts/backup-postgres.js` |

Lo pendiente en entornos sin presupuesto:
- Entorno de preproducción dedicado en la nube (compensado con suites reales + Chromium en Docker local y CI).
- Confirmación de sincronización automática vía Blueprint `render.yaml` vs variables manuales dentro del panel privado de Render.

## Riesgo principal del flujo actual

El código y el esquema se despliegan por caminos distintos y sin orden garantizado. Si se fusiona un cambio que depende de una migración antes de aplicarla, la API queda por delante de la base.

Ejemplo concreto: la protección contra solicitudes duplicadas de carpooling depende de un índice creado por la migración 005. Sin esa migración, el código funciona, pero sin la garantía.

## Procedimiento propuesto

> **Estado: Propuesto.** Nada de esta sección está automatizado ni configurado.

### Antes de fusionar

1. `npm ci`
2. `npm run build` y `npm run build:frontend`
3. `npm run test:coverage`
4. `npm run test:real`, si el cambio toca repositorios, migraciones o el radar
5. Revisión del *pull request*

### Integración continua

Un flujo de trabajo que ejecute los pasos 1 a 3 en cada *pull request* y el paso 4 cuando cambien `src/database`, los repositorios o `tests/real`. La suite real necesita un ejecutor con Docker. **No existe configuración**; es la primera pieza recomendada de la etapa 3.

### Cambios de esquema en producción

Toda migración de datos remota debe seguir este orden. Ninguno de estos pasos se ha ejecutado como parte de esta documentación.

| N.º | Paso | Detalle |
|---|---|---|
| 1 | Prerrequisitos | Acceso de propietario a la base; cadena de conexión con sesión continua, no un *pooler* en modo transacción; ventana acordada |
| 2 | Respaldo | Copia completa de la base antes de empezar, guardada fuera del proveedor, y comprobación de que puede restaurarse |
| 3 | Ensayo aislado | Restaurar el respaldo en una base desechable local y ejecutar ahí `npm run db:migrate` y `npm run db:catalogs` |
| 4 | Validación del ensayo | `npm run db:migrate:status`; contar filas de las tablas principales antes y después; comprobar que los identificadores de catálogo no cambiaron; comprobar que el índice `uq_active_carpooling_request` existe |
| 5 | Ejecución | Verificar la variable `DATABASE_URL` y ejecutar los mismos comandos contra producción |
| 6 | Validación en producción | Repetir las comprobaciones del paso 4 y las de [Observabilidad y recuperación](04-observabilidad-y-recuperacion.md) |
| 7 | Despliegue del código | Solo después de validar el esquema |
| 8 | Reversión | Si algo falla tras el paso 5, restaurar el respaldo. Las migraciones no tienen pasos de reversión propios |

Regla de compatibilidad propuesta: toda migración debe ser compatible con la versión anterior del código (añadir antes de exigir, no borrar en el mismo paso), de modo que el orden «primero esquema, después código» sea siempre seguro.

### Reversión de código

| Unidad | Mecanismo propuesto |
|---|---|
| Frontend | Volver a publicar el despliegue anterior desde la plataforma |
| API | Volver a desplegar el commit anterior |
| Esquema | Restaurar el respaldo; por eso las migraciones deben ser compatibles hacia atrás |

Los mecanismos concretos de cada plataforma deben confirmarse en su panel y documentación.

### Entrega durante la migración a servicios

Cuando haya más de una unidad de servidor, cada una necesitará su propia construcción, sus propias variables y su propia ruta de salud, y la entrada de API permitirá revertir una extracción sin redesplegar. Ver [Arquitectura de transición](../02-arquitectura-software/04-arquitectura-de-transicion.md).

[← Índice](../README.md)

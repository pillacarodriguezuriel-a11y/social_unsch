# Métricas

> **Estado vigente (2026-11-29, rama `free_tier_academic_release`, [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)):** en local, los cinco criterios de Radar cumplen en mediana sobre infraestructura desechable (p95 S1 `+2,72 %`, `0` errores), aunque con dispersión entre repeticiones (Rep. 1 individual `+21,85 %`). Los resultados de Feed son **EXPLORATORIOS** porque sus umbrales (`THRESHOLDS_APPROVED = false`, `P-26`) no han sido aprobados, y su sobrecarga en la repetición 1 (`+22,44 %`) superó el 20 % propuesto. Las comprobaciones en plataforma real son observaciones puntuales de solo lectura; el modo de producción acordado es monolito modular (`RADAR_MODE=local`, `FEED_MODE=local`) en Render Free.

Separa lo que se propone medir de lo que se ha medido. Una meta no es un resultado, y una cifra solo cuenta si mide el sistema real.

## Métricas propuestas

| Criterio | Meta propuesta | Verificación | Resultado |
|---|---|---|---|
| Latencia p95 de `GET /radar/status` | Menor de 500 ms con 50 usuarios simultáneos | Prueba de carga | **Cumple en local**: 82,7 ms local y 212,1 ms proxy, mediana de 3 repeticiones ([cierre de la etapa 4](../migracion/ETAPA_04_CIERRE_VALIDACION_RADAR.md#7-benchmark-real)). En la plataforma: PENDIENTE DE MEDICIÓN |
| Latencia p95 por proxy frente a local | No peor en más de un 20 % | Misma carga en ambos modos | **NO CUMPLE en local**: +156 % con 50 usuarios; +11 ms (+319 %) a 20 solicitudes/s ([cierre de la etapa 4](../migracion/ETAPA_04_CIERRE_VALIDACION_RADAR.md#7-benchmark-real)) |
| 100 reportes válidos por minuto | Cero errores inesperados y p95 menor de 500 ms | Carga a tasa fija | **Cumple en local**: 0 errores en 600 reportes; p95 18,2 ms local y 17,1 ms proxy |
| Tasa de errores 5xx | No superior a la previa a la activación | Registros JSON durante la observación | PENDIENTE DE MEDICIÓN |
| Disponibilidad | Por definir | Comprobación externa periódica de `/health/ready` | PENDIENTE DE MEDICIÓN |
| Duración de despliegue | Por definir | Historial de Render y Vercel | PENDIENTE DE MEDICIÓN |
| Tiempo de recuperación ante base pausada | Menor de 30 min | Simulacro cronometrado | PENDIENTE DE MEDICIÓN |
| Tiempo de reversión de Radar | Por definir | Ensayo de `RADAR_MODE=local` | PENDIENTE DE MEDICIÓN |
| Arranque en frío de Radar | Menor que `RADAR_PROXY_TIMEOUT_MS` | `curl -w` tras la suspensión | Proceso local: 450 ms hasta `/health/ready`. En Render: PENDIENTE DE MEDICIÓN; el de la API superó los 30 s |
| Consumo de recursos | Dentro del plan contratado | Panel de la plataforma | PENDIENTE DE MEDICIÓN |
| Costo mensual | Dentro del presupuesto, sin definir | Facturación | PENDIENTE DE MEDICIÓN |
| Cobertura | 90 % o más en API y Radar | `npm run test:coverage` | Ver abajo |
| Fallos de integración | 0 en CI antes de fusionar | GitHub Actions | Ver abajo |

## Resultados medidos (release académico 2026-11-29)

Medidos el 2026-11-29 sobre la rama `free_tier_academic_release` con infraestructura real local (PostgreSQL 15/16 y Redis 7 en Docker) y pruebas aisladas.

### Cobertura y pruebas automáticas (`npm run verify`)

Umbral exigido: 90 % en los cuatro ejes de cada workspace instrumentado (`jest --coverage`).

| Workspace | Sentencias | Ramas | Funciones | Líneas | Pruebas |
|---|---|---|---|---|---|
| `@social-unsch/radar-domain` | 100 % | 100 % | 100 % | 100 % | 14 de 14, 2 suites |
| `@social-unsch/feed-domain` | 98,93 % | 95,94 % | 100 % | 100 % | 79 de 79, 4 suites |
| `@social-unsch/api` | 96,14 % | 90,94 % | 95,54 % | 97,51 % | 464 de 464, 29 suites |
| `@social-unsch/radar` | 98,63 % | 92,92 % | 97,05 % | 99,05 % | 66 de 66, 12 suites |
| `@social-unsch/feed` | 98,91 % | 94,04 % | 95,83 % | 99,43 % | 59 de 59, 5 suites |
| `@social-unsch/web` (Jest + JSDOM + RTL) | Sin umbral | Sin umbral | Sin umbral | Sin umbral | 20 de 20, 3 suites |
| Scripts (`test:operations` + `test:boundaries`) | — | — | — | — | 7 de 7 |

Total dentro de `npm run verify`: **709 pruebas** (682 Jest de backend/dominios + 20 componentes web + 7 de límites/operaciones) y compilación limpia de los 7 workspaces (`build:all`). El contrato OpenAPI validado (`npm run openapi:validate`) cubre **18 rutas** sincronizadas con [openapi.json](../api/openapi.json).

### Integración real, E2E HTTP y navegador real (2026-11-29)

Las pruebas HTTP de backend y las de navegador real se reportan por separado:

| Suite | Alcance | Resultado | Entorno |
|---|---|---|---|
| `npm run test:real` (`@social-unsch/api`) | Auth/normalización/términos/429, catálogos, Feed, Matchmaking, Radar contra Redis 7 y PostgreSQL 15 | **38 de 38** (5 suites) | Local (Docker) |
| `npm run test:real:feed` (`@social-unsch/feed`) | `createFeedPool(max=10)`, migraciones 001–005, XSS, `pg_pool_error` sin fuga de secreto, caída 503/500 y recuperación 200 | **3 de 3** (1 suite) | Local (Docker) |
| `npm run test:e2e` (HTTP backend) | Radar `local` y `proxy` (`apps/api` → `apps/radar` → Redis + PG), timeout 504, caída de procesos/dependencias, `SIGTERM` | **14 de 14** | Local (Docker) |
| `npm run test:e2e:feed` (HTTP backend) | Feed `proxy`/`local`, matriz `RADAR_MODE × FEED_MODE`, rol mínimo PostgreSQL, 10 escrituras concurrentes, `SIGTERM` | **16 de 16** | Local (Docker) |
| `npm run test:browser` (**navegador Chromium**) | `/register` (catálogos PG), `/login` + términos + renovación JWT + dashboard, Feed con recarga, `/radar` contra Redis real (`web` + `api` + PG + Redis) | **4 de 4** | Local (Chrome headless + Docker) |
| `npm run test:backup` | `scripts/backup-postgres.js` + restauración y verificación de filas e integridad | **Aprobado** | Local (Docker) |

### Observación puntual en producción (2026-11-29)

Comprobación externa de solo lectura sobre la producción vigente (`origin/main` en Render Free y Vercel Hobby, muestra única por ruta):

| Medición | Resultado |
|---|---|
| `GET /health/live` tras suspensión | `200` en `17 354 ms` (arranque en frío en Render Free, con cabecera `x-request-id`) |
| `GET /health/ready` | `200` `{"status":"ready","checks":{"database":"up","radar":"up"}}` |
| `GET /login` en Vercel Hobby | `200` en `731 ms` |
| `social-unsch-radar.onrender.com` / `social-unsch-feed.onrender.com` | `404` (servicios independientes no desplegados) |

### Rendimiento de Radar (2026-11-29, local, 3 repeticiones)

Ejecutado con `scripts/benchmark-radar.js` en equipo compartido (`12th Gen Intel Core i5-12450H × 12`, Node `v24.11.1`, PostgreSQL `16-alpine`, Redis `7-alpine`, loopback sin RTT real de producción). 3 repeticiones × (`30 s` S1 + `10 s` calentamiento con 50 usuarios; `60 s` S2 a 100 rep/min; `30 s` S3 diagnóstico a 20 req/s):

| Escenario | Modo | p50 (med.) | p95 (med.) | p99 (med.) | Rendimiento (med.) | Errores | Arranque en frío (med.) |
|---|---|---|---|---|---|---|---|
| S1 (50 usuarios, 30 s) | Local | `41,61 ms` | `117,83 ms` | `173,09 ms` | `919,6 rps` | `0` | API `1212,5 ms` |
| S1 (50 usuarios, 30 s) | Proxy | `46,45 ms` | `121,04 ms` | `197,26 ms` | `851,8 rps` | `0` | API `842,4 ms` · Radar `565,5 ms` |
| S2 (100 reportes/min, 60 s) | Local | — | `9,36 ms` | — | `100` req/rep | `0` | — |
| S2 (100 reportes/min, 60 s) | Proxy | — | `10,20 ms` | — | `100` req/rep | `0` | — |
| S3 diagnóstico (20 req/s, 30 s) | Local | `3,25 ms` | `9,01 ms` | — | `600` req/rep | `0` | — |
| S3 diagnóstico (20 req/s, 30 s) | Proxy | `3,84 ms` | `10,45 ms` | — | `600` req/rep | `0` | — |

- **Sobrecarga p95 del proxy en mediana (S1):** `+2,72 %` (`+3,21 ms`; **CUMPLE** umbral `<= 20 %`). Diagnóstico S3: `+15,93 %`.
- **Pares individuales S1 (varianza conservada):** Rep. 1 `+21,85 %` (`123,51` vs `150,50 ms`, fuera de 20 % individualmente), Rep. 2 `+2,72 %` (`117,83` vs `121,04 ms`), Rep. 3 `-44,89 %` (`60,64` vs `33,42 ms`). Los 5 veredictos globales de Radar en local resultaron **CUMPLE**.

### Rendimiento de Feed — EXPLORATORIO (2026-11-29, local, 3 repeticiones)

> **AVISO — RESULTADOS EXPLORATORIOS:** los umbrales de Feed (`s1P95Ms=500`, `overheadP95Pct=20`, `s2P95Ms=500`, `THRESHOLDS_APPROVED = false`, `P-26`) no han sido aprobados por el propietario. En esta corrida `apps/api` ejecutó `RADAR_MODE=local` sin Redis activo, añadiendo ruido de reintento en segundo plano idéntico en ambos modos.

Ejecutado con `scripts/benchmark-feed.js` en el mismo equipo y configuración (3 repeticiones, `seedPosts=200`):

| Escenario | Modo | p50 (med.) | p95 (med.) | p99 (med.) | Rendimiento (med.) | Errores | Arranque en frío (med.) |
|---|---|---|---|---|---|---|---|
| S1 (50 usuarios, 30 s) | Local | `37,86 ms` | `57,96 ms` | `90,53 ms` | `1224,2 rps` | `0` | API `654,2 ms` |
| S1 (50 usuarios, 30 s) | Proxy | `42,94 ms` | `63,42 ms` | `98,31 ms` | `1100,2 rps` | `0` | API `649,6 ms` · Feed `404,0 ms` |
| S2 (100 publicaciones/min, 60 s) | Local | — | `15,50 ms` | — | `+100` filas/rep | `0` | — |
| S2 (100 publicaciones/min, 60 s) | Proxy | — | `16,67 ms` | — | `+100` filas/rep | `0` | — |
| S3 diagnóstico (20 req/s, 30 s) | Local | `3,18 ms` | `7,47 ms` | — | `600` req/rep | `0` | — |
| S3 diagnóstico (20 req/s, 30 s) | Proxy | `3,85 ms` | `11,51 ms` | — | `600` req/rep | `0` | — |

- **Sobrecarga p95 del proxy en medianas:** lecturas S1 `+9,42 %` (`+5,46 ms`), escrituras S2 `+7,54 %` (con Rep. 3 proxy en `39,33 ms` vs `15,77 ms` local), diagnóstico S3 `+53,95 %`.
- **Pares individuales S1:** Rep. 1 `+22,44 %` (`57,96` vs `70,97 ms`, **fuera del 20 % propuesto**), Rep. 2 `+3,25 %` (`61,43` vs `63,42 ms`), Rep. 3 `+6,88 %` (`57,65` vs `61,61 ms`). El criterio exploratorio *"sobrecarga <= 20 % en TODAS las repeticiones"* resultó **NO CUMPLE (EXPLORATORIO)**.

---

## Resultados medidos históricos (etapas 5 a 8, 2026-10-30 / 2026-11-25)

Medidos el 2026-10-30 sobre `b763885`, salvo donde se indique.

### Cobertura

Medida el 2026-11-25 sobre `452f9d6` más los cambios de la etapa 8 (`npm run verify`, salida 0). Umbral exigido: 90 % en los cuatro ejes de cada workspace instrumentado.

| Workspace | Sentencias | Ramas | Funciones | Líneas | Pruebas |
|---|---|---|---|---|---|
| `@social-unsch/feed-domain` | 100 % | 100 % | 100 % | 100 % | 66 de 66, 4 suites |
| `@social-unsch/api` | 96,05 % | 90,32 % | 95,54 % | 97,47 % | 435 de 435, 27 suites |
| `@social-unsch/radar` | 98,65 % | 91,47 % | 97,72 % | 99,31 % | 61 de 61, 11 suites |
| `@social-unsch/feed` | 98,85 % | 92,95 % | 95,83 % | 99,40 % | 54 de 54, 4 suites |
| `@social-unsch/web` | Sin medir | Sin medir | Sin medir | Sin medir | 14 de 14, 2 suites |

**630 pruebas en total.** Son pruebas con dobles, ejecutadas en el equipo de desarrollo; la cobertura no sustituye a las pruebas con infraestructura real. El eje más ajustado es el de ramas de la API (90,32 %): un cambio que añada condicionales sin probarlos rompe la puerta de cobertura.

La cifra de la API bajó respecto a la medición anterior porque las pruebas del servicio y del repositorio de Feed se trasladaron a `@social-unsch/feed-domain`, donde ahora vive la única implementación. No es una pérdida de cobertura: el mismo código se mide en otro workspace, al 100 %.

### Integración continua

CI ejecuta cuatro jobs en matriz Node 20.14.0 y 24.11.1: `verify`, `test-real`, `e2e-radar` y `e2e-feed` ([ci.yml](../../.github/workflows/ci.yml)).

| Job | Resultado | Ejecución |
|---|---|---|
| `verify` | Correcto | Verde en `main` `452f9d6` ([45492869658](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/45492869658)) y en `codex/etapa-8-cierre-migracion` |
| `test-real` | **Fallido en `main` `452f9d6`**; corregido en etapa 8 | Falló en `45492869658` por faltar `@social-unsch/feed-domain` en `jest.real.config.ts`/`ci.yml`; 36/36 en local sobre `f93847c` |
| `e2e-radar` | Correcto | Verde en `main` `452f9d6` (`45492869658`) y 14/14 en local sobre `f93847c` |
| `e2e-feed` | **Fallido en `main` `452f9d6`**; corregido y ampliado en etapa 8 | Falló en `45492869658`; 16/16 en local sobre `f93847c` (incluye permisos mínimos PG y matriz `proxy/proxy`) |

Para los benchmarks exploratorios de Feed (`benchmark-feed-etapa8-2026-11-25.json` y corrida limpia `f93847c`), ver [Cierre de la migración §6](../migracion/ETAPA_08_CIERRE_MIGRACION.md#6-rendimiento-y-costos).

### Producción

Comprobación externa de solo lectura, 2026-10-30. Una sola muestra por ruta: es una observación, no una estadística.

| Medición | Resultado |
|---|---|
| `GET /health/live`, primera solicitud tras inactividad | 200 en 32,6 s |
| `GET /health/ready` | 200 en 1,14 s; `database: up`, `radar: up` |
| `GET /api/v1/catalogs/schools` | 200 en 0,28 s |
| `GET /api/v1/radar/status` sin token | 401 en 0,24 s |
| `GET /login` en Vercel | 200 en 0,94 s |
| `GET` del servicio Radar previsto | 404: no desplegado |

### Rendimiento de Radar (2026-11-23, local)

Benchmark con las aplicaciones reales, commit `723e283`, 3 repeticiones por modo alternadas. Datos completos: [benchmark-radar-2026-11-23.json](../migracion/evidencias/benchmark-radar-2026-11-23.json). Válido solo para este equipo, esta carga y esta duración.

| Escenario | Modo | p50 | p95 | p99 | Rendimiento | Errores |
|---|---|---|---|---|---|---|
| S1: 50 usuarios simultáneos, 30 s | Local | 36,8 ms | 82,7 ms | 141,2 ms | 1 203 rps | 0 |
| S1 | Proxy | 80,0 ms | 212,1 ms | 328,8 ms | 520 rps | 0 |
| S2: 100 reportes/min, 60 s | Local | — | 18,2 ms | — | 100 por repetición | 0 |
| S2 | Proxy | — | 17,1 ms | — | 100 por repetición | 0 |
| S3: 20 solicitudes/s, 30 s | Local | 2,3 ms | 3,5 ms | — | 600 por repetición | 0 |
| S3 | Proxy | 4,5 ms | 14,5 ms | — | 600 por repetición | 0 |

Medianas de las tres repeticiones. La dispersión entre repeticiones fue alta: el p95 local de S1 osciló entre 46 y 182 ms. Ver las limitaciones en el informe.

## Cifras que no deben citarse como resultados

| Cifra | Origen | Por qué no vale como medición |
|---|---|---|
| Sobrecarga del proxy de +0,27 ms a +0,82 ms en p95 y tiempos de arranque (2026-10-23) | Tabla de [ETAPA_04 §9](../migracion/ETAPA_04_EXTRACCION_RADAR.md#9-mediciones-de-rendimiento-reproducibles) | La versión de entonces de `benchmark-radar.js` simulaba ambos servidores con `http.createServer` y un almacén en memoria. No ejecuta `apps/api`, `apps/radar`, el proxy real ni Redis |
| Arranque en Docker de 500 a 1500 ms | Misma tabla | No hay Dockerfile en el repositorio ni medición registrada |
| Arranque en frío de Radar de unos 50 s | Misma tabla | Estimación; el servicio no está desplegado. Lo observado es de la API: 32,6 s |
| Incremento de red de 5 a 15 ms | [ADR-008](../06-decisiones-arquitectonicas/ADR-008-extraccion-radar-servicio-independiente.md) | Estimación, sin medición |
| 100 % operativa del resto de la API con Radar caído | ADR-008 | Probado con dobles; sin medir en producción |

Ver también: [Escenarios de calidad](../01-analisis-de-sistema/08-escenarios-atributos-calidad.md) · [Estrategia de pruebas](05-estrategia-de-pruebas.md) · [Estado actual y evidencias](07-estado-actual-y-evidencias.md)

[← Índice](../README.md)

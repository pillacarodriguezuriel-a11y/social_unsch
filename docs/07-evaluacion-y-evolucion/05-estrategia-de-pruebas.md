# Estrategia de pruebas

Qué se prueba, con qué y dónde se ejecuta. Los resultados están en [Estado actual y evidencias](07-estado-actual-y-evidencias.md).

## Niveles

```mermaid
flowchart TB
    A["Límites de arquitectura<br/>check-boundaries"] --> B["Unitarias y de rutas<br/>con dobles"]
    B --> C["Contrato de Radar y de Feed<br/>en los dos modos"]
    C --> D["Proxy contra Radar y Feed por HTTP<br/>dependencias simuladas"]
    D --> E["Reales<br/>PostgreSQL y Redis desechables"]
    E --> G["E2E<br/>API, Radar y Feed compilados,<br/>PostgreSQL y Redis reales"]
    G --> F["Plataforma real<br/>NO IMPLEMENTADO"]
```

| Nivel | Alcance | Ubicación | Comando | En CI |
|---|---|---|---|---|
| Límites | Importaciones prohibidas entre unidades, incluida la pureza de `feed-domain` y `radar-domain` | [check-boundaries.js](../../scripts/check-boundaries.js) | `npm run check:boundaries` | Sí, en `verify` |
| Dominios compartidos | Reglas, SQL, Redis Lua y manejadores HTTP compartidos por local y servicios | [packages/radar-domain/tests](../../packages/radar-domain/tests/radar.service.test.ts), [packages/feed-domain/tests](../../packages/feed-domain/tests/http.test.ts) | `npm run test:radar-domain`, `npm run test:feed-domain` | Sí, en `verify` |
| Unitarias | Servicios, repositorios, validadores, limitador de tasa, configuración | [apps/api/tests/unit](../../apps/api/tests/unit/auth.service.test.ts), [apps/radar/tests/unit](../../apps/radar/tests/unit/radar.service.test.ts), [apps/feed/tests/unit](../../apps/feed/tests/unit/auth.middleware.test.ts) | `npm test` | Sí, en `verify` |
| De rutas y OpenAPI | HTTP con dobles + alineación automática Express ↔ OpenAPI 3.0.3 ↔ Swagger UI | [apps/api/tests/integration](../../apps/api/tests/integration/openapi.test.ts), [apps/feed/tests/integration](../../apps/feed/tests/integration/feed.app.test.ts) | `npm test` / `npm run openapi:validate` | Sí, en `verify` |
| Contrato | Respuestas contra los esquemas Zod en espejo para Radar y Feed | Radar: [API](../../apps/api/tests/contract/radar.contract.test.ts), [servicio](../../apps/radar/tests/contract/radar.contract.test.ts), [web](../../apps/web/tests/radar-contract.test.ts). Feed: [API](../../apps/api/tests/contract/feed.contract.test.ts), [servicio](../../apps/feed/tests/contract/feed.contract.test.ts) | `npm test` | Sí, en `verify` |
| Proxy | Servidores HTTP locales desechables con dependencias simuladas | [Radar](../../apps/radar/tests/integration/proxy.e2e.test.ts), [Feed](../../apps/api/tests/integration/feed.proxy.test.ts) | `npm test` | Sí, en `verify` |
| Reales | Pruebas reales en contenedores Docker desechables (API + pool dedicado de Feed) | [apps/api/tests/real](../../apps/api/tests/real/radar.real.test.ts), [apps/feed/tests/real](../../apps/feed/tests/real/feed.pool.real.test.ts) | `npm run test:real`, `npm run test:real:feed` | Sí, job `test-real` |
| E2E HTTP (sin navegador) | API, Radar y Feed compilados en procesos separados con PostgreSQL y Redis reales, caídas, matriz de modos y paridad | [radar.e2e.test.js](../../tests/e2e/radar.e2e.test.js), [feed.e2e.test.js](../../tests/e2e/feed.e2e.test.js) | `npm run test:e2e`, `npm run test:e2e:feed` | Sí, job `e2e-http` |
| Navegador E2E (Chromium) | Trayectos reales de usuario contra `apps/web` (`next start`), `apps/api`, PostgreSQL y Redis reales | [journeys.e2e.test.js](../../tests/browser/journeys.e2e.test.js) | `npm run test:browser` | Sí, job `browser-e2e` |
| Frontend (lógica y componentes) | Utilidades (`app/lib`), contratos y componentes React (`LoginPage`, `RouteGuard`, `TermsAgreementModal`, `CampusRadar`, `DashboardPage`, `PrototypeNotice`) | [apps/web/tests](../../apps/web/tests/components.test.tsx) | `npm run test:web` | Sí, en `verify` |
| Respaldo/Restauración PG | Volcado `pg_dump` + restauración `psql` e integridad referencial entre contenedores | [test-backup-restore.js](../../scripts/test-backup-restore.js) | `npm run test:backup` | Manual / local |
| Rendimiento | Local frente a proxy con las aplicaciones reales | [benchmark-radar.js](../../scripts/benchmark-radar.js), [benchmark-feed.js](../../scripts/benchmark-feed.js) | `npm run bench:radar`, `npm run bench:feed` | No: solo local |

## Reglas

- `npm run verify` es la puerta local: límites, tipos, cobertura, pruebas de la web y compilación.
- La cobertura exige un mínimo del 90 % en los cuatro ejes para `radar-domain`, `feed-domain`, API, Radar y Feed. En la API se mide sobre una lista explícita de archivos en [jest.config.ts](../../apps/api/jest.config.ts), de modo que no representa todo el código.
- Las pruebas reales rechazan cualquier conexión que no sea local: `assertSafeTestDatabase` en [test-environment.ts](../../apps/api/tests/real/helpers/test-environment.ts). Requieren Docker.
- **La lógica de Radar y Feed no se prueba por duplicado:** vive en `packages/radar-domain` y `packages/feed-domain`. Las aplicaciones prueban su cableado, autenticación, rate limit y contratos espejo.
- Los umbrales de rendimiento de Feed **no están aprobados**: `benchmark-feed.js` emite sus veredictos como `EXPLORATORIO` y no deben citarse como criterios cumplidos.

## Vacíos conocidos

| Vacío | Riesgo | Estado / Referencia |
|---|---|---|
| Benchmark solo en equipo local | Sin latencia estadística bajo carga en plataforma gratuita | Condicionado por plan Free ([P-10](08-pendientes.md#infraestructura)) |
| Umbrales de rendimiento de Feed sin aprobar | Las mediciones quedan como exploratorias | Abierto (`P-26`) |
| Cierre ordenado `SIGTERM` completo en Linux | En Windows, los subprocesos terminan abruptamente ante señales POSIX | Cubierto en CI Linux |
| Módulos web prototipo sin backend propio | Uso demostrativo en `localStorage` en 6 pantallas | Señalizado explícitamente en UI (`PrototypeNotice`) |
| Suite E2E/real/navegador requiere Docker | No se ejecuta en entornos sin demonio Docker | — |

Ver también: [Métricas](06-metricas.md) · [Escenarios de calidad](../01-analisis-de-sistema/08-escenarios-atributos-calidad.md) · [Criterios de validación](04-criterios-de-validacion.md)

[← Índice](../README.md)

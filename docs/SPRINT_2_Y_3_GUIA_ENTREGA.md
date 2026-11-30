# Guía de Entrega: Sprint 2 y Sprint 3

**Repositorio GitHub (público):** https://github.com/pillacarodriguezuriel-a11y/social_unsch  
**Rama principal verificada:** `main` (commit `5c32c0f`, sobre release `d779bdc` / `a3dd94e`)  
**Nota de acceso docente:** El repositorio es público (`private: false`), por lo que la lectura es directa sin invitación. En caso de cambiarse a privado antes de la revisión, invitar manualmente como colaboradora a `Lizbeth.jaico@unsch.edu.pe` desde *Settings → Collaborators*.

---

## 1. Matriz de cumplimiento — Sprint 2 (Implementación y Validación)

| Actividad / Entregable del Sprint 2 | Dónde se evidencia en el proyecto |
|---|---|
| **1. Estilo arquitectónico** | Monolito modular en producción ([ADR-012](06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)) con extracción validada en local para Radar (`@social-unsch/radar-domain`, `apps/radar`) y Feed (`@social-unsch/feed-domain`, `apps/feed`). Ver [Estilo arquitectónico](02-arquitectura-software/estilo-arquitectonico.md) |
| **2. Enfoque o patrón arquitectónico** | Arquitectura por capas con puertos/adaptadores e inversión de dependencias ([enfoque-arquitectonico.md](02-arquitectura-software/enfoque-arquitectonico.md) y [composition.ts](../apps/api/src/composition.ts)), verificada automáticamente con `npm run check:boundaries` |
| **3. Especificaciones SDD** | [07-especificacion-sdd.md](03-diseño-de-software/07-especificacion-sdd.md), junto con [04-flujos-principales.md](03-diseño-de-software/04-flujos-principales.md) y [05-reglas-de-negocio.md](03-diseño-de-software/05-reglas-de-negocio.md) |
| **4. API REST documentada con OpenAPI / Swagger** | **Desplegada en vivo:** [Swagger UI](https://social-unsch.onrender.com/api/docs/) · [JSON OpenAPI 3.0.3](https://social-unsch.onrender.com/api/openapi.json) · Archivo versionado [docs/api/openapi.json](api/openapi.json) (`18` rutas verificadas con `npm run openapi:validate`). Importable en **Postman** vía URL o archivo JSON |
| **5. Análisis de BD y estrategia de caché** | PostgreSQL en Supabase Nano (`DB_POOL_MAX=15`, restricciones, índices únicos parciales y transacciones ACID en `carpooling`/`matchmaking`) y caché Redis en Upstash con TTL de 15 min (900 s), *pipelines* en lecturas, consenso atómico de 3 votos y limitador de tasa en memoria para ahorrar cuota ([06-datos-y-propiedad-por-dominio.md](02-arquitectura-software/06-datos-y-propiedad-por-dominio.md), [07-especificacion-sdd.md](03-diseño-de-software/07-especificacion-sdd.md)) |
| **6. Principios SOLID y patrones** | [principios-de-diseño.md](03-diseño-de-software/diseño-interno/principios-de-diseño.md) y [patrones-de-diseño.md](03-diseño-de-software/diseño-interno/patrones-de-diseño.md) (Repositorios, DI, Strategy/Adapter local-proxy, middlewares) |
| **7. Pruebas automatizadas Jest + CI/CD** | `npm run verify` ejecuta **709 pruebas** sobre `d779bdc` con umbral >= 90 % en los 4 ejes de todos los workspaces backend/dominio (`682` Jest backend + `20` Jest RTL web + `7` scripts), complementado con `test:real` (`38`), `test:real:feed` (`3`), `test:e2e` (`14`), `test:e2e:feed` (`16`) y `test:browser` (`4`). CI en verde en `main`: [46350871287 (`5c32c0f`)](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46350871287) y [46349289586 (`a3dd94e`)](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46349289586) |
| **8. Pruebas de calidad y carga** | Escenarios `EC-01` a `EC-07+` cubiertos ([08-escenarios-atributos-calidad.md](01-analisis-de-sistema/08-escenarios-atributos-calidad.md)) y medidos con `scripts/benchmark-radar.js` y `scripts/benchmark-feed.js` en entorno local Docker ([06-metricas.md](07-evaluacion-y-evolucion/06-metricas.md)). **Aclaración sobre `k6` (2 000 VUs):** no debe lanzarse contra Render Free / Supabase Free porque excede 0,1 CPU / 512 MB RAM y agotaría la cuota gratuita; cualquier ensayo con `k6` debe limitarse a `localhost` |

---

## 2. Sprint 3 — Integración, Despliegue y Guion de 5 minutos

La documentación oficial y autoritativa del **Sprint 3** vive en la carpeta dedicada [`docs/sprints/sprint-3/`](sprints/sprint-3/README.md) para evitar duplicaciones:

- **[Índice y acceso rápido para la docente](sprints/sprint-3/README.md)**
- **[Matriz de entregables y evidencias del Sprint 3](sprints/sprint-3/01-matriz-de-entregables-y-evidencias.md)**
- **[Integración, despliegue y topología gratuita](sprints/sprint-3/02-integracion-y-despliegue.md)**
- **[Verificación funcional y recorrido paso a paso](sprints/sprint-3/03-verificacion-funcional.md)**
- **[Guion cronometrado de demostración en vivo (5 minutos)](sprints/sprint-3/04-guion-demostracion-5-minutos.md)**
- **[Evidencias sanitizadas del Sprint 3](sprints/sprint-3/evidencias/README.md)**

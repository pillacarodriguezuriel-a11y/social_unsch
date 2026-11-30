# Sprint 3 · Integración y Despliegue (SOCIAL-UNSCH)

| Campo | Valor |
|---|---|
| **Proyecto** | SOCIAL-UNSCH |
| **Asignatura** | Arquitectura de Software |
| **Universidad** | Universidad Nacional de San Cristóbal de Huamanga (UNSCH) |
| **Autor** | Uriel Carlos Pillaca Rodríguez |
| **Código de estudiante** | `27222120` |
| **Objetivo del Sprint 3** | Integrar, desplegar en entorno público accesible y demostrar la comunicación real entre frontend, backend, base de datos relacional y caché en memoria sin presupuesto (`0 USD`), respaldado por documentación técnica y repositorio Git actualizados. |
| **Alcance entregado** | Web en **Vercel Hobby**, API modular en **Render Free** (`RADAR_MODE=local`, `FEED_MODE=local`) conectada a **Supabase Free Nano** (PostgreSQL) y **Upstash Free** (Redis), documentación OpenAPI 3.0.3 / Swagger UI, especificación SDD, diagramas C4, CI en verde y guion de demostración de 5 minutos. Los servicios separados `apps/radar` y `apps/feed` permanecen implementados y validados en local/CI, sin despliegue distribuido en producción ([ADR-012](../../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)). |
| **Fecha de verificación** | `2026-11-29` (`2026-11-30T04:11Z`) |
| **Commit de referencia (`main`)** | `5c32c0f` (sobre release funcional `d779bdc` / `a3dd94e`) |
| **Estado honesto de entrega** | **Despliegue público, salud, CORS, OpenAPI/Swagger, código, CI y pruebas locales/Docker verificados.** El flujo autenticado en producción con cuenta de demostración (`login` + publicación en Feed) cuenta con procedimiento documentado y comprobación equivalente local/CI en Chromium, quedando **pendiente de ejecución en vivo con cuenta autorizada**. |

> **Acceso docente al repositorio GitHub:** El repositorio [pillacarodriguezuriel-a11y/social_unsch](https://github.com/pillacarodriguezuriel-a11y/social_unsch) es actualmente **público**, por lo que la lectura es directa sin invitación. Si cambiara a privado, deberá otorgarse acceso a `Lizbeth.jaico@unsch.edu.pe` desde la configuración de colaboradores.

---

## Acceso rápido para la docente

| Recurso | Enlace directo | Qué verifica |
|---|---|---|
| **Aplicación Web desplegada (Vercel)** | https://social-unsch-lemon.vercel.app | Frontend Next.js operativo en capa gratuita (`200` en `/`, `/login`, `/register`) |
| **Salud pública de la API (Render)** | [Live](https://social-unsch.onrender.com/health/live) · [Ready](https://social-unsch.onrender.com/health/ready) | Proceso API activo (`status: ok`) y conectividad real a PostgreSQL y Redis (`database: up, radar: up`) |
| **Swagger UI interactivo** | https://social-unsch.onrender.com/api/docs/ | Documentación interactiva de los endpoints REST implementados |
| **Especificación OpenAPI 3.0.3 (JSON)** | [En vivo](https://social-unsch.onrender.com/api/openapi.json) · [Archivo en repo](../../api/openapi.json) | Contrato único generado desde Zod (`18` rutas públicas, `9` etiquetas) |
| **Arquitectura y diagramas C4** | [Contenedores C4](../../04-modelo-c4/Nivel2-DiagramadeContenedores.md) · [Componentes C4](../../04-modelo-c4/Nivel3-Diagrama-de-Componentes.md) · [SDD](../../03-diseño-de-software/07-especificacion-sdd.md) | Topología real de producción vs. servicios locales validados y diseño interno |
| **Integración y despliegue** | [`02-integracion-y-despliegue.md`](02-integracion-y-despliegue.md) · [Proceso de entrega](../../05-despliegue-y-operacion/03-proceso-de-entrega.md) | Proveedores, variables ficticias, compilación, CORS, salud y reversión |
| **Último CI en verde (`main`)** | [Ejecución 46350871287 (`5c32c0f`)](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46350871287) · [Ejecución 46349289586 (`a3dd94e`)](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46349289586) | 4 de 4 jobs en éxito (`verify`, `test-real`, `e2e-http`, `browser-e2e`) |
| **Verificación funcional y evidencias** | [`03-verificacion-funcional.md`](03-verificacion-funcional.md) · [`evidencias/README.md`](evidencias/README.md) | Flujo paso a paso Navegador → Web → API → PostgreSQL / Redis y sondas reales |
| **Guion de presentación (5 min)** | [`04-guion-demostracion-5-minutos.md`](04-guion-demostracion-5-minutos.md) | Guion cronometrado, lista previa de verificación y respaldo local |

---

## Estructura de esta carpeta

| Documento | Propósito |
|---|---|
| [`01-matriz-de-entregables-y-evidencias.md`](01-matriz-de-entregables-y-evidencias.md) | Trazabilidad entre los 4 entregables del Sprint 3, rutas del repositorio, URLs públicas y estado verificado |
| [`02-integracion-y-despliegue.md`](02-integracion-y-despliegue.md) | Proveedores gratuitos, diagrama Mermaid de despliegue real, variables ficticias, comandos y procedimientos |
| [`03-verificacion-funcional.md`](03-verificacion-funcional.md) | Flujo funcional reproducible paso a paso en producción y distinción estricta entre pruebas públicas, autenticadas y locales |
| [`04-guion-demostracion-5-minutos.md`](04-guion-demostracion-5-minutos.md) | Guion exacto de exposición (0:00 a 5:00), pestañas a abrir y plan de respaldo local |
| [`evidencias/README.md`](evidencias/README.md) | Registro sanitizado de sondas de solo lectura y enlaces a ejecuciones de CI |

---

## Qué mostrar si la docente pregunta…

| Pregunta | Archivo o URL a abrir | Qué demuestra | Limitación |
|---|---|---|---|
| **¿Dónde está desplegado el frontend y funciona de verdad?** | https://social-unsch-lemon.vercel.app y `/register` | Aplicación Next.js en Vercel Hobby cargando catálogos reales (`GET /api/v1/catalogs`) desde Render y Supabase | Si Render está dormido (15 min sin tráfico), la primera carga tarda ~17–33 s por arranque en frío |
| **¿Cómo verificamos que la API, PostgreSQL y Redis están conectados?** | https://social-unsch.onrender.com/health/ready | Responde `{"status":"ready","checks":{"database":"up","radar":"up"}}` consultando Supabase y Upstash | Confirma conectividad de infraestructura, no reemplaza la prueba de un flujo completo de usuario |
| **¿Dónde está la documentación OpenAPI / Swagger?** | https://social-unsch.onrender.com/api/docs/ y [`docs/api/openapi.json`](../../api/openapi.json) | 18 endpoints REST documentados bajo OpenAPI 3.0.3 y validados automáticamente en CI (`openapi:validate`) | Solo documenta rutas implementadas; módulos marcados como `Demo UI` no tienen API |
| **¿Cómo se comunican los componentes y por qué Radar/Feed corren dentro de la API?** | [`02-integracion-y-despliegue.md`](02-integracion-y-despliegue.md) y [ADR-012](../../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md) | Arquitectura modular en Render Free (`RADAR_MODE=local`, `FEED_MODE=local`) manteniendo paquetes compartidos e independencia local | `apps/radar` y `apps/feed` no están desplegados por separado en la nube por límites gratuitos (`750 h/mes`) |
| **¿Dónde están las pruebas automatizadas, cobertura y CI?** | [CI run `46349289586`](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46349289586) y [`06-metricas.md`](../../07-evaluacion-y-evolucion/06-metricas.md) | 4 jobs en verde (`verify`, `test-real`, `e2e-http`, `browser-e2e`) sobre `d779bdc`/`a3dd94e` | Las pruebas con Postgres, Redis y Chromium en Docker validan código compilado en CI/local, no escritura directa en la base de producción |
| **¿Qué ocurre si falla la nube durante la exposición?** | [`04-guion-demostracion-5-minutos.md`](04-guion-demostracion-5-minutos.md#plan-de-respaldo-en-local) | Procedimiento local probado (`docker compose` + `npm run dev:all`) para mostrar la app funcionando en vivo | Demuestra ejecución local en el equipo, no disponibilidad en la nube |

---

[← Índice general de documentación](../../README.md) · [README raíz del proyecto](../../../README.md)

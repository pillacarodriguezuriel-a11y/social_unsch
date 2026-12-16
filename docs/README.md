# SOCIAL-UNSCH · Documentación de Ingeniería y Arquitectura

> **Entrega Académica Final (`2026-12-14` — 16 Criterios de Evaluación):** Consultar el paquete centralizado [**`09-entrega-final/README.md`**](09-entrega-final/README.md) (auditoría de sincronización, matriz oficial de los 16 criterios, arquitectura C4 + 10 secuencias, especificaciones `SDD-01`..`SDD-11`, pruebas y cobertura, validación UI/UX en 72 vistas, escalabilidad, dominio DNS/CDN, caché y k6, CI/CD y respaldos cifrados `AES-256-GCM`, informe final completo, guion de sustentación y 28 preguntas de defensa) y las campañas experimentales en [**`08-rendimiento/README.md`**](08-rendimiento/README.md).
>
> **Dominio oficial y operación a costo `0,00 USD` ([ADR-012](06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)):** Producción opera en **`https://www.socialunsch.me`** (Vercel Hobby Edge CDN + Namecheap BasicDNS) consumiendo la API modular con WebSocket en Render Free (`https://social-unsch.onrender.com`, `RADAR_MODE=local`, `FEED_MODE=local`), respaldada por Supabase Free (PostgreSQL + Storage privado) y Upstash Free (Redis). Contrato OpenAPI 3.0.3 exportado en [`docs/api/openapi.json`](api/openapi.json) (`57` rutas / `72` operaciones HTTP), Swagger UI en `/api/docs/` y especificación WebSocket `/ws/chat` en [`docs/api/websocket-chat.md`](api/websocket-chat.md).

SOCIAL-UNSCH reúne identidad institucional `@unsch.edu.pe`, muro académico con imágenes optimizadas a WebP, estado del campus por consenso en vivo (**Campus Radar**), búsqueda de compañeros por habilidades (**Matchmaking**), mensajería privada en tiempo real (**Chat + WebSocket**), compraventa y trueque estudiantil (**Marketplace**), repositorio académico con economía de créditos (**Wiki-Files**) y viajes compartidos (**Ruta Sancristobalina / Carpooling**) para la comunidad de la Universidad Nacional de San Cristóbal de Huamanga.

| Dato institucional | Valor |
|---|---|
| Autor | Uriel Carlos Pillaca Rodríguez |
| Código de estudiante | `27222120` |
| Universidad | Universidad Nacional de San Cristóbal de Huamanga (UNSCH) |
| Escuela Profesional | Ingeniería de Sistemas |
| Asignatura | Arquitectura de Software (`IS-488`) |
| Dominio oficial en producción | https://www.socialunsch.me (`https://socialunsch.me` → `308`) |
| Backend y Swagger UI | https://social-unsch.onrender.com · https://social-unsch.onrender.com/api/docs/ |
| Presentación de defensa | https://canva.link/b26bvy2rx25ldmx |

---

## 0. Paquete de Entrega Final y Rendimiento (`2026-12-14`)

| Sección | Contenido verificable |
|---|---|
| **[09 · Entrega Final Consolidada](09-entrega-final/README.md)** | Matriz maestra de los **16 criterios**, auditoría local/GitHub/producción, arquitectura final, `SDD-01..11`, pruebas, UI/UX, escalabilidad, DNS/CDN, caché, CI/CD, informe técnico, guion de exposición y 28 preguntas de defensa. |
| **[08 · Rendimiento, Escalabilidad y Caché](08-rendimiento/README.md)** | Campañas aisladas sobre `127.0.0.1` con JSONs y gráficos PNG reproducibles: [**Grafana k6**](08-rendimiento/k6/README.md), [**Caché Redis A/B**](08-rendimiento/cache/README.md), [**PostgreSQL hasta 200 000 filas**](08-rendimiento/postgresql/README.md), [**Backend 1 vs. 2 instancias**](08-rendimiento/backend/README.md) y [**Laboratorio Frontend**](08-rendimiento/frontend/README.md). |
| **[Contratos de API (REST + WebSocket)](api/openapi.json)** | Especificación OpenAPI 3.0.3 (`57` rutas / `72` operaciones HTTP) y especificación formal del protocolo en tiempo real [**WebSocket `/ws/chat`**](api/websocket-chat.md). |

---

## 1. Análisis de sistema (`01-analisis-de-sistema/`)

| Documento | Pregunta que responde |
|---|---|
| [Actores](01-analisis-de-sistema/01-actores.md) | ¿Quién puede registrarse, reportar el estado del campus o confirmar una reserva? |
| [Historias de usuario](01-analisis-de-sistema/02-historias-del-usuario.md) | ¿Qué necesita conseguir cada participante universitario? |
| [Requisitos funcionales](01-analisis-de-sistema/03-requisitos-funcionales.md) | ¿Qué operaciones cubre la plataforma y cuáles permanecen como prototipos declarados? |
| [Atributos de calidad](01-analisis-de-sistema/04-atributos-de-calidad.md) | ¿Qué garantías exigen la identidad, los votos de consenso, los créditos y los asientos? |
| [Restricciones](01-analisis-de-sistema/05-restricciones.md) | ¿Qué límites técnicos, institucionales y de presupuesto (`0,00 USD`) condicionan el sistema? |
| [Drivers arquitectónicos](01-analisis-de-sistema/06-drivers-arquitectonicos.md) | ¿Qué requisitos determinan la estructura modular? |
| [Decisiones arquitectónicas](01-analisis-de-sistema/07-decisiones-arquitectonicas.md) | ¿Qué decisión responde a cada driver y dónde se registró? |
| [Escenarios de calidad](01-analisis-de-sistema/08-escenarios-atributos-calidad.md) | ¿Cómo comprobar la respuesta ante votos duplicados, concurrencia o caídas de infraestructura? |

[Contexto y alcance](01-analisis-de-sistema/contexto-y-alcance.md) · [Matriz de trazabilidad](01-analisis-de-sistema/09-matriz-de-trazabilidad.md) · [Matriz funcional completa](funcionalidades/MATRIZ_TRAZABILIDAD.md)

---

## 2. Arquitectura de software (`02-arquitectura-software/`)

| Documento | Contenido |
|---|---|
| [Dominios del sistema](02-arquitectura-software/08-dominios-del-sistema.md) | Los dominios implementados, sus almacenes reales y el alcance de extracción (ADR-011 / ADR-012). |
| [Arquitectura inicial](02-arquitectura-software/arquitectura-inicial.md) | Línea base histórica del sistema. |
| [Componentes arquitectónicos](02-arquitectura-software/componentes-arquitectonicos.md) | Dependencias de código y acoplamientos de datos. |
| [Estilo arquitectónico](02-arquitectura-software/estilo-arquitectonico.md) | Monolito modular con fronteras verificadas y dominios extraídos selectivamente. |
| [Enfoque arquitectónico](02-arquitectura-software/enfoque-arquitectonico.md) | Capas internas, puertos y adaptadores, e inyección explícita en `composition.ts`. |

[Arquitectura de transición](02-arquitectura-software/04-arquitectura-de-transicion.md) · [Arquitectura objetivo](02-arquitectura-software/05-arquitectura-objetivo.md) · [Datos y propiedad](02-arquitectura-software/06-datos-y-propiedad-por-dominio.md) · [Contratos e integraciones](02-arquitectura-software/07-contratos-e-integraciones.md)

---

## 3. Diseño de software y SDD (`03-diseño-de-software/`)

| Documento | Contenido |
|---|---|
| **[Especificación SDD completa (`SDD-01` a `SDD-11`)](03-diseño-de-software/07-especificacion-sdd.md)** | Especificación formal en 17 dimensiones de las **11 áreas funcionales** más matriz completa de trazabilidad (`P-32` resuelto). |
| [Diseño interno de módulos](03-diseño-de-software/diseño-interno/diseño-interno-de-modulos.md) | Recorrido completo de una petición a través de middlewares, controladores, servicios y repositorios. |
| [Patrones de diseño](03-diseño-de-software/diseño-interno/patrones-de-diseño.md) | Repositorios, *Strategy/Adapter*, *Single-Flight*, *Circuit Breaker* y operaciones atómicas Lua/SQL. |
| [Principios de diseño](03-diseño-de-software/diseño-interno/principios-de-diseño.md) | Aplicación práctica de SOLID e inversión de dependencias. |

[Flujos principales](03-diseño-de-software/04-flujos-principales.md) · [Reglas de negocio](03-diseño-de-software/05-reglas-de-negocio.md) · [Errores y consistencia](03-diseño-de-software/06-errores-y-consistencia.md)

---

## 4. Modelo C4 actualizado (`04-modelo-c4/`)

| Nivel | Qué muestra |
|---|---|
| [1 · Contexto](04-modelo-c4/Nivel1-DiagramadeContextodelSistema.md) | La comunidad UNSCH, `socialunsch.me`, DNS, CDN, Render, Supabase y Upstash. |
| [2 · Contenedores](04-modelo-c4/Nivel2-DiagramadeContenedores.md) | `apps/web`, `apps/api` (REST + WSS), herramientas CLI, PostgreSQL, Storage y Redis. |
| [3 · Componentes](04-modelo-c4/Nivel3-Diagrama-de-Componentes.md) | Los 11 módulos aislados de `apps/api`, `apps/radar`, `apps/feed` y el frontend. |
| [4 · Código y secuencias](04-modelo-c4/Nivel4-DiagramadeCodigo.md) | Puertos, adaptadores y secuencias críticas (complementado con las 10 secuencias de [`03-arquitectura-final.md`](09-entrega-final/03-arquitectura-final.md)). |

[Guía del Modelo C4](04-modelo-c4/README.md) · [Contenedores de transición](04-modelo-c4/05-contenedores-de-transicion.md) · [Contenedores objetivo](04-modelo-c4/06-contenedores-objetivo.md) · [Trazabilidad C4](04-modelo-c4/07-trazabilidad-c4.md)

---

## 5. Despliegue, operación, decisiones y evolución

- **Despliegue y operación (`05-despliegue-y-operacion/`):** [Mapa de despliegue](05-despliegue-y-operacion/01-mapa-de-despliegue.md) · [Configuración y entornos](05-despliegue-y-operacion/02-configuracion-y-entornos.md) · [Proceso de entrega](05-despliegue-y-operacion/03-proceso-de-entrega.md) · [Observabilidad y recuperación](05-despliegue-y-operacion/04-observabilidad-y-recuperacion.md) · **[Dominio, DNS, HTTPS y CDN (`socialunsch.me`)](05-despliegue-y-operacion/05-dominio-dns-cdn.md)**.
- **Decisiones arquitectónicas (`06-decisiones-arquitectonicas/`):** [Índice de los 12 ADRs](06-decisiones-arquitectonicas/README.md) ([ADR-008 Radar](06-decisiones-arquitectonicas/ADR-008-extraccion-radar-servicio-independiente.md) · [ADR-010 Feed](06-decisiones-arquitectonicas/ADR-010-extraccion-feed-servicio-independiente.md) · [ADR-011 Alcance](06-decisiones-arquitectonicas/ADR-011-cierre-de-la-migracion-y-alcance-final.md) · [ADR-012 Capa gratuita](06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)).
- **Evaluación y evolución (`07-evaluacion-y-evolucion/`):** [Inventario de implementación](07-evaluacion-y-evolucion/01-inventario-de-implementacion.md) · [Riesgos y deuda técnica](07-evaluacion-y-evolucion/02-riesgos-y-deuda-tecnica.md) · [Estrategia de pruebas](07-evaluacion-y-evolucion/05-estrategia-de-pruebas.md) · [Métricas](07-evaluacion-y-evolucion/06-metricas.md) · [Estado actual y evidencias](07-evaluacion-y-evolucion/07-estado-actual-y-evidencias.md) · [Pendientes](07-evaluacion-y-evolucion/08-pendientes.md).
- **Registros históricos conservados:** [Informes de migración por etapas](migracion/README.md) · [Entrega histórica Sprint 3 (`2026-11-29`)](sprints/sprint-3/README.md).

[← README principal del repositorio](../README.md)

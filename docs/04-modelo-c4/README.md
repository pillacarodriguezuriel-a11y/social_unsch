# Modelo C4

> **Actualización de entrega final (`2026-12-14`):** Los cuatro niveles del Modelo C4 y la matriz de trazabilidad han sido sincronizados con la implementación vigente de la rama de cierre académico (`57` rutas / `72` operaciones HTTP OpenAPI 3.0.3, servidor WebSocket `/ws/chat`, `11` migraciones SQL, almacenamiento privado en Supabase Storage, doble papel de Redis y dominio oficial `https://www.socialunsch.me`). La síntesis consolidada con las **10 secuencias de interacción completas** se encuentra también en [`03-arquitectura-final.md`](../09-entrega-final/03-arquitectura-final.md).

El modelo C4 describe un sistema en cuatro niveles de detalle, del más general al más concreto. Cada nivel responde a una pregunta distinta y sirve a un lector distinto.

| Nivel | Nombre | Pregunta | Documento | Describe |
|---|---|---|---|---|
| 1 | Contexto | ¿Qué es SOCIAL-UNSCH, quién lo usa y con qué sistemas interactúa? | [Nivel1-DiagramadeContextodelSistema.md](Nivel1-DiagramadeContextodelSistema.md) | Realidad vigente en producción (`www.socialunsch.me`) |
| 2 | Contenedores actuales | ¿Qué aplicaciones y almacenes de datos lo conforman? | [Nivel2-DiagramadeContenedores.md](Nivel2-DiagramadeContenedores.md) | Realidad vigente en producción ([ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)) |
| 2 | Contenedores de transición | ¿Cómo conviven el núcleo, Radar y Feed como procesos separados? | [05-contenedores-de-transicion.md](05-contenedores-de-transicion.md) | Código verificado en CI/E2E; **diferido en producción por presupuesto 0,00 USD** |
| 2 | Contenedores objetivo | ¿Cuál es el destino de evolución futura con presupuesto? | [06-contenedores-objetivo.md](06-contenedores-objetivo.md) | **Propuesto** |
| 3 | Componentes | ¿Cómo se dividen internamente la API modular (`11` módulos), Radar y Feed? | [Nivel3-Diagrama-de-Componentes.md](Nivel3-Diagrama-de-Componentes.md) | Código vigente |
| 4 | Código y secuencias | ¿Qué clases, puertos, adaptadores y flujos realizan las operaciones clave? | [Nivel4-DiagramadeCodigo.md](Nivel4-DiagramadeCodigo.md) y [03-arquitectura-final.md](../09-entrega-final/03-arquitectura-final.md) | Código vigente (incluye 10 diagramas de secuencia) |
| — | Trazabilidad | ¿Dónde está cada funcionalidad en cada nivel? | [07-trazabilidad-c4.md](07-trazabilidad-c4.md) | Requisito → SDD → contenedor → componente → código |

## Recorrido sugerido

```mermaid
flowchart LR
    C1["Nivel 1<br/>Contexto"] --> C2["Nivel 2<br/>Contenedores actuales"]
    C2 --> C2T["Nivel 2<br/>Transición (CI/E2E)"]
    C2T --> C2O["Nivel 2<br/>Objetivo futuro"]
    C2 --> C3["Nivel 3<br/>Componentes (11 módulos)"]
    C3 --> C4["Nivel 4<br/>Código y 10 secuencias"]
    C4 --> TR["Trazabilidad C4"]
```

## Dos aclaraciones de vocabulario

- **Contenedor** en C4 es cualquier pieza que se ejecuta o almacena datos de forma independiente: una aplicación web estática, un proceso de API/WebSocket, una base de datos relacional, un almacén de objetos o un servidor en memoria. **No significa contenedor Docker.**
- **Componente** es una agrupación de código con responsabilidad acotada dentro de un contenedor. No se despliega por separado. Los módulos de `apps/api/src/modules/*` son componentes aislados por reglas automáticas ([`check-boundaries.js`](../../scripts/check-boundaries.js)), no microservicios independientes.

## Convenciones de los diagramas

Los diagramas emplean diagramas de flujo, clases y secuencias de Mermaid compatibles con el renderizado nativo de GitHub.

| Elemento | Representación |
|---|---|
| Persona / Actor | Nodo redondeado `(["..."])` |
| Sistema o contenedor de software | Rectángulo `["..."]` |
| Almacén de datos o archivos | Cilindro `[("...")]` |
| Elemento en operación en producción | Trazo continuo |
| Elemento implementado y probado en CI, diferido en producción | Trazo discontinuo |
| Límite del sistema o de un contenedor | Recuadro `subgraph` |

## Línea base y trazabilidad histórica

| Vista | Referencia |
|---|---|
| Revisión histórica inicial | `b763885` (`2026-10-30`: `16` rutas en `7` módulos, sin Storage ni caché) |
| Integración multiusuario y dominio oficial | PR #16 (`5c892c5`), PR #18 (`2577b8a`) y PR #19 (`eb05358`) |
| Línea base vigente de cierre académico | Rama `feat/final-academic-release-social-unsch` (`2026-12-14`: `57` rutas, `72` operaciones HTTP, `/ws/chat`, `11` migraciones, caché resiliente y `https://www.socialunsch.me`) |
| Paquete consolidado de evidencias | [Entrega final](../09-entrega-final/README.md) · [Rendimiento](../08-rendimiento/README.md) |

[← Índice](../README.md)

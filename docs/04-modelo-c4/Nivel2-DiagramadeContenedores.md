# C2 · Contenedores actuales

**Pregunta:** ¿qué aplicaciones y almacenes de datos conforman SOCIAL-UNSCH?
**Describe:** lo que opera en producción. Los servicios `apps/radar` y `apps/feed` **no están aquí** porque su código está en `main` pero no se ha desplegado, y la API sigue atendiendo ambos dominios en proceso (`RADAR_MODE=local`, `FEED_MODE=local`). El diagrama con ellos activos es el de [transición](05-contenedores-de-transicion.md).

Recordatorio: «contenedor» en C4 no significa Docker. Ninguna de estas piezas se despliega hoy con Docker.

## Diagrama

```mermaid
flowchart TB
    USR(["Miembro de la comunidad"])
    OPE(["Operador"])

    subgraph SISTEMA["SOCIAL-UNSCH"]
        WEB["Aplicación web<br/>Next.js 14, React 18<br/>apps/web"]
        API["API<br/>Express 4, Node.js, TypeScript<br/>apps/api, un solo proceso<br/>Radar y Feed en modo local"]
        MIG["Herramientas de migración<br/>scripts TypeScript con ts-node<br/>ejecución manual"]
    end

    PG[("PostgreSQL<br/>datos persistentes")]
    RD[("Redis<br/>estado del radar, 15 min")]

    USR -- "HTTPS" --> WEB
    WEB -- "HTTPS, JSON<br/>Authorization: Bearer" --> API
    API -- "SQL mediante pg" --> PG
    API -- "comandos y script Lua<br/>mediante ioredis" --> RD
    OPE -- "npm run db:migrate<br/>npm run db:catalogs" --> MIG
    MIG -- "DDL y catálogos" --> PG
```

## Contenedores

| Contenedor | Tecnología | Responsabilidad | Estado |
|---|---|---|---|
| Aplicación web (`apps/web`) | Next.js 14, React 18, Tailwind 4, Axios | Interfaz de usuario. Once pantallas estáticas; la lógica se ejecuta en el navegador. Módulos simulados muestran avisos explícitos de alcance local (`localStorage`) | IMPLEMENTADO; seis pantallas prototipo señalizadas |
| API (`apps/api`) | Express 4, TypeScript, Zod, `pg`, `ioredis`, `jsonwebtoken`, `bcrypt`, `swagger-ui-express` | Autenticación, reglas de negocio, OpenAPI (`/api/openapi.json`, `/api/docs`), limitación de tasa en memoria y acceso a datos. 16 rutas de negocio en 7 módulos, 2 de salud y documentación | IMPLEMENTADO (Opción A en producción: Radar y Feed locales) |
| Herramientas de migración | TypeScript con `ts-node` | Evolución del esquema, sincronización de catálogos, datos demo y respaldo manual (`scripts/backup-postgres.js`). No se despliegan | IMPLEMENTADO |
| PostgreSQL | 15/16 en pruebas locales; Supabase Free Nano en producción | Usuarios, catálogos, publicaciones, matchmaking y carpooling, además de tablas aún sin uso | IMPLEMENTADO |
| Redis | 7 en pruebas locales; Upstash Free en producción | Votos y estados del radar con vigencia de 15 minutos | IMPLEMENTADO |

`packages/contracts`, `packages/radar-domain` y `packages/feed-domain` son bibliotecas internas que se compilan junto a las aplicaciones; no son contenedores. `apps/radar` y `apps/feed` **sí** serían contenedores desplegables por separado, pero permanecen sin desplegar en producción por [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md): aparecen en el [diagrama de transición](05-contenedores-de-transicion.md).

## Relaciones

| De | A | Protocolo | Detalle |
|---|---|---|---|
| Aplicación web | API | HTTPS, JSON | La URL base se fija al compilar con `NEXT_PUBLIC_API_URL`; el token viaja en `Authorization` |
| API | PostgreSQL | Protocolo de PostgreSQL | Un pool configurable (`DB_POOL_MAX=15` por defecto para margen en Supabase Free Nano) compartido por todos los módulos |
| API | Redis | Protocolo de Redis | Un cliente creado en `composition.ts`; solo lo usa el módulo de radar |
| Herramientas de migración | PostgreSQL | Protocolo de PostgreSQL | Necesitan una conexión que mantenga la sesión, por el bloqueo consultivo |

No hay comunicación entre la aplicación web y las bases de datos, ni entre PostgreSQL y Redis.

## Características del conjunto

- **Dos unidades desplegables de aplicación**: la web y la API. Por eso el lado del servidor es hoy un **monolito modular**.
- **La API es el único camino a los datos compartidos.**
- **Usar Vercel, Render, Supabase y Upstash no convierte al sistema en microservicios**: son plataformas donde se ejecutan dos aplicaciones y dos almacenes.

## Dónde se ejecuta cada contenedor

El mapa de estos contenedores a las plataformas está en [Mapa de despliegue](../05-despliegue-y-operacion/01-mapa-de-despliegue.md).

**Nivel anterior:** [C1 · Contexto](Nivel1-DiagramadeContextodelSistema.md) · **Siguiente nivel:** [C3 · Componentes](Nivel3-Diagrama-de-Componentes.md) · **Evolución:** [C2 de transición](05-contenedores-de-transicion.md)

[← Guía del modelo C4](README.md) · [← Índice](../README.md)

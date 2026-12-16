# 04 · Desarrollo Basado en Especificaciones (SDD-01 .. SDD-11)

**Criterio evaluado:** `04. Desarrollo basado en SDD (Specification-Driven Development)` (resuelve `P-32`).

---

## 1. Síntesis del cumplimiento SDD en SOCIAL-UNSCH

El proyecto aplica **Desarrollo Basado en Especificaciones (SDD)** combinando especificaciones formales estructuradas con **verificación contractual automatizada en código**:

1. **Cobertura completa `11 / 11` capacidades de servidor (`SDD-01` .. `SDD-11`):** Documentadas bajo una plantilla uniforme de **17 dimensiones técnicas** (propósito, permisos, validaciones Zod, invariantes de dominio, rutas REST/WebSocket, cargas útiles, códigos `ERR_*`, tablas e índices SQL, claves y TTL Redis, interacción con Supabase Storage, control de concurrencia/idempotencia, seguridad, criterios *Dado/Cuando/Entonces*, casos negativos, suites de prueba y cronología honesta en Git) en [`../03-diseño-de-software/07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md).
2. **Contratos ejecutables verificados en CI:**
   - [`packages/contracts`](../../packages/contracts/src/index.ts): tipos, códigos de error, umbrales (`RADAR_VOTE_THRESHOLD = 3`, `RADAR_TTL_SECONDS = 900`) y formatos compartidos entre `apps/api`, `apps/radar`, `apps/feed` y paquetes de dominio.
   - [`docs/api/openapi.json`](../api/openapi.json): **57 rutas y 72 operaciones HTTP** validadas contra el árbol real de rutas Express mediante `npm run openapi:validate` y `apps/api/src/__tests__/openapi.test.ts`.
   - [`docs/api/websocket-chat.md`](../api/websocket-chat.md): especificación formal de tramas, tiempos límite, códigos de cierre (`4401`/`4403`) y semántica *Persist-Before-Ack* de `/ws/chat`.
3. **Transparencia cronológica en Git:** Se distingue con total honestidad qué especificaciones nacieron durante los Sprints 1–3 (`SDD-01`..`SDD-07`) y cuáles (`SDD-08` Mensajería/WS, `SDD-09` Marketplace, `SDD-10` Wiki-Files y `SDD-11` Media/Supabase Storage) contaban primero con contratos modulares y esquemas OpenAPI/Zod en `03726a9`..`2577b8a` y fueron consolidadas en el catálogo formal unificado de 17 puntos en esta entrega final (`P-32`).

---

## 2. Resumen ejecutivo de las 11 especificaciones (`SDD-01` .. `SDD-11`)

| Código | Capacidad especificada | Operaciones | Mecanismo clave de integridad / concurrencia | Estado |
|---|---|---|---|:---:|
| **`SDD-01`** | Autenticación, registro `@unsch.edu.pe` y términos Ley N.° 29733 | `4` HTTP | Unicidad `LOWER(email)` (`23505`), `bcrypt`, JWT RS256 (`24h`) y `requireTermsAccepted` | **CUMPLE** |
| **`SDD-02`** | Catálogos institucionales UNSCH y caché resiliente Redis | `3` HTTP (`+ /health/cache`) | *Cache-Aside* (`TTL 300 s`), `waitForRedisReady` (`P-30`), *single-flight* y *circuit breaker* (`10 s`) | **CUMPLE** |
| **`SDD-03`** | Campus Radar (7 nodos del campus) | `2` HTTP (`local`/`proxy`) | Script **Lua atómico** en Redis (`>= 3` votos distintos, `TTL 900 s`) y lectura en 1 *pipeline* | **CUMPLE** |
| **`SDD-04`** | Feed académico social, reacciones, comentarios e imágenes | `9` HTTP (`local`/`proxy`) | Idempotencia `(user_id, client_request_id)`, sanitización XSS e índice parcial `011` (`0,99 ms` a `200k` filas) | **CUMPLE** |
| **`SDD-05`** | Matchmaking académico, habilidades normalizadas y afinidad | `11` HTTP | Normalización `ON CONFLICT (normalized_key)`, privacidad hasta *doble opt-in* y *cooldown* de 30 días | **CUMPLE** |
| **`SDD-06`** | Movilidad compartida universitaria (Carpooling) | `12` HTTP | Bloqueo pesimista `SELECT ... FOR UPDATE` sobre cupos + índice único parcial `uq_active_carpooling_request` | **CUMPLE** |
| **`SDD-07`** | Salud operativa (`/health/*`) y OpenAPI 3.0.3 | `4` HTTP + Swagger UI | Degradación controlada en `/health/ready` y validación bloqueante `npm run openapi:validate` | **CUMPLE** |
| **`SDD-08`** | Mensajería privada 1 a 1 contextualizada y WebSocket | `9` HTTP + `/ws/chat` | Par canónico `(user_low_id, user_high_id)`, idempotencia `client_message_id` y *Persist-Before-Ack* | **CUMPLE** |
| **`SDD-09`** | Marketplace sancristobalino (venta y trueque) | `8` HTTP | Precios en céntimos enteros (`INTEGER`), control de propiedad y apertura contextual de chat | **CUMPLE** |
| **`SDD-10`** | Wiki-Banco de Archivos PDF y economía de créditos | `7` HTTP | Transacción `FOR UPDATE` sobre `users.credits_balance` (`+2 cr` subida, `-1 cr` 1.ª descarga, `0 cr` redescarga) | **CUMPLE** |
| **`SDD-11`** | Almacenamiento binario compartido y URLs firmadas | `4` HTTP (`73` c/ Swagger) | Reserva en 2 fases, inspección de *magic bytes*, compresión cliente WebP (`-99,45 %`) y buckets privados Supabase | **CUMPLE** |

*(Nota de conteo exacto en `openapi.json`: `57` rutas únicas y `72` operaciones HTTP documentadas en el JSON + interfaz HTML interactiva Swagger UI en `GET /api/docs/` + canal WebSocket `GET /ws/chat`).*

---

## 3. Flujo del ciclo SDD verificable en el repositorio

```mermaid
flowchart LR
    SPEC["1. Especificación SDD-01..11<br/>Reglas, invariantes y Dado/Cuando/Entonces"]
    CONTRACT["2. Contratos y Esquemas<br/>@social-unsch/contracts + Zod + openapi.ts"]
    IMPL["3. Implementación Modular<br/>Controladores, Servicios, Puertos y SQL/Lua"]
    GATE["4. Compuertas Automáticas CI<br/>openapi:validate + check-boundaries + >=90% cov + E2E"]

    SPEC --> CONTRACT --> IMPL --> GATE
    GATE -- "Falla si ruta/esquema diverge" --> CONTRACT
```

---

## 4. Documentos de referencia directa

- Catálogo completo de 17 puntos por capacidad: [`../03-diseño-de-software/07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md)
- Contrato OpenAPI 3.0.3 (`57` rutas / `72` operaciones): [`../api/openapi.json`](../api/openapi.json)
- Contrato WebSocket (`/ws/chat`): [`../api/websocket-chat.md`](../api/websocket-chat.md)
- Matriz requisito → módulo → migración → prueba: [`../funcionalidades/MATRIZ_TRAZABILIDAD.md`](../funcionalidades/MATRIZ_TRAZABILIDAD.md)

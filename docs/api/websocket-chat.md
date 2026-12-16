# Especificación del Protocolo WebSocket de Mensajería Privada (`/ws/chat`)

Este documento formaliza el contrato bidireccional en tiempo real de mensajería privada 1 a 1 (`ws://<host>/ws/chat` en local, `wss://social-unsch.onrender.com/ws/chat` en producción), complementando la especificación REST OpenAPI 3.0.3 publicada en [`openapi.json`](openapi.json) (`57` rutas / `72` operaciones HTTP).

- **Implementación del servidor WebSocket:** [`../../apps/api/src/modules/chat/chat.ws.ts`](../../apps/api/src/modules/chat/chat.ws.ts)
- **Hub en memoria por proceso:** [`../../apps/api/src/shared/realtime/chat-hub.ts`](../../apps/api/src/shared/realtime/chat-hub.ts)
- **Servicio y reglas de negocio:** [`../../apps/api/src/modules/chat/chat.service.ts`](../../apps/api/src/modules/chat/chat.service.ts)
- **Cliente con reconexión y recuperación por cursor HTTP:** [`../../apps/web/app/(dashboard)/chat/page.tsx`](../../apps/web/app/%28dashboard%29/chat/page.tsx)

---

## 1. Parámetros de transporte y límites de seguridad

| Parámetro | Valor implementado | Propósito |
|---|---|---|
| Ruta de *Upgrade* HTTP | `/ws/chat` | Único punto de entrada WebSocket montado sobre `http.Server` en `bootstrap.ts` |
| Tamaño máximo de frame (`maxPayload`) | `16 384 bytes` (`16 KiB`) | Prevenir agotamiento de memoria en la instancia de 512 MB de Render Free |
| Tiempo máximo para autenticarse (`AUTH_TIMEOUT_MS`) | `5 000 ms` (`5 s`) | Cerrar sockets huérfanos que no presenten JWT válido inmediatamente |
| Límite de envío por conexión (`WS_MSG_WINDOW_MAX`) | `40 mensajes / 60 000 ms` | Contención de abuso por conexión sin consumir comandos en Upstash Redis |
| Pings artificiales de *keep-alive* | **Ninguno (`0`)** | Cumplimiento estricto de las políticas de Render Free (no se impide artificialmente la suspensión por inactividad) |
| Cifrado | TLS 1.3 en tránsito (`wss://`) + control de pertenencia en servidor | No implementa cifrado de extremo a extremo (E2E) en esta versión |

---

## 2. Flujo de conexión, autenticación RS256 y cierre por expiración

```mermaid
sequenceDiagram
    autonumber
    participant C as Navegador (Cliente A)
    participant WS as attachChatWebSocketServer (/ws/chat)
    participant SVC as ChatService
    participant PG as PostgreSQL
    participant HUB as ChatRealtimeHub
    participant P as Navegador (Cliente B)

    C->>WS: HTTP Upgrade GET /ws/chat (Origin validado contra ALLOWED_ORIGINS)
    WS-->>C: 101 Switching Protocols
    C->>WS: {"type":"auth","token":"<JWT_RS256>"} (dentro de <= 5 s)
    WS->>WS: verifyAccessToken(token) + has_accepted_terms === true
    WS->>HUB: register(socket, userId) + temporizador exp JWT
    WS-->>C: {"type":"auth.ok","user_id":"<uuid_A>"}

    C->>WS: {"type":"subscribe","conversation_id":"<conv_uuid>"}
    WS->>SVC: assertParticipant(conv_uuid, uuid_A)
    SVC->>PG: SELECT 1 FROM conversation_participants
    PG-->>SVC: Participante verificado
    WS->>HUB: subscribeConversation(socket, conv_uuid)
    WS-->>C: {"type":"subscribed","conversation_id":"<conv_uuid>"}

    C->>WS: {"type":"message.send","conversation_id":"<conv_uuid>","body":"Hola","client_message_id":"msg-01"}
    WS->>SVC: sendMessage(uuid_A, conv_uuid, {body, client_message_id})
    SVC->>PG: INSERT INTO chat_messages (ON CONFLICT client_message_id idempotente)
    PG-->>SVC: Fila persistida (id, created_at)
    WS-->>C: {"type":"message.ack","client_message_id":"msg-01","deduplicated":false,"message":{...}}
    SVC->>HUB: emitToUsers([uuid_A, uuid_B], {"type":"message.new",...})
    HUB-->>P: {"type":"message.new","conversation_id":"<conv_uuid>","message":{...}}
```

### Reglas estrictas de seguridad en el handshake

1. **Prohibición de tokens en URL:** El servidor ignora y nunca acepta `?token=...` en la URL para evitar exposición de JWT en registros de proxies, CDN o historial.
2. **Doble vía de autenticación inicial:**
   - Clientes backend/CLI pueden enviar `Authorization: Bearer <JWT>` en el *Upgrade* HTTP.
   - Navegadores envían como primer frame JSON `{"type": "auth", "token": "<JWT>"}` antes de `5 000 ms`.
3. **Expiración determinista (`exp`):** El servidor programa un temporizador exacto a `exp * 1000 - Date.now()` y revalida `exp` en cada frame entrante. Si el token vence, emite `{"type":"error","code":"ERR_AUTH_TOKEN_EXPIRED"}` y cierra con código `4401`.

---

## 3. Catálogo de códigos de cierre WebSocket

| Código | Causa | Acción del cliente |
|---|---|---|
| `4401` | Timeout de autenticación (`5 s`), JWT ausente/inválido o expiración `exp` alcanzada | Renovar sesión en `/login` si el JWT expiró |
| `4403` | Cabecera `Origin` fuera de `ALLOWED_ORIGINS` o `has_accepted_terms !== true` | Aceptar términos institucionales o usar origen autorizado |

---

## 4. Esquema de tramas JSON (Frames)

### 4.1. Cliente → Servidor

| `type` | Payload JSON | Validaciones y efecto |
|---|---|---|
| `auth` | `{ "type": "auth", "token": "<jwt>" }` | Verifica RS256 y términos aceptados; responde `auth.ok`. |
| `subscribe` | `{ "type": "subscribe", "conversation_id": "<uuid>" }` | Valida UUID y pertenencia a la conversación en PostgreSQL; responde `subscribed` o `error` (`ERR_CHAT_FORBIDDEN`). |
| `unsubscribe` | `{ "type": "unsubscribe", "conversation_id": "<uuid>" }` | Elimina la suscripción activa del socket para ese hilo. |
| `message.send` | `{ "type": "message.send", "conversation_id": "<uuid>", "body": "1..2000 chars", "client_message_id"?: "4..64 chars", "origin"?: "profile\|matchmaking\|marketplace\|carpooling", "reference_id"?: "string" }` | Verifica ventana `40 msg/min`, pertenencia, ausencia de bloqueo entre pares y vigencia del contexto (`matchmaking` requiere match activo). **Persiste en PostgreSQL antes de emitir `message.ack` y `message.new`**. |

### 4.2. Servidor → Cliente

| `type` | Payload JSON | Cuándo se emite |
|---|---|---|
| `auth.ok` | `{ "type": "auth.ok", "user_id": "<uuid>" }` | Autenticación exitosa del socket. |
| `subscribed` | `{ "type": "subscribed", "conversation_id": "<uuid>" }` | Confirmación de suscripción al hilo. |
| `unsubscribed` | `{ "type": "unsubscribed", "conversation_id": "<uuid>" }` | Confirmación de baja del hilo. |
| `message.ack` | `{ "type": "message.ack", "client_message_id": "<id\|null>", "deduplicated": boolean, "message": ChatMessage }` | Confirmación al emisor **únicamente después del `COMMIT` en PostgreSQL**. Si `client_message_id` ya existía, devuelve `deduplicated: true` sin duplicar fila. |
| `message.new` | `{ "type": "message.new", "conversation_id": "<uuid>", "message": ChatMessage }` | Difusión inmediata a todos los sockets activos de ambos participantes. |
| `conversation.read` | `{ "type": "conversation.read", "conversation_id": "<uuid>", "reader_id": "<uuid>", "read_at": "<ISO-8601>" }` | Notificación cuando la contraparte marca la conversación como leída (`POST /api/v1/chat/conversations/{id}/read`). |
| `error` | `{ "type": "error", "code": "ERR_...", "message": "...", "client_message_id"?: "..." }` | Error de formato JSON, límite de tasa (`ERR_WS_RATE_LIMIT`), permiso revocado (`ERR_CHAT_MATCH_REQUIRED`, `ERR_CHAT_BLOCKED`, `ERR_CHAT_FORBIDDEN`) o token expirado. |

---

## 5. Reconexión sin pérdida de mensajes y consideración de escalamiento horizontal

1. **Recuperación por cursor tras caída o suspensión de Render Free:** Cuando el socket se cierra y la pestaña permanece visible, el cliente reconecta con *backoff* exponencial acotado (hasta `30 s`) e invoca `GET /api/v1/chat/conversations/{id}/messages?after_created_at=<ts>&after_id=<uuid>`, recuperando desde PostgreSQL cualquier mensaje enviado vía HTTP o WebSocket durante la desconexión.
2. **Frontera de escalamiento horizontal (`ChatRealtimeHub`):** Actualmente `ChatRealtimeHub` mantiene el mapa `userId → Set<WebSocket>` en la memoria del proceso Node.js, decisión óptima para la instancia única de Render Free (cero consumo de cuota en Upstash Redis). Si en el futuro se desplegaran 2 o más réplicas de `apps/api` detrás de un balanceador con *sticky sessions* o sin ellas, la persistencia e historial HTTP seguirían siendo 100 % consistentes en PostgreSQL, mientras que la difusión instantánea `message.new` entre réplicas requeriría añadir un adaptador Redis Pub/Sub (o un Redis dedicado sin límite estricto de comandos mensuales).

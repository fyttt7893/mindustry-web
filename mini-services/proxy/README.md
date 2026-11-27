# mindustry-web-proxy (mini-service)

TCP reverse proxy for the Mindustry web port: relays a browser WebSocket to a
Mindustry server's TCP socket, with sandboxed JS middleware, security checks
and traffic metrics. Runs on **Bun**, port **3001**, zero runtime dependencies.

```bash
cd mini-services/proxy
bun install            # dev deps only (bun-types)
bun run dev            # bun --hot index.ts
bun run start          # production
```

Browsers connect through the sandbox gateway (Caddy): the WebSocket URL is
`new WebSocket("/?XTransformPort=3001")` (relative path, port via query
parameter - see the project root Caddyfile rules).

## HTTP endpoints

| Path | Description |
|---|---|
| `/` | WebSocket upgrade (relay + control protocol) |
| `/stats` | JSON traffic stats (see below) |
| `/healthz` | liveness probe, responds `ok` |

## Control protocol (WS text frames, JSON)

Client -> proxy:

```jsonc
{ "type": "connect",
  "target": { "host": "example.com", "port": 6567, "protocol": "tcp" },
  "options": { "compression": false, "timeoutMs": 10000,
               "middleware": ["log-packets"], "auth": { "token": "..." } } }
{ "type": "close", "sessionId": "<uuid>", "reason": "optional" }
{ "type": "ping" }
```

Proxy -> client:

```jsonc
{ "type": "connected", "sessionId": "<uuid>" }
{ "type": "closed", "sessionId": "<uuid>", "reason": "...", "bytesIn": 0, "bytesOut": 0 }
{ "type": "error", "message": "...", "sessionId": "<optional uuid>" }
{ "type": "pong" }
```

`connect` validation order: protocol check (UDP -> `"udp not supported on this
transport"`) -> auth -> per-IP connection rate limit -> target check
(allowlist + private-IP block + DNS) -> middleware `onConnect` (may veto) ->
TCP connect.

## Binary framing

Binary WS frames carry a 1-byte **channel tag** first:

- `0x01` TCP data. client->proxy = client-to-server payload; proxy->client =
  server-to-client payload. Mindustry's own TCP packet framing is relayed
  **unchanged** (the proxy never re-frames the byte stream).
- `0x02` UDP data - reserved; this transport is TCP-only, such frames (and
  `protocol:"udp"` connects) are answered with `udp not supported on this
  transport`.

A WebSocket routes binary frames to its **most recently connected session**;
open one WebSocket per session for unambiguous routing. Sessions can be closed
individually with `close` + sessionId.

## Sessions

- id = uuid, created per `connect`. Stats: bytesIn (from client), bytesOut (to
  client), createdAt, state (`connecting|connected|closed`).
- **Reconnection**: a closed session id can never be reattached; a new
  `connect` always creates a new session id + new TCP connection. Mindustry
  clients re-run the whole handshake after reconnecting anyway.
- **Idle timeout**: a session with no data frames in either direction for
  `PROXY_IDLE_TIMEOUT_MS` (default 30s) is closed with reason `idle timeout`.
- **Heartbeat**: the proxy sends WS protocol-level pings every 15s and
  terminates websockets that fail to pong for 45s (browsers auto-pong).
  Application-level `{type:"ping"}` is answered with `{type:"pong"}`.
- **Backpressure**: when the WS send buffer exceeds 1 MiB the TCP socket is
  paused; it resumes below 512 KiB (WS drain event + 1s maintenance tick). The
  client->server direction honors TCP write backpressure via `write()`/`drain`.
- Client data that arrives before the TCP connect finishes is buffered
  (max 64 frames / 64 KiB) and flushed once connected.

## Security

- **Auth**: set `PROXY_TOKEN` -> every connect must send
  `options.auth.token === PROXY_TOKEN`, else `{"type":"error","message":"unauthorized"}`.
- **Allowlist**: `PROXY_ALLOWLIST="host:port,host2"` (bare `host` = any port;
  `[::1]:6567` form for IPv6). When set, only listed targets may be dialed
  (literal hostname match; always enforced, even with LOCAL_DEV=1).
- **Private addresses blocked by default**: `127.0.0.0/8, 10.0.0.0/8,
  172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, 0.0.0.0/8, ::, ::1,
  fc00::/7, fe80::/10, ::ffff:0:0/96`. DNS names are resolved first and every
  resolved IP must be public (anti-SSRF / anti-rebinding: the socket dials the
  resolved IP). `LOCAL_DEV=1` disables the private block (local Mindustry test
  servers).
- **Rate limits (per client IP, token bucket)**: 30 connections/min and
  10 MiB inbound/min by default. Violations reject/close with an error message
  (WS close code 1008).
- **Ports**: any integer port 1-65535 is allowed (Mindustry default 6567).
  Ports 22/23/25 are NOT specially handled - use the allowlist to restrict.
- The client IP is taken from `X-Forwarded-For` (gateway sets it to the real
  remote) and falls back to the socket address for direct connections.

## Middleware

User-defined JS files in `./middleware/*.js` (override dir with
`PROXY_MIDDLEWARE_DIR`), CommonJS style:

```js
module.exports = {
  name: 'my-middleware',
  priority: 10, // higher runs first (default 0)
  onConnect(ctx) { /* return {reject:"reason"} to veto the connection */ },
  onClose(ctx) {},
  transform(payload, ctx) { return payload; /* new Uint8Array, or null to drop */ },
  inspect(payload, ctx) {}, // read-only, fire-and-forget
};
```

- `ctx` = `{ sessionId, direction: 'client-to-server'|'server-to-client'|'session', channel: 'tcp'|'udp', timestamp, log(...args) }`
- A middleware runs for a session only when the connect `options.middleware`
  array contains its name (`"*"` = all loaded middlewares).
- Chains run by priority; `transform` output feeds the next middleware.
- Errors and timeouts (100ms per hook, `PROXY_MW_TIMEOUT_MS`) are logged +
  counted in `/stats` and the **original payload passes through** - middleware
  can never crash the proxy or break a session. A deliberate `onConnect`
  rejection uses `return { reject: "reason" }`.
- **Sandbox**: each file executes inside an isolated function scope
  (`new Function('module','exports', code)`, vm-like). It is a soft boundary -
  ambient globals (process, fetch...) remain reachable; containerize the proxy
  when running untrusted middleware.

Bundled examples: `log-packets` (hex dump, inspect), `traffic-stats`
(per-direction byte counts + 10s summaries), `block-commands` (drop
client->server frames by first byte; illustrative - WS frame boundaries do not
align with Mindustry packet boundaries), `modify-player-name` (byte find /
replace in ConnectPacket; keep find/replace same length - length-prefixed
string), `chat-logger` (printable-run chat extraction heuristic, server->client).

## Stats (`GET /stats`)

```jsonc
{ "uptimeSec": 12, "connectionsTotal": 1, "connectionsCurrent": 1,
  "bytesIn": 1234, "bytesOut": 5678, "middlewareErrors": 0,
  "sessions": [ { "sessionId": "...", "target": {"host": "...", "port": 6567},
                  "ip": "...", "state": "connected", "bytesIn": 0, "bytesOut": 0,
                  "connectedAt": 0, "closedAt": null, "closeReason": null } ] }
```

Connection established/closed/error events are logged with timestamps, session
ids and byte counts. Closed session records are pruned after 5 minutes.

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `PROXY_PORT` | `3001` | listen port |
| `PROXY_TOKEN` | unset | require `options.auth.token` on connect |
| `PROXY_ALLOWLIST` | unset | comma-separated `host:port` / `host` allowlist |
| `LOCAL_DEV` | unset | `1` = allow private/loopback targets |
| `PROXY_RATE_CONN_PER_MIN` | `30` | per-IP connections/min (0 = off) |
| `PROXY_RATE_BYTES_PER_MIN` | `10485760` | per-IP inbound bytes/min (0 = off) |
| `PROXY_IDLE_TIMEOUT_MS` | `30000` | session idle close |
| `PROXY_CONNECT_TIMEOUT_MS` | `10000` | TCP connect timeout (per-connect override `options.timeoutMs`, 100..120000) |
| `PROXY_MIDDLEWARE_DIR` | `./middleware` | middleware load dir (absolute recommended) |
| `PROXY_MW_TIMEOUT_MS` | `100` | per-hook middleware timeout |
| `PROXY_COMPRESSION` | unset | `1` = enable WS per-message-deflate (server-wide; `options.compression` is accepted and logged) |

## Known limitations

- UDP is not relayed (Mindustry servers are TCP; tag `0x02` exists for future use).
- WS compression is a server-level Bun setting, so `options.compression` maps
  to `PROXY_COMPRESSION=1` rather than a per-session negotiation.
- `block-commands`-style first-byte matching is unreliable on a TCP stream
  (see its header comment).
- Rate limiting trusts `X-Forwarded-For` when present (gateway-set).

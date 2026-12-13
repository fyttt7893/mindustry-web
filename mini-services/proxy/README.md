# mindustry-web-proxy (mini-service)

**Pure WebSocket ↔ TCP/UDP byte-stream relay** for the Mindustry web port
(W22-N1). Bun service on port **3001**, zero runtime dependencies. The proxy
never parses the game protocol — Mindustry/arc packet framing, the arc
RegisterTCP/RegisterUDP registration handshake and keepalives are all
implemented by the browser client (`src/game/mindustry/net/`). This service
only manages connections and passes bytes through.

```bash
cd mini-services/proxy
bun install            # dev deps only (bun-types)
bun run dev            # bun --hot index.ts
bun run start          # production
bun run typecheck      # tsc --noEmit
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
               "udp": true, "auth": { "token": "..." } } }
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

`connect` validation order: protocol check (UDP-only transport -> `"udp not
supported on this transport"`) -> auth -> per-IP connection rate limit ->
target check (allowlist + private-IP block + DNS) -> TCP connect -> optional
UDP relay socket.

## Binary framing

Binary WS frames carry a 1-byte **channel tag** first:

- `0x01` TCP data — raw stream bytes. client->proxy = client-to-server
  stream; proxy->client = server-to-client stream. Mindustry's own TCP
  packet framing inside the stream is relayed **unchanged** (the proxy never
  re-frames or inspects it).
- `0x02` UDP datagram — a whole datagram, relayed only for sessions opened
  with `options.udp: true`. client->proxy = datagram for the server (sent
  verbatim to the target host:port); proxy->client = datagram received on
  the session's UDP socket. No datagram contents are inspected.

The game client uses both channels to run the vanilla arc handshake itself:
it parses the TCP stream (tag 0x01) for RegisterTCP, sends RegisterUDP
datagrams (tag 0x02) every 100ms until the server confirms over TCP, then
uses UDP for game datagrams and keepalives (`fe 02` after 19s idle).

A WebSocket routes binary frames to its **most recently connected session**;
open one WebSocket per session for unambiguous routing. Sessions can be closed
individually with `close` + sessionId.

## Sessions

- id = uuid, created per `connect`. Stats: bytesIn (from client, TCP+UDP
  payload bytes), bytesOut (to client), createdAt, state
  (`connecting|connected|closed`).
- **Reconnection**: a closed session id can never be reattached; a new
  `connect` always creates a new session id + new TCP connection (and a new
  UDP socket). Mindustry clients re-run the whole handshake after
  reconnecting anyway.
- **Idle timeout**: a session with no data frames in either direction for
  `PROXY_IDLE_TIMEOUT_MS` (default 30s) is closed with reason `idle timeout`.
- **Heartbeat**: the proxy sends WS protocol-level pings every 15s and
  terminates websockets that fail to pong for 45s (browsers auto-pong).
  Application-level `{type:"ping"}` is answered with `{type:"pong"}`.
- **Backpressure**: when the WS send buffer exceeds 1 MiB the TCP socket is
  paused; it resumes below 512 KiB (WS drain event + 1s maintenance tick).
  The client->server direction uses node's socket write buffering.
- Client data that arrives before the TCP connect finishes is buffered
  (max 64 frames / 64 KiB) and flushed once connected.
- One UDP socket per session, bound when `options.udp` is set and closed with
  the session. The socket is the datagram source address the server sees, so
  registration and later game datagrams share the same port (matching arc's
  per-connection `UdpConnection`).
- Datagrams are relayed to/from the resolved target IP; the proxy does not
  filter the datagram source (any datagram landing on the session socket is
  forwarded to the browser).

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
  servers; see `.env`).
- **Rate limits (per client IP, token bucket)**: 30 connections/min and
  10 MiB inbound/min by default. Violations reject/close with an error message
  (WS close code 1008).
- **Ports**: any integer port 1-65535 is allowed (Mindustry default 6567).
- The client IP is taken from `X-Forwarded-For` (gateway sets it to the real
  remote) and falls back to the socket address for direct connections.

## Stats (`GET /stats`)

```jsonc
{ "uptimeSec": 12, "connectionsTotal": 1, "connectionsCurrent": 1,
  "bytesIn": 1234, "bytesOut": 5678,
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
| `PROXY_COMPRESSION` | unset | `1` = enable WS per-message-deflate (server-wide; `options.compression` is accepted and logged) |

## Known limitations

- `protocol:"udp"`-only connects are rejected: a datagram transport has no
  "connect" lifecycle. UDP is offered as a per-session datagram relay
  (`options.udp`) alongside the TCP stream, which is what the arc client
  (one TCP + one UDP socket to the same endpoint) needs.
- The UDP relay socket is `udp4` (IPv4 datagrams only), matching the
  previous relay implementation.
- WS compression is a server-level Bun setting, so `options.compression` maps
  to `PROXY_COMPRESSION=1` rather than a per-session negotiation.
- Rate limiting trusts `X-Forwarded-For` when present (gateway-set).

## History (W22-N1 refactor)

Previously this proxy contained game-protocol logic: a sandboxed JS middleware
system (`middleware/` + `src/middleware/loader.ts`) that could inspect/transform
"packets", and an arc handshake relay (`src/arcnet.ts`) that parsed the server
TCP stream for RegisterTCP/RegisterUDP and ran the UDP registration loop itself.
All of that was removed — the proxy is now a dumb pipe and the full protocol
lives in the game client (`src/game/mindustry/net/net-client.ts` +
`packet-io.ts`), per the user's design: "具体协议由游戏客户端实现".

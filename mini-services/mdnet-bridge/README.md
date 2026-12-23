# mdnet-bridge (mini-service)

Dedicated **WebSocket ↔ Mindustry TCP/UDP bridge** for local server tests
(W23-I). Bun service, **fixed port 3030**, zero runtime dependencies. The lean
local-dev counterpart of `mini-services/proxy` (:3001): no SSRF guards, no
middleware, no metrics — its only job is relaying bytes **unchanged** and
logging every chunk (timestamp + direction + byte count + hex prefix), which
is the W23-I byte-capture evidence source.

```bash
cd mini-services/mdnet-bridge
bun install            # dev deps only (bun-types)
bun run dev            # bun --hot index.ts  (nohup for background runs)
bun run start          # production
```

Browsers/clients connect either directly (`ws://localhost:3030/`) or through
the sandbox gateway (`new WebSocket("/?XTransformPort=3030")` — see the
project root Caddyfile rule). The JS net client selects this bridge via
`setBridgePort(3030)` (net-client.ts, exposed as `__game.net.setBridgePort`).

## HTTP endpoints

| Path      | Description |
|-----------|-------------|
| `/`       | WebSocket upgrade (relay + control protocol; any query accepted) |
| `/healthz`| liveness probe, responds `ok` |

## Protocol

**Text frames (JSON):**

```jsonc
// client -> bridge
{ "type": "connect", "target": { "host": "127.0.0.1", "port": 6568, "protocol": "tcp" },
  "options": { "arcnet": true, "timeoutMs": 10000 } }
{ "type": "close" }
{ "type": "ping" }
// bridge -> client
{ "type": "connected", "sessionId": "a1b2c3d4" }
{ "type": "closed", "sessionId": "...", "reason": "...", "bytesIn": 0, "bytesOut": 0 }
{ "type": "error", "message": "..." }
{ "type": "pong" }
```

One WebSocket = one session (a second `connect` on the same WS is rejected;
the JS net client always opens a fresh WebSocket per join).

**Binary frames (both directions):** `[1-byte channel tag][payload]`

- `0x01` TCP data — relayed to/from the server's TCP socket **unchanged**
  (the bridge never re-frames or parses Mindustry packets).
- `0x02` UDP datagram — relayed through the session's UDP socket
  (`options.arcnet` mode).

## arc handshake relay (the one non-passthrough bit)

Browsers have no UDP sockets, and vanilla v7 servers **close TCP-only
connections** the moment a game packet arrives without a completed UDP
registration (arc `Server.java` L227-230: `if(udp != null &&
connection.udpRemoteAddress == null) close(error)`). With
`options.arcnet: true` the bridge therefore performs the arc registration on
the browser's behalf — same implementation as `mini-services/proxy/src/arcnet.ts`:

1. observe the server→client TCP stream for the u16-framed `RegisterTCP`
   framework frame (`fe 04 <i32 id>`);
2. send the `RegisterUDP` datagram (`fe 03 <i32 id>`, no length prefix) to the
   server's UDP port every 100 ms (arc `Client.connect` registration loop);
3. stop once `RegisterUDP` (`fe 03`) returns over TCP;
4. afterwards relay UDP datagrams both ways (tag `0x02`) and emit the arc UDP
   keepAlive (`fe 02`) after 19 s without a UDP write.

## Logging

- `[session]` connect/close lifecycle (+ byte totals)
- `[arcnet]` handshake milestones
- `[data]` every chunk: `id c2s|s2c tcp|udp len=N hex=.. ..` (first 16 bytes)
  — disable with `MDNET_LOG_BYTES=0`

## Environment

| Var                   | Default | Meaning |
|-----------------------|----------|---------|
| `MDNET_BRIDGE_PORT`   | `3030`   | listen port (fixed by convention) |
| `MDNET_CONNECT_TIMEOUT_MS` | `10000` | TCP dial timeout |
| `MDNET_LOG_BYTES`     | `1`      | byte-level chunk logging |

**Local-dev only**: no SSRF guard — it will dial any host:port a client asks
for; keep it bound to trusted networks.

# W2-J — TCP reverse proxy mini-service (work record)

Task: `mini-services/proxy` — Bun WebSocket<->TCP relay for Mindustry multiplayer
(IMPORTANT_PROMPT.md 12.1-12.9). COMPLETE, all 11 integration scenarios pass.

## Files created (owned by W2-J) — all under `mini-services/proxy/`

| File | Purpose |
|---|---|
| `package.json` | bun project, `dev: bun --hot index.ts`, `start: bun index.ts`, type module. Dev dep: bun-types only. |
| `tsconfig.json` | strict, types ["bun-types"], noEmit |
| `index.ts` | Bun.serve on port 3001 (PROXY_PORT). Routes: `/` WS upgrade, `/stats` JSON, `/healthz` ok. WS handlers (open/message/close/drain/pong), 1s maintenance tick (idle timeout, WS heartbeat ping 15s / pong timeout 45s + terminate, backpressure resume, rate-limit + closed-session pruning), hot-reload-safe interval/signal guards, SIGINT/SIGTERM graceful shutdown, uncaughtException/unhandledRejection logged (never crash). |
| `src/session.ts` | `ProxySession` (uuid id, TCP socket via node:net, ws, bytesIn/bytesOut, createdAt, middleware chain, state connecting/connected/closed). Serial async queues BOTH directions (ordering preserved across async middleware transforms); TCP backpressure pause >1MiB WS buffered / resume <512KiB + drain; TCP write backpressure via write() false -> 'drain'; client data buffered during connect (64 frames/64KiB cap); close(reason) cleans both sides + notifies `{type:"closed", sessionId, reason, bytesIn, bytesOut}`. Session ids can never reattach (documented). |
| `src/control.ts` | Control protocol parse+handle: `connect` (target host/port/protocol + options compression/timeoutMs/middleware/auth), `close`, `ping`->`pong`. Validation order: protocol (udp -> exact error "udp not supported on this transport") -> auth -> conn rate limit -> target check (allowlist/private/DNS) -> middleware onConnect veto -> TCP connect -> `{type:"connected", sessionId}`. Binary frames: tag 0x01 = TCP data -> active session (byte-rate limited); tag 0x02 logged+dropped; unknown tags logged+dropped. |
| `src/packet-framer.ts` | Channel tags TCP_DATA=0x01, UDP_DATA=0x02; encodeFrame/decodeFrame/tagName. |
| `src/middleware/loader.ts` | Loads `middleware/*.js` (PROXY_MIDDLEWARE_DIR) at startup via soft sandbox (`new Function('module','exports', code)`, vm-like, documented NOT a hard boundary). Validates shape; priority DESC ordering; `transform` chains output->next, null=drop; 100ms timeout guard (PROXY_MW_TIMEOUT_MS) -> log + pass ORIGINAL; errors logged + counted, never break session; `inspect` fire-and-forget; `onConnect` may return `{reject:"reason"}` to veto (throws do NOT veto); `onClose` fire-and-forget. `resolveMiddlewares(names)` maps session options ('*' = all). |
| `src/security/allowlist.ts` | PROXY_ALLOWLIST (host:port / host / [v6]:port); private block 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, 0/8, ::, ::1, fc00::/7, fe80::/10, ::ffff:0:0/96; LOCAL_DEV=1 disables private block (allowlist still enforced); DNS names resolved (3s timeout, 30s cache), ALL IPs must be public, socket dials the RESOLVED IP (anti-rebinding); port 1-65535 (22/23/25 documented, not special-cased; Mindustry 6567). |
| `src/security/rate-limit.ts` | Per-IP token buckets: 30 conns/min (PROXY_RATE_CONN_PER_MIN), 10MiB inbound/min (PROXY_RATE_BYTES_PER_MIN); 0=off; violation -> error + WS close 1008; idle bucket pruning. |
| `src/security/auth.ts` | PROXY_TOKEN -> options.auth.token required (timing-safe compare), else exact `{"type":"error","message":"unauthorized"}`. |
| `src/metrics/stats.ts` | Global {connectionsTotal/Current, bytesIn/Out, middlewareErrors, uptimeSec} + per-session map (closed pruned after 5min); timestamps + session ids + byte counts on established/closed/error lines. |
| `middleware/*.js` | 5 working examples: log-packets (hex head, inspect), traffic-stats (per-direction counts + 10s summaries), block-commands (configurable first-byte drop via PROXY_BLOCK_FIRST_BYTES, default 26; heavy framing caveats documented), modify-player-name (MW_NAME_FIND/MW_NAME_REPLACE byte replace, same-length warning re length-prefixed name), chat-logger (printable-run heuristic on server->client). |
| `README.md` | Protocol, env table, middleware API + sandbox notes, limitations. |

## API notes for downstream agents (net client wave)

- **Browser connects**: `new WebSocket("/?XTransformPort=3001")` (relative, gateway rule). VERIFIED end-to-end through the Caddy gateway on :81 including binary relay + middleware.
- **Handshake**: wait for text `{type:"connected", sessionId}` BEFORE sending binary frames (frames earlier than that hit "no active session" — only data sent between connect-send and connected is buffered, and only after the session object exists). Send `{type:"ping"}` for app-level liveness -> `{type:"pong"}`.
- **Data**: binary frames `[0x01][payload]` both directions; payload = raw Mindustry TCP bytes, NEVER re-framed by the proxy. Order preserved.
- **Close/teardown**: server sends `{type:"closed", sessionId, reason, bytesIn, bytesOut}` on ANY close (idle timeout default 30s, tcp closed, rate limit, heartbeat timeout, proxy shutdown, client close request). Reconnect = brand new `connect` (new session id + new TCP; re-run Mindustry handshake).
- **Errors**: `{type:"error", message, sessionId?}` — auth = exactly "unauthorized", udp = exactly "udp not supported on this transport".
- **Stats**: `GET /stats?XTransformPort=3001` JSON (also /healthz).
- Middleware per session: `options.middleware: ["name"|"*"]`.

## Deviations / deliberate decisions (all documented in README)

1. **No 'bun' module imports**: index.ts declares module-scoped structural types for the tiny Bun API slice used (Bun.serve/ws methods). Reason: root tsconfig includes `**/*.ts` and has no bun-types — this keeps root `bunx tsc --noEmit` green (verified: 0 mini-services errors) while proxy tsconfig (types: bun-types) is also green. `import.meta.dir` likewise avoided (fileURLToPath instead) for the same reason.
2. **`closed` notification message** added to the control protocol (spec listed only connect/connected/close/error/pong) — needed so clients can distinguish TCP-side close vs WS drop; carries final byte counts.
3. **onConnect veto via `{reject:"reason"}` return** (not throw) — throws are treated as bugs and logged without breaking the session, per "middleware errors NEVER break the session".
4. **DNS pre-resolution + dial-by-IP** — closes the DNS-rebinding window between target check and TCP connect.
5. **options.compression accepted + logged**; WS compression is a server-wide Bun setting (PROXY_COMPRESSION=1) — per-session negotiation not possible on this transport.
6. Validation order (cheapest first): protocol -> auth -> conn-rate -> target(DNS) -> middleware veto -> TCP. (Architecture doc lists the same checks; order chosen to keep unauthenticated spammers from triggering DNS work.)
7. Middleware ctx.direction is `'session'` for onConnect/onClose (spec's union extended).

## Verification evidence (reproducible)

- `cd mini-services/proxy && bunx tsc --noEmit` — CLEAN (strict).
- Root `bunx tsc --noEmit` — 0 errors from mini-services (pre-existing errors elsewhere unchanged).
- `bunx eslint mini-services/proxy` — CLEAN.
- Integration suite (`bash /home/z/w2j/run-tests.sh`, fake TCP echo server on 45999 + scenario client): **11/11 PASS** — deny-private (127.0.0.1 + localhost both denied without LOCAL_DEV), roundtrip (echo + ordering + ping/pong + close + /stats bytes/conns), auth (PROXY_TOKEN), ratelimit (2/min), byterate (16B/min -> session closed + ws 1008), middleware (uppercase transform + drop + queue survives), examples (all 5 bundled, 0 mw errors), udp (exact error), idle (1.2s timeout closes), allowlist (port not listed denied, listed allowed), mwrobust (throwing + 250ms-slow middleware -> original payload passes, middlewareErrors>=2).
- Gateway test through Caddy :81: `/?XTransformPort=3001` full roundtrip with `modify-player-name` rewrite ("player Shrimple here" -> "player ProxyGal here") + /stats + /healthz via gateway.
- Hot reload: `bun run dev`, edited index.ts -> module reloaded, /healthz stayed ok, no EADDRINUSE, no duplicate tick interval (globalThis guard).
- All test processes killed afterward (per task instructions); test scripts kept OUTSIDE the repo at /home/z/w2j/.

## For the lead

- Start with: `cd mini-services/proxy && bun run dev` (port 3001, hot reload). Use `LOCAL_DEV=1` for local Mindustry test servers (private targets blocked otherwise).
- No repo files outside `mini-services/proxy/` were touched.
- docs/*.md for the proxy were NOT written (lead owns docs, per task).

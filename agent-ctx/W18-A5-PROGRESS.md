# W18-A5 Progress — Multiplayer join errors (Item 18)

Task: 多人游戏总是"无法连接到服务器""连接超时""连接已关闭" (join always errors).
Verify W17-final claim "MP join chain complete (58 tests)" LIVE end-to-end.

## Task list
- [ ] 1. Proxy health check (:3001/healthz) + read mini-services/proxy/src/*.ts
- [ ] 2. Read net-client.ts, packet-io.ts, network-io.ts, join dialog (learn URL format)
- [ ] 3. Set up test target server (LOCAL headless Mindustry v159.7 preferred; fallback public)
- [ ] 4. Live join test via agent-browser: Play → Join Game → address → connect
- [ ] 5. Debug errors per Java Net.java taxonomy; fix mappings/logic
- [ ] 6. In-world smoke: place block, chat, players list
- [ ] 7. bun run lint (own files), final report W18-A5.md

## Findings log
(append as discovered)

## Fixes landed
(file:line, Java citation — appended as landed)

## Findings log
- 15:01 Proxy :3001 healthy (`curl localhost:3001/healthz`=ok). Log shows LOCAL_DEV=1, allowlistEntries=0, authToken=off,
  conn=30/min bytes=10485760/min idleTimeout=30000ms connectTimeout=10000ms. Middleware LOADED but per-session only
  (client must pass options.middleware — our joinNet does NOT, so no middleware interference).
- Proxy architecture understood: WS at `/?XTransformPort=3001` (relative URL, gateway). Control JSON text frames:
  {type:"connect",target:{host,port,protocol:"tcp"},options:{arcnet:true,...}} → {type:"connected"}; binary frames
  [0x01][TCP bytes] / [0x02][UDP datagram]; close → {type:"closed",reason}. arcnet.ts does the arc UDP RegisterTCP/
  RegisterUDP handshake on our behalf + UDP relay. (mini-services/proxy/src/{control,session,arcnet,packet-framer}.ts)
- LOCAL_DEV=1 → 127.0.0.1:6567 target allowed (private-IP block disabled).
- Client URL format: DEFAULT_PROXY_URL = '/?XTransformPort=3001' (never absolute). joinNet(ip,port,...) from
  ui/dialogs.ts JoinDialogImpl.connect L3786. UI: Play → Join Game → (server cards or manual address field).
- Error taxonomy (net-client.ts classifyNetError L393-419) matches W16-A5 findings: order invalidaddress→unreachable
  →timedout→alreadyconnected→any; 'connection is closed' only→alreadyconnected bucket... NOTE: classifyNetError
  maps `error.includes('connection is closed')` → alreadyconnected. During CONNECT phase proxy sends {type:"closed"}
  with reason "tcp closed by remote" etc. and joinNet failJoin(raw='connection is closed') — this lands in
  alreadyconnected bucket = WRONG per W16 brief (should be failedtoconnect/timeout). Need to check msg.type==='closed'
  path L929-934: uses msg.message ?? msg.reason — proxy 'closed' message has `reason` field (msg.message undefined)
  → raw=reason e.g. "tcp closed by remote" → normalizeBridgeError → not matching any → classify → 'error.any'.
  Hmm, so "tcp closed by remote" → error.any. Java: server closing TCP during connect → arc Client throws
  "Connection closed" (IOException) → Net.showError → ... need to verify vs Net.java L96-142.
- Test target: LOCAL REAL SERVER RUNNING: /home/z/my-project/agent-ctx/mserver/server-release.jar (GitHub
  Anuken/Mindustry v159.7, version.properties build=159.7 → build 159 rev 7). Started with
  `java -Xmx360m -Xms96m -Xss512k -XX:ActiveProcessorCount=1 -jar server-release.jar` (sandbox RAM/thread limits;
  default flags hit OutOfMemoryError: unable to create native thread). FIFO stdin at cmd.fifo (send commands:
  `echo status > cmd.fifo`). `host` command run → map Triad loaded, listening on *:6567 TCP+UDP.
  Client Version.build=159 (vars.ts) == server build 159 → no version kick.
- packet-io.ts ids: StreamBegin=0, StreamChunk=1, WorldStream=2, ConnectPacket=3, ConnectConfirm=33, Kick reason=60,
  Kick string=61 (claimed extracted from v159.7 release jar W16-A5 F4).
- 16:35 Re-dispatch resume. Verified: server ALIVE (java pid 14544, *:6567 LISTEN, started 15:23, map now
  "Labyrinth" — map rotates every ~6min due to 0-player game over; status OK via FIFO, 60 FPS, no players).
  Proxy :3001 healthz ok. Dev server :3000 ok (200). Note: arc/net mirror NOT in tmp/d4-ref (no net pkg);
  arc classes available inside mserver/server-release.jar for bytecode verification if needed.
- 16:36 Read ALL owned files fully: net-client.ts (1023 L), packet-io.ts (327 L), network-io.ts (170 L),
  proxy src (control 370 L, session 407 L, arcnet 212 L, packet-framer 53 L), join dialog region
  dialogs.ts L3230-3969. Chain is fully implemented per W17-A8 design: joinNet → WS /?XTransformPort=3001
  → {type:connect,arcnet:true} → proxy TCP 6567 + ArcNetRelay UDP registration loop → RegisterUDP over TCP
  → sendTcp(buildConnectPacket) → StreamBegin/Chunk assemble → loadWorldFromZlib → connectConfirm(33)
  → onWorldLoaded. Client address entry: JoinDialog + "server.add" button → ip field "host:port" → server
  card → disclaimer dialog → safeConnect → connect.
- NEXT: live test via agent-browser.
- 16:47 *** ROOT CAUSE #1 FOUND (reproduced live) ***: clicking the 127.0.0.1 card → console
  "[join] connect failed: WebSocket error (transport unreachable) → error.unreachable" (= user's 无法连接到服务器).
  Reason: DEFAULT_PROXY_URL='/?XTransformPort=3001' is RELATIVE → resolves to ws://localhost:3000/?XTransformPort=3001.
  The XTransformPort gateway only exists on the SANDBOX PUBLIC deployment; the local `next dev` :3000 has NO
  WebSocket forwarding (verified: WS upgrade to :3000 → error in 544ms; direct ws://localhost:3001/?XTransformPort=3001
  → OPEN in 850ms; proxy index.ts serves WS upgrade at '/' on :3001 with any query). Fix: bridge URL candidates
  with fallback (gateway-relative first for public deployment, then same-host direct ws://host:3001 for local dev).
  Also JoinDialog note: joinInstance is constructed lazily at first "Join Game" click but reads settings servers at
  CONSTRUCTION — settings seeded AFTER construction need a reload (test flow detail, not a bug).
- 16:47 FIX #1 LANDED (net-client.ts): bridgeWsUrlCandidates() — gateway-relative URL first,
  same-host direct ws://host:3001 fallback; joinNet + testProxyConnection advance candidates on
  WS error/close BEFORE onopen (transport-level), exhaustion → failJoin('WebSocket error
  (transport unreachable)'). joinNet refactored: attach(ws)/attempt() per candidate; ActiveJoin.ws
  assigned per attempt. tsc clean on net files.
- 16:58 INFRA EVENT (all agents affected): dev server :3000 DIED ~16:48 (EAGAIN worker-spawn —
  sandbox thread exhaustion: 703/925 threads, 54 chrome processes). Restarted `bun run dev`,
  had to wipe .next (poisoned tailwind compile cache → persistent 500) — full recompile OK (200).
  Also killed my own stale closed-session agent-browser daemon (pid 22642, freed ~160 threads).
  If dev server 500s with EAGAIN on globals.css → wipe .next + restart.
- 20:15 R3 re-dispatch resume. All infra verified ALIVE: mserver java pid 14544 *:6567 (map Archipelago,
  0 players, 61 FPS, status via FIFO ok), proxy :3001 healthz ok, dev :3000 200. git diff: only
  net-client.ts modified (+236/-128) = Fix #1 (bridgeWsUrlCandidates). Re-read net-client.ts fully
  (1132 L) — joinNet flow: candidates → attach/ws.onopen → {type:connect,arcnet:true} → 'connected'
  → TCP/UDP registration timeouts 5s each → handleFrame(RegisterUDP → sendTcp(ConnectPacket) →
  onEstablish) → StreamBegin/Chunk → loadWorldFromZlib → state playing + confirm(33) → onWorldLoaded.
  keepAlive: TCP 8s idle write, UDP 19s, read-timeout 12s. NEXT: agent-browser live join test.
- 20:18 *** INFRA ROOT CAUSE #2 ***: live repro reached the PROXY (Fix #1 fallback worked — WS opened
  direct ws://localhost:3001), but proxy DENIED the target: "127.0.0.1 is a private/loopback address -
  blocked by default (set LOCAL_DEV=1...)" → error.any. The proxy (pid 3693, restarted 19:21 by B3 to
  proxy-w18-b3.log) had LOST the LOCAL_DEV=1 env var my R2 session started it with. Also recovered R2
  evidence from old proxy-w18.log: at 17:02/17:03 R2's joins DID pass the arc handshake ("udp
  registration confirmed", bytesOut≈40KB = world stream flowed) before the proxy was SIGABRT-killed.
  FIX #2: (a) mini-services/proxy/.env LOCAL_DEV=1 (bun auto-loads from cwd → survives ANY restart
  following the brief's restart cmd); (b) restarted proxy myself with LOCAL_DEV=1 → log confirms
  "security: LOCAL_DEV=1". NOTE for other agents: proxy restart is safe; .env keeps local-dev on.
- 23:40 R4 re-dispatch resume. Infra ALL ALIVE: mserver java pid 14544 *:6567 (map Domain, wave 2, 0 players,
  61 FPS, FIFO status ok), proxy bun pid 19572 :3001 healthz ok, dev :3000 200. Fix #1 (bridgeWsUrlCandidates)
  now COMMITTED in bce5da4 (no unstaged net diffs). NEXT: agent-browser live join test full flow.
- 23:50 *** JOIN CHAIN WORKS END-TO-END (live repro) ***: card click → ConnectingOverlay "Receiving
  world data (27.7 kB)" → console "[join] world loaded; entered server world at 0.0 0.0" — full chain
  WS→proxy→arcnet→ConnectPacket→world stream→loadWorldFromZlib→state playing→confirm(33)→onWorldLoaded.
  Server log: "Player has connected" 23:49:06. Proxy session bytesOut=28234. In-world server packets
  (id 98/81/15, fw2 keepalive) arrive and are discarded (in-world sync = future work, documented).
  ISSUE FOUND: after world load the page becomes render-unresponsive (screenshot CDP timeout →
  agent-browser replaced tab; main thread alive — UDP datagram logs kept flowing). Suspect per-frame
  render/logic storm in the in-world state. NEXT: repro + measure frame times, find the storm.
  Note: netViewPos was {0,0} (server player not yet positioned at snapshot time — Java also gets
  x=0 until the server sends its position packets; acceptable, camera at origin).

## R8 (11:05) — EMERGENCY UNBLOCK of shared tree boot (buildblock.ts TDZ)
- 11:00 Repro attempt blocked: page on :3005 fails EVERY boot with
  `ReferenceError: Cannot access 'onConstructTapped' before initialization`
  (boot fails before __game exists; affects ALL agents' testing).
- Root cause (verified in served chunks): circular import
  buildblock.ts L70 (`import { BuildPlan } from input/inputhandler`) ↔
  inputhandler.ts L121/L5555 (imports + calls `setConstructTapHandler(...)` at
  MODULE SCOPE). A6's W18 wiring at 10:53-54 (ai/index.ts now
  `export { PrebuildAI, sortPlans } from ai/types/prebuild-ai` + AssemblerAI
  import) pulled prebuild-ai.ts → buildblock.ts into evaluation BEFORE
  inputhandler's own entry, so inputhandler's module-scope registration runs
  while buildblock is mid-evaluation → the `let onConstructTapped` (buildblock
  L801) is still in its TDZ → boot dies. (ai chunk line 2758 =
  prebuild-ai → buildblock import; blocks chunk 9421 = the TDZ `let`.)
- FIX (emergency, unowned file — documented here + final report + A6 progress):
  buildblock.ts L801 `let onConstructTapped = null` → bare
  `var onConstructTapped: ConstructTapFn | null;` (no initializer — an
  initialized var would clobber an early registration when the body runs;
  bare var emits no assignment). Boot unblocked; semantics unchanged
  (`?.` call site handles null/undefined identically).

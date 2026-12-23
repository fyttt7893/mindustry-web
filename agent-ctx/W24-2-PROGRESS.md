# W24-2 进度 — WebSocket 候选推进 stale-handler 修复（net-client.ts）

任务：修复 `testProxyConnection` 候选推进 bug，使 JoinDialog 服务器卡片探测能经本地 bridge (:3030) 成功（页面源候选 :3000 失败后不再被旧 socket 的残余 close 事件误杀）。

- [x] 读 W24-SHARED-BRIEF.md
- [x] 定位根因（testProxyConnection attempt() 旧 socket 残余事件，候选下标二次推进越界）
- [x] 修复 testProxyConnection：attempt() 内按 socket 身份守卫全部回调
- [x] 审计 joinNet attach()：发现同源缺陷变体（close 先于 error 的次序未设防），同守卫修复
- [x] `bun run lint` 通过（0 error，两次复跑均干净）
- [x] 浏览器实测 `testProxyConnection` → `{"ok":true,"elapsedMs":2049.3,"sessionId":"1d85df0a"}`
- [x] JoinDialog 服务器卡片 RTT 行截图（`agent-ctx/W24-2-01-card-rtt.png`，VLM 复核卡片状态行 "🗄 435ms"，无 "Can't connect to host."）
- [x] typecheck：net-client.ts 0 新增错误（现存错误均在他人 WIP 文件 unitfactory.ts / dialogs.ts / inputhandler.ts）

## 一、根因（含事件时序）

`testProxyConnection`（修复前 L221-303）的候选链为
`['/?XTransformPort=3030'（页面源 :3000，本地 dev 无 WS 转发 → 连接被拒）, 'ws://localhost:3030/?XTransformPort=3030'（直连 bridge）]`。
旧代码在 `attempt()` 里把新建 socket 赋给外层 `ws`，四个回调（onopen/onmessage/onerror/onclose）**不校验事件归属**。
浏览器对"连接失败"按 WHATWG 规范先派发 `error`、再派发 `close`（两个独立事件）：

```
时刻  事件队列                                candidateIndex / ws
t0    attempt() → new WS#1(:3000)              idx=0, ws=WS#1
t1    WS#1 onerror  → transportFailed #1        idx=1 → attempt() → new WS#2(:3030)，ws=WS#2
      （此刻 WS#1 已不是当前 socket，但其 onclose 处理器仍挂着）
t2    WS#1 onclose（残余事件）→ transportFailed #2   idx=2 == candidates.length(2)
      → fail('WebSocket closed before the connection was established')
t3    活着的 WS#2 被 failJoin/finish 误杀（settled=true，其 onmessage 里的 connected 永远无法生效）
```

实测复现（主控/本代理均复现）：返回 `{ok:false, error:"WebSocket closed before the connection was established"}` ~160ms；
而同浏览器 `new WebSocket('ws://localhost:3030/...')` + connect 帧可正常 connected —— 印证"候选 #2 被旧 socket 的残余 close 误杀"。

Java 侧参考（仅作参照，非根因来源）：vanilla `ArcNetProvider.java` L218-238 的 `connect()` 只建**一个** client、单次 `client.connect(5000,...)`，失败经 `net.handleException(e)` 一次上报；候选回退链是移植侧本地开发设施（W18-A5），Java 无此结构，故该 bug 类为浏览器 API 层特有，无 Java 对应行号。

## 二、修复要点（src/game/mindustry/net/net-client.ts，仅此一文件）

1. `testProxyConnection` 的 `attempt()`（现 L260-309）：每个回调第一行加身份守卫
   `if (ws !== socket) return;`（onopen/onmessage/onerror/onclose 四处，L279/288/302/306）。
   语义不变：开启前传输级失败仍推进候选（每个 socket 恰好以其第一个 error/close 事件推进一次）；
   开启后失败（如 bridge 回 `{"type":"error"}` 帧）仍按原样结算结果。
2. 同类审计 → `joinNet` 的 `attach()`（现 L1068-1196）：旧代码 onerror 里用"detach 旧 socket 的 onclose/onmessage"兜底，
   只覆盖 error→close 次序；若 close 先派发（次序不被规范保证为唯一路径），旧 socket 的 onerror 仍会二次调
   `transportFailed` 越界 `failJoin`，误杀候选 #2。统一改为身份守卫 `if (join.ws !== ws) return;`
   （onopen/onmessage/onerror/onclose 四处，L1081/1098/1168/1182），并删除已无意义的 detach hack。
   `bridgeWsUrlCandidates`/`currentProxyUrl` 本身无状态、无回调，无此类问题；全仓 `new WebSocket` 仅这两处（grep 验证）。

## 三、浏览器实测（锁协议 flock + agent-browser）

页面 `http://localhost:3000/`，boot 后 `state.isMenu=true`；`__game.net.setBridgePort(3030)` 生效（`bridgePort()`=3030）。

1. 探针（修复后）：
   `window.__game.net.testProxyConnection({proxyUrl:'/?XTransformPort=3030',host:'localhost',port:6567,transport:'websocket',timeoutMs:4000})`
   → **`{"ok":true,"elapsedMs":2049.2999999998137,"sessionId":"1d85df0a"}`**
   （修复前同调用返回 ok:false + "WebSocket closed before the connection was established"）
2. JoinDialog 卡片：`__game.UI.join.show()`（`communityservers` 暂关以省内存，截图后已恢复 true）；
   远端区卡片 `localhost:6567` 状态行实测文本 ` 435ms`（chartBar 图标 + RTT；eval 读取 `servers[0].content` 标签），
   期间多次刷新均得 `Nms`（704ms/435ms），**从未出现 "Can't connect to host."（@host.invalid）**。
3. 截图：`agent-ctx/W24-2-01-card-rtt.png`（900x600 视口）。VLM 复核结论：
   Join Game 对话框可见、Remote Servers 区 localhost 卡片状态行原文 "🗄 435ms"（图表图标+毫秒）、无任何 "Can't connect" 文本。

## 四、lint / typecheck

- `bun run lint`（eslint .）：**通过，无输出**（修复后两次复跑均 0 error）。
- `bun run typecheck`：net-client.ts **0 错误**；现存 34 处错误全部位于 `src/game/mods/mdtx/unitfactory.ts`（他代理 WIP），
  另 dialogs.ts / inputhandler.ts 各 1 处（他代理改动），与本次改动无关、非新增。

## 五、环境备注（本波踩坑记录）

- 共享 Chrome 渲染进程 + next dev 曾两次被 OOM 杀（dmesg：next-server 1.7GB、chrome renderer 621MB），
  dev server 已用 `setsid nohup bun run dev` 重启（跨命令存活）；为容纳渲染内存将视口调至 900x600。
- bridge :3030 与本地服 :6567 全程在监听（`ss` 验证）。
- `communityservers` 设置临时置 false（防社区列表 ~100 卡片撑爆渲染内存），验收后已恢复 true；
  `ip` 设置与 `servers` JSON 中 localhost:6567 条目已存在（localStorage 持久）。
- 期间观察到 net-client.ts 头注被并行代理（W24-3，server-info 方向）更新 —— 与本修复无冲突，守卫仍在（grep 行号复核）。

## 六、后续建议

- joinNet 的同守卫修复属防御性（同一次序漏洞），完整游戏内 join E2E 未在本波重跑（内存受限），建议下波用
  W23-I 的 join 探针或真实 join 路径过一遍确认无回归。
- W24-3 的 Host 信息 ping（UDP PingPacket→InfoPacket）与本探测共用 bridge 候选链，本修复是其前置依赖。

# W24 SHARED BRIEF — 真实环境验收波次（所有 W24 子代理必读）

## 一、本波纪律（W23 教训：纸面验收 = 失败）
- 修复必须**在真实浏览器（agent-browser）或 xvfb Java v160.8 客户端中验证**，截图/日志为证。
- Java 行号引用一律以 `/home/z/mindustry-ref/mindustry`（GitHub tag v160.8，源码树）为准。
- 严禁仅凭代码逻辑推导宣布完成。最终报告中文。
- 主仓库红线：**绝对禁止 git commit/push**（工作区改动由协调方人工审查；自动备份由已有脚本处理）。
- 进度落盘：`agent-ctx/W24-<ID>-PROGRESS.md`（开工时创建，收尾时更新全部勾选项）。

## 二、基础设施现状（已由主控建好，直接用）
| 设施 | 状态 | 位置/端口 | 用法 |
|---|---|---|---|
| v160.8 Java 源码树 | ✅ | `/home/z/mindustry-ref/mindustry`（core/src/mindustry/...） | 行号查证唯一权威 |
| v160.8 客户端 jar | ✅ | `/home/z/mindustry-ref/Mindustry.jar`（build=160.8） | xvfb 跑 Java 基准 |
| v160.8 服务器 | ✅ 运行中 | `:6567` TCP+UDP，进程 java -jar server-release.jar（cwd /home/z/mindustry-ref/server） | stdin 命令经 FIFO `/home/z/mindustry-ref/server/server.in`（`echo "help" > server.in`，日志 server.log） |
| Xvfb 显示器 | ✅ 运行中 | `:99` 1280x720x24 | `DISPLAY=:99 ffmpeg -f x11grab ...` 截图 |
| Java 客户端注入工具 | ✅ | `python3 /tmp/xlibs/xdo.py move|click|key x y`（XTest via ctypes） | `DISPLAY=:99 python3 /tmp/xlibs/xdo.py click 411 466` |
| mdnet-bridge | ✅ 运行中 | `:3030`（WS↔TCP/UDP 纯转发，arcnet 注册代发） | WS `ws://localhost:3030/?XTransformPort=3030`；connect 帧见 mini-services/mdnet-bridge/index.ts 头注 |
| proxy | ✅ 运行中 | `:3001` | net-client 默认 bridge 端口 |
| Next dev | ✅ 运行中 | `:3000` | `bun run dev` 已在后台 |
| MindustryX 参考 | ✅ | `/home/z/mindustry-ref/MindustryX`（TinyLake/MindustryX master） | mdtx 移植对照 |
| 浏览器 daemon | ✅ | agent-browser（共享一个会话） | 见下方锁协议 |

### 浏览器锁协议（关键！多代理共享一个 Chrome，内存 4GB 受限）
- 每条 agent-browser 命令组必须包在锁内：
  `flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock agent-browser <cmd>`
- **禁止**：`agent-browser close`（留给下家）、`agent-browser record`（会重置上下文，W24 已踩坑）、`--session`（一个会话一个 Chrome，内存爆炸）。
- 页面 URL：`http://localhost:3000/`（mdtx 场景 `http://localhost:3000/?mdtx=true`）。
- 引导后游戏 boot 需 ~15-30s（`window.__game` 出现 + `state.isMenu` true）。eval 探针：
  `flock ... agent-browser eval "JSON.stringify({g:!!window.__game,m:window.__game?.state?.isMenu})"`
- 游戏 API：`window.__game.startGame(map, {})`（map=`window.__game.maps.all.find(m=>m.fi.name()==='caldera.msav')`）、`quitToMenu()`、`__game.UI.*`、`__game.net.*`（setBridgePort(3030)/joinNet/testProxyConnection/sendChatMessage）。
- 内存紧张症状：eval 报 "Resource temporarily unavailable"/page_wedged → `free -m` 检查；杀 Java 客户端（`pkill -f Mindustry.jar`）可释放 ~1GB。
- **Java 客户端（xvfb）同一时间只能一个**：启动前后用 `flock /home/z/my-project/agent-ctx/W24-xvfb.lock`；启动前 `free -m` 需 available > 1200MB，否则等待或先杀旧进程。启动命令：
  `cd /home/z/mindustry-ref/xvfb && DISPLAY=:99 nohup java -jar ../Mindustry.jar > java.log 2>&1 &`（~12s 出主菜单）
- 已知 Java 客户端坐标（1280x720 屏，900x700 游戏窗居中）：Settings 按钮 (411,466)；菜单按钮列在左。

## 三、主控已完成的 Triage（真实浏览器+Java xvfb 实测事实，附证据）

### Issue 1 — F8 控制台【根因已定位】
- **实测**：游戏内 F8 ✅ 正常开（consoleSetting 默认 true，`Vars.player` 回显+执行）；**主菜单 F8 完全无反应** ❌。
- **根因**：`inputhandler.ts` update() 中 `if (!state.isGame) return;`（~L807）早退，F8 分发（L860）在它之后 → 菜单态永不触发。
- **Java 事实（v160.8 源）**：`ConsoleFragment.build()` **忽略 parent，`scene.add(this)` 直接挂场景根**（ConsoleFragment.java L92-94）；F8 门控在 `visible()` lambda 内（L38-61），每帧、**所有状态**求值（Group.act → child.updateVisibility）。所以 Java 主菜单 F8 也有效。
- 修复方向：console.ts 的 visible supplier 改为包含 F8 状态机（Java L38-61 原文），build 挂 scene root；inputhandler.ts L860 分发删除或移出 isGame 区。次要改进：runConsole 对象结果 `[object Object]` → 有信息量的字符串。
- 验收：主菜单 F8 开/关控制台、输入 `Vars.player` 有回显、游戏内同样正常、聊天开着时 F8 不误开（Java 门控链）。

### Issue 2 — 联机核心 UI【两处根因已定位】
- JoinDialog 打开 ✅、社区服列表加载 ✅（Rustbelt/grass server 等）、Add Server 对话框 ✅（真实点击 OK 成功加入 servers=[localhost:6567]）。
- **BUG A（根因）**：服务器卡片探测报 "Can't connect to host."，但 `ws://localhost:3030` 直连**可达**（同浏览器实测 connected）。根因：`net-client.ts` `testProxyConnection` L253-300 — 候选 WS #1（页面源 :3000）失败后 advance 到 #2 时，**旧 socket 的 onclose 再触发一次 transportFailed → candidateIndex 越界 → 直接 fail**，活着的 #2 被误杀。修复：advance 时摘除旧 socket 的 onclose/onerror 或按 socket 身份守卫。
- **BUG B（缺功能）**：Java 卡片显示 Host 信息（玩家数/地图名/描述/版本/延迟）= UDP PingPacket→InfoPacket（JoinDialog.java L250-305、ServerList.java；`host.players`、`host.mapname`、`host.description`、version check）。port 现只显示 TCP RTT。需经 bridge 发 PingPacket 字节、解析 InfoPacket、渲染 Java 版式卡片。v160.8 包 ID 表：agent-ctx/W23-I-v160.8-packet-ids.txt；Java 源 `mindustry/net/packets/PingPacket.java`、`InfoPacket.java`。
- 聊天/玩家列表/Esc Host 按钮待游戏内实测（W23-DR 移植了主体，未浏览器验证闭环）。
- 本地服 ：6567 就绪；bridge :3030 就绪（setBridgePort(3030) 已在页面验证有效）。

### Issue 3.1 — MindustryX 水渲染黑块【未复现，需深挖】
- 主控快测：mdtx=true + caldera / archipelago，水均正常蓝（t28/t30/t31/t32 截图在 agent-ctx/）；animatedwater 开/关均正常。
- W23 旧对比图（W23-J-js-caldera-steady.png）边角有黑色方块疑似 = staticFog（rules.fog=false, staticFog=true → 未探索区黑色，Java 同款行为）。
- 待深挖方向：mdtx 各设置组合（blockRenderLevel/renderSort 等）、 tainted/dark 水种、FBO effectBuffer 状态、更多地图与相机位、与 xvfb Java 同位像素对比（compare.py 需重写，原 /home/z/mindustry-ref/xvfb 已重建不含它）。
- 验收：若真实缺陷 → 修复后 xvfb v160.8 同位对比差异率 < 5%；若为 fog 正常行为 → 用 Java 同位截图证明等价。

### Issue 3.2 — 主菜单设置返回背景黑闪【已测为 Java 一致，待出正式证据】
- Java xvfb 实测：设置打开背景均值 8.1（menu 49.5，dim 比 0.16 = black9 0.9 alpha）；返回过渡 8.1→23.5→49.5（30fps 下 1-2 帧）。
- Port 实测：打开 15（menu 103，dim 比 0.15）；返回 15→66/65→103（2 帧）。
- 结论方向：**与 Java 一致**（Styles.java L459 defaultDialog stageBackground=black9 L107）。待办：正式像素对比证据 + 排查"改图形设置后返回"等变体路径有无永久黑回归。

## 四、通用验收要求
- 每个 Issue 的修复都要有：改动文件清单、v160.8 Java 行号证据、浏览器/xvfb 实测截图（存 agent-ctx/W24-<ID>-*.png）、lint 通过。
- `bun run lint` 必须过；`bun run typecheck`（tsc -p tsconfig.check.json）不得新增错误。
- dev server 常开（改代码 Turbopack 热更，出问题读 /home/z/my-project/dev.log 最新 50 行）。
- 改 UI 后浏览器里必须**真实点击/按键**验证（canvas UI 点击用元素树定位：walk scene root 找 getText 元素 + localToStageCoordinates 得绝对坐标再鼠标点击，参考主控用法）。

## 五、既有资产（复用）
- `agent-ctx/W23-I-join-probe.ts`：bridge join 全链路 bun 探针（RegisterTCP/UDP→Connect→WorldStream）
- `agent-ctx/W23-I-v160.8-packet-ids.txt`：v160.8 CallPacket ID 表
- `src/game/mindustry/net/packet-io.ts`：帧解码/包常量（FRAMEWORK_REGISTER_TCP 等）
- `mini-services/mdnet-bridge/index.ts`：bridge 协议（connect 帧/UDP 注册代发/0x01 0x02 通道）
- W23-DR-PROGRESS.md：Esc/玩家列表/聊天的 Java 行号查证（可直接引用）
- W23-A1R-PROGRESS.md：F8 控制台 Java 行号查证

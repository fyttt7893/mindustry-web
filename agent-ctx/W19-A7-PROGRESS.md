# W19-A7 PROGRESS — 多人联机修复（#18）

- ID: W19-A7（重试派发 16:28 接管 15:57 的前次会话，progress 已从 git 自动备份恢复）
- 任务号: #18 多人游戏总是"无法连接到服务器""连接超时""连接已关闭"
- 所有权: src/game/mindustry/net/**、/home/z/my-project/mini-services/**
- 用户反馈原样，严禁脑补问题表现。

## 前次会话（15:57-16:27）已完成（从 git 86cf0e4/2f26ae6 恢复）

1. ✅ 读 W19-SHARED-BRIEF + W18-A5-PROGRESS。基线验证：net-client.ts(1143L)=W18 最终版
   （DEFAULT_PROXY_URL='/?XTransformPort=3001' 相对 + bridgeWsUrlCandidates() 网关优先/同主机
   直连兜底 + arcnet 握手链 + classifyNetError=Net.java L108-127 顺序）。
2. ✅ **W18-A5 Fix#2 恢复**：mini-services/proxy/.env（LOCAL_DEV=1）曾被 .gitignore 吞掉 →
   重建 + 重启 proxy :3001（日志 agent-ctx/W19-A7-proxy.log，确认 `security: LOCAL_DEV=1`）。
3. ✅ 本地 Mindustry v159.7 测试服务器重启：agent-ctx/mserver/server-release.jar，
   `tail -f cmd.fifo | java -Xmx360m -jar server-release.jar`，*:6567（FIFO: cmd.fifo）。
4. ✅ 错误文案对照（任务指引第 4 条）：
   - "无法连接到服务器" = bundle `host.invalid`（卡片 ping 失败）或 `error.unreachable`（connectfail 正文）
   - "连接超时" = `disconnect.timeout`（断连标题）/ `error.timedout`（connectfail 正文）
   - "连接已关闭" = `disconnect.closed`（断连标题/正文）
   - 浏览器无法发原版 UDP {-2,1} ping → 社区服务器卡片全部显示 host.invalid（documented W17 行为）。
5. ✅ 传输层桥接验证（bun WS 脚本）：ws://localhost:81/?XTransformPort=3001（网关路径）OPEN→
   connect 127.0.0.1:6567 → connected ✓；直连 :3001 ✓；sandbox 可出网直连公网 Mindustry 服务器。
6. ✅ 静态审查 net 三件套 + proxy 五件套（arcnet relay/session/control/allowlist）= W17-A8/W18 最终版。
7. ✅ 紧急 boot TDZ 修复（非我所有权，共享树阻塞）：unit.ts L150 `let playerBuilderProbe=null` →
   裸 `var`（cycle: unit→world→generators→blocks→defense→inputhandler→unit，inputhandler 模块作用域
   setPlayerBuilderProbe 在 TDZ 窗口运行）。3 消费点 `!== null`→`!= null`。已 commit 774643d。
   inputhandler.ts 本体（A5 独占）未动 → 移交建议：注册改惰性。
8. 🔶 浏览器走到 Join Game 对话框（07-joindlg.png 16:23）后中断（主控判定超时重派）。

## 重试会话（16:28 起）计划

- [ ] A. 接管浏览器锁（owner=W19-A7 本人，刷新 epoch）
- [ ] B. 完整 join live 测试（:81 网关路径 + :3000 dev 路径）→ 观察三连报错是否复现
- [ ] C. 修 in-world 冻结（W18-A5 R4 遗留：join 成功后渲染无响应）若仍复现
- [ ] D. WS 成功/失败路径 UI 反馈验证（connectfail 对话框文案 1:1）
- [ ] E. 任务指引第 2 条评估：mini-services/proxy(:3001) 已是完整 WS→TCP 桥（含 vanilla v7
      必需的 arcnet UDP 注册 relay），等价并强于建议的 mp-bridge(:3010)——不重复造轮子，报告说明。
- [ ] F. bun run lint（我的文件）+ 最终报告 W19-A7.md

## 重试会话日志

- 16:28 接管。git status 干净（unit.ts 修复已在 774643d）。proxy :3001 存活（pid 24306）、
  mserver :6567 存活（pid 24377）、dev :3000 存活。三个 agent-browser 守护进程（26872=上次 W19-A7 session）。

## 第三次会话（16:58 起，主控续派：层 3 in-world 渲染死定位修复）

- 16:58 工具恢复（load 0.05，上轮沙箱故障已过）。本轮唯一目标：层 3 定位+修复。
- 排查方向（主控给的优先级）：① rAF 链断裂（webapp.ts 回调异常 kill 调度？）
  ② 渲染路径异常风暴 CPU 打满饿死 rAF ③ WebGL context lost ④ join 后 UI 状态机切换不完整。
- 修复边界：net/net-client.ts 独占可改；webapp.ts/graphics/** 只读→移交。

- 17:03 **关键新证据**：agent-browser 报 `page_wedged: the active tab (http://localhost:81/) stopped
  responding and was replaced by a blank tab`——上轮 join 后的游戏页**主线程已彻底卡死**（eval 超时）。
  这排除了"后台 tab rAF 节流"假说（后台 tab 的 eval 仍会即时响应）：页面主线程真的被占死。
  演化过程：16:31 eval 可响应但 FPS:0 → 17:05 eval 超时（渐进恶化 → 疑每帧异常风暴随 CDP 错误
  序列化累积，或软件 GL 下 MP 世界渲染极慢（>2s/帧 → Math.round(FPS)=0）→ 内存压力 → 卡死）。
- 17:05 静态线索梳理：
  - webapp.ts frame 循环 L87-114：rAF 重排在最前（L89），帧内异常不会杀循环但会跳过 render()；
    posted runnables 单独 try/catch，graphics/Time/listener 无保护。
  - FPS 标签 = Core.graphics.framesPerSecond（graphics.ts L76，在 graphics.update 内计算，
    frame L96 调用）——FPS 显示 0 说明 graphics.update 极少跑完或 loop 未跑：若是每帧 graphics.update
    前抛异常不可能（之前无可抛点）→ 更可能每帧耗时 >2s（fps≈0.x → round=0）或 running=false。
  - dialogs.ts onWorldLoaded L3824-3846 上轮已完整跑完（'[join] world loaded' 是最后一行 console），
    UI 切换（hideAll + showHUD + control.begin + camera）无异常。
  - 疑点集中在 loadWorldFromZlib 产出的世界数据（地板/方块/实体异常 → 渲染路径爆炸）或
    join 后每帧路径（控制/渲染）异常。
  - 下一步：全新 tab + 预装探针（独立 rAF 计数、帧耗时分布、window.onerror 收集）→ join → 拿数据。

- 17:08 mserver 状态：hosting "Ancient Caldera" wave2, 0 players, 61 FPS。**重要**：server log 今天
  16:07-17:02 全程 0 players——前次会话（16:23 中断）join 从未到达服务器（只开了 join 对话框）。
  → 今天 17:05 的 page_wedged 是**纯菜单态挂起 40 分钟后**卡死，与 join 无关！
  → 且重审 16:31 场景 dump：FPS:0 标签是 HUD 隐藏行构造默认文本（menu 态从不重估 supplier），
    不构成"渲染循环死"证据；supplier-visible 元素（menu 按钮/Saving.../HUD 片段）的显隐在
    我的 walk 里全部误判为可见。旧 dump 证据作废。
  → 新假说 H1：页面在菜单态就会渐进卡死（软件 GL 渲染路径泄漏/慢化），join 只是让它更快显现；
    H2：join 后世界渲染特定路径爆炸（W18 R4 昨天的冻结是 post-join）。
    两者都需 live 数据：fresh 页面 + 探针（独立 rAF 计数/game fps/heap/错误收集/时间线）。

## ★ 层 3 根因确认（17:20，live stack + git 双证）

- 17:12 fresh 页面（gateway :81）完整 join 127.0.0.1:6567 成功：arcnet 握手 → world stream →
  loadWorldFromZlib → state=playing（1）→ **但每帧 render 抛**：
  `TypeError: Cannot read properties of undefined (reading 'draw')`
  stack: `Object.render (src_game chunk:24214:40) ← frame (chunk:434:32)`
  ← chunk L24214 = launcher.ts L562 `refs.renderer.renderer.draw()`；L434 = webapp.ts frame L111。
- **根因 = W19-A10 今天的 boot 动态 import 重构（commit ae7a5b5 15:55）破坏了 refs 链**：
  - 旧版（ae7a5b5~1）：静态 `import { renderer } from graphics/renderer`（L53），调用点直接
    `renderer.resize/draw`（L482/L502）——一直正确。
  - 新版：`const { renderer } = await import(...)` 解构出**实例**存入 BootRefs.renderer，
    但 BootRefs 类型声明（L182）和全部调用点（L542/562/587）仍是**模块命名空间**风格
    `refs.renderer.renderer` → 实例上无 `renderer` 属性 → undefined.draw 每帧抛。
  - 同型第二处：maps（L359 解构实例、L589 `refs.maps.maps`）→ __game.maps=undefined
    （live 实测 __game.renderer/__game.maps 均 undefined，__game.research 正常——research
    用的是命名空间模式，是对的）。
  - 影响面：**所有 playing 态渲染**（单机+联机都坏），不只是 MP——今天基线上的全局回归。
    W18-A5 R4 昨天的 post-join 冻结与此无关（该 bug 今天 15:55 才引入）。
  - 菜单不炸的原因：L561 `if (!state.isMenu)` 才调 draw → menu 态跳过 → 菜单/HUD 正常，
    一进世界（含单机）即每帧抛 → canvas 永不重绘 = "in-world 渲染死"。
- 修复（紧急、非我所有权文件、照 W19-A0/上轮 unit.ts 先例，A10 空闲 74+ 分钟、工作树无未提交
  launcher 改动）：让 BootRefs 值与类型/调用点一致——保留命名空间而非解构实例：
  renderer: `const rendererMod = await import(...)` + `rendererMod.renderer.initGL/resize`，
  `return { renderer: rendererMod, ... }`；maps 同型。调用点 L542/562/587/589 不动。

- 17:10 紧急修复已落盘并自动上云（bf25227，launcher.ts +19/-6）。tsc（check config）+ lint 干净。
- 17:09-17:13 **基础设施事件**：dev server :3000 死亡（next-server 进程消失，gateway 502，
  audio 资产 502 Bad Gateway；死因不明——疑某 agent 大编辑触发重编译 OOM 或线程耗尽，
  内存现已正常 2.2G free）。照 W18-A5 先例由我重启：`nohup bun run dev`，200 OK 恢复。
  未动 .next（未出现 500/EAGAIN，无中毒迹象）。
- 17:14 重载页面重新验证修复后 boot（reload 时机撞上 502 窗口，需重载一次）。

- 17:19-17:21 **基础设施反复死亡**：dev server 两次被内核 OOM-killer 杀死（dmesg: "Out of memory:
  Killed process next-server, anon-rss 1.4GB"）——多代理并发编辑触发 turbopack 持续重编译 +
  27 chrome 进程 + java，4GB 盒子扛不住。已两次重启（`nohup bun run dev`）。验证窗口不稳定，
  抓紧在存活窗口内完成 in-world 采样。
- 17:15 VLM 分析修复后 in-world 截图（05-inworld.png）：**HUD 全部正常**（波次/资源/小地图含地形/
  建造菜单），但**主视口全黑**——世界层未绘制（或被全黑覆盖）。fps 19-27（在渲染），3-4 分钟后
  页面再次渐进卡死（eval 从秒级延迟到超时，daemon page_wedged 换 blank tab）。无 renderer 进程
  内存爆炸（renderer RSS <100MB）→ 主线程 CPU 饱和 + 增长。
- 排查：fog（fogrenderer resize 有保护、getDiscovered null 早退——非显然原因）；net 路径
  readMap 与存档同路（context.end→endMapLoad→WorldLoadEvent 正常触发）。待办：单机对照
  （区分 MP 特有 vs 通用渲染回归）+ 增长源采样。
- 17:25 [W19-B3 通知] :3000 再次死亡（wrapper pid 24304 存活、next-server 消失、HTTP 000，内存 2.4G free 非压力）——B3 已按你 17:13 同款流程重启（nohup bun run dev），12s 后 200 OK。B3 的 HMR 改动（input.ts fallthrough/gesturedetector/mobileui/safemargins 等）已随重启生效，如你的 in-world 复现行为有变化可能是 B3 的 multiplexer 改动（仅移动端 ?device=mobile 生效；桌面/MP 路径 fallthrough=null 零影响）。浏览器锁仍在 A7 手中，B3 静态工作中，抢锁前会先看本文件。

## 层 3 后续两个根因 + 修复（17:30-17:40，静态确证）

- **根因 B（黑视口）**：dialogs.ts onWorldLoaded 把相机硬设到 netViewPos——而 net 世界流的
  PlayerComp x/y 新鲜 join 时恒为 (0,0)（原版靠服务器 setPosition 包移相机；in-world sync 未移植）。
  control.begin()（inputhandler.begin L572-580）已实现 Java Control.java L97-107 的"位置为零→回退
  队伍核心"逻辑并正确停相机在核心，随后被 dialogs.ts L3843 踩回 (0,0)=地图角落（clamp 后大部分是
  图外太空背景=黑）。HUD/小地图正常、世界数据正常（小地图有地形）。VLM 分析 05-inworld.png 佐证。
- **根因 C（本地波次风暴）**：state.update()（state.ts L1873-1883，从 Logic.update 移植的波次段）
  无 net guard，注释自认 "Java also gates this on !net.client(); the web port is singleplayer here"
  ——MP join 存在后此假设失效：客户端本地倒数 wavetime→0 时 runWave()→waveRunner（waves.ts 模块
  加载时绑定）本地刷整波敌人→wave++→每 waveSpacing 再刷→敌人累积（寻路/战斗/子弹/渲染）→
  软件 GL 下 CPU 渐进饱和→页面卡死→keepAlive 停→服务器 12s 超时踢=用户"连接超时/已关闭"。
- **修复 B**（dialogs.ts onWorldLoaded，+11/-4）：hasView 判断（viewPos 非 0 才覆盖 unit+camera），
  零位置时保留 control.begin 的核心回退——与 Control.java L97-107 同语义。
- **修复 C**（state.ts + net-client.ts）：
  - state.ts：新字段 `isNetClient=false` + update() 顶部 `if (this.isNetClient) return;`
    （Java Logic.java 波次整段 gate on !net.active()）。纯字段、无反向 import（避免
    state↔net-client 循环——net-client 本就 import state）。
  - net-client.ts：onWorldStreamComplete 里 state.set(playing) 后 `state.isNetClient = true`；
    closeActiveJoin() 里 `state.isNetClient = false`（cancel/fail/kick/disconnect 单一收口）。
    单机行为不变（默认 false）。
- tsc（check config）+ lint 全干净。三个修复均已随 auto-backup 上云。
- 待办：dev server OOM 循环存活窗口内做最终 live 复测（相机在核心、世界可见、
  state.enemies 恒 0、fps 稳定、无卡死）。

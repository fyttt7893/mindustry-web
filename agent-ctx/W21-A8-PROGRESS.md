# W21-A8 PROGRESS（联机 E2E）— A8b 重建版

> 前任 W21-A8 死亡时未写任何 PROGRESS。本文件由继任者 **W21-A8b** 于接手时重建，
> "前任已完成状态"部分来自任务书转述（主控实测确认），其余由 A8b 边做边记录。

## 任务
联机 E2E：浏览器客户端 → mini-services/proxy(:3001) → 本地 v160.8 Java 服务器(:6567)，
修到能完整进服务器游戏（看世界/可移动/能放方块），截图证明；再测 3 个社区服务器。

## 已知状态（前任 A8 遗留，任务书转述）
- [x] mini-services/proxy 运行中（:3001，bun --hot）。
- [x] 本地 v160.8 Java 服务器运行中（java -jar /tmp/mindustry-server.jar，PID 17893，自 11:11）。
- [x] 探针脚本：agent-ctx/W21-A8-join-probe.ts、W21-A8-worldload-check.ts（A8b 待读）。
- [x] 一次真实连接 proxy 日志：TCP+UDP 注册成功，服务器下发 24KB（疑似 WorldStream），
      65 秒后客户端 websocket 关闭——疑似客户端解析世界流时崩溃。
- [ ] 客户端死点定位
- [ ] 修复
- [ ] 本地 E2E 完整进入游戏（截图）
- [ ] 版本校验排查（v160.8 Packets.java / Version.java 对照 JS）
- [ ] 3 个社区服务器连接测试
- [ ] 最终报告 agent-ctx/W21-A8.md

## A8b 工作日志（增量追加）

### Round 0 — 取证与状态重建（无浏览器，静态+headless）
- 时间：约 11:45–12:05（沙箱时间 2026-12-12）
- 环境实测：Java 服务器 PID 17893（/tmp/mindustry-server.jar，TCP+UDP :6567，ss 确认），
  proxy PID 17123/17125（:3001），dev :3000（next-server，未动）。proxy /stats：2 连接（均前任遗留）。
- 关键取证结论（推翻任务书的一个猜测）：
  1. 服务器日志 /tmp/msrv.log：两次遗留连接的名字都是 **"W21-A8 Probe"** —— 即两次都是
     前任的 headless 探针（agent-ctx/W21-A8-join-probe.ts），**不是浏览器会话**。
     11:15:45 那次"65 秒后 websocket 关闭"是探针脚本自带的 65s auto-close（非客户端崩溃）。
  2. 11:12:40 第一次探针被服务器 0.27s 内以 "(error)" 掉线（bytesOut=23628）——前任修过一版
     （推测：connectConfirm 旧 id 33→v160.8 id 34，packet-io.ts 头注有记录）。
- **A8b 复跑 join-probe（127.0.0.1:6567）**：完全成功——RegisterTCP/UDP → ConnectPacket(version=160,'official')
  → 服务器 "has connected"，**两条 WorldStream**（12.5kB+15.6kB，撞上服务器 game-over 换图竞态，
  第二条为新图），两次 connectConfirm，65 秒无 kick，+60s 打印 SUCCESS（/tmp/W21-A8b-probe2.log）。
  世界流已存 /tmp/W21-A8-worldstream.zlib（15598 B，Labyrinth 图）。
  期间服务器下发包：106=SendMessageCallPacket、172=WorldDataBeginCallPacket、89=PlayerSpawnCallPacket、
  16=BuildHealthUpdateCallPacket（id 反查 /tmp/W21-A8-v160.8-packet-ids.txt，v160.8 registry）。
- **headless worldload-check 失败原因**：bun 直跑陷入模块环（bullets↔bullets-extra↔turrets↔puddles
  多环 TDZ，换序仅换一个报错点）；浏览器 bundle（webpack 顺序）无此问题（历波 E2E 全过）。
  结论：**世界加载验证只能在浏览器里做**（本来就是 E2E 交付），headless 检查脚本弃用并记录。
- 版本校验（任务 5，已完成对照）：
  - /tmp/mindustry-server.jar version.properties：build=**160.8**（Version.java init() 拆 "160.8" →
    build=160, revision=8），type=official。JS 侧 vars.ts：Version.build=160（L42）、type='official'（L30）。
    160==160 → NetServer 版本门通过（revision 不参与兼容性，Version.java L16 注释）。
  - ConnectPacket 字段序：v160.8 Packets.java L144 ConnectPacket.write（i(build)+4×writeString+
    b(uuid8)+l(crc8)+b(mobile)+i(color)+b(mods.size)）与 JS buildConnectPacket 完全一致；
    实证：探针未被 kick、服务器日志无 kick 行。
- 结论：传输层+协议层全通。剩余唯一未知：浏览器内 `loadWorldFromZlib`（模块序在浏览器中正确）
  与进图后的渲染/输入。→ 进浏览器 E2E。

### Round 1 — 浏览器 E2E 第一次（11:53–12:07，锁已按时释放）
- 抢锁成功（无竞争）。发现并处理了三个**与 net 栈无关的阻断项**：
  1. **页面 boot TDZ 崩溃（已修）**：`ReferenceError: Cannot access 'blockrenderer' before
     initialization` —— turbopack 分块序下 renderer.ts 模块级 `new RendererImpl()`（L1114）的
     **字段初始化器**（`readonly blocks = blockrenderer` 等 4 个）在 blockrenderer.ts
     尚未完成求值时执行（环：defense.ts→blockrenderer[W21-B1 新增边]→…→fires.ts→renderer.ts）。
     **修复（跨域，graphics/renderer.ts，已记移交）**：4 个字段初始化器改为惰性 getter
     （`get blocks() { return blockrenderer; }` 等），对任意求值序安全。修复后页面 boot 成功
     （[content] 日志齐全，state=MENU，console 无 error）。
  2. **内存 watchdog 杀 chrome**（watchdog.log：available<400MB → pkill chrome）。12:00:28
     一次击杀恰好发生在世界流接收中段（proxy session bytesOut=28271 中断）。已知现象
     （W20 brief 有记录），重试即可；对策：join 前 mem gate ≥550MB、缩小 viewport、
     agent-browser 会话死后 `close`+重开（about:blank 僵死时 open 不跳转，必须 close 重建）。
  3. **并发代理正在改 mods/loader（未完成）**：manifest.ts 12:05:51 / content-parser.ts
     12:06:46 持续变更中；manifest.ts L57 注释里含字面 `/* */` → `*/` 提前终止块注释 →
     **turbopack PARSE ERROR → 整页无法编译**（无 __game、无 canvas、Next 错误浮层）。
     该文件归 mods 代理，**不代改**（并发写风险），等其收尾。这也解释了基线 tsc/lint 报红
     （content-parser.ts L617 powerProduction / L725 BasicBulletType.name + L322 require()）——
     均为 mods 代理进行中的未完成状态，**移交**。
- **E2E 实际进展（12:00 会话，chrome 被杀前）**：
  - RegisterTCP(fw4)/RegisterUDP(fw3)/UDP 转发全部 OK（console [net-rx]）。
  - ConnectPacket 被服务器接受 —— 服务器日志 **"Player has connected"**（12:00:28，usid
    /lmh6ChgrMwAAAAAcpsw/Q==），WorldStream 25.9kB 开始下发（StreamBegin id=0 len=9 +
    StreamChunk×25 len=1030，console 可见），**chrome 于 3 秒后被 watchdog 击杀**
    （proxy: websocket closed bytesOut=28271；server: "(closed)"）——未及跑 loadWorldFromZlib。
- 证据截图：W21-A8b-01-boot.png（boot 崩溃前）、02-boot-retry.png（修复后成功 boot，
  812KB 有内容）、03-joindialog.png（Join 对话框）、04-connecting.png（连接中，
  后被杀）、04b-mid.png（about:blank 死页）、bootfail2.png。
- 下一轮计划：等 mods 代理收尾（tsc 无 parse error 为信号）→ 重抢锁 → join → 进图 →
  移动 → 放方块 → 截图；随后社区服务器 3 个。

### Round 2 — 浏览器 E2E 第二次（A8b，12:10–12:12，中断）
- 12:10 抢锁（owner "W21-A8b round2"），跑 tmp-w21a8b/round2-local.sh。
- **BOOT-FAIL（W21-A8b-r2-bootfail.png）**：根因是 **watchdog 在 12:11:55/12:12:47 判 :3000
  DOWN 重启 dev server**（watchdog.log）——脚本 boot 窗口撞上 dev 重启（编译 20s），非代码
  问题。A8b 随后死亡（推测轮次耗尽），锁遗留（至 A8d 12:30 接管，age 1218s）。
- A8c（第 3 棒）：无任何文件痕迹（agent-ctx 无 A8c 产物），推测未及产出即死。

### Round 3+ — W21-A8d（第 4 棒，12:15–12:55，一体化 bash 脚本策略）
**方法**：一切浏览器操作写进 agent-ctx/tmp-w21a8/e2e*.sh（锁/内存门/导航/连接/轮询/截图/
console 转储全脚本化），对话只做 写脚本→跑→读 log。5 轮浏览器执行 + 1 轮社区脚本：

- **run1（e2e.sh，12:30–12:32，PASS）**：锁接管（A8b 死锁 age>20min）→ boot MENU →
  JoinDialog.addDialog 程序化打开+填 IP（127.0.0.1:6567，**Add Server 地址格式 = 纯服务器
  地址，proxy URL 由 net-client 内部 candidates 处理**）→ `jd.connect()` → **3 秒 PLAY**。
  服务器日志 "Player has connected"（12:31:49）。isNetClient=true，map=Wasteland 300x300。
  **放方块**：conveyor @ [37,97] team1 + readback ✓。**聊天**：chatfield.setText+sendMessage ✓。
  console 零 error（**loadWorldFromZlib 无崩溃 —— 上任遗留的"最后技术风险"排除**）。
  UI 按钮点击失败（eval 输出为单行 JSON 转义串，按 \t split 必空）→ 全部走程序化回退。
- **run2（e2e2.sh，12:45，FAIL-PAGE-DEAD）**：walker v2 修复后 UI dump 成功（菜单 6 按钮
  + JoinDialog 全量 label）——**附带证明社区服务器列表 fetch+渲染 OK**（CORS、99 组）。
  死因：watchdog 12:45:38 LOW-MEM 322MB pkill chrome（JoinDialog 渲染 ~500 服务器卡片
  内存尖峰）。
- **run3（e2e3.sh，12:47，FAIL-PAGE-DEAD）**：JSON 解码修复后**真实 UI 点击全通**：
  clicked 'Play' → 'Join Game' → 'OK'(joininfo) → 'Add Server'（均有日志坐标）。死因：
  watchdog 12:47:43 LOW-MEM 277MB。
- **run4（e2e4.sh，12:49，card-click ✓ 但被杀）**：预设 servers+loadServers 后卡片预置；
  **完整 UI 路径 4 秒冲刺完成：Play → Join Game → 服务器卡片点击 → connect 发起
  （card-click=1）**；2 秒后 watchdog 12:49:48 LOW-MEM 271MB 杀 chrome（未及 PLAY）。
- **run5（e2e5.sh，12:51–12:52，全项 PASS）**：AGENT_BROWSER_ARGS=--disable-gpu
  --disable-dev-shm-usage --js-flags=--max-old-space-size=700 限内存 + jd.connect 快路径：
  **PLAY@t=2s**（Ancient Caldera 256x256）；**镜头移动 ✓**：中键拖拽（CDP trusted 事件）
  cam [1040,256]→[1085,256]（synthetic PointerEvent 不触发，需 trusted）；**方块 ✓**
  conveyor [135,32]+readback；**聊天 ✓**；console 零 error；服务器日志 Player connected
  (12:52:08)。截图 8 张（r5 系列 4 张 + r1 系列 8 张），像素校验非空白（unique 色 877-1159）。
- **社区服务器（community.sh，12:41–12:44，3/3 通）**：fresh list fetch（raw.githubusercontent
  12648B）→ TCP 探测 → join-probe（ConnectPacket v160 + WorldStream）：
  gods field 110.42.62.234:20524（392.1kB WorldStream SUCCESS）、Schematory
  157.22.190.107:6567（97.1kB SUCCESS；主址 155.212.172.123:6567 当下 Connection refused）、
  Mindustry Trio 209.25.141.19:1185（23.4kB SUCCESS）。日志 tmp-w21a8/community.log。
- **验证**：lint EXIT:0（12:41）、tsc EXIT:0（12:26 复跑中/12:55 二次复核）。A8d 零 src 改动
  （仅 agent-ctx 脚本），基线未动。

## 移交项
- **graphics/renderer.ts**（W21-A8b 改，域外）：RendererImpl 的 blocks/minimap/units/fog
  4 个字段初始化器 → 惰性 getter（修页面 boot TDZ 崩溃，详见 Round 1）。行为等价（只读
  live binding 延迟求值）；graphics 归属代理请复核。
- **mods/loader 代理（A9，已完成收尾）**：r3 轮 tsc/lint 已恢复全绿（A8d 12:26/12:41 实测
  EXIT:0），A9 的 manifest.ts/content-parser.ts 问题已由其自行修复。
- **给后续验证代理的 sandbox 现实约束**（E2E 复现必读，tmp-w21a8/*.sh 已内置对策）：
  1. watchdog（scripts/watchdog.sh，30s 巡检）在 available<400MB 时 pkill chrome——菜单期
     available 仅 ~296MB，慢速 UI 演走必死；必须（a）AGENT_BROWSER_ARGS 限内存，
     （b）communityservers=false 预设（否则 ~500 服务器卡片渲染尖峰），（c）MENU→PLAY 冲刺
     <30s，或撞上 30s 巡检点。
  2. agent-browser eval 多行输出是**单行 JSON 转义串**，必须 python json.loads 解码再按行
     处理（v1/v2 walker 两次死于此）。
  3. 镜头平移需 **trusted 中键拖拽事件**（CDP mouse down middle + move 序列）；
     dispatchEvent 的 synthetic PointerEvent 不触发 pan 状态机（isTrusted 检查或 button
     映射差异），ArrowRight 键仅在 panning=true（已脱离跟随）后生效（inputhandler.ts
     L895）。
  4. 服务器 game-over 换图循环（~6-7 分钟/图）会让每次连接进不同地图——正常现象。


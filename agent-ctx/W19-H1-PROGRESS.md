# W19-H1 PROGRESS — A5 最终收尾（#6建造 #8滚轮）+ emoji 验证 + A5 总报告

- ID: W19-H1（W19 波次最后收尾代理）
- 任务号: #6(建造部分) #8 + G1 emoji 修复 live 验证 + 写 W19-A5.md 总报告
- 所有权: src/game/mindustry/input/inputhandler.ts（mtime 20:43:39 = c8b9334 后无编辑，安全）
- 开始时间: 2026-12-09 23:01 UTC
- 交接链: A5 → S1 → F1 → G1 → H1（本代理）

## 环境备忘
- 系统健康内存 3GB（任务描述：验证黄金窗口）。
- G1 锁 epoch 1796852852 (21:47) 已过期（当前 23:01，>1200s）→ 静态工作完成后接管。
- G1 的 g1.sh 全套会话脚本在 tmp-w19g1/ 可复用（上次 BOOT-FAIL 是环境性）。

## 日志

- [23:01] 启动：读 SHARED-BRIEF / G1 / F2 / R3-巡检 A5 节 / A5-PROGRESS / S1 / W18-A12。
  G1 已完成：emoji 修复（launchanim.ts L716 getUnicodeStr）+ #6/#8 静态审计（无 smoking gun，需 live）。
  我的顺序：① 静态深挖 #6/#8（G1 只审了 tap 链和 scroll 焦点，我再从别的角度查）
  ② emoji 修复静态确认 ③ 浏览器 live 验证 ④ 写报告。

- [23:10] **#6 静态深挖（G1 审计之外的补充角度，全部 1:1 无 gating）**：
  - inputhandler.ts 全部 11 处 mining/mineTile 引用逐一核对：L1413（右键停挖=Java DesktopInput
    L608-610）、L1741（canShoot !mining = Java InputHandler L2269）、L3765（tryBeginMine=L2044-2051）、
    L3780-3790（tryStopMine=L2053-2068）——均为射击/采矿自身链路，无一处 gate 建造。
  - 建造全链 1:1 复核：tap 链 L1450-1528（isPlacing 分支 L1465 先于 mine 链 L1509）→ release
    flushLinePlans（L1546-1551）→ placeAt → plans 队列 → updateBuildPlans（L3490-3606，Java
    BuilderComp.updateBuilding L40-221 无 mining 检查）→ workPlan/activeSite。isPlacing()=block!==null
    （Java InputHandler.isPlacing 同）。
  - unit.ts（只读，非我域）侧：mining() = `mineTile != null && !activelyBuilding()`（MinerComp.java
    L35-37 1:1，注释明确"BUILDING HAS PRIORITY"）；updateMining 1:1；updateMovement（L1784=
    Java DesktopInput L971-1012）纯 WASD 无 mining gating。
  - **结论：port 没有任何"采矿时禁止建造"的限制——与 G1 独立审计一致。#6 需 live repro。**

- [23:15] **#8 静态深挖（补充角度）**：
  - arc Scene.java L191-199 act 清理（!visible || getScene()==null + 祖先链可见性）↔ port scene.ts
    L178-190 逐行一致；setScrollFocus（arc L700-725，FocusEvent 可取消）↔ port L538-566 一致；
    scrolled 目标 = scrollFocus ?? root（arc L420）↔ port L368 一致。
  - arc ScrollPane（d4-ref/ScrollPane.java L80-83 enter→requestScroll 无 pointer 过滤 + L157-162
    mouseMoved→requestScroll）↔ port widgets.ts ScrollPane：enter 仅 pointer===-1、**无 mouseMoved
    requestScroll**——port 焦点比 arc 更"不粘"（W18-A12 同结论），不是卡死方向。
  - 全 port setScrollFocus/requestScroll 调用点清点（11 处）：blockPane 释放（hud.ts L1885-1896 =
    Java PlacementFragment L679-686，含 W17-A13 修复注释）、minimap（hud.ts L539-549 = Minimap.java
    L112-119）、minimapfrag（hud.ts L613-626 = MinimapFragment L62-73，shown 时每帧 request，
    隐藏后 act 清理）、blockconfig ItemSelection（L299 = L96-100）、dialogs-campaign/editor/techtree
    （对话框域，dialog show/hide 保存恢复 = arc Dialog）、dialog.ts L415 hide 恢复 prevScrollFocus
    = arc Dialog.java 1:1。
  - 双 wheel 监听器复核：arc input.ts onWheel（canvas, passive:false, preventDefault, 队列→Scene）
    + inputhandler attachWheel（canvas, passive:true, 直接 zoom）。preventDefault 不阻断同元素
    其他监听器（DOM 规范），两监听器均挂 canvas 且 canvas 不被替换（W18-A12 结论 + webapp 复核）。
  - zoom gate（attachWheel L4411-4415）逐条件 vs Java DesktopInput L477-482：hasScroll/diagonal、
    chatfrag、rotatePlaced(R)、placing-rotatable/selectPlans——全 1:1。scaleCamera/clamp
    （renderer.ts L329-338）无 flag 锁死（Java L508-510 同）。
  - **结论：静态无 smoking gun（与 G1/W18-A12 一致）。#8 需 live 压力扫描。**
    注意陷阱：targetscale 在 clamp 边界时单次 wheel 不变值——live 探针须从中间 zoom 值起测并交替方向。

- [23:16] **emoji 修复静态确认 ✓**：launchanim.ts L660-703 sectorResources 类型 ResourceContent；
  L716 `getUnicodeStr(r.name)`（import icons.ts，Java UnlockableContent.java L209-211 等价）；
  注释 L89-96 记录 F2 的 TypeError 根因。待 live 验证 campaign announce。

- [23:16] 环境：dev server 200（39ms，compile 完成）；available 1553MB 够一轮会话。
  G1 锁（21:47 epoch）已 >1200s 过期且 G1 已结束 → 准备接管锁跑 live 验证。
  会话脚本基于 tmp-w19g1/g1.sh 改良（修 BOOT 等待、zoom 探针防 clamp 边界假阴性、
  worldToScreen 投影替代手写 project）。

## Live 验证日志（浏览器会话 8 轮，tmp-w19h1/h1*.sh + *-run.log）

- [23:06 r1]（1280x577）boot OK → campaign GZ PLAY。**emoji 修复 live PASS ✓**：
  截图 W19-H1-03-announce-a.png（VLM 确认：顶部 "Ground Zero" announce + "Resources:" 行
  带资源图标 copper/coal），console 无 TypeError（errors=none）。
  但 ~7s 后页面被 watchdog LOW-MEM(378MB) pkill 杀死（23:09:35）→ #6/#8 未跑成。

- [23:12 r2]（800x450 降内存）页面存活整轮。发现脚本 bug：probe 输出带 JSON 引号导致
  `^\[` 匹配失败（sweep 被跳过）；KeyboardEvent 缺 `code` 字段导致只有 Escape 被游戏收到
  （keyCodeFromEvent 走 CODE_TO_KEY[e.code]）。**zoom 基线 PASS**：blockpane hover/leave 后
  1.5→1.875 zoomed=YES；research/pause 对话框关闭后 zoom 恢复 YES。

- [23:16 r3] playerUnit 在着陆 cutscene 期间为 null → 需等待 READY。确认 minimap-tr hover
  时 hasScroll:true focus=Minimap（Java Minimap.java 1:1），移开后释放 ✓。
  确认 chat 用 'c' 键无效（'c'=toggleMenus，chat=Enter/T，hud.ts L3353）。

- [23:20 r4]（修正 JSON 双解码 + code 字段）**#8 CLEAN sweep 全 PASS**：
  取消选块后 8 个位置（center/blockpane-bl/cat-area/minimap-tr/itembar-br/topleft/chat-bl/
  back-center）全部 zoomed=YES（ts 1.5→1.875），唯一 NO = minimap-tr（hasScroll:true
  focus=Minimap —— **Java 原版设计**：hover 小地图时滚轮给小地图，且移开即释放）。
  minimap fullscreen：点击打开（hasScroll:true）、open 中 wheel 不动 camera（滚给全屏地图
  = arc 路径 ✓）、Escape 关闭后 hasScroll:false + zoom 恢复 YES ✓。
  chat（code:Enter）打开 chat:true/hasField:true ✓ Escape 关闭 ✓ 关闭后 zoom YES ✓。
  **rotatable block 选中时 wheel = 旋转 ghost（rot 1→2）不 zoom —— Java DesktopInput
  L477-482 原版行为 1:1**（这解释了用户"随机不能缩放"的一大半体感：选中了可旋转方块时
  滚轮在转方块）。

- [23:24 r5] **#6 部分复现**：ore tap→mining:true ✓（真实 DOM 事件）；REAL UI 菜单选
  conveyor ✓（placing:true block:conveyor）；**采矿中点击建造点 → plans:0**。但发现点击
  落点有投影漂移（worldToScreen→点击→游戏 cursorTile 差 +1/+1 tile，round5 ore tap 落到
  (135,51) 而目标 (134,50)——正好还是铜矿所以采矿成功；建造点 (131,53) 落到 (132,54)——
  未验证过的 tile）→ plans:0 可能是 tile 本身 invalid（boulder），非 mining gating。

- [23:27 r6]（帧分隔 move→press→release）**关键证据**：ore tap 这次失败（漂移落点离开矿
  区）但 **press 在采矿状态下正确进入 placing 分支**：during-hold `{mode:1(placing),
  selectX:132, selectY:54, linePlans:1}` —— **采矿状态完全没有 block 建造输入链**（静态
  审计的 live 佐证）。after-release plans:0 —— flush 的 placeAt 在 (132,54) 被 validPlace
  拒绝（该 tile 未预先验证，GZ 多 boulder）。结论：#6 的"失败"是点击落在 invalid tile，
  非采矿 gating。**待一轮 calibrated 点击（mouseWorldAt 往返校准）验证 valid tile 的完整
  建造链。**
  blockPane hover (120,360)：hasScroll:false —— 该点不在 pane 上，待 pane 中心实测。

- [23:27-23:30 r7/r8] watchdog LOW-MEM(207/304MB) 连杀 2 轮（dev server 缓存涨满，
  campaign 3D 星球视图/custom 对话框期内存峰值必触 400 线）。
  **对策（F2 方案）：停止一切 :3000 访问 40 分钟 → watchdog idle-restart 释放 ~1.5-2GB
  （预计 00:10）→ 最后一轮 calibrated 验证（h1i.sh：custom game 入口避开 3D 星球）**。

### 环境坑备忘（供续作）
- probe eval 输出是 JSON 编码字符串（带引号+反斜杠）→ 必须 `json.loads(json.loads(s))` 双解码。
- 合成 KeyboardEvent 必须带 `code`（'KeyM'/'Enter'/'Escape'），否则游戏收不到（WebInput
  keyCodeFromEvent 只认 e.code）。
- worldToScreen 投影与游戏 cursorTile 有 ~1 tile 漂移 → 用 `i.mouseWorldAt(px,py)` 往返
  校准点击坐标（h1g/h1i.sh 的 calib()）。
- DOM pointermove+pointerdown 同 task 发送时 press 帧的 scene hover 还是旧位置（scene.act
  在 input.update 之后）→ move 后必须 sleep ≥1 帧再 press。
- chat=Enter/T；'c'=toggleMenus（HUD 显隐）；minimap=M；pause=Escape。


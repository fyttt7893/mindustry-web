# W20R-R1 PROGRESS — New Issue 1: 挖矿/建造互斥 live repro + 修复

- ID: W20R-R1
- 任务: 用户原话："我指的是**不应该可以一边挖矿一边建造**。请查阅原版 Java 中玩家输入处理（Player / InputHandler）或单位状态机，找到挖掘与建造互斥的确切逻辑，并在 JS 端实现 1:1 还原。"
- 所有权文件: src/game/mindustry/input/**、entities/unit.ts、ai/types/miner-ai.ts、ai/types/builder-ai.ts
- 开始时间: 2026-12-10 (W20-R 波次)
- 前置: A1 静态审计全 1:1 但用户实测可同时挖矿+建造 → 分歧在动态路径，需 live repro。

## 日志

- [启动] 已读 W20R-SHARED-BRIEF.md、W20-A1-PROGRESS.md、W19-H1-PROGRESS.md。
  核心矛盾：静态审计（mining()、updateMining、点击链、playerActivelyBuilding）全部看似 1:1，
  但用户实测可同时挖矿+建造。候选分歧：playerActivelyBuilding 的 buildRange 判定、
  updateBuilding 帧同步、点击链实际执行顺序、mining() 门短路。先做 live repro。
- [下一步] 检查 JS 源（inputhandler.ts 点击链 + unit.ts mining/updateMining + probe 注册），
  再抢浏览器锁跑场景矩阵 a-f。

- [静态复核] 逐一确认 A1 审计点仍成立（基线 8d5bd61）：
  - unit.ts L916-930 activelyBuilding()（player 分支走 probe L5807 → impl.playerActivelyBuilding）
  - unit.ts L1445-1447 mining()、L1455-1510 updateMining（L1477 门在 mining()）
  - inputhandler.ts L1450-1528 点击链（L1506 playerActivelyBuilding 短路在 L1509 tryBeginMine 前）、
    L3490-3606 updateBuildPlans（L3511 isBuilding 门 = Java BuilderComp L90）、
    L3834-3846 playerActivelyBuilding、L3761-3814 tryBegin/tryStopMine/canMine
  - 帧序（launcher.ts L559-561 + inputhandler L1109）：input.update → pollInputPlayer(点击链)
    → updateBuildPlans(activeSite 增减) → logic.update → unit.update → updateMining。顺序正确。
  - 新增疑点清单（live 验证目标）：
    ① probe 身份 `impl.playerUnit() === unit`（inputhandler L5807）失败时 unit.activelyBuilding()=false
      → mining()=true → 挖矿照跑 + 建造照跑（= 用户症状）。
    ② playerActivelyBuilding 的 activeSite 短路 (L3836) 与 Java 语义（head plan within range）在
      "队头不在范围、activeSite 在范围" 时不同。
    ③ updateBuilding 每帧同步（Java InputHandler L93/L987）在 port 无对应（player 侧用 impl.isBuilding
      替代，需 live 确认 E 键路径）。
    ④ mining() 门在 JS 中是否真的被 updateMining 每帧执行（运行时确认）。
- [下一步] 抢浏览器锁，Custom Game live repro 场景矩阵 a-f。
- [live 准备] r1.sh 编写完成（tmp-w20r1/r1.sh）：Custom Game（卡列表 Archipelago/Islands/…
  依次试直到出生点附近有可挖矿），校准点击（mouseWorldAt 往返），场景顺序
  a→a2→b→f→d→c→e（e 放最后：其释放会在矿 tile 上排队计划，完成后该 tile
  变实心导致 validMine 失败 — 不影响此前场景）。BLK 自动选 copper-wall
  （buildTime 3s >> conveyor 0.5s，b 段冻结采样窗口 ~2.7s 需要 site 存活更久）。
- [环境] dev server 一度 DOWN，watchdog 自动重启（200 OK）。浏览器锁已由本代理持有
  （W20-R1 epoch 1797002775）。R3/R4 各有 chrome 会话在跑，注意内存（available 738MB，
  watchdog <400MB 才杀 chrome）。
- [下一步] 执行 r1.sh 收集探针 JSON。

## R1c 续作会话（2026-12-11 16:12 接手）

- [接手] 前任 R1 已死（断点：r1.sh 写好未跑，浏览器锁被 F2 持有）。已读进度/脚本/简报。
- [等待锁] 后台 lockwait 循环已启动（F2 epoch 1797005004 = 16:03:24，>1200s 即 16:23:24 自动抢占）。
- [等待期静态复核]（为锁到手后快速行动准备，均有代码证据）：
  - Java BuilderComp.java L301-311 activelyBuilding(): isBuilding()(=plans非空) 且头计划 within(buildRange|MAX_VALUE) 才 true；
    updateBuildLogic L114-160 会轮转队列（head 出范围→removeFirst/addLast），使“头在范围内”≈“存在可施工计划”。
  - Java DesktopInput.java L722-725: !player.unit().activelyBuilding() 短路在 tryStopMine/tryBeginMine 之前（tap 链）。
  - Java InputHandler.java L987: player.unit().updateBuilding(isBuilding) 每帧同步（E 键）。JS 对应 impl.isBuilding，
    player 路径经 probe→playerActivelyBuilding() 读 impl.isBuilding，等效；unit.updateBuilding 仅 AI/stub 路径使用。
  - port updateBuildPlans (inputhandler L3490-3606): 扫描全部 plans 找范围内可施工者（等价 Java 轮转语义），
    activeSite=本帧施工的 site；playerActivelyBuilding L3834-3846: isBuilding→activeSite非空→true / 否则 plans[0] 范围判定。
  - 静态结论与 A1 一致：纸面 1:1。真实分歧只能 live 定位。
- [脚本修订] r1c.sh（基于 r1.sh）：session→W20R-R1c；截图前缀 W20R-R1c-*；
  a2 简化为 pickBlock API（scene.find 在 port 无对应，原路径必失败但有 fallback，直接删）；
  新增场景 g（plans 激活时 pickBlock(null)+tap 矿 → 验证 L724 守卫是否挡住 beginMine = 用户症状入口路径）；
  新增 minetrace 原型补丁（包装 Unit.prototype.updateMining，记录每帧 this.isPlayer()/ref 匹配/mining()/activelyBuilding()），
  用于一锤定音疑点①（probe 身份）与疑点④（mining() 门是否真被每帧执行）。
  场景顺序 a→a2→b→g→f→d→c→e。bash -n 通过。
- [下一步] 锁到手即跑 r1c.sh。

## R1c 续作会话 — 锁等待超时，降级静态结论（16:31）

- [锁竞争实录] 16:12 首次抢锁失败（F2 持有，epoch 1797005004）。后台 lockwait 循环等待。
  16:23:24 F2 到期窗口 → 但 16:23 R10c 先抢到，16:24:26 被 W20-R2c 接管（R2c = New Issue 2
  战役退出保存 E2E s1-s6，长场景，预计持锁至 ≤16:44）。R1c 等待总计 ~19 分钟（>12 分钟阈值）。
  **已按预案降级**；lockwait 循环已 kill（不会在 16:44 僵尸抢锁）。
- [降级前静态复核成果]（全部有代码/Java 行号证据，详见 W20R-R1.md）：
  - 疑点① probe 身份：impl.playerUnit() 返回 playerUnitRef（inputhandler L4197-4199）；
    respawnAt L4271-4275 spawn 后 setPlayerUnit(unit) 且 unit.player=Vars.player（L4273）；
    tryBeginMine L3762-3769 把 mineTile 设在 ref 上；updateMining 经 unit.update L2133 在
    同一对象上执行 → 身份链正常路径自洽。风险残留：read()（存档加载）L2457-2460 直接
    Vars.player.unit=this 而**不经 setPlayerUnit**（impl.playerUnitRef 可能与 Vars.player.unit 分叉，
    症状会是"无法挖矿"而非"同时挖+建"，低嫌疑，待 live 一并验证）。
  - 疑点② activeSite 短路：port updateBuildPlans L3554-3578 扫描全部 plans 找范围内可施工者
    （等价 Java updateBuildLogic L114-160 的队列轮转），playerActivelyBuilding L3836 的
    activeSite 短路 ≈ Java 轮转后"头计划在范围内"。五种 plans/范围/shouldSkip 组合逐一比对
    语义等价（详见报告 §疑点②对照表）。
  - 疑点③ updateBuilding 帧同步：Java InputHandler L987 player.unit().updateBuilding(isBuilding)
    在 port 无逐帧同步，但 player 路径 probe→playerActivelyBuilding() 读的是 impl.isBuilding
    （E 键 L866-869 ≡ Java DesktopInput L667-674），语义等效；unit.updateBuilding 仅 AI/stub 路径。
  - 疑点④ mining() 门：unit.updateMining L1477 门在 mining()，每帧经 unit.update L2133 执行，
    纸面 1:1。minetrace 探针（r1c.sh）将一锤定音。
  - 新增排除项：mobile 输入链（mobileinput L794/L805-809 ≡ Java MobileInput L724/L734-735，
    状态级互斥同源）；probe 注册（registerPlayerBuilderProbe 在 begin L542 / update L683 均调用）；
    buildautopause 仅注册 pref 未用（Java DesktopInput L591-592 缺失，但默认 false 且缺它只会
    "队列空后仍开着建造"，与互斥无关）。
- [移交] r1c.sh 就绪（tmp-w20r1/r1c.sh，bash -n 通过）：场景 a→a2→b→g→f→d→c→e，
  SNAP 探针 + minetrace 原型补丁 + 场景 g（Java DesktopInput L724 守卫验证）。
  **未做任何代码修改**（无探针数据不修码——铁律）。继任者（R1d 或主控派发）：
  1) while ! mkdir agent-ctx/W20-browser.lock; do sleep 20; done; echo "W20-R1d $(date +%s)" > .../owner
  2) bash /home/z/my-project/agent-ctx/tmp-w20r1/r1c.sh 2>&1 | tee agent-ctx/tmp-w20r1/run1c.log
  3) 判定表见 W20R-R1.md §验证矩阵（SB1/SG1 两行是用户症状的两条入口路径）。
  4) 用完立即 agent-browser --session W20R-R1c close; rm -rf agent-ctx/W20-browser.lock

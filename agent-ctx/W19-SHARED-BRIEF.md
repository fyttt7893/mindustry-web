# W19 共享简报 — Mindustry v159.7 JS 移植（第 11 轮反馈修复波次）

## 0. 灾难通报（必读）
上一波次（W11-W18）的大部分修复**已丢失**：当时的代理在 `/home/z/proj-run`（:3005 hardlink farm）上工作，Write 工具的"临时文件+rename"模式**断裂了 hardlink**，编辑落入 proj-run 独立副本；proj-run 已被删除。丢失内容包括：`mobileui.ts`、`mobileinput.ts`、`gesturedetector.ts`、`buildblock.ts`、`launchanim.ts`、`ai/types/prebuild-ai.ts` 等新文件，以及 distribution.ts / inputhandler.ts / font.ts / widgets.ts / hud.ts 等的大量增量编辑（W18 时 inputhandler.ts 曾达 5555+ 行，现仅 2911 行）。

**当前基线** = git `ccddb7c`（≈12-02 状态）。dev server :3000 运行中，游戏可正常启动（已验证 canvas/scene 无错）。

**宝贵财富**：`agent-ctx/W18-*-PROGRESS.md`（A1-A14）详细记录了每个问题的**根因分析 + Java 参考行号 + 修复方案**。你的首要工作：读你领域的 W18 progress，用 grep 验证哪些修复还在基线、哪些丢失，**按图索骥重建丢失的修复**（progress 里有 Java 行号，重建比首次分析快得多）。

## 0.5 基线重大更新（14:50 起生效，晚于本文档初版）
- **主控已从 GitHub 镜像 merge 回 W16-W18 丢失修复**（src +39k 行/+29 文件，含 mobileui/mobileinput/gesturedetector/font atlas page-overflow 修复/UV filtering 修复/distribution ItemSource+duct 工作等）。你读到的文件已是新基线——W18 progress 里描述为"丢失"的修复很多**已经在了**，先 grep 验证再决定是否重建，别做重复工作。
- **W19-A0 已重建 2 个 boot TDZ 修复**（buildblock.ts L801 bare var / launchanim.ts 惰性 hook 安装）并验证 boot 零错误。这两个文件不要再动。
- **自动备份已建立**：每分钟 git commit+push（fyttt7893/mindustry-web + mindustry-web-backup 双远端）。每完成一小步立即写 progress 文件——1 分钟内自动上云。
- **浏览器纪律（严惩）**：曾因 13 个 chrome 并发导致 OOM、dev server 被杀 2 次。全局同时仅 1 个浏览器会话：先 `mkdir /home/z/my-project/agent-ctx/W19-browser.lock` 抢锁（owner 超时 1200s 可接管），用完 `agent-browser close; rm -rf` 锁。抢不到就先做静态工作。
- **filters-extra.ts 是孤儿文件**（无 import）→ 归 C1 接线（注意 import 方向，勿成环）。

## 1. 地面规则（违反=任务失败）
1. **只编辑 `/home/z/my-project/src/**` 和 `/home/z/my-project/mini-services/**`**。绝不使用任何 hardlink farm/副本目录。
2. **绝不 kill/restart dev server**（:3000 由主控管理，Turbopack 热更新自动生效）。改完代码等 5-10 秒让 HMR 生效，然后浏览器验证。
3. **文件所有权独占**（见 §3）。碰别人的文件=TDZ 竞态事故（W18 就是这样炸的：两个代理同时编辑同一文件产生循环 TDZ ReferenceError 杀死每次加载）。若你的问题根因落在别人文件里：**不要改**，写进你的最终报告的"移交"节。
4. **TDZ 防范**：禁止模块作用域注册回调/初始化依赖其他模块的值；禁止新建循环 import；跨模块 hook 一律走 `world/blocks/behavior-bridge.ts` 的 var-hoisted registry 模式（W18-A14 修好的模式，见其 progress L373-403 描述）。新建文件须自查 import 图无环。
5. **lint 必须过**：`cd /home/z/my-project && bun run lint`（只对你改的文件负责，全仓库已存在的无关错误可忽略但要在报告里注明）。
6. 修复代码须带 Java 引用注释，例：`// Java: UnitFactory.java L372-389 — native size, no block-fit scaling`。

## 2. 浏览器互斥锁协议（W18 OOM 教训：4GB 盒子，可用内存 ~1.9GB，游戏渲染 ~300MB/会话）
```bash
LOCK=/home/z/my-project/agent-ctx/W19-browser.lock
# 抢锁（原子）：
while ! mkdir "$LOCK" 2>/dev/null; do sleep 20; done
echo "W19-A5 $(date +%s)" > "$LOCK/owner"
# 持有上限 20 分钟；发现锁内 owner epoch 距今>1200s 可强制接管：rm -rf "$LOCK" 后重抢
# 用完必须立即释放内存并解锁：
agent-browser close; rm -rf "$LOCK"
```
- **同时最多 1 个代理浏览器会话**。抢不到锁就先做静态工作（Java 对照/grep/写代码），锁空了再验。
- 静态优先：能用 Java 源码对照 + grep 确证的，不需要浏览器。浏览器只用于视觉验证。
- 每次会话用 `--session W19-XXX` 隔离；截图存 `agent-ctx/W19-{ID}-*.png`。

## 3. 文件所有权表（独占；"只读"=可以读禁止改）
| 代理 | 独占文件/目录 | 问题号 |
|---|---|---|
| A1 | graphics/**(renderer,blockrenderer,drawparts,unitrenderer,minimap,layer), world/tile.ts, world/world.ts | #22 #23 |
| A2 | world/blocks/distribution.ts, world/blocks/transport2.ts | #11 #29 |
| A3 | world/blocks/units.ts, world/blocks/payloads.ts | #15 #30 |
| A4 | ui/hud.ts, world/block.ts, world/building.ts, world/power.ts, world/blocks/power2.ts | #10 #13 |
| A5 | input/inputhandler.ts | #6(建造部分) #8 #12 #14 #31 |
| A6 | ai/**, game/attack-indicators.ts | #6(指示光) #17 |
| A7 | net/**, mini-services/** | #18 |
| A8 | arc/scene/widgets.ts, arc/scene/element.ts, arc/graphics/font.ts | #19 #20 |
| A9 | io/**, maps/**, game/research.ts, game/logic.ts, content/techtree.ts, core/teams.ts | #16 #21 #24 |
| A10 | boot/launcher.ts, core/loadrenderer.ts, ui/mainmenu.ts, ui/menubg.ts | #9 |
| B1 | 只读：world/blocks/distribution.ts+transport2.ts vs Java | #25a 报告 |
| B2 | 只读：arc/graphics/font.ts + 全字体管线 vs Java | #5/#25b 报告 |
| B3 | input/input.ts, platform/webapp.ts, ui/styles.ts, 新建 mobileui.ts/mobileinput.ts/gesturedetector.ts | #4 #32 #33 #34 #35 #36 #5(移动端) |
| B4 | 只读：W18 progress 全量 vs 基线 grep | 重建审计 |
| C1 | gen/**, content/weathers.ts, content/statuses.ts, logic/**(lparser,lexecutor,env-binding), entities/**(除 unit.ts) | #27 |
| C2 | 只读：Java 类清单 vs port | #28 报告 |
| 共享 | world/blocks/apply.ts（1行级接线，改前在 progress 声明）、world/blocks/behavior-bridge.ts（尾部原子追加） | |

## 4. 本轮问题清单（用户第 11 轮反馈，编号 4-36，原样描述严禁脑补）
- **4.** 移动端还是存在部分内容超出屏幕的问题
- **5.** 移动端部分字体渲染有问题，例如菜单页面版本号，以及地图上的文本、选中建筑后物品栏上方状态条中文本等消失（图标还在），电脑端无此问题
- **6.** 挖东西的时候不能建东西吧？而且也没有飞船指向目标建筑的光
- **8.** 似乎随机性出现鼠标滚轮无法缩放地图问题
- **9.** 在加载 JS 的时候的加载动画和原版完全不符
- **10.** 建筑悬停右下角物品栏上方的 Bars 显示状态还是不全，例如电力节点的电力增加等
- **11.** 诶里克尔管道平行贴着输出物品的建筑的首个管道贴图选择还是有问题，仔细调研
- **12.** 管道在拖动接入另一个管道的时候我记得原版有特殊处理来着
- **13.** 建造中建筑悬停时上方文本还是字体很大
- **14.** 物品管道路由器的建造预览很奇怪
- **15.** 坦克制造厂的制造中的坦克贴图太大
- **16.** 似乎单位上限总是 0
- **17.** 指挥模式功能很不全
- **18.** 多人游戏总是"无法连接到服务器""连接超时""连接已关闭"
- **19.** 输入框选中文本没有高亮
- **20.** 移动端点击输入框没有软键盘
- **21.** 似乎没有保存打了一半的地图的状态？
- **22.** 赛普罗传送带物品贴图撕裂
- **23.** 地图地板贴图有些撕裂
- **24.** 赛普罗第一章地图无法正常解锁上方内容（提示"向上扩张以继续推进任务"后也不行）
- **25.** 传送带/管道/移动端/字体渲染问题特别多，请你重新最大力度最完整进行彻头彻尾的审查
- **26.** 还有一些你发现的历史遗留问题也都一并修复
- **27.** 继续推进对于剩余未覆盖的 Java 源码的移植工作
- **28.** 继续严格推进已经移植代码的质量检查和覆盖率检查工作
- **29.** 物品源渲染有问题
- **30.** 坦克制造厂造的坦克会堵在出口
- **31.** 管道预览时没有处理管道连接
- **32.** 移动端暂停按钮无法正常点击
- **33.** 移动端物品栏分类区撕裂
- **34.** 移动端在建筑预览阶段点击建筑取消建造没有动画
- **35.** 移动端建筑预览阶段放弃更改按钮点击无效
- **36.** 移动端滑动更改预览建筑位置方向和滑动方向相反

## 5. 关键路径与工具
- Java 参考：`/home/z/mindustry-ref/mindustry`（core/src/**/*.java）、`/home/z/mindustry-ref/arc`（arc 框架）。grep 示例：`rg -n "statusBars" /home/z/mindustry-ref/mindustry/core/src/mindustry/world/blocks/power/PowerNode.java`
- 游戏代码：`/home/z/my-project/src/game/**`（mindustry/ arc/ platform/ boot/）
- W18 修复线索：`agent-ctx/W18-{A1..A14}-PROGRESS.md`（按领域读对应的）
- 更早线索：`agent-ctx/W10-*-PROGRESS.md`、`W9-SHARED-BRIEF.md`、`W8-SHARED-BRIEF.md`
- 场景树探测（浏览器 eval）：
```js
(() => { const r = window.__game.scene.root, out = [];
  const walk = (e, d) => { if (d > 4) return; out.push('  '.repeat(d) + e.constructor.name + (e.text !== undefined ? ' "' + (e.text||'').slice(0,20) + '"' : '') + ' vis=' + !e.invisible + ' [' + Math.round(e.x) + ',' + Math.round(e.y) + ' ' + Math.round(e.width) + 'x' + Math.round(e.height) + ']');
    (e.children || []).forEach(c => walk(c, d + 1)); };
  walk(r, 0); return out.join('\n'); })()
```
- 进入游戏：菜单 → Play → Custom Game → 选地图（Erekir 内容需 Erekir 地图）→ 暂停菜单里可开 sandbox/无限资源。
- 移动端模拟：`agent-browser set device "iPhone 14"` 或 eval 设置 viewport；触摸事件需 agent-browser mouse 系列或 CDP dispatchTouchEvent（touch 事件合成见 `agent-ctx/tmp-w18a1/` 的 watchdog 方法）。

## 6. 进度协议（W18 断点续派教训）
1. 启动即建 `/home/z/my-project/agent-ctx/W19-{ID}-PROGRESS.md`，首行写：ID、任务号、所有权文件、开始时间。
2. **每完成一个小步骤立即追加**（做了什么/文件+行号/验证结果/下一步）。中断后重派的代理靠它续作。
3. 任务范围**必须小**：只做分给你的问题号。做完写最终报告 `/home/z/my-project/agent-ctx/W19-{ID}.md`（**中文**）并结束，不要自发扩大范围。
4. 报告格式：每个问题号 → {根本原因(Java 行号佐证), 修复方案(文件+行号), 验证状态(静态 lint/浏览器截图), 若未完成→移交说明}。

## 7. 验证标准
- 1:1 原则：与 Java 源码行为逐语句对齐；视觉问题须截图对比（Java 原版截图可从 `/home/z/mindustry-ref` 内的资源/或逻辑推断，若无法取得原版截图，用 Java 代码逻辑推导的预期渲染描述）。
- 静态检查：`bun run lint`（你的文件无新错误）+ `bunx tsc --noEmit -p .` 可选（全仓库历史错误可忽略，你的文件无新错误即可）。

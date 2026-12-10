# W19-A10 PROGRESS — 加载动画修复（#9）

- ID: W19-A10 / 任务号: #9（加载 JS 时的加载动画与原版完全不符）
- 所有权文件: src/game/boot/launcher.ts, src/game/mindustry/core/loadrenderer.ts, ui/mainmenu.ts, ui/menubg.ts（launchanim.ts 只读）
- 开始: 2026-12-09 ~15:20

## 现状梳理（静态）
- Java ground truth 找到: `/tmp/mindustry-ref`（git tag **v159.7**，partial clone）。
  `core/src/mindustry/graphics/LoadRenderer.java` 全 524 行已精读 = "tech screen"（无 logo、
  无经典进度条；有 diamond lattice/中心双钻/四角面板/中带 chevron 中心件/`[[ content ]]` 文本/bloom）。
  简报中 dispatcher 给的 "core/.../core/LoadRenderer.java + loadbar() 三段式进度条" 描述的是
  **旧版（pre-v6）记忆，非 v159.7 实物** — 以 /tmp/mindustry-ref 为准。
- 现有 port（已 merge 基线）:
  - `loadrenderer.ts` 1846 行 = 1:1 tech screen 移植（W17 起，W18-A8 像素级验证过）。
  - `page.tsx` #prejs-splash = 静态 progress-0 帧（W17-A9/W18-A8 像素级验证）。
  - W18-A8 截图分析（sharp stats + ASCII 渲染）:
    - t1 (静态 splash): 近黑 (mean 14/11/7)，仅淡 lattice + 双钻 + 中带边线 —— **无文字/面板/chevron**
    - t7 (canvas mid-boot): 完整 tech screen（面板+chevron+文本, mean 68/47/14）✓
- 用户第 10 轮（W18-A8 同题）修的是"pre-JS splash 与 LoadRenderer progress-0 帧像素一致"，
  第 11 轮用户仍报"完全不符" → 说明用户在 **JS 下载阶段**（page.tsx 动态 import 整个
  launcher 依赖图 ≈ 全游戏代码，经隧道下载需数秒~数十秒）看到的是**静态近黑帧**，
  与原版同时期"活的"加载画面（面板文本、chevron 填充、帧时抖动）完全不像。
- 浏览器锁被 W19-A8 占用中（15:28 起），静态分析继续。

## 待办
- [ ] 抢锁 → 硬刷新截时序帧（含网络节流模拟），确认用户视角
- [ ] 定方案（最小化首帧模块集 / 静态 splash 动画化 / 两者）
- [ ] 实现 + 验证 + lint
- [ ] W19-A10.md 最终报告

## ─── R1 接手（19:25 UTC）───
- 断点考古（progress 15:31 之后本代理其实动过代码但没写 progress；B4 16:38 审计时也误判"A10 正改 mainmenu.ts"）：
  - 15:53 4ebe319：loadrenderer.ts +74/-4 —— 解耦 ui/ui 静态 import（原先 loader 静态图
    拽整个 ~25MB 游戏包）：本地 buildTechFont()（fetch 44KB tech.ttf→FontFace→registerFontFace
    →Font('mindustry-tech',18)→data.down*=1.5）+ preloadTechFont()/techFont 字段；
    bbe3b61 15:54 修 Font import 形态。
  - 15:55 ae7a5b5：launcher.ts +109/-42 —— lazy boot 全套：重模块（renderer/maps/research/
    ui/ui/content 系）改为 boot 阶段内 dynamic import（对齐 Java ClientLauncher.setup() 的
    AssetManager 模型：下载时间变成对应 asset 的加载时间，loader 同时在动画）。
  - 17:10 bf25227：A7 紧急修复 A10 的解构 bug（BootRefs 需保命名空间，refs.renderer.renderer）。
- 即"最小化首帧模块集"方案已落地，但 **live 验证从未做过**（A8 15:28 锁→A10 15:31 停写）。
- Java ground truth 复核（R1）：/tmp/mindustry-ref v159.7 全仓仅
  core/src/mindustry/graphics/LoadRenderer.java（524 行 tech screen）；简报里
  "core/…/core/LoadRenderer.java 黑底+logo+三段式进度条"不存在（dispatcher 旧版记忆），
  以 graphics/LoadRenderer.java 为准 —— port 已 1:1（1914 行）。
- R1 剩余：①静态审查管线完整性 ②mainmenu marginTop（B4 移交 W18-A3 T20）③节流刷新
  时序 live 验证（静态 splash 时长 + canvas loader 首帧/tech 面板/进度动画）④lint+报告。

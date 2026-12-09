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

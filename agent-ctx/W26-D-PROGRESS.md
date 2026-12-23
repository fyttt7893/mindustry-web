# W26-D 进度心跳

## 15:45 — 前置排查完成
- 已读 W26-BRIEF；已获浏览器锁（browser.lock = W26-D）。
- **源码链对比**（Java v160.8 源码 vs JS port）：
  - Java: Blocks.java water floors（无 mapColor，白色 tint + atlas sprite）→ Floor.drawMain → FloorRenderer 缓存 mesh → CacheLayer.water = ShaderLayer(Shaders.water)（effectBuffer FBO + water.frag blit）。
  - JS: blockrenderer.ts WATER_FRAG 与 Java assets/shaders/water.frag **逐字一致**（含 ×(0.9,0.9,1) 与 ×1.2 shimmer）；管线同构（EffectBuffer + SurfaceShaderFx blit）。
  - **Atlas 像素比对**：解包 Mindustry.jar 的 sprites.png/aatls 与 public/assets/sprites 对比 —— **打包布局不同但水体 7 个 sprite 像素均值完全一致**（shallow-water (91.4,109.4,186.3) 等 dR/dG/dB 全 0）→ 贴图非根因。
- **JS 侧实测**（agent-browser，caldera，zoom 4 深水区 67% 水像素）：
  - 水均值 RGB (73.0, 85.4, 160.4)；主色 (69-71, 83-85, 164-167)≈深水 sprite×shader 预期 (72,86,166) —— JS 端自身自洽。
- 下一步：Xvfb Java 基准（进 caldera 同图截图）→ B 通道差定量。

## 16:35 — W26-D-R 续战启动
- 已读 BRIEF + W26-D 首心跳；已获浏览器锁（W26-D-R）。
- 发现前代理遗留截图（15:43-16:03，water-js-caldera / java-caldera-ingame 等，象限均值差异大——不同相机/zoom，未对齐，不可直接用）→ 全部重拍。
- agent-browser daemon 卡死（Resource temporarily unavailable）→ 已重启 daemon+chrome（未碰 dev server/Xvfb），内存恢复至 1.5GB 可用。
- **地图选定**：Ancient Caldera（caldera.msav, 256x256, Serpulo，有水）；Java jar 内 maps/default/caldera.msav 与 JS public/assets/maps/default/caldera.msav **md5 完全一致**（b9d7c991...）→ 同一张固定地图，像素级对比成立。
- Java 端 targetscale = Scl.scl(4)（Renderer.java L59）——默认 zoom 基准 4；JS 端运行时读取验证。

## 16:40 — JS 基准帧已采
- viewport 1280x720；`__game.startGame(maps.byName('Ancient Caldera'))` 成功。
- 14s 后相机状态：position (1040,256)（=玩家/core spawn），camera.width=320 → **zoom=4**（与 Java targetscale=Scl.scl(4) 同基准，无需缩放）。
- 截图 `shots/water-js-fresh.png`（1280x720，蓝主导水像素 5.49%）。
- 已将浏览器页面置 about:blank 释放内存（可用 886MB），准备 Java 捕获。

## 16:55 — Java 基线帧已采（含 full 会话记录）
- Java v160.8 boot 于 Xvfb :99（log "Version: 160.8"）。XTEST 导航全程（VLM 定位坐标）：主菜单 Play(412,186) → Custom Game(644,325) → Ancient Caldera 卡(414,248) → Survival 默认 → Play(759,629)。
- **发现：Java 窗口默认 900x700+190+10（非全屏）**（X 查询 geom 实证）；在 ESC→Settings→Graphics 内滚动后点 Fullscreen 复选框切全屏 → 窗口变 1280x720+0+0 但 GL 视口未跟随（渲染仍 900x700 落在左上角，右侧 380px 黑条）——WM 缺失环境的全屏切换半途而废，仅复选框持久化。
- 退回游戏（Back×2 → 暂停按钮(307,24) 解除暂停），截图 `shots/water-java-fresh2.png`（游戏内容区 [0..900,0..700] = 与 900x700 窗口等价视图）。
- **像素标度关键事实**：Java 窗口内 camera.width = 900/Scl.scl(4) = 225 世界单位，像素标度 = 900/225 = 4px/wu；JS 视口 1280、camera.width=320、zoom=4 → 同为 4px/wu。**两侧像素标度相同**，Java 900x700 视图 = JS 1280x720 视图的中心子区域（两侧相机同在世界 (1040,256)）→ 无需重拍，配准裁剪即可。
- Java 已按约束 pkill（Xvfb 保留）；内存恢复 889MB。

## 17:10 — 配准与水体对比完成（核心结论：达标）
- **配准实证**（FFT 相位相关 + ±80px 全局 NCC 扫描 + 6 个 140x140 地貌 patch 暴力 NCC 搜索 ±120px）：
  - 全局最优 NCC 0.858 @ JS 裁剪区 (y0=19, x0=0)（即 Java 900x700 内容区 ↔ JS 全帧左上 [0..900, 19..719]）。
  - 6 patch 中 4 个在预测位 **(0,0) 零偏移**命中（NCC 0.93-0.99）。
  - 陆地 529,859 px：**62% 逐像素完全相同**（p50=0.0）；近景 300x300 区 70.7% 相同。差异仅集中于：HUD 文字、Java 教程 tooltip 行 (y304-337)、敌方单位（Java 已进行至 Wave 2，JS 14s）、雾边界——全部为游戏状态差异，非渲染管线差异。
- **水体逐通道对比**（共同水面 mask：两图均判蓝）：
  | mask | px | JAVA RGB | JS RGB | dR,dG,dB |
  |---|---|---|---|---|
  | 严格阈值 | 3496 | (140.0,146.2,161.5) | (139.7,146.0,161.6) | (-0.3,-0.1,+0.1) |
  | 宽松+腐蚀5x5 | 3785 | (148.4,153.6,164.4) | (147.2,152.3,163.3) | (-1.2,-1.3,-1.1) |
  | 宽松+腐蚀9x9 | 2205 | (153.7,159.1,168.8) | (153.1,158.5,168.3) | (-0.6,-0.6,-0.5) |
  - **B 均值差：-1.1 / -0.5 / +0.1 —— 全部 |<5| 验收达标**；水面中位色两侧完全一致 (152,154,164)；**70.7% 水像素 |dB|≤1**；|dB|>10 占 11.7%（shimmer 相位 + AA 边缘）。
- **旧 W24-R 对（java-baseline/caldera-14s vs web-caldera-14s）复测**：配准 NCC 仅 0.533（角点退化匹配）——**两帧 zoom/相机不同，本就不可配准** → 历史观测的 B 差 14 是"不同可见水面区域混合"假象，非管线缺陷。实证支持主控怀疑。
- 结论：**无需修复**（JS 水体管线与 Java 一致），进入收尾（typecheck/lint + 最终报告）。

## 17:20 — 收尾完成
- typecheck（`bunx tsc --noEmit -p tsconfig.check.json`）= **0 错**；`bun run lint` = 干净（无源码改动，树基线完好）。
- 浏览器锁已释放（`rm agent-ctx/browser.lock`）。
- 最终报告已写 `agent-ctx/W26-D-FINAL.md`：配准实证（NCC 0.858 全局最优 + 4 patch 零偏移 + 陆地 62% 逐位相同）、水面 B 均值差 -1.1~+0.1 全部 |<5| → **验收达标，无需修复**；历史 B 差 14 = 区域混合假象（旧对 NCC 0.53 不可配准复证）。
- W26-D-R 任务结束。

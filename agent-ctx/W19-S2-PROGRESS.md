# W19-S2 PROGRESS — 接手 A6/A8 断点 + javaScl 公式复核（主控决策项）

- ID: W19-S2（接手 W19-R2 未完成的验证/报告段；R2 代码已落但无最终报告）
- 任务号: #6(指示光) #17 / #19 #20 + 主控决策项 javaScl 复核
- 所有权: ai/**、game/attack-indicators.ts、arc/scene/widgets.ts、arc/scene/element.ts、arc/graphics/font.ts（+ 决策项授权小修 D1 三站）
- 开始时间: 2026-12-09 19:58

## 步骤 0: 断点安全检查（19:58）
- ai/index.ts 19:27、builder-ai.ts 19:27、assembler/prebuild-ai.ts 14:46 — 均 >30min（R2 遗留）✓
- widgets.ts 15:48、element.ts 15:39、font.ts 19:28（30min10s，刚过线）✓ 可安全接手
- R2 现状：代码全部落地（A6 接线、A8 #19/#20 修复、font.ts javaScl 助手），只欠 lint/live 验证/报告（progress 明细在 W19-A6-PROGRESS.md / W19-A8-PROGRESS.md 尾部）

## 步骤 1: javaScl 裁决（决策项，先做）— 结论：维持 D1 修正案，证伪 B2 F2 原案
三重独立推导（我方复核，非照抄 D1）：
- 前提链全部亲证：
  1. arc Scl.java（tmp/d4-ref/arc/.../layout/Scl.java L26-36）：desktop/web scl=product(1) 忽略 density；mobile scl=round((density/1.5)/0.5)×0.5（dpr3→2, dpr2→1.5）。Java Scl.scl = 物理 px 因子。
  2. Java Renderer.java（d4-ref）L59/L61/L198：targetscale=camerascale=Scl.scl(4)（物理），camera.width=graphics.getWidth()/camerascale（物理 px）。
  3. port vars.ts L466-469（W14-M2b）：Scl.set(JavaScl/dpr) → port Scl.scl 为 CSS 空间（dpr3→0.667）。
  4. port renderer.ts L144：targetscale=Scl.sclx(4)（CSS 空间）→ port camerascale = Java camerascale/dpr（世界视野等价）。
  5. port font.ts measureMetrics L828/L931：s=1/rasterScale(dpr) → 字形度量 = Java 物理/dpr（CSS px）。
- 推导 A（世界四边形直接代数）：port quad(metrics_css×sx) 必须 === Java quad(metrics_phys×s_java)，故
  sx = s_java×dpr = (1/4/Scl_java)×dpr = 1/(4×Scl.scl_css) = **1/4/Scl.scl**（D1 公式）。
- 推导 B（设计不变量）：Java 1/4/Scl_java = 1/(4×Scl_java) = 1/camerascale_java → 世界文本屏上尺寸 ≡ UI 字体屏上尺寸（Scl 补偿设计）。port 同不变量 → sx = 1/camerascale_css = 1/(4×Scl.scl)。✓ 与 A 一致。
- 推导 C（B2 反证）：B2 除数 Scl.scl×dpr 在 dpr3 = 2 → sx=1/8，比正确值 0.375 小 3×。B2 F2 表自相矛盾（其 §1 行 2/6 自己写明 port 度量=物理/dpr，却按"port 度量=物理值"推导除数）。
- mapobjectives 复核：Scl 项 `÷Scl.scl`(CSS) 正确；autoscale 项 `camerascale()*dprFactor()` = camerascale_java（物理）正确
  （sx = 0.25·fontSize/(Scl_css×(0.2·cs_java+0.05))，cs_java=cs_css×dpr）。非 autoscale 与 autoscale 两分支均与 Java 代数恒等。
- D1 三站现状亲读：production.ts drawPlaceTextColored（1/4/Scl.scl + try/finally ✓）、
  buildblock.ts ConstructBuild.drawSelect L736（同 ✓）、mapobjectives.ts worldLabelDrawAt L153（✓）。
  无残留 javaScl 死函数（D1 已清理）。**D1 三站无需小修。**
- 待做小修（我的所有权 font.ts）：R2 按已证伪的 B2 §6-1 落的 `javaScl()` 导出 + 误导性文档 → 改写文档
  （保留函数作为 CSS→Java 物理空间换算工具，注明不可用作世界文本 Scl 除数）。

## 步骤 2: A6 R2 遗留代码复核（对照 Java，全部 1:1 ✓）
- ai/index.ts（R2 改）：六单位 F39 分队 crawler/oct/quell/disrupt/renale/latum
  `isAI() && !rtsAi ? 专用AI : CommandAI()` ＝ Java UnitType.java L278-281 默认 controller prov ✓；
  `'assembly-drone': () => new AssemblerAI()`（全队）＝ UnitTypes.java L4595-4596 ✓（亲读）；
  alpha/beta/gamma isAI 分队 ✓；re-export PrebuildAI/sortPlans/AssemblerAI（L258-259）✓
- builder-ai.ts（R2 改）：fallbackController prebuildAi → new PrebuildAI()
  ＝ BuilderAI.java L241-246 ✓（亲读）；useFallback prebuildAi 分支 ✓
- import 环复核：prebuild-ai→buildblock(ConstructBuild) 值导入但仅函数体内使用 + A0 bare var，
  与 A6-R2 记录一致，风险已拆 ✓（无新增边）

## 步骤 3: lint + tsc
- `bun run lint`（eslint .）：**全仓库 0 输出 0 错误**（EXIT 0）
- `bunx tsc --noEmit`：ai/**、widgets/element/font、production/buildblock/mapobjectives 全 0 错误
- font.ts javaScl 文档改写完成（唯一小修，见步骤 1）

## 步骤 4: 浏览器验证（等待锁）
- 19:58 锁被 W19-S1 持有（epoch 距 320s，新鲜不可接管）；可用内存 1335MB；:3000 健康 200
- 排队计划：#19（LoadGame 搜索框 Ctrl+A 高亮+shift+arrows）→ #20（iPhone 14 tap TextField OS bar）
  → #6（进图挖矿光束）→ #17（指挥模式 select/command/按钮 UI）

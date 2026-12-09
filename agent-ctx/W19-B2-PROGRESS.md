# W19-B2 PROGRESS — 字体管线只读审查（#5 + #25b）

- ID: W19-B2（只读审计，不改任何代码）
- 所有权：只读 arc/graphics/font.ts + 全字体管线 vs Java
- 开始/结束：W19 波次（单轮完成）
- 交付：本 PROGRESS + `agent-ctx/W19-B2.md`（最终中文报告）

## 环境 notes（给后续代理）
1. `/home/z/mindustry-ref` 不存在（简报路径失效）。实际 Java 参考：
   - **`/tmp/mindustry-ref/`** = mindustry core 全量（ui/Fonts.java、ui/Bar.java、ui/fragments/MenuFragment.java、world/Block.java、graphics/Drawf.java、entities/comp/WorldLabelComp.java 等；无 arc/ 子树）。
   - **`agent-ctx/tmp/d4-ref/`** = arc 部分镜像（graphics/g2d/{Font,FontCache,GlyphLayout,PixmapPacker,TextureAtlas}.java、scene/ui/*、根目录 Renderer.java；无 util/FontParser、无 mindustry）。
2. **[重要] Bash 工具输出管道会吞掉字面量 `[m` 两字符**（疑似 ANSI 剥离误伤）：`sed/grep` 显示 `GAMMA_LUT[MAIN_COV_LUT[mainCov[...]]]` 会变成 `GAMMA_LUT[MAIN_COV_LUTainCov...]]]`（看似语法错误，实为显示损坏）。**审查代码内容必须用 Read 工具**；需要 Bash 输出代码时用 `od -c` 交叉验证。font.ts L1086 已用 od + tsc parse(0 诊断) 证伪"语法损坏"假阳性。
3. 实际路径：`src/game/arc/graphics/font.ts`（非 src/game/mindustry/arc/...）。font.ts 2080 行 / widgets.ts 3696 / element.ts 1391 / styles.ts 534 / bundles.ts 256。

## 审计步骤记录
1. [完成] font.ts 全文 Read（1-2080，除 EXACT_METRICS 数据表区）。核心结构：FontData/Glyph → 共享 uiPacker(4096×2048) + uiPageTextures → rasterize(canvas 2D 光栅 + FreeType 像素数学复刻) → layoutInto(GlyphLayout.java 1:1) → drawLayout/drawLayoutWorld(quadTex)。
2. [完成] pixmap.ts PixmapPacker（shelf 打包、(w+2)×(h+2) 预留 + expandBorder 边缘复制环 ≡ Java padding2+duplicateBorder）。
3. [完成] Java 对照：
   - Fonts.java L239-241（packer 4096×2048）、L248-256（borderWidth=Scl.scl(2)、size=(int)Scl.scl(size)、spaceX-=borderWidth 抵消 — port 注释已覆盖）、L64-118（六字体定义 + mono fallback→def + iconLarge 非增量 + logic ASCII）、L96-110（**ja locale font_jp override — port 缺失**）、L283-297（mergeUI — port 用 registerContentIcons 直接引用图集纹理等效实现）。
   - PixmapPacker.java L671-687 Page.updateTexture（按需建纹理/脏重传）≡ port ensurePageTexture/flushDirtyPages/uploadPage ✓。
   - FontCache.java L409-434 addGlyph（顶点序 + integer round）≡ port drawLayout/drawLayoutWorld（raster-grid round 适配 CSS 空间）✓。
   - Font.java FontData L499-537（markupEnabled 默认 false）≡ port ✓（W18-A14 T5）。
   - Bar.java L77-134（label 用 Fonts.outline + cache.draw(**parentAlpha**)）。
   - Block.java L535-565 drawPlaceText（**setScale(1f/4f/Scl.scl(1f))**）。
   - WorldLabelComp.java L66-112（**setScale(0.25f*fontSize/Scl.scl(1f)/…)**）。
   - Drawf.java L24-45 text（**setScale(0.25f/Scl.scl(1f)*scale)**）。
   - MenuFragment.java L112-130（版本号 markup[#ffffffba] + outline.draw(x,y,Align.center)）≡ port mainmenu.ts L212-248 ✓。
4. [完成] W18-A14 修复 merge 验证（全部在基线）：uiPackerFor L683-689 / ensurePageTexture L1211-1220 / flushDirtyPages L1229-1234 / warnNullTexture L1792-1801（drawLayout L1844+drawLayoutWorld L1958 调用）/ uploadPage L1237-1252 / initGL 上下文重置 L1171-1193。git bce5da4 提交在位。
5. [完成] 移动端因子链验证：vars.ts L466-474（Scl CSS 空间 + __mindustryMobile__ boot global，模块加载时设置，先于 loadFonts）→ font.ts ctor L745-751（rasterSize = size×Scl.scl×dpr，0.5 snap；dpr∈{1,1.5,2,2.5}×18 → 18/27/36/45 全在 EXACT_METRICS_RAW）→ webapp applyResize（backing=CSS×dpr）+ graphics viewport=backing + scene 投影 0..cssW → rasterScale=dpr 的 1:1 纹素映射 ✓。
6. [完成] 三场景代码路径追踪（见最终报告 §三场景）。
7. [完成] batch.ts quadTex/prep/flush（纹理切换 flush ✓）、texture.ts Texture.empty、icons.ts registerContentIcons（**内容图标 glyph page=-1、texture=图集纹理 → "图标还在"机制确认**）、loadrenderer tech 字体 initGL ✓（L1148）、launcher.ts boot 顺序（fonts → fontsInitGL → atlas → scene）✓。

## 主要发现（详见 W19-B2.md）
- **F1 [已修复-在位]** 页溢出 null 纹理（W18-A14）+ 分数 outline TypeError（W17 整数盒数学 L940-945）— #5 两大历史根因都在当前基线。用户 #5 反馈时间线在 §0.5 merge 之前 → 需真机复测确认。
- **F2 [现存 bug·移动端]** 世界文本 Scl 除数错误（CSS 空间 Scl 误用为 Java 物理 Scl）×3 处：production.ts L662、buildblock.ts L721（÷1，应 ÷(Scl.scl×dpr)）→ 移动端 1.5-3× 过大 = #13 根因；mapobjectives.ts L127（÷Scl.scl）+ autoscale 分支 camerascale 未 ×dpr → Onset 标签最高 ~8.5× 过大。
- **F3 [鲁棒性·可致"消失"]** 世界文本 setScale/restore 无 try/finally（mapobjectives L127-163、production L662-683、buildblock L721-758）：port 的渲染循环会按回调吞异常（blockrenderer L210），一次惰性 CJK 光栅化异常 → 字体永久停留在 ~0.01 缩放 → 该字体后续所有文本"消失而图标还在"。Java 无 finally 但异常会炸整帧（可见崩溃），port 语义不同需要防御。
- **F4 [次要]** Bar 标签未乘 parentAlpha（hud.ts L400-405 vs Java Bar.java L131-132 cache.draw(parentAlpha)）— 淡入面板中文字过亮。
- **F5 [次要·覆盖缺口]** ja locale font_jp override 未移植（Java Fonts.java L96-110）；logic 字体完全缺失（FONT_ASSETS 无条目，EXACT_METRICS_RAW['mindustry-logic'] 为死数据）；MessageBlock 世界文本未渲染（Java MessageBlock.java L95）。
- **F6 [移动端鲁棒性]** 无 webglcontextlost 处理（真机内存压力丢上下文 → 全画面消失，需整页恢复策略）。
- **F7 [已验证无问题]** 版本号路径（mainmenu L212-248 逐行对齐 Java）、Label/TextField 绘制（widgets.ts L286-353 / L1988-2096 对齐 arc）、markup 颜色注册（font.ts L2048-2075 = arc Colors.reset + UI.loadColors）、mono fallback（有 def 光栅混用的小偏差，非消失级）。

## 结论
当前基线字体管线的 #5 两大根因已修复（静态验证完整）；仍存在 F2（移动端世界文本过大，#13）与 F3（缩放残留可致消失）两个真实缺陷 + 4 项次要偏差。修复建议清单已写入 W19-B2.md（移交 A8 + 相应文件所有者）。

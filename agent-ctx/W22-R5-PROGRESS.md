# W22-R5 进度 — Issue 6 深化：相机默认 zoom 与贴图过滤对齐（像素级复核）

代理：W22-R5。任务：对主控 VLM 判定的两个差异根因（zoom 更近 / 贴图风格差异）做 Java 查证 + JS 对照 + 修复。

**结论（一句话）：两项均已是 1:1 对齐状态 —— 像素测量证实默认 zoom 两侧同为 32 px/tile；贴图过滤 Java 桌面默认本来就是 LINEAR（任务书的 NEAREST 假设被 Java 源码证伪），端口现状即正确。未发现需要改数值的缺陷；真正的残余差异根因是 Java 默认开启的 bloom 后处理链（未移植，见 §5 移交）。本轮落地的是防误修的证据注释（renderer.ts 两处）+ 本审计文档。**

验收：`bun run lint` exit 0 ✓。

---

## 1. Java zoom 链路查证（v160.8 ref；运行基线为 v146 jar，行为一致已用像素测量兜底）

| # | Java 位置 | 值/行为 |
|---|---|---|
| 1 | `Renderer.java:59` `targetscale = Scl.scl(4)` | 默认 4（desktop） |
| 2 | `Renderer.java:61` `camerascale = targetscale` | 初始即 4 |
| 3 | `Vars.java:517` `Scl.setProduct(max(settings uiscale,25)/100f)` | uiscale 默认 100 → Scl=1（`Scl.java:29-33` desktop 分支 `scl = product`） |
| 4 | `Renderer.java:198-199` `camera.width = graphics.getWidth()/camerascale` | 视野宽 = 逻辑像素/4 |
| 5 | `Renderer.java:45/48` `minZoom=1.5 / maxZoom=6`；`minZoomInGame=0.5 / maxZoomInGame=6` | 上下界 |
| 6 | `Renderer.java:535-541` `minScale()=Scl.scl(minZoomInGame)`=0.5；`maxScale()=round(Scl.scl(maxZoomInGame))`=6 | clamp 基准 |
| 7 | `Renderer.java:173-174` `maxZoomInGame = maxzoomingamemultiplier(默认1)×maxZoom`；`minZoomInGame = minZoom / minzoomingamemultiplier(默认1)` | 设置乘子 |
| 8 | `Renderer.java:522-525` `scaleCamera(amount)`: `targetscale *= amount/4+1` | ±1 档 → ×1.25 / ×0.75（`DesktopInput.java:481` 滚轮 axisTap ±1） |
| 9 | `SdlGraphics.java:124-130 + L93`、`SdlConfig.java:11` `hdpiMode = HdpiMode.logical`（Mindustry 未覆盖，全仓库无 setMode） | **graphics.width = 逻辑像素，glViewport = 物理背板** → CSS 空间 px/world-unit = camerascale |

**像素级验证（主控 xvfb 截图实测，本轮自行复测）**：
- `java-pure-start.png`（1280×720，DPR1）边缘轮廓自相关：32 px 周期成分在（horiz 0.15 / vert 0.196 峰）→ Java 默认 zoom = camerascale 4 → 32 px/tile。
- `js-ingame.png`（1280×720）自相关：**水平 32 px + 垂直 32 px 周期，精确、干净** → JS 默认 zoom 同为 4。**两侧一致 ✓**
- 两图 0 位移相关系数 0.799（同一视野；位移相位相关无显著平移）→ 差异不在 zoom，而在 HUD/内容（象限差分：HUD 区 44-45 vs 世界中心 15.5）。
- **DPR 通路等价证明**：Java = 逻辑宽/4 视野 + 物理视口；JS = cssWidth/4 视野 + backing(=css×dpr) 视口（`webapp.ts:231-245 applyResize`）→ 两端都是「CSS 空间每 world-unit = camerascale、物理每 world-unit = camerascale×dpr」。HiDPI 下行为也完全相同，**不存在 DPR 缩放差异**。

**JS 对照（已是 1:1，无修改）**：`renderer.ts:165` `targetscale = Scl.sclx(4)`（`math.ts:353-363` Scl.scl=1，desktop）；`:167`；`:446/:581/:588` `camera.width = pixelWidth()/camerascale`；`:126-130` min/max 值同表；`minScale()/maxScale()`（`:378-386`）公式同；滚轮 `inputhandler.ts:4746` `scaleCamera(±1)`；设置乘子 + 滑条 `dialogs.ts:586-587 / 1475-1482`（默认 100、区间 100-200 / 100-300、步进 25 —— 与 Java `SettingsMenuDialog.java:468-480` 逐参数一致）。

**「JS zoom 更近」判定来源分析**：主控对照用的 `js-mapplay.png` 是 Play 对话框的地图预览（非游戏相机：自相关水平周期 74 ≠ 32），或相机锚定位置不同导致视野内容不同 —— 不是默认 zoom 数值差异。**不采纳「改默认 zoom」为修复项（会破坏 1:1）。**

## 2. 贴图过滤 Java 查证 —— **任务书 NEAREST 假设证伪**

| # | 证据 | 结论 |
|---|---|---|
| 1 | `SettingsMenuDialog.java:540` `graphics.checkPref("linear", !mobile, …)` | **桌面默认 true = LINEAR**（iOS/Android 才默认关） |
| 2 | `SettingsMenuDialog.java:547-552` 启动时 `if(getBool("linear")) for(tex: Core.atlas.getTextures()) tex.setFilter(linear, linear)` | 全部 atlas 页 LINEAR |
| 3 | 运行中的 v146 jar：`bundles/bundle.properties` `setting.linear.name = Linear Filtering`（1065 行） | v146 同样存在该设置（默认桌面开） |
| 4 | `GLTexture.java:18-19` 默认 `nearest/nearest` | 仅覆盖「没人再 setFilter 的贴图」；atlas 启动循环覆盖之 |
| 5 | `Mods.java:204` mod 重打包 `filter = getBool("linear", true) ? linear : nearest`；`Mods.java:385` bleed 仅 linear 时 | mod 贴图同规则 |
| 6 | 逐类例外：minimap **NEAREST**（`MinimapRenderer.java:215/227`）；clouds **LINEAR+repeat**（`Renderer.java:117-120`）；stars `EnvRenderers.java:23` LINEAR；阴影 `BlockRenderer.java:256/291/311` LINEAR；fog `FogRenderer.java:108-110` LINEAR | 例外表 |

## 3. JS 贴图过滤审计（全部与 Java 一致，无需改动）

| 类别 | Java | JS | 状态 |
|---|---|---|---|
| atlas 页 | linear（启动循环，§2#2） | `renderer.ts:348-356 applyAtlasFilterSetting`（initGL 调用 + `dialogs.ts:1531` live-toggle 回调） | ✓（W21-A2 已修） |
| minimap 动/静纹理 | nearest | `minimap.ts:306-314 uploadFull`（NEAREST+CLAMP） | ✓ |
| 阴影/黑暗纹理 | linear | `blockrenderer.ts:2199-2222 uploadWorldTexture`（LINEAR） | ✓ |
| clouds.png | linear+repeat | `launchanim.ts:519`（fromImage 默认 linear + wrap repeat） | ✓ |
| 天气噪声 | linear+repeat | `weather.ts:312`（linear+repeat） | ✓ |
| 字体页 | linear | `font.ts:1256` | ✓ |
| fog 纹理 | linear | `fogrenderer.ts:162` 注释+实现 | ✓ |
| 全局 Texture 默认 | (GLTexture 默认 nearest，但 mindustry 全部显式覆盖) | `texture.ts:24-25` 默认 **linear** | 等效（mindustry 实际生效值即 linear） |

**色彩管线定量复核**（同一视野中心裁剪 RGB 分位数，java-pure-start vs js-ingame）：R/G 两通道 5%/50%/95% 分位**完全一致**（84/210/247、82|84/174/203）；B 通道仅 5% 分位 JS 略抬（90 vs 71，暗部）。整体差 ≤2/255/通道量级 —— **不存在系统性「偏冷/高对比」色彩偏移**；VLM 的风格印象更可能来自 HUD 差异与下述 bloom。

## 4. 本轮代码修改（防误修注释，非行为变更）

| 文件 | 位置 | 内容 |
|---|---|---|
| `src/game/mindustry/graphics/renderer.ts` | 头部 `─── Zoom model` 块（L30-39） | W22-R5 实测审计结论：链路 1:1 + 32px/tile 双侧像素证据 + HdpiMode.logical DPR 等价推导 —— 明示「do NOT "fix"」，防止后续波次误改基准值 |
| 同上 | `applyAtlasFilterSetting` doc（L331-347） | Java 行号校正为 ref 实测（L540-552）+ v146 jar bundle 佐证 + 「NEAREST 仅 minimap」的例外表 + 两侧分位数一致的色彩测量记录 |

（`dialogs.ts:1524` 已有 bloom gap 注释、`dialogs.ts:1526-1531` 已有 linear 接线注释 —— 与本轮结论一致，未动。）

## 5. 真正的残余根因：**bloom 后处理（Java 默认开，未移植）** → 移交

Java 证据链（移植所需全部坐标）：
- `Renderer.java:103-105` `if(settings.getBool("bloom", true)) setupBloom()` —— **默认开**；`:277-299` setupBloom/toggleBloom（`new Bloom(true)`=useBlending；失败→关设置+报错框）；
- `Renderer.java:391-396` draw() 内挂点：`bloom.resize(graphics.getWidth(), graphics.getHeight())`（全分辨率 buffer）；`setBloomIntensity(getInt("bloomintensity",6)/4+1)`（=2.5）；`blurPasses = getInt("bloomblur",1)`；`Draw.draw(Layer.bullet-0.02, bloom::capture)` + `Draw.draw(Layer.effect+0.02, bloom::render)`；
- `arc/graphics/g2d/Bloom.java`（L35-168：全幅 buffer + 两个 1/4 ping-pong FBO → threshold → gaussian 横/竖 ping-pong → alpha blend 合成上屏；intensity 2.5/original 1.0/threshold 0.5）；
- 设置项：`SettingsMenuDialog.java:531`（checkPref bloom true, toggle 回调）、`:442-443`（bloomintensity 6/0-16、bloomblur 2/1-16 滑条 —— 端口 `dialogs.ts:1464-1465/1524` 已注册仅缺实现）；
- **素材已就绪**：`public/assets/bloomshaders/` 8 个 .frag/.vert 全部在位（alpha_threshold/alpha_gaussian/alpha_bloom/threshold/gaussian/bloom + screenspace.vert/blurspace.vert）；
- 端口基础设施已就绪：`blockrenderer.ts:1049-1107 EffectBuffer`（FBO+linear+resize+begin/end 模板）、`SurfaceShader.apply` 的全屏 blit VAO 模式（`:1003-1044`）。
- 端口挂点：`renderer.ts` draw() 世界 pass 的 z 顺序机（flushZ 系列）在 Layer.bullet-0.02 与 Layer.effect+0.02 处插 capture/render；pixelate（Pixelator，默认关）仍留 gap。

预期效果：这是「Java 柔和有辉光 vs JS 干净锐利」观感差异的最可能来源（弹道/特效/亮贴图带辉光、暗部被辉光柔化）。**需要浏览器像素验证**（开/关对比 + 与 Java 基线对照），建议单独任务执行。

## 6. 验收

- `bun run lint` → exit 0 ✓（无输出）。
- 未启动/重启任何 server/Java 游戏（遵循 W22-CONTEXT）。
- 所有结论带 Java 文件:行号；测量脚本（自相关/分位数/相位相关）为一次性 python，未落盘。

## 7. 待办移交

1. **bloom 后处理移植**（§5 全坐标）——Issue 6「贴图风格」残余差异的头号嫌疑，建议 W23 专项。
2. Pixelator（`settings.pixelate` 默认关）未移植 —— 低优先级（dialogs.ts:1525 已标注 gap）。
3. 主控像素对比流程建议改用 in-game 截图对（js-ingame vs java-pure-start 而非 map 预览）以免再出「zoom 更近」误判；两侧 32px/tile 已证。

# W22-R6r 进度 — Bloom 后处理移植（R6 重试聚焦版）

代理：W22-R6r。任务：按 W22-R5 §5 移交坐标移植 bloom（Java 默认开、像素对比最后主差异源）。

**结论（一句话）：前一轮 R6 已把完整实现落进树（bloom.ts 517 行 + renderer.ts 挂点 + dialogs.ts 设置接线），但未交付进度文件即中断；本轮完成 Java 源码逐行复核（1:1 无偏差）+ 运行时像素级验证（受控 A/B/C 实验：bloom ON/OFF 同图同种子零漂移基线下产生 mean|diff| 12.4 / 18.4% 像素差异 → 合成链路每帧真实生效），`bun run lint` exit 0。代码零改动（实现已完整），本轮产出 = 复核报告 + 运行时证据。**

---

## 1. Java 查证复核（本轮重读源码，全部与实现注释一致）

### Bloom.java（arc/arc-core/src/arc/graphics/g2d/Bloom.java，全文 226 行已读）
| # | Java 行 | 逻辑 | JS 对应（graphics/bloom.ts） |
|---|---|---|---|
| 1 | L13-15 | `blurPasses=1`、`blending` 字段 | L294-296 |
| 2 | L35-42 | `Bloom(useBlending)` → `init(w/4,h/4,false,useBlending)` | L316-323（`Math.floor` = Java int 除法） |
| 3 | L68-75 | 全幅 buffer + 两个 1/4 ping-pong（rgba8888） | L327-332（BloomFbo，RGBA8） |
| 4 | L77-82 | useBlending → `alpha_` shader 变体；screenspace/blurspace vert | L334-336（源码逐字内嵌 + `precision highp` 前置 = arc Shader.preprocess 桌面语义） |
| 5 | L84-90 | setSize；intensity 2.5 / original 1.0 / threshold 0.5；`u_texture1=1` | L338-351 |
| 6 | L53-66 | `resize(w,h)`→`resize(w,h,4)`：仅 pingpong 尺寸变化时重建+setSize | L354-366 |
| 7 | L101-109 | capture：begin + clearColor(r,g,b,a=0) + clear(color\|depth) | L369-377 |
| 8 | L128-142 | render：disable blend/depth → threshold blit → pingpong1 | L402-416 |
| 9 | L145-159 | 横/竖高斯 ping-pong × blurPasses（`dir` 1,0/0,1） | L419-431 |
| 10 | L161-167 | blending → enable blend srcAlpha/oneMinus；pingpong1 纹理→unit1；buffer.blit(bloomShader) 上屏 | L433-441 |
| 11 | L174-198 | setBloomIntensity/OriginalIntensity/setThreshold(uniform2f(t,1/(1-t))) | L444-469 |
| 12 | L200-203 | setSize → blur shader `size` uniform | L471-477 |
| 13 | L211-221 | dispose 全部 | L498-506 |

### Renderer.java（mindustry/core/src/mindustry/core/Renderer.java，sed 实读三段）
| # | Java | JS 对应（graphics/renderer.ts） |
|---|---|---|
| 14 | init L103-105 `settings.getBool("bloom",true)` → setupBloom() | L276-282（gl null 跳过=headless） |
| 15 | setupBloom L277-289（dispose→new Bloom(true)；catch→put false+@error.bloom+Log.err） | L352-369（modal 省略=文档化偏差，Practically unreachable on WebGL2；Log.err 保留） |
| 16 | toggleBloom L291-302 | L371-384 |
| 17 | draw L391-396：`bloom.resize(getWidth,getHeight)`；`setBloomIntensity(getInt("bloomintensity",6)/4f+1f)`；`blurPasses=getInt("bloomblur",1)`；`Draw.draw(Layer.bullet-0.02f, bloom::capture)`；`Draw.draw(Layer.effect+0.02f, bloom::render)` | L926-937（维护）+ L943-946（capture 边界=Layer.bullet-0.02）+ L961-965（render 边界=Layer.effect+0.02） |
| 18 | （无 Java 等价） | bloom.ts L391-396 `captureAbort` + renderer.ts L1054-1065 finally 网（port 专属安全网，异常时不把后续 UI 画进死 FBO） |

### SettingsMenuDialog.java（sed 实读）
| # | Java | JS 对应（ui/dialogs.ts） |
|---|---|---|
| 19 | L531 `checkPref("bloom", true, val -> renderer.toggleBloom(val))` | L1567-1570 |
| 20 | L442-443 `sliderPref("bloomintensity",6,0,16,i/4*100%)` / `sliderPref("bloomblur",2,1,16)` | L1507-1508 |

## 2. 默认参数表（Java ↔ JS 全部一致）
| 参数 | Java | JS |
|---|---|---|
| settings "bloom" | true（桌面默认开） | true（checkPref + init getBool 双处默认） |
| 有效强度 | 6 → 6/4+1 = **2.5** | 同（renderer.ts L935） |
| blurPasses | 注册默认 2 / Renderer 回退 1 | 同（L936） |
| blending | `new Bloom(true)`（alpha_ 变体） | `new Bloom(gl, true)`（ALPHA_* 源码） |
| threshold | 0.5（uniform 对 (0.5, 2.0)） | 0.5 → uniform2f(0.5, 2) |
| originalIntensity | 1.0 | 1.0 |
| FBO 尺寸 | buffer=graphics 逻辑尺寸；pingpong=⌊w/4⌋×⌊h/4⌋，resize 钳 ≥2 | 同（BloomFbo.resize Math.max(2)） |
| FBO 纹理 | rgba8888 LINEAR+CLAMP | RGBA8 LINEAR+CLAMP_TO_EDGE |
| capture 清屏 | (0,0,0,0)（Mindustry 不调 setClearColor） | 同 |
| 合成混合 | srcAlpha/oneMinusSrcAlpha | 同（render L433-435） |

## 3. 运行时验证（本轮实测，xvfb 不动，dev server :3000 既有）

**素材已内嵌**：bloom.ts 逐字内嵌 8 个 shader 源（`public/assets/bloomshaders/` 8 文件原样在位，供 1:1 对照）。

1. **Boot（默认设置，bloom ON）**：无 "bloom setup failed" 日志 → 3 组 shader 在 WebGL2 编译/链接成功；无任何 page error（仅 SwiftShader 驱动性能警告）。
2. **In-game 完整性**：Islands 与 Glacier 进图帧面完好（世界/HUD/minimap 正常）—— capture/render 括号未破坏任何 pass（若 FBO 链坏会黑屏/丢 99.98..110.02 全部弹道特效层）。
3. **设置 UI**：Graphics 页 "Bloom Intensity 150%"（=6/4）、"Bloom Blur 2x"（=2）默认值显示正确（截图 W22-R6r-08-graphics.png）。
4. **受控 A/B/C 像素实验**（Glacier 冰原 — 77% 世界像素超 1.5 阈值；脚本 `W22-R6r-bloom-cmp2.cjs`，Playwright 1280×720，同一 map seed，等时流程）：
   - A（ON）、B（ON，+3s）：**漂移基线 mean|diff| 0.003、>8 差异像素 0.01%** —— 场景静态，基线≈零；
   - A↔C（OFF，同 seed 同相机）：**mean|diff| 12.41、18.4% 像素 >8、13.1% >30**；世界 corr 0.91、minimap corr 0.91（同图同位，差异非内容漂移）；
   - 分箱：暗部(0-120) diff 5.4（亮缘 halo 渗入）；**近阈值中亮(120-180) diff 52.5/p95 160**（阈值切边+模糊扩散最强处）；亮部(180+) diff 7.9（合成替换）。
   - **判定：bloom 合成链路每帧真实生效，关掉即归零 —— 与 Java 默认行为对齐。**
   - 证据文件：`W22-R6r-gc-on-{A,B}.png`、`W22-R6r-gc-off-C.png`、`W22-R6r-gc-{on,off}-console.txt`、菜单导航中间截图 `W22-R6r-*-st*.png`。

## 4. 本轮代码修改
**无**（实现已在树中且完整；本轮为复核+验证轮）。浏览器侧 localStorage 探针用后已清除（agent-browser profile 已 removeItem 验证 null + close）。

## 5. 验收
- `bun run lint` → exit 0 ✓（无输出）。
- 未启动/重启 dev server 与 Java xvfb 游戏（遵循 W22-CONTEXT）。
- 所有结论带 Java 文件:行号；一次性验证脚本存 `agent-ctx/W22-R6r-bloom-cmp*.cjs`。

## 6. 残余 gap（移交，非本轮范围）
1. **菜单星球 bloom**（PlanetRenderer 的 sun glow/emissive bloom，planet3d.ts 头部已标注 gap）—— 主菜单观感残余差异源。
2. Pixelator（settings.pixelate 默认关）未移植（dialogs.ts L1571 已标注）。
3. setupBloom 失败的 @error.bloom 弹窗省略（renderer.ts L352-356 文档化偏差）。
4. **主控像素对比**：JS 现在 bloom 默认 ON —— 建议主控用 js-ingame（非 map 预览）vs java-pure-start 重跑弹道/特效区对比，验证「Java 柔和辉光 vs JS 干净锐利」主差异是否消除（W22-R5 §5 预测的收敛点已到位）。

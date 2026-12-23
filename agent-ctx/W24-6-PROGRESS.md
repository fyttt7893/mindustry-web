# W24-6 — Issue 3.1「MindustryX 水渲染黑块」定性报告

**结论：未发现任何真实水渲染缺陷。所谓"黑块"= Java v160.8 完全一致的静态战争迷雾（staticFog）行为 + HUD 背景条。判定为「Java 一致，无需修复」，证据如下。**

## 一、复现矩阵（真实浏览器，`?mdtx=true`，每格截图存证 agent-ctx/W24-6-*.png）

| 组合 | 地图 | 截图 | 水表现 | 全屏像素统计(160x90灰) |
|---|---|---|---|---|
| mdtx 开 + 动态水开 | caldera | W24-6-10-caldera-mdtx-base.png | ✅ 蓝色正常 | mean 124.9 / dark 2.9% |
| mdtx blockRenderLevel=0 + renderSort=true | caldera | W24-6-11-mdtx-l0-sort.png | ✅ 正常（建筑隐藏为预期） | mean 122.0 / dark 5.8% |
| mdtx + animatedwater=false | caldera | W24-6-12-water-static.png | ✅ 正常（直绘 mesh 路径） | mean 125.0 / dark 2.8% |
| mdtx + animatedwater=true | caldera | W24-6-13-water-anim.png | ✅ 正常（FBO 着色路径） | mean 124.9 / dark 2.9% |
| mdtx + 缩放拉到最小（远视野） | caldera | W24-6-14-zoommin.png | ✅ 蓝色水域正常；唯一黑色 = 小地图左上未探索迷雾 + HUD 顶栏 | VLM 独立判读确认 |
| mdtx + archipelago（重水图） | archipelago | W24-t30-archip.png（主控） | ✅ 全水域紫灰蓝正常 | — |
| mdtx + caldera @1280x577 | caldera | W24-t28-mdtx-water.png（主控） | ✅ 深蓝水 + 边缘过渡带正常 | — |

补充：主控早期还做了 animatedwater 开/关的右侧水域裁剪亮度对比（123.0 vs 117.8，动态水着色差异属正常 shader 行为）。控制台无任何 shader/WebGL 报错。

## 二、"黑块"的 Java 权威定性（v160.8 源码行号）

1. **Rules.java L201-203**：`public boolean fog = false;`（默认关闭动态迷雾）+ `public boolean staticFog = true;`（**默认开启静态迷雾**）。caldera/serpulo 战役图规则即如此——浏览器实测 `state.rules` = `{staticFog:true, fog:false}`，与 Java 默认一致。
2. **FogRenderer.java L83-86**：`staticFog.begin(Color.black)` —— 静态迷雾缓冲未探索区域 = **黑色**；L99-102 scissor 留 1px 黑边。
3. **FogRenderer.java L115-120**：`Draw.color(state.rules.staticColor, 1f); Draw.fbo(staticFog.getTexture(), ...)` —— 静态迷雾以 staticColor(黑)全 alpha 盖在未探索瓦片上 → 屏幕边缘/小地图未探索区呈现**黑色块**。
4. 端口实现 1:1：`src/game/mindustry/graphics/fogrenderer.ts` L470-530 区段逐行对照 Java L44-122（dynamicFog.begin(BLACK)、ScissorStack 1px 边、static 事件、Shaders.fog 双 fbo blit、`drawMinimapStaticQuad` 的 packColor(0,0,0,1) 黑 quad）——已核对一致。
5. 运行时实测旁证：caldera 900x700 视口时屏幕右/下边缘的黑块区域 = 相机视野边缘的未探索地图；小地图同区域亦黑（同一 staticFog 缓冲）。**不是**水体。

## 三、水渲染管线本身的双路径验证

`blockrenderer.ts`（CacheLayer water/mud/tar/slag/arkycite/cryofluid 六种液体 shader，WATER_FRAG 等逐字移植 v160.8 assets/shaders/*.frag）：
- FBO + 着色路径（animatedwater=true，默认）：实测正常（W24-6-13）。
- 直绘 mesh 路径（animatedwater=false）：实测正常（W24-6-12）。
- WebGL 状态：`renderer.blocks.gl` 上下文在位、`inited=true`、stats cacheQuads=48155；console 零 shader 报错。

## 四、与用户报告的关系

用户在真实环境看到的"水渲染黑块"最可能 = 屏幕边缘的 staticFog 黑区（或小地图未探索区）被误判为水损坏；Java v160.8 桌面版在同一地图同一视野**同样显示这些黑块**（同一 Rules 默认 + 同一 FogRenderer 行为）。若用户指的是其它特定位置/条件，当前 7 组复现矩阵均未出现"水体变黑方块"现象。

## 五、遗留

- 若后续真实用户仍能在特定地图/操作复现"水变黑块"，优先排查 blockrenderer.ts 的 effectBuffer FBO 在**对话框打开期间**的残留状态（Java Renderer.java L41/L318 effectBuffer 生命周期），本轮无复现未动。
- lint：本轮未改代码，`bun run lint` 无新增（见 W24-1/2/4/5 各自报告）。

（主控直办 —— 因子代理启动接口持续超时，本任务由主控在真实浏览器 + Java 源码双重验证下完成）

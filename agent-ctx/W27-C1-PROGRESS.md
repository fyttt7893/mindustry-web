# W27-C1 PROGRESS — 渲染类 4 项空转设置接线（Task: W27 Issue 4 / P1）

**Agent**: W27-C1 · 轮次预算 ≤100 · 浏览器锁禁用（代码级验证，主控统一浏览器验收）

## 上游调研（已完成）

| # | 键 | 上游定义 | 上游读值/生效点 |
|---|---|---|---|
| 1 | `gameUI.deadOverlay` | RenderExt.java L71 CheckPref (默认 off) | **patch 0026** OverlayRenderer.drawBottom L82 `if(player.dead()) return;` / drawTop L159 `!dead()→drawTop` / L162 dead return；DesktopInput L506 dead 时 pollInputPlayer |
| 2 | `block.hiddenItemTransparency` | RenderExt.java L75 SliderPref 0..100 step2 默认 0（init L120 每帧读入 `hiddenItemTransparency` int） | **patch 0014** ItemBridge.java draw（桥内 items 栈叠）/ BufferedItemBridge.draw（buffer 物品沿桥移动）/ Junction.draw（四向 buffer 物品）/ Router.draw（lastItem 在途 + 回流提示红框色）——全部 `Draw.z(Layer.power+0.1f)` + `alpha=v/100` |
| 3 | `entityRender.payloadPreview` | RenderExt.java L61 CheckPref (默认 off) | RenderExt.draw **L172** `if(payloadPreview.get()) PayloadDropHint.draw(player)` → PayloadDropHint.java：载荷单位 drop 预览 + 站立处 pick 预览（`Draw.z(Layer.flyingUnit+0.1)`，accent 0.6 alpha + 旋转 square 框） |
| 4 | `block.rotateCanvas` | LogicExt.java L34 CheckPref (默认 off) | **patch 0058** InputHandler.rotatePlans/flipPlans：plan.block instanceof CanvasBlock 时把 plan.config(byte[]) 像素位数据随蓝图旋转/翻转（makePixmap→rotate→packPixmap） |

## JS 端接线点决定

| # | JS 文件 | 说明 |
|---|---|---|
| 1 | `mods/mdtx/renderext.ts`（deadOverlay 批次 3 续写） | 端口把 OverlayRenderer 各半折叠进 InputHandlerImpl.drawOverlays 单方法（inputhandler.ts L4917）→ 按 renderext.ts 集成模型 wrap `control.input.drawOverlays`：pref ON=保持端口现行"死亡时照画"（=上游 deadOverlay 语义）；pref OFF=复现 vanilla 死亡跳过。**inputhandler.ts 不改**（A3 代理文件域） |
| 2 | `world/blocks/distribution.ts`（ItemBridgeBuild/BufferedItemBridgeBuild/JunctionBuild/RouterBuild draw） | **上游 1:1**：bridge/junction/router 内部物品渲染。注：任务简报猜的 blockinv.ts 与上游语义不符（上游=带桥/交叉器内物品，bundle: 带桥/交叉器内物品的不透明度）——按"1:1 对照上游"要求走 distribution.ts，已在 FINAL 说明偏差 |
| 3 | `mods/mdtx/payloadhint.ts`（新文件，对应上游 mindustryX/features/draw/PayloadDropHint.java） | 端口无 PayloadComp 单位载荷系统→dropHint/单位拾取分支不可达；保留 pickHint 建筑分支（玩家单位立于载荷建筑上→预览内部 payload 图形），从 renderext draw pass 挂 renderer.drawOverlays（上游 RenderExt.draw L172 挂 Trigger.draw） |
| 4 | `mods/mdtx/rotatecanvas.ts`（新文件，上游 LogicExt.rotateCanvas 的 rotatePlans/flipPlans 接线） | wrap `control.input.rotatePlans/flipPlans`（0058 patch 的 JS 等价物）：对 canvasSize 鸭 typedef + Uint8Array config 的 plan 做位数据旋转/翻转。诚实限制：端口 CanvasBlock 行为未移植（apply.ts gap），config 无游戏内来源；.msch 导入的 canvas 蓝图 byte[] config 会真实过该管线（k:14→Uint8Array） |

## 状态

- [x] 上游 4 项源码定位（行号见上表）
- [x] JS 渲染管线调研（renderer z-queue / blockrenderer under pass / drawOverlays 注册顺序）
- [ ] hiddenItemTransparency → distribution.ts 4 个 draw
- [ ] payloadPreview → payloadhint.ts 新文件
- [ ] deadOverlay → renderext.ts wrapper
- [ ] rotateCanvas → rotatecanvas.ts 新文件 + index.ts 挂载
- [ ] tsc/lint 双 0
- [ ] agent-ctx/W27-C1-FINAL.md（含主控浏览器验证步骤）

## 文件域纪律自查

- 只改：distribution.ts（本 feature 渲染文件）、renderext.ts/payloadhint.ts/rotatecanvas.ts/index.ts（mods/mdtx/**——renderext 原批次归属本代理域的延续）
- 不碰：settings.ts（共享禁改）、inputhandler.ts（A3 域）、hud.ts（A3/C4 域）、blockinv.ts（C4 域）

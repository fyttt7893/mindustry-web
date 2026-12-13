# W22-M3 进度 — Issue 1（部分）：MindustryX 移动端无法拖动悬浮窗口

任务：手机端 `?mdtx=true` 的 OverlayUI 悬浮窗口触摸拖不动（桌面鼠标正常）。
结论：**已修复**。根因不在 mdtx 层，而在 Web 输入层的指针编号语义 —— 触摸手指在
mobile 模式下从未拿到过 pointer 0，导致所有 `Core.app.isMobile && pointer != 0`
式守卫（Java 里 mobile 下的“第一根手指”）对触摸永远不成立。

---

## 1. MindustryX 原版查证（TinyLake/MindustryX，Kotlin/Arc scene2d，非 DOM 注入）

注：任务描述假设 MindustryX 是“JS 注入式 UI”；实际查证 `/home/z/mindustry-ref/mindustryx`
是 **Kotlin/Java 客户端 mod**（Arc scene2d），拖动走 Arc 的统一 touch 管线，没有
mousedown/mousemove DOM 概念 —— Arc 中鼠标与触摸走**同一条** `touchDown/touchDragged/touchUp`
管线，所以原版“触摸拖动”不需要任何额外映射。

### 1.1 悬浮窗口拖动实现 —— `src/mindustryX/features/ui/OverlayUI.kt`
- **L128-152 `Window.DragListener : InputListener`**（拖窗口本体）：
  ```kotlin
  override fun touchDown(event, x, y, pointer, button): Boolean {
      if (Core.app.isMobile && pointer != 0) return false     // L131-132
      offset.set(event.stageX, event.stageY).sub(this@Window.x, this@Window.y)  // L133
      state = State.Dragging
      toFront()                                                // L136
      return true
  }
  override fun touchDragged(event, x, y, pointer) {
      if (Core.app.isMobile && pointer != 0) return           // L141
      setPosition(event.stageX - offset.x, event.stageY - offset.y)            // L142
      applyScale(); keepInStage(); unapplyScale()
  }
  override fun touchUp(event, x, y, pointer, button) {
      if (Core.app.isMobile && pointer != 0) return           // L149
      state = State.EndDrag                                    // L150
  }
  ```
- **L336-337**：拖动手柄 = 窗口 header 表格（`header.touchable = Touchable.enabled;
  header.addListener(DragListener())`）。
- **L297-303 `act()` "Save Drag Result"**：`State.EndDrag → Stable` 时持久化窗口中心
  `Vec2(getX(Align.center), getY(Align.center))`（+吸附约束，本移植未移植吸附）。
- **L154-203 ResizeListener / L205-228 FixedResizeListener**：同 touchDown/Dragged/Up
  形式的窗口改尺寸（本移植明确不移植 resize/scale —— 见 overlayui.ts 头部 Deviations）。
- **L581-585 registerWindow**；窗口注册清单见 `src/mindustryX/features/UIExtKt.kt`
  **L29-65**：debug、auxiliaryTools、quickTool、mappingTool、advanceBuildTool、
  teamsStats、coreItems、waveInfo、controlGroup、markAndShare、replay +
  `ui/BroadOverlay.kt L30` broadOverlay。**全部走同一个 DragListener**（header）。

### 1.2 为什么原版触摸能拖：Arc 的指针语义（证据链）
- `arc-core/src/arc/scene/Scene.java` **L25** `class Scene implements InputProcessor`
  —— 场景 UI 通过统一 `touchDown(screenX, screenY, pointer, button)` /
  `touchDragged(...)` / `touchUp(...)` 接收**鼠标与触摸**。
- Android 后端 `arc/backends/backend-android/…/AndroidInput.java`：
  - **L288-302 processEvents()**：`MotionEvent` 的 `TOUCH_DOWN/TOUCH_UP/TOUCH_DRAGGED`
    全部派发给 `processor.touchDown(e.x, e.y, e.pointer, e.button)` 等 —— 触摸与
    鼠标同一管线；
  - **L351-360 onTouch DOWN**：`realPointerIndex = input.getFreePointerIndex()`；
  - **L720-724 getFreePointerIndex()**：`for(i=0; i<len; i++) if(realId[i]==-1) return i;`
    —— **从 0 起的最低空闲槽位**。手机上第一根手指 = **pointer 0**。
- `arc-core/src/arc/scene/Element.java` **L207-229 `dragged()`**：
  `if (Core.app.isMobile() && pointer != 0) return`（L213/L222）—— mobile 下只允许
  第一根手指拖（第二根手指 pointer 1 不拖，防多指抢窗）。
- 因此原版手机端：第一根手指 = pointer 0 → `DragListener` 的 `pointer != 0` 守卫通过
  → 可拖窗。桌面端：鼠标 = pointer 0（`SdlInput.java L61` `queue.touchDown(x, y, 0, key)`）
  → 同一守卫通过 → 可拖。**同一套代码，两种输入天然等价。**

### 1.3 移动端坐标换算
- `event.stageX/stageY` 是**场景坐标**（Scene.java L276-277/L304-305 由
  `screenToStageCoordinates` 得到）；窗口位置 = `setPosition(stageX - offset.x,
  stageY - offset.y)` —— 抓取时记录 `offset = (stageX0 - win.x, stageY0 - win.y)`，
  移动时窗口跟着手指/鼠标平移（绝对定位，非增量）。

## 2. JS 移植端根因（本仓库）
- 输入层 `src/game/arc/input/input.ts`（W19-B3 R10）曾把**触摸手指编号固定为
  最低空闲 ≥ 1**（鼠标独占 0 —— SDL 桌面语义）。GestureDetector 腿自己做了
  web→detector 的 0 起重编号（gesturedetector.ts L37-42/L631-640），**但 Scene 腿没有**
  —— Scene/`Element.dragged`/mdtx 看到的触摸指针永远 ≥ 1。
- `src/game/arc/scene/element.ts` **L507/L512**（`Element.dragged` 守卫，1:1 于
  Element.java L213/L222）与 mdtx 旧实现的同款守卫：mobile && `pointer !== 0` → 触摸
  （≥1）全被挡掉 → **手机上窗口拖不动**；桌面鼠标（0）正常 —— 与 Issue 现象完全吻合。
- 附带发现（顺带修复）：旧 mdtx 拖动是 `header.dragged(…)` + 一个**只实现 touchUp 的
  独立 listener**；scene 的 touchFocus 只跟随 `touchDown` 返回 true 的 listener
  （element.ts notify L479-481，Scene.java L484-485 同），所以那个 touchUp listener
  **永远收不到 touchUp** —— 拖动结束的中心点持久化在桌面端也从未生效（dragging 永真，
  窗口不再回中，cx/cy 不落盘）。

## 3. 代码修改清单（2 个文件，已过 lint/type-parse；auto-backup 已快照）

### 3.1 `src/game/arc/input/input.ts` —— 根因修复（Arc-Android 指针语义 1:1）
- `acquirePointerIndex()`：**mobile 模式（`__mindustryMobile__` 启动全局，等价
  Core.app.isMobile()）下触摸手指从 0 起取最低空闲索引** —— 即
  AndroidInput.getFreePointerIndex() L720-724 的 web 对应物；desktop 保持旧的 ≥1
  （鼠标钉死 0，SDL 桌面语义）。效果：手机上第一根手指 = pointer 0，第二根 = 1，
  释放后复用 —— 与 Android 完全一致。
- 新增 `touchPointerIds` 集合跟踪触摸型 pid；mobile 模式下手指先占 0、后到鼠标把 0
  抢回时（罕见混合设备），给被逐出的手指补发一条合成 `TouchUp`（释放 scene
  touchFocus / 按键态；它后续真实 pointerup 因查不到索引而被丢弃，不双发）。
- `releasePointerIndex()` / `resetState()` 同步清理 `touchPointerIds`。
- drain() 的 KeyboardDevice 按键态注释更新（KeyboardDevice.java L52-61：down 任意指针
  注入、up 仅 pointer 0 释放）：mobile 第一指 = 0 → 注入/释放对称（Android 同款），
  无 W14-R4“射击卡死”风险（pointerup/pointercancel 都会发 TouchUp、blur 会重置）；
  桌面触摸 ≥1 不注入，行为不变。
- **影响面核对**：mobile 模式下唯一消费 mouseLeft 按键态的 DesktopInput 链在
  InputHandlerImpl.update() L771-774 处 early-return（mobile 走 MobileInput）；
  MobileInput/GestureDetector 不读按键态 → 无游戏性副作用。桌面模式路径逐字节不变
  （start=1、触摸驱逐分支不可达）。
- **bonus**：vanilla 的 `Element.dragged` 消费者（PlanetDialog 拖转、TechTree 视图）
  在手机上从此可拖（Android 原生行为），无需改动它们。

### 3.2 `src/game/mods/mdtx/overlayui.ts` —— DragListener 重写为 Java 1:1 形式
- 删除 `header.dragged(dx,dy)` + 独立 touchUp listener；改为**单一 InputListener**，
  逐行对应 OverlayUI.kt L129-152：
  - `touchDown`：mobile `pointer !== 0` 守卫；`grab = (stageX,stageY) − (win.x,win.y)`
    （L133）；`dragging = true`（State.Dragging）；`toFront()`（L136）；**返回 true**
    （拿到 scene touchFocus，touchUp 从此能收到）；
  - `touchDragged`：同守卫；`setPosition(stageX − grabX, stageY − grabY)` +
    `keepInStage()`（L142-145；applyScale/unapplyScale 随未移植的窗口缩放一并省略）；
  - `touchUp`：同守卫；`endDrag = true`（State.EndDrag）。
- `OverlayWindow`：`dragging`/`endDrag` 双状态（State.Stable/Dragging/EndDrag）；
  `act()` 末尾新增 **L297-303 "Save Drag Result"**：EndDrag→Stable，持久化中心
  `getX/getY(Align.center)` 落盘 appSettings —— 桌面 & 触摸共用（修复了旧实现
  “拖动结束永不持久化”的隐藏 bug）。
- 桌面鼠标路径与触摸路径**共用同一个 listener、同一个 setPosition 移动函数** —— 即
  任务要求的“统一走同一 move(dx,dy) 更新函数”（此处为 Java 原版的绝对定位形态）。

## 4. mdtx 可拖动窗口覆盖清单（本移植注册的全部 OverlayWindow，共用同一 DragListener）

| 窗口 | 注册处（index.ts） | 上游对应（UIExtKt.kt L29-65） | 触摸拖动 |
|---|---|---|---|
| quickTool | L87 | NewToolTable（L31-35） | ✅ |
| mappingTool | L88 | AdvanceToolTable（L36） | ✅ |
| coreItems | L89-92 | UIExt.coreItems（L41-46） | ✅ |
| waveInfo | L93 | WaveInfoDisplay（L47-50） | ✅ |

- 4 个窗口全部经 `registerWindow()` → `OverlayWindow` → `rebuild()` 的 header
  DragListener，一处修复全覆盖；rg 复核 mdtx 目录无其它 `dragged(`/拖动实现。
- 浮动面板（`showFloatPanel`/窗口设置面板/添加面板）上游本身**不可拖**（定位于鼠标处、
  移出即关，UIExtKt.kt L72-97）—— 保持一致，无触摸拖动需求。
- 窗口 resize 手柄（ResizeListener/FixedResizeListener）与窗口 scale、AdsorptionSystem
  吸附为**已声明未移植**（overlayui.ts 头部 Deviations）—— 不在本 issue 范围（上游手机端
  resize 也仅 pointer 0 可用）。

## 5. 事件绑定细节（任务要求的 touchstart/touchmove/touchend 映射方式说明）

本项目 UI 是 canvas scene（无 DOM 窗口节点），DOM 触摸统一走 **Pointer Events**：
- 绑定：`canvas.addEventListener('pointerdown/pointermove/pointerup/pointercancel',
  …)`（input.ts attach L615-618）；`pointerType === 'touch'` 即触摸 —— 事件映射为
  `TouchDown/TouchDragged/TouchUp` 队列 → Scene（=Arc InputProcessor 管线）→
  DragListener，与鼠标同路。
- **preventDefault**：`onPointerDown` 内 `e.preventDefault()`（L521）阻断触摸引发的
  兼容鼠标事件/聚焦；`wheel` 用 `{ passive: false }`（L619）以便 `preventDefault()`。
- **页面滚动/双击缩放**：canvas 已有 `touch-action: none`（src/app/page.tsx L134）
  —— 浏览器不再把触摸升级为滚动手势，`pointercancel` 不会中途打断拖动；
  `pointercancel` 若仍到来则按 touchUp 处理（结束拖动，同 Android ACTION_CANCEL）。
- 多指：mobile 守卫 `pointer !== 0` 只让第一根手指拖窗（Java 原版行为）；第二指
  落在游戏区仍走 GestureDetector（pinch-zoom 等）不受影响。
- 触摸坐标：`e.clientX/Y − canvas rect` → canvas CSS 像素 = Scene 舞台坐标
  （input.ts localCoords L821-826）—— 与 `event.stageX/stageY` 同一空间，直接进入
  `setPosition(stageX − grabX, stageY − grabY)`。

## 6. 验收证据
- `bun run lint`：**通过**（exit 0）。
- `bunx esbuild` 语法/模块解析：两个改动文件均通过（typecheck 全仓 tsc 在沙盒内 OOM
  被 SIGKILL，属环境限制，非本改动问题）。
- 代码级追踪（无浏览器可用的环境，静态核对）：mobile 单指按 header → Scene.touchDown
  （pointer 0, mouseLeft）→ DragListener.touchDown 返回 true → addTouchFocus →
  touchDragged 经 focus 派发 → setPosition 跟手 → touchUp → EndDrag → act() 持久化中心。
  桌面鼠标路径完全相同（pointer 0）。

## 7. 测试建议（QA / 主控）
- 桌面 Chrome DevTools 触摸仿真：`?mdtx=true&device=mobile`，开 OverlayUI（左边齿轮
  或 Z 键）→ 拖 quickTool/coreItems 等窗口 header；松手后刷新页面，窗口应停在松手位置
  （中心已持久化 —— 这也是桌面旧版缺失的行为）。
- 真机：同 URL；两指场景第二指不拖窗（拖不动=预期，防多指抢窗）。
- 回归：`?device=mobile` 不带 mdtx —— MobileInput 手势（tap/长按/双击/双指缩放）与
  按钮（ClickListener）行为应不变；`?device=desktop` 桌面鼠标拖动/右键/滚轮不变。

## 8. 待办 / 未完成
- 无（本 issue 范围内全部完成）。ResizeListener/FixedResizeListener（窗口改尺寸）、
  窗口 scale、AdsorptionSystem 吸附线仍为既声明的未移植项（独立任务）。
- 已知罕见混合场景（手机 + 蓝牙鼠标同时用）：手指先按住、鼠标再按下时手指被鼠标逐出
  pointer 0 —— 已用合成 TouchUp 收尾；与 Android（鼠标会另占 realId 槽）行为略有差异，
  属端口既定的“鼠标钉 0”桌面不变式所限，已注释说明。

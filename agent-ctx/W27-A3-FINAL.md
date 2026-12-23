# W27-A3 FINAL — ESC 双触发偏差修复（keyTap gate 1:1 对齐 Java）

状态：**修复完成**（1 行 gate 条件 + 注释论证落盘 `src/game/mindustry/ui/hud.ts` L1147-L1177）。
代码级实证完成（离线 harness 复现 + 修复对照）；浏览器验收待主控执行（步骤见 §5）。

---

## 1. 根因（一句话）

JS 移植把 Java `Control.java` **L749** 的 `else if(!ui.paused.isShown() && !scene.hasDialog())` 移植成
`else if(!scene.hasDialog())`（hud.ts L1147），**丢掉了 `!ui.paused.isShown()` 项**——这正是 hide-fade 窗口内
唯一的护栏：`Dialog.hide()` 同步把 keyboard/scroll focus 还原为 null，而 `scene.hasDialog()` 是
**focus 驱动**的，于是 hide 执行的瞬间 hasDialog() 读 false（此时对话框其实还在场景里淡出 0.1s、
`isShown()` 仍为 true）。快速连按时，closeOnBack 投递的 hide（`Core.app.post`）在 webapp 帧首执行，
同帧稍后 drain 的下一个 ESC 沿读 `keyTap=true && hasDialog=false` → **同帧"关+开"**，净效果 = 菜单卡 OPEN。

## 2. Java 对照表（行号级，全部实读源码）

| # | Java 源（文件:行） | 语义 | JS 端口对应 | 状态 |
|---|---|---|---|---|
| 1 | `core/src/mindustry/core/Control.java` **L746-755** | ESC 唯一 gate：`keyTap(Binding.menu) && !ui.restart.isShown() && !ui.minimapfrag.shown()`；内层 L747-748 chatfrag 分支；**L749 `else if(!ui.paused.isShown() && !scene.hasDialog())`**；L750-753 `ui.paused.show()` + `state.set(paused)`（`!net.active() && !state.rules.pauseDisabled`） | hud.ts L1144-1176（HUD fragment cont.update，1:1 移植点；inputhandler.ts 无 ESC 分支 = Java DesktopInput 无 ESC 取消，正确） | **L749 的 `!ui.paused.isShown()` 项缺失 → 本次修复** |
| 2 | `core/src/mindustry/ui/dialogs/PausedDialog.java` L48 `addCloseListener()` | ESC 关闭由 BaseDialog 的 closeOnBack 监听承担（不是 Control gate） | dialogs.ts L2644 `this.addCloseListener()` → dialog.ts L344-355 `closeOnBack()` → `Core.app.post(hide)` | 一致 ✓ |
| 3 | `arc/scene/ui/Dialog.java` **L462-469** `closeOnBack` | `keyDown(escape) → Core.app.post(this::hide)` — **hide 投递到下一帧** | dialog.ts L344-355（`Core.app.post(() => self.hide())`） | 一致 ✓ |
| 4 | `arc/scene/ui/Dialog.java` **L526-545** `hide(Action)` | L527 fire VisibilityEvent(true)；**L532-538 focus 还原为 previousKeyboardFocus（可为 null）**；L540-542 `addCaptureListener(ignoreTouchDown)` + `addAction(sequence(fadeOut, removeListener(ignoreTouchDown,true), remove()))` — 淡出期间**留在场景**，`isShown()`=true 直到 remove | dialog.ts L402-437（同构）；W26-A 已补 L210 淡出完成先摘 ignoreTouchDown | 一致 ✓ |
| 5 | `arc/scene/Scene.java` **L112-114** `hasDialog()` | `getScrollFocus() instanceof Dialog \|\| (getKeyboardFocus()!=null && isDescendantOf(Dialog))` — **focus 驱动，非 in-scene 驱动** | scene.ts L96-106（逐字一致） | 一致 ✓ |
| 6 | `arc/input/KeyboardDevice.java` **L11-17 postUpdate / L25-27 isTapped / L38-42 keyDown** | keyTap = justPressed，帧尾 postUpdate 清零 → **一沿一帧一次转换** | input.ts L457-458 justPressed、L674 keyTap、L711-717 update（帧首清零再 drain）— 单帧沿窗口等价 | 一致 ✓ |
| 7 | `arc/backends/backend-sdl/.../SdlApplication.java` **L184-224 主循环** | 帧序：L190-211 事件入队 → **L214 `input.update()`(分发) → L217 listener.update（Control gate + UI.update=scene.act+draw）→ L219 `runnables.run()`（posted hide 在帧尾执行）→ L222 `input.postUpdate()`（清沿）** | webapp.ts L87-114：posts 在**帧首**（L99-108）先于 input.update 执行 — 与 Java 帧序倒置 | 顺序差异（见 §3 决策） |
| 8 | `core/UI.java` L132-133 | `Dialog.setShowAction(fadeIn 0.1f)` / `setHideAction(fadeOut 0.1f)` — 淡出窗口 100ms | dialog.ts L73 `fadeDuration = 0.1` | 一致 ✓ |
| 9 | `arc/scene/ui/Dialog.java` **L288-302** `draw()` | keyboardFocus==null 时把焦点还给 root 顶层 Dialog（淡出期间每帧 draw 恢复焦点） | dialog.ts L218-232（同构） | 一致 ✓ |

（Arc 源码按 Mindustry-160.8 的 submodule pin 克隆：`github.com/Anuken/Arc @ 2eacaa10`，本地 `/tmp/arc-src`；
Mindustry core 源在 `/home/z/mindustry-ref/Mindustry-160.8/`。）

## 3. 修复

`src/game/mindustry/ui/hud.ts` L1147（唯一改动）：

```diff
-          } else if (!(Core.scene?.hasDialog() ?? false)) {
+          } else if (!UI.paused.isShown() && !(Core.scene?.hasDialog() ?? false)) {
```

**1:1 等价性论证（写入代码注释 L1148-1171）**：
- 项来源即 Java `Control.java` L749 的 `!ui.paused.isShown()`；`UI.paused.isShown()`（dialog.ts L357
  `getScene() != null`）与 Java `Dialog.isShown()`（arc Dialog.java L471-473）同构。
- 为什么需要它：`closeOnBack` 投递的 hide 在 webapp **帧首**执行（webapp.ts L99-108 posts 先于
  input.update），hide 立刻把 focus 还原为 null（arc Dialog.java L532-538 = dialog.ts L417-425），
  `hasDialog()`（focus 驱动，arc Scene.java L112-114）瞬时读 false；而对话框仍 in-scene 淡出 100ms
  （arc Dialog.java L540-542；UI.java L133 fadeOut 0.1f）。同帧稍后 drain 的新 ESC 沿若只看
  hasDialog()，就会把"刚要关的菜单"原地重开（W26 观测：关对话框同帧 pause menu 也打开）。
- Java 为什么不发生：Java 主循环 runnables 在 listener.update **之后**执行（SdlApplication.java
  L217→L219），且 L222 postUpdate 当帧清沿——一次按键沿只存在于一个 gate 帧内；即便新沿在淡出窗口
  落入 gate（Java 帧序下同样可能 hasDialog()==false），L749 的 `!ui.paused.isShown()` 把它挡住。
  补上该项后，两种帧序下的最终状态一致（§4 实证）。
- **一沿一帧一次转换**：ESC 开 → pause menu shown；ESC 关 → 只走 closeOnBack（posted hide），
  gate 因 `!paused.isShown()` 对"已显示的 pause menu"恒 false——gate 只开不关，关闭完全由
  closeOnBack 承担（Java 同构：PausedDialog.java L48）。

**不改动 webapp 帧序的理由**：posts 帧首 vs 帧尾的差异已被该 gate 项补齐（§4 jsfix 模式与 java
参照最终状态一致）；全局改 posts 执行时机会影响所有 `Core.app.post` 调用点的帧相位
（updateScrollFocus、rebuild、checkMargin 等），风险不成比例。input.ts / dialog.ts / inputhandler.ts
经 §2 对照确认**语义已 1:1，零改动**。

## 4. 代码级实证（离线 harness，`agent-ctx/tmp-w27a3/`）

用**真实端口类**（WebInput 事件队列+keyTap 沿、Scene keyDown 分发/focus/hasDialog、Dialog
show/hide/closeOnBack 淡出）+ webapp.ts 逐字帧序 + hud gate 逐字代码搭的 harness：

| 场景 | 旧 gate（无 isShown） | **修复后 gate** | Java 参照（SdlApplication 帧序+全 gate） |
|---|---|---|---|
| 250ms×10 @60fps（sim.ts / sim-fixed.ts） | 正确交替 CLOSED | 正确交替 CLOSED ✓ | 正确交替 |
| 250ms×10 @ 节流 rAF（500ms 帧，每帧 2 沿；sim4.ts） | **卡 OPEN（复现主控 bug）** | **CLOSED ✓** | CLOSED ✓ |

sim4 帧级痕迹（js 模式）：frame#3 里 posts 先跑 hide（focus→null）→ 同帧 drain 的 ESC 沿在
gate 处 `keyTap=true && hasDialog=false` → 同帧 show() 重开 —— 正是 W26 观测的"关对话框同帧
pause menu 也打开"；jsfix 模式同一帧被 `!paused.isShown()` 拦下，淡出完成后正常移除。

## 5. 主控浏览器验证步骤（验收）

> 探针沿用 W26-BRIEF §游戏状态探针（`window.__game`）。截图存 `/tmp/w27a3-ops/`。

1. **进入游戏**：
   `agent-browser open http://localhost:3000` → `wait --load networkidle; sleep 8` →
   `agent-browser eval "window.__game.startGame(null,{}) ? 'STARTED':'FAIL'"; sleep 12`
   确认 `g.state.isGame` 为 true。
2. **快速连按 250ms ×10（本轮 bug 场景）**：逐次
   `agent-browser keydown Escape; agent-browser keyup Escape; sleep 0.25`（重复 10 次），
   每按 1 次后立刻读：
   `agent-browser eval "(() => { const s=window.__game.Core.scene; const p=window.__game.UI.paused; return JSON.stringify({hasDialog:s.hasDialog(), pausedShown:p.isShown(), paused:window.__game.state.isPaused}); })()"`
   期望：**交替**（奇数次 true / 偶数次 false，paused 同步）；第 10 次后
   `pausedShown=false`。连按期间注意帧率（若页面节流，正是本 bug 触发条件——修复前后对比最有说服力）。
3. **600ms 逐次 ×6**：同上但 `sleep 0.6` — 期望同样正确交替、无卡死/无穿透（菜单开着时 WASD 不动是
   正常暂停，菜单关掉后 WASD 恢复）。
4. **回归红线 A（W26-A 输入冻结）**：开 pause 菜单 → 关掉 →
   `agent-browser keydown w; sleep 2; agent-browser keyup w` → 读
   `(() => { const u=window.__game.control.player.unit; return JSON.stringify({px:u.x.toFixed(2),py:u.y.toFixed(2)}); })()`
   两次对比 y 位移 ≈250-350 = 正常（不得冻结）。再开 Settings 对话框 → 关闭 → 再测 WASD。
   （"开对话框后 WASD 移动仍正常"= 对话框打开时输入应被吞是正确行为；关闭后恢复是红线。）
5. **回归红线 B（W26-A fade 完成）**：`UI.settings.show()` → `UI.settings.hide()` → `sleep 1` →
   读 `Core.scene.hasDialog()` 期望 false、root.children 数回落；再 `UI.paused.show()` 开关一轮，
   场景无残留 dialog。
6. **对照场景（可选）**：pause 菜单内点 Settings → ESC 关 Settings（焦点还给 pause 菜单）→ ESC 关
   pause 菜单 —— 期望两级各自关闭、无同帧重开。

## 6. 产出物清单

- 修复：`src/game/mindustry/ui/hud.ts` L1147（+ L1148-1171 行号级论证注释）。
- 实证 harness：`agent-ctx/tmp-w27a3/{sim,sim2,sim3,sim4,dbg,sim-fixed}.ts`（运行：
  `bun agent-ctx/tmp-w27a3/sim4.ts js|jsfix|java`）。
- 心跳：`agent-ctx/W27-A3-PROGRESS.md`；本文：`agent-ctx/W27-A3-FINAL.md`。
- 自查：`bunx tsc --noEmit -p tsconfig.check.json` = 3 错（**全部**位于并行代理的脏文件
  `src/game/mods/loader/java-shim/jvm-interpreter.ts`，非本任务文件；hud.ts 0 错）；
  `bun run lint` = **0 错**。回归红线两处（inputhandler.ts L1170 trueField、dialog.ts L210
  fade 完成摘 ignoreTouchDown）diff 确认未动。git：未执行任何 commit/push（hud.ts 的入库为
  环境自动备份 bot 所为）。

## 7. 残留 / 后续

- 浏览器验收（§5）待主控执行；若 250ms 下页面仍以 60fps 跑（bug 未触发），可临时把页面切后台
  标签节流 rAF 复现旧 bug，再切回验证修复后行为。
- `WebApplication` posts 帧首执行 vs Java `SdlApplication` 帧尾执行的全局帧序差异已由 gate 项补齐
  ESC 路径；其余 `Core.app.post` 调用点的帧相位差异未观测到问题，如后续波次出现"post 应在帧尾"
  类 bug，可评估对齐 webapp.ts L99-108 的执行时机（高风险，需专项）。

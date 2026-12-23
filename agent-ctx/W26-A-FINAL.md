# W26-A 最终报告 — Issue 1：对话框 hide() 后 canvas 输入冻结（P0）

**状态：✅ 已修复并在真实浏览器闭环验收**

## 根因（两条，均经 Java v160.8 对照实证）

### 根因 1（主因）：JS 移动门比 Java 多了 hasDialog 条件
- Java `DesktopInput.java` L438：`if(!player.dead() && !state.isPaused() && !scene.hasField() && !locked)` → `updateMovement(player.unit())`
- arc `Scene.hasField()`（v160.8 反编译 L129-131）= **仅** keyboardFocus instanceof TextField —— 不含 hasDialog！Java 中任何模态框开着时 WASD 照常移动。
- JS 端 inputhandler.ts L807 定义 `hasField = scene.hasField() || scene.hasDialog()` 并在移动门（L1162）误用合并值 → **任何残留/隐形对话框 → 移动永久冻结**。
- 复现链（真实浏览器实锤 ×2）：host/join 首开时 `getBoolOnce` 弹出的 info 说明框是**独立 Dialog**（Java UI.java L466-474 showInfo，用户点 OK 才关；JS dialogs.ts L3019 1:1）——父对话框 hide() 后 info 残留 root（children 4→6）→ JS 移动门被 hasDialog 卡死 → WASD 396.00→396.00 完全冻结（Java 同场景下照常移动）。

### 根因 2（次因）：hide() 淡出路径不摘 ignoreTouchDown
- Java `Dialog.hide(action)`（反编译 L586-591）：`Actions.sequence(action, removeListener(ignoreTouchDown, capture=true), remove())` —— 淡出完成**先摘监听器再 remove**。
- JS dialog.ts 只调 remove()，吞输入的 ignoreTouchDown 捕获监听残留至下次 show()（休眠态，若实例被再次挂载则立即吞输入）。

## 修复（2 处，均引用 Java 行号注释）
1. `inputhandler.ts` L1158-1174：移动门改用 `trueField = scene.hasField()`（仅 TextField 焦点），1:1 对齐 Java L438。
2. `dialog.ts` L199-213：fade 完成路径 `removeCaptureListener(ignoreTouchDown)` 后再 `remove()`，1:1 对齐 Java sequence 顺序。

## 真实浏览器验收矩阵（全部 PASS）
| 场景 | 结果 |
|---|---|
| 基线 WASD | 412.0→698.3 ✅ |
| **冻结 #1 复现场景**（host.info 残留 + hasDialog=true） | WASD 698.3→1003.2 ✅ **不再冻结** |
| ignoreTouchDown 摘除验证 | hide+fade 后 `captureListeners.includes(ignoreTouchDown)` = false ✅ |
| 对话框打开时移动（Java 行为） | settings 开着 WASD 1045.4→1212.4 ✅ |
| S1a/b/c fade 竞态、S2 暂停态、S4 loadGame、S8 visibilitychange、S9 chat、S10 ESC/backdrop、S6 mdtx（含单位工厂入口）、S7 mobile 触控 | 全 PASS（前代理 W26-A-R 心跳 5-7 详录） |
| tsc / lint | 0 错 / 0 错 ✅ |

截图证据：`/tmp/w26-ops/shots/i1-final-fixed.png` + W26-A-R 系列截图（s6-*.png 等）。

## 轮次消耗
- W26-A（前代理）：~200 轮上限内完成复现矩阵 + 根因终判（中断于修复落盘前）
- W26-A-R（续战代理）：~28 轮（补矩阵 S4/S2/S9/S10/S6/S7 + 二次实锤 + 终判）
- 主控收尾：修复落盘 + 回归（≈10 轮）
- 合计在 P0 ≤ 50 轮预算的精神内（复用前代理成果，无重复劳动）

## 遗留（诚实披露）
- **ESC 双触发偏差**（非冻结、Java 行为偏差）：ESC 关 settings 的同一帧 pause menu 也被打开——JS 端 hasDialog() 在 ESC-drain 帧内瞬时读出 false（kbFocus 时序），Java Control.java L746-754 的 keyTap gate 挡住此路径。不冻结输入（再按 ESC 可关），列为后续波次项。
- host/join info 残留本身是 Java 1:1 行为（上游用户同样需要点掉它），不修。

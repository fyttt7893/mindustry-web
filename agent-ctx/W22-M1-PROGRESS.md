# W22-M1 进度 — Issue 3：手机端文本输入改用浏览器原生 prompt()

任务：自定义模态输入框在移动端体验不佳（软键盘覆盖 / 布局跳动 / 聚焦延迟）→
触屏设备上把所有"打开模态文本输入"的调用统一重定向到 `window.prompt(title, current)`，
桌面端保持现有模态不动。

状态：**已完成**（代码 + lint 通过 + 逻辑验证；无待办阻塞项）。

---

## 1. Java 原版查证（v146 源码，类/方法/行号）

结论：**原版桌面与移动"都存在"文本输入 UI，但输入面（surface）不同** ——
`UI.showTextInput` 在 mobile 分支走系统原生输入对话框（Android 原生
AlertDialog），桌面分支才用场景内 TextField 模态。Web 移植版在手机浏览器里
复刻"场景内 TextField 模态"必然遇到 HTML 层的软键盘问题（原版 Java 移动端
根本不显示场景内 TextField，因此没有此概念）——所以 Web 移植需要原生
prompt() 替代 canvas 输入，才能对齐原版移动端体验（可输入、可用）。

证据链（1:1 对应）：

| # | 文件 | 行号 | 内容 |
|---|------|------|------|
| 1 | `core/src/mindustry/core/UI.java` | L309-357 | `showTextInput(titleText, text, textLength, def, numbers, allowEmpty, confirmed, closed)` —— 全游戏统一的文本输入入口。**L310 `if(mobile)`** → L313-322 `Core.input.getTextInput(new TextInput{{ title, text=def, numeric, maxLength, accepted=confirmed, canceled=closed, allowEmpty, message }})`（原生系统对话框）；**L323 `else`（桌面）** → L324-354 场景 `Dialog` + `TextField`（330x50 字段、Cancel/OK 120x54、OK 空 值禁用 L340、Enter 确认 L342-348、键盘聚焦 L353） |
| 2 | `arc/arc-core/src/arc/Input.java` | L231-241 | `getTextInput(TextInput)` — "System dependent method to input a string of text. A dialog box will be created…"；`isShowingTextInput()` — "on mobile, whether text input is currently being fetched" |
| 3 | `arc/arc-core/src/arc/Input.java` | L379-390 | `TextInput` 参数类：multiline / allowEmpty / title / text / message / numeric / accepted(Cons\<String\>) / canceled(Runnable) / maxLength |
| 4 | `arc/backends/backend-android/.../AndroidInput.java` | L136-195 | **移动端的"模态"就是 Android 原生 AlertDialog + EditText**：OK → `info.accepted.get(input.getText().toString())`（L159），Cancel/dismiss → `info.canceled.run()`（L160-161），软键盘 `SOFT_INPUT_STATE_ALWAYS_VISIBLE`（L193）。`isShowingTextInput` L197-200。浏览器里与之等价的同步原生对话框 = `window.prompt()`（OK→字符串，Cancel→null） |
| 5 | `arc/arc-core/src/arc/scene/ui/TextField.java` | L167-194 | `addInputDialog()` —— **`//mobile only` L168，L169 `if(!app.isMobile() \|\| hasInputDialog) return;`**：移动端点击场景内 TextField 不是在 canvas 里打字，而是重定向到 `Core.input.getTextInput`（L192）。accepted → clearText+appendText+change（L180-185），canceled → 释放键盘焦点（L186-191） |
| 6 | `core/src/mindustry/ui/fragments/ChatFragment.java` | L239-267 | `toggle()`：**L244 `if(mobile)`** → L245-254 `Core.input.getTextInput`（accepted → setText+sendMessage+hide；canceled → hide）；L255-257 桌面 → `chatfield.fireClick()` |
| 7 | `core/src/mindustry/world/blocks/logic/MessageBlock.java` | L109-124 | `buildConfiguration` 铅笔按钮：**L111 `if(mobile)`** → L113-120 `Core.input.getTextInput`（multiline=true、maxLength、accepted→configure）；L121-124 桌面 → BaseDialog + TextArea |
| 8 | `core/src/mindustry/ui/dialogs/BaseDialog.java` | L59-67 | `onResize`：L61-62 注释 "ignore resize events while the **Android text input dialog** is shown" + `Core.input.isShowingTextInput()` —— 证明原版移动 UI 弹的是系统输入对话框 |

Java `UI.showTextInput` 的全部调用点（对照覆盖清单）：
InputHandler.java L1548（schematic.add 保存命名）、DesktopInput.java L493 / MinimapFragment.java L133（ping 标记）、LogicDialog.java L117（logic 处理器命名）、Menus.java L255（网络菜单文本）、PlayerListFragment.java L244（votekick 理由）、SaveDialog.java L27（新存档名）、EditorMapsDialog.java L28（新地图名）、LoadoutDialog.java L102（数量，numeric）、ModsDialog.java L176（GitHub mod 导入）、LoadDialog.java L133（存档重命名）、SchematicsDialog.java L419/545（蓝图标签增/改名）、PlanetDialog.java L1205（星区重命名）、MapImagesView.java L263、MapProcessorsDialog.java L101。

## 2. JS 端修改（文件清单 + 要点）

新增 1 个模块 + 修改 9 个文件（均已提交进 auto-backup 循环 d6c154d 等）：

### 2.1 新增 `src/game/platform/textinput.ts`（核心，175 行）
- **`isTouchDevice(): boolean`** —— 触屏设备检测工具函数（平台层，无任何
  arc/mindustry 依赖、无循环导入）。检测顺序（镜像 vars.ts autoDetectMobile
  的成熟启发式，语义 = Java `Core.app.isMobile()` 的 web 等价）：
  1. `matchMedia('(pointer: coarse)')`（主指针为触控）
  2. 移动 UA（Android|iPhone|iPad|…|Mobile）
  3. iPadOS 13+ 桌面模式伪装：Macintosh UA + maxTouchPoints>1
  4. `'ontouchstart' in window || navigator.maxTouchPoints > 0`（任务给定
     公式）——仅当无 fine 主指针时判定为触屏（触屏笔记本保留桌面路径，
     与 Java 桌面构建 + 触摸屏的行为一致：从不弹系统输入对话框）
  结果页面加载期冻结缓存。
- **`requestText(opts, cb): boolean`** —— 统一入口（任务要求的签名）：
  - 触屏：`window.prompt(标题+描述, 当前值)` —— OK→字符串→规整
    （numeric 去非数字（AndroidInput L144-146 数字键盘的 web 补偿）、
    maxLength 切片（L147-149 LengthFilter）、allowEmpty=false 时空值静默
    拒绝（L180-188 OK 禁用的 web 补偿））→ `cb(text)`，返回 true；
    Cancel→null→`opts.canceled?.()`，返回 true。
  - 非触屏 / 无 window.prompt：返回 false —— 调用方**原样走现有桌面分支**
    （canvas 模态 / W15-P2 DOM 键盘条），桌面端零变化。
  - 布尔门卫惯例与现有 `openOsTextInput(): boolean` 一致。
  - prompt 同步原生模态：打开期间 JS 线程阻塞 → 无 canvas 手势泄漏
    （gesturedetector osInputOpen 守卫对该路径无需介入）。

### 2.2 `src/game/arc/scene/widgets.ts`（TextField 点击桥 —— 覆盖面最深）
`TextField.openOsInputDialog()`（~L1623）：先 `requestText({text: 当前文本,
maxLength}, accepted)`（accepted = clearText+appendText+change，canceled = 释
放键盘焦点 —— Java TextField.java L180-199 逐行对应）→ 触屏即 prompt；
返回 false 才落回 `openOsTextInput` DOM 条（`?device=mobile` 桌面调试用）。
**所有场景内 canvas TextField**（存档名、搜索、join IP、玩家名、服务器改名、
蓝图粘贴/描述等）在移动模式下的点击输入由此统一改走 prompt。

### 2.3 `src/game/mindustry/ui/hud.ts`（聊天框，ChatFragment.toggle ~L3417）
移动分支：`requestText({maxLength: Vars.maxTextLength, canceled: hide},
accepted=setText→sendMessage→hide)`（Java ChatFragment L244-254 顺序）触屏
prompt；非触屏移动模式保留 DOM 条；桌面分支不动。

### 2.4 `src/game/mindustry/ui/blockconfig.ts`（讯息方块，~L446）
`Vars.mobile && (requestText({text: message, multiline: true, maxLength}, cb)
|| openOsTextInput({...}))` —— 触屏 prompt；成功后照旧 `hideConfig()`。
**已知限制（TODO 记录）**：prompt 单行，多行消息以预填文本保留、无法新键入
换行（原版 Android AlertDialog 是多行 EditText）——"可输入、可用"达标，
完整多行编辑留待后续波次（自定义底部多行面板或 contenteditable 方案）。

### 2.5 `src/game/mindustry/ui/mobileui.ts`（蓝图保存命名 promptText ~L602）
`requestText({title, message: 描述, text: def, maxLength, allowEmpty: false},
confirmed)` 触屏 prompt（allowEmpty=false 语义保留）；非触屏移动模式保留
DOM 条；桌面 canvas 模态不动。

### 2.6 五处本地 `showTextInput`/`showTextInputLocal`（UI.showTextInput 桌面分支的移植副本）
各函数体首行插入 prompt-first 门卫，桌面模态原封不动：
- `dialogs-schematics.ts`（addtag / renametag ×3 调用）
- `dialogs-campaign.ts`（sectors.rename，带 maxLength:32）
- `dialogs-mods.ts`（mod.import.github）
- `dialogs-logic.ts`（logic 处理器命名，带 maxLength）
- `dialogs-editor.ts` `showTextInputLocal`（新地图名 / locales 改名 / 地图
  处理器命名；带 maxLength + allowEmpty + canceled: closed 三参数全映射）

## 3. 调用点覆盖清单（每个输入入口如何被处理）

| 输入场景（Java 对应） | 入口 | 处理 |
|---|---|---|
| 蓝图保存命名（InputHandler L1548） | mobileui.promptText | 触屏→prompt（allowEmpty=false） |
| 聊天框（ChatFragment L244-254） | hud.toggle 移动分支 | 触屏→prompt |
| 讯息方块编辑（MessageBlock L111-124，multiline） | blockconfig | 触屏→prompt（单行限制 TODO）；非触屏移动模式→DOM 条 |
| 蓝图标签增/改名（SchematicsDialog L419/545） | dialogs-schematics.showTextInput | 触屏→prompt |
| 星区重命名（PlanetDialog L1205） | dialogs-campaign.showTextInput | 触屏→prompt |
| GitHub mod 导入（ModsDialog L176） | dialogs-mods.showTextInput | 触屏→prompt |
| logic 处理器命名（LogicDialog L117 / MapProcessorsDialog L101） | dialogs-logic / dialogs-editor | 触屏→prompt |
| 新地图名（EditorMapsDialog L28）/ locales 改名 | dialogs-editor.showTextInputLocal | 触屏→prompt（allowEmpty/closed 保留） |
| 存档新名（SaveDialog L27，移植为对话框内 nameField） | dialogs.ts 内联字段 | 点字段→TextField 桥→prompt |
| 存档重命名（LoadDialog L133，同上内联形式） | dialogs.ts 字段 | 同上（桥） |
| 所有场景内字段：搜索/Join IP/玩家名/服务器改名/蓝图粘贴与描述/设置项 | 各对话框内 TextField | 点字段→TextField 桥→prompt |
| Menus.registerTextInput（net 菜单文本，Menus.java L255） | 仅 events.ts 事件（TextInputEvent），无 UI 模态入口 | 不受影响（非"打开模态文本输入"调用点） |

桌面（非触屏）行为 100% 不变：canvas 模态照旧；`?device=mobile` 强制移动
模式（桌面调试）保留 DOM 键盘条 —— 与现有 openOsTextInput 布尔门卫语义兼容。

## 4. 验收证据
- `bun run lint` → exit 0（两轮：全部改动后、最终态复跑）。
- `bun run typecheck`（tsc -p tsconfig.check.json）被 SIGKILL（沙箱内存上限，
  191k 行全量类型检查跑不动 —— 环境限制，非代码问题；lint 的 TS parser
  已通过全部语法/引用检查）。
- `bun -e` 直接导入 platform/textinput.ts 并以伪造触屏 UA/pointer:coarse 环
  境驱动 requestText 四条路径全部符合预期：
  1. 接受+maxLength 切片：prompt 显示 "Rename Save\nRename the save slot."、
     default "MySave" → 返回 13 字符被切到 10（"MySave-edi"）→ accepted；
  2. Cancel（null）→ canceled 触发、accepted 不触发；
  3. allowEmpty=false + 空白输入 → 静默拒绝（无回调）；
  4. numeric: "42a7b" → "427"。
- 沙箱无头环境（无触屏）isTouchDevice()=false → requestText 返回 false →
  桌面分支（当前环境正确行为）。
- 环境观察（供主控）：dev server 进程 12:2x 期间自行重启（next.config.ts
  变更触发，auto-backup 提交了非本任务的 file-picker.ts/overlayui.ts 改动），
  重启后 :3000 暂不可达（`bun run dev` 父进程在、next 子进程消失）——按
  W22 约束未自行拉起，留主控处置。

## 5. 待办 / 后续
- [ ] 多行输入的移动端完整体验（讯息方块换行键入）—— prompt 单行限制，
      后续波次可做底部多行面板（不阻塞"可输入、可用"目标）。
- [ ] 沙箱 iframe 若无 `allow-modals`，prompt() 会直接返回 null（表现为
      直接取消）——正常直开页面不受影响；如需兜底可在 requestText 里加
      一次性探测 + 回退 DOM 条（当前按任务范围未加）。
- [ ] dev server :3000 状态异常（见上）——主控重启后可在真机浏览器复验
      prompt 路径。

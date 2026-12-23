# W24-1 进度 — F8 控制台全状态修复（主菜单 + 游戏内）

状态：**完成** ✅（代码改造 + 真实浏览器全链路验收 + lint/typecheck）

## 目标
F8 开发者控制台在**所有 app 状态**（主菜单 + 游戏内）可用，1:1 对齐 Mindustry v160.8 Java。

## Java v160.8 行号证据（/home/z/mindustry-ref/mindustry）
- `core/src/mindustry/ui/fragments/ConsoleFragment.java`
  - L26：`private boolean open = false, shown;`
  - L38-61 构造器 `visible(() -> {...})` —— **F8 keyTap 状态机整个住在可见性 supplier 里**（每帧、所有状态求值）：
    - L43 门控链（顺序 1:1）：`input.keyTap(Binding.console) && (settings.getBool("console") || shown) && (scene.getKeyboardFocus() == chatfield || !(scene.getKeyboardFocus() instanceof TextField)) && !ui.chatfrag.shown()`
    - L44 `shown = !shown`；L45-46 `shown && !open && console 设置 → toggle()`；L49-50 `shown → toFront() + chatfield.requestKeyboard()`；L51-54 `else 且 focus==chatfield → setKeyboardFocus(null) + setScrollFocus(null)`；L55 `clearChatInput()`
    - L58 `if(mobile) open = false;`（supplier 内，每帧）
    - L60 `return shown;`
  - L63-81 `update(() -> ...)`：Enter(Binding.chat) 开关输入行 + 上/下历史键 + scrollPos 滚动轴
  - L87-89 `build(Group parent){ scene.add(this); }` —— **忽略 parent，直接挂 scene 根**
- `core/src/mindustry/ui/UI.java` L247：`consolefrag.build(hudGroup)` —— 传 hudGroup 但 build() 忽略（调用形状保留、实参丢弃）
- `core/src/mindustry/mod/Scripts.java` L44-70：runConsole 字符串化链 —— L48 null / L49 undefined / L50-58 数组 Arrays.toString / L60 `o.toString()` / L62-64 catch → L69 `SimpleName(: message)`
- arc `Group.act`（jar 反汇编已由 W23-A1R/W24-1 复核）每帧对每个 child 无条件 `updateVisibility()` 再 `if(visible) child.act()` → 隐藏元素 supplier 也每帧求值 → Java 主菜单 F8 有效。
- 移植侧对应路径实测核对：`scene.ts` L192 `this.root.act(delta)`；root 为 `Group`（L35/L68）；`element.ts` L1104-1110 `Group.act` 对每个 child `child.updateVisibility()` + `if (child.visible) child.act(delta)` —— **scene 根子元素的 supplier 每帧、所有状态求值，无需修补**（Task 1 的 verify 项通过）。

## 改动文件清单（相对 HEAD 全部未提交工作区）
1. `src/game/mindustry/ui/console.ts`（新文件，W23-A1R 起步、W24-1 定稿）
   - F8 门控（Java L43 全链，含 `!chatfrag.shown()`）迁入构造器 `setVisible()` supplier（L270-296）；`if (Vars.mobile) this.openFlag = false`（L293，Java L58）；`consoleTap()`（L436-448，Java L44-55 逐行 1:1）。
   - `build(_parent)`（L425-428）忽略 parent，`Core.scene?.add(this)` 挂 scene 根（Java L87-89）。
   - `update(() -> …)`（L387-414）保留 Enter/历史/滚动块（Java L63-81，W23 已移植）。
   - `runConsole`/`stringifyResult`（L131-221）：对象结果从 `[object Object]` 改为紧凑 `{k: v, …}` 形式（深度 3/条目 10/字符 600 上限、循环与 getter 抛错兜底、数组递归 `[a, b]` 对齐 Java Arrays.toString）——**移植侧可读性改进**，注释引用 Scripts.java L44-70；有自定义 toString 的对象（如 Unit → `Unit#4:evoke (1040, 256)`）仍走 Java L60 的 String()。
   - `console` dev 设置默认 **true**（documented deviation：Java 默认 false，验收要求 F8→输入→结果免设设置；`consoleSetting()` L599-601）。
2. `src/game/mindustry/ui/ui.ts` L382/L395-402：`consolefrag = consolefrag` 注册 + `consolefrag.build(this.hudGroup)` 调用形状 1:1 保留，注释说明 Java 忽略实参、挂 scene 根、全状态轮询。
3. `src/game/mindustry/input/inputhandler.ts` L170-176：原 `if (input.keyTap(KeyCode.f8) && !chatfrag.shown()) toggleConsole()` 分发（原 ~L860，位于 `if (!state.isGame) return`（L792-794）之后 → 菜单态永不执行 = 根因）**删除**，留 W24-1 注释；全代码库仅剩 console.ts L283 一处 F8 keyTap（dialogs.ts L1228 为按键重绑定表数据，非分发）→ **每帧恰一个 F8 处理器**。
4. `src/game/mindustry/ui/hud.ts`（W23-DR/W24-4 既有）：chatfrag Enter 门 `!consolefrag.shown()`（L3531，Java ChatFragment L65）双向互斥，防双分发。

## 每步实测结果（真实浏览器，锁协议包裹；JSON 为 eval 原样返回）

### A. 主菜单（fresh 页 http://localhost:3000/，boot 后 `menu:true`）
| 步骤 | 实测 JSON | 结论 |
|---|---|---|
| 初始 | `{"menu":true,"shown":false,"open":false,"msgs":0}` | 控制台关闭 |
| 按 F8 | `{"menu":true,"shown":true,"open":true}` | **主菜单 F8 打开**（原死点）→ 截图 01 |
| setText('Vars.player') | `{"text":"Vars.player","shown":true}` | 输入就位 |
| 按 Enter | `{"shown":true,"open":false,"msgs":["{name: \"Player\", team: sharded, unit: null, id: 0, admin: false, con: null, locale: \"en\", color: #000000ff, boosting: false}","[lightgray]> Vars.player"],"focusIsChatfield":false}` | **回显 + 有意义结果**（旧版此处是 [object Object]）→ 截图 02；`shown()` 保持 true |
| 再按 F8 | `{"shown":false,"open":false}` | 隐藏 ✅ → 截图 03（quitToMenu 后复核 `{"menu":true,"cf":false,"open":false}`） |

01/03 像素级佐证：01 底部 y=565..590 行均值 ~25（黑 0.7 输入行背板）vs 03 同区 ~50 —— 输入行真实渲染；02 VLM 读出结果文本 `{name:'Player', team: sharded, unit: null, id: 0, admin: fa…`。

### B. 游戏内
| 步骤 | 实测 JSON | 结论 |
|---|---|---|
| startGame(caldera) | `{"started":true,"name":"caldera.msav"}` → 8s 后 `{"isGame":true,"map":"Ancient Caldera","cf":false,"chat":false}` | caldera 启动成功（随后被并行代理的世界替换为 Domain/Wasteland，不影响机制验证） |
| 按 F8（游戏内） | `{"f8InGame":{"cf":true,"open":true}}`（第一次在 Wasteland 联机局：`{"step":2,"cf":true,"open":true}`） | **游戏内 F8 打开** → 截图 04 |
| setText+Enter | `{"stepC":{"shown":true,"open":false,"msgs":["{name: \"Player\", team: sharded, unit: Unit#4:evoke (1040, 256), id: 3804, admin: false, con: null, locale: \"en\", color: #000000ff, boosting: false, x: 1040, …+1}","[lightgray]> Vars.player"]}}`（联机局版：`unit: null, id: 3766, …`） | **回显 + 有意义结果**（Unit 自定义 toString、…+1 截断标记）→ 截图 04b（VLM 读出 `unit: Unit#4:evoke (1040, 256), id: 380…`） |
| 再按 F8 | `{"hiddenAfterF8":false}` / `{"cfHidden":false}` | 隐藏 ✅ |

### C. 回归守卫：聊天打开时 F8 不得打开控制台（Java L43 `!ui.chatfrag.shown()`）
| 步骤 | 实测 JSON | 结论 |
|---|---|---|
| 前置（游戏内） | `{"pre":{"isGame":true,"chat":false,"cf":false}}` | |
| 按 Enter 开聊天 | `{"chatOpened":true,"cf":false}` | chatfrag 打开 |
| 聊天开着按 F8 | `{"REGRESSION_GUARD":{"chatStillOpen":true,"consoleMustStayFalse":false}}` | **聊天开着时 F8 不开控制台** ✅ → 截图 05（VLM：chat input open，no developer console） |
| 收尾 | `{"chat":false,"cf":false,"isGame":true}` → quitToMenu 后 `{"menu":true,"cf":false,"chat":false}` | 环境还原干净 |

### 环境备注
共享浏览器同窗有 W24-2/W24-5 并行操作（页面 reload/自动 join 把 menu↔game 状态翻转、Wasteland/Domain 世界替换、UDP 流刷屏）；本代理所有关键序列均以**单 flock 原子组**执行并在每步 eval 复核状态，上表 JSON 即当时真实状态。截图时间戳 16:29-16:36（03 为重拍的干净菜单态）。

## 截图清单（agent-ctx/）
- ✅ `W24-1-01-menu-f8.png` 主菜单 F8 打开（输入行背板像素佐证 y565-590 ≈25）
- ✅ `W24-1-02-exec.png` 主菜单执行 Vars.player（VLM 读出结果行）
- ✅ `W24-1-03-hidden.png` 主菜单 F8 关闭后（无背板，行均值 ~50）
- ✅ `W24-1-04-ingame-f8.png` 游戏内 F8 打开（caldera 启动后世界，另代理换图为 Domain/Wasteland 时的 in-game 态）
- ✅ `W24-1-04b-ingame-exec.png` 游戏内执行 Vars.player（VLM 读出 player dump）
- ✅ `W24-1-05-chat-guard.png` 聊天开着时按 F8：聊天仍在、控制台未开

## lint / typecheck
- `bun run lint`：**通过**（eslint . 无输出）。
- `bun run typecheck`：36 个既有错误，**无一**在本任务文件（console.ts 0 错）：
  - 34 × `src/game/mods/mdtx/unitfactory.ts`（mdtx 移植面，他波次遗留）
  - 1 × `dialogs.ts:4101`（JoinHandlers 签名，W24-2 联机波次）
  - 1 × `inputhandler.ts:3443`（selectTypedUnits 的 BuildPlan/BuildPlanLike，W17-A7 单位框选波次）
  - 对照：HEAD 提交中本波次涉及文件均无 console 相关代码（全部为未提交工作区改动），上述 3 处不在 F8/console 改动范围 → 无新增错误。

## 结论
F8 控制台已 1:1 Java v160.8：门控住 visible() supplier、挂 scene 根、全状态每帧求值；主菜单/游戏内开关、执行、回显、对象字符串化、聊天互斥守卫全部通过真实浏览器验收。

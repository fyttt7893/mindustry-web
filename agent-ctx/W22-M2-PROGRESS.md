# W22-M2 进度 — Issue 2: 移动端 Mod 导入显示文件选择器

状态: **已完成**（lint 通过；bun 冒烟测试通过）
日期: 2025-W22

## 1. Java 原版查证（v146, /home/z/mindustry-ref/mindustry）

导入链路（每级均含类/行号）:

| 级 | 类 / 行号 | 行为 |
|---|---|---|
| UI 入口 | `mindustry/ui/dialogs/ModsDialog.java` L145-169 | "@mod.import" 按钮开子对话框；L154 "@mod.import.file" 按钮 → L155 `dialog.hide()` → L157 `FileChooser.open("zip", "jar")` → L158-168 `submitMulti(files -> { 每个文件 try mods.importMod(file) catch showException; setup(); })` |
| 构建器 | `mindustry/ui/FileChooser.java` L43-45 `open(extensions)`、L88-93 `submitMulti`（置 `allowMultiple=true`）→ `Vars.platform.showFileChooser(params)` | 平台无关的请求构造 |
| 平台接口 | `mindustry/core/Platform.java` L118-120 `default showFileChooser(FileChooserParams)` | 纯平台 hook（"Do not call directly; use FileChooser"） |
| desktop | `desktop/.../DesktopLauncher.java` L346-387 | `Threads.daemon` → 原生 `FileDialogs.openFileDialog(title, lastDir, {"*.zip","*.jar"}, ..., allowMultiple)` → `Core.app.post` 回传 |
| android | `android/.../AndroidLauncher.java` L130-188 | `Intent.ACTION_OPEN_DOCUMENT` + `CATEGORY_OPENABLE` + `EXTRA_ALLOW_MULTIPLE` → `startActivityForResult` → Uri→Fi → `Core.app.post` 回传（旧版本走存储权限分支 L189+） |
| ios | `ios/.../IOSLauncher.java` L43-110 | 打开时 `UIDocumentBrowserViewController`（系统文档浏览器），didPickDocumentsAtURLs → 复制到 Documents → `Core.app.post` 回传；保存则走 share sheet |
| 导入落地 | `mindustry/mod/Mods.java` L109-150 `importMod(Fi)` | 拷贝到 modDirectory/防重名.zip → `loadMod` → `requiresReload=true` → `Trigger.importMod` |

**结论（Java 行为）**: 点导入 → 平台原生文件选择器（所有平台从按钮 tap 直接打开）→ 选中 .jar/.zip → `mods.importMod`。没有任何平台存在"点了没反应"的路径。

**accept 类型清单与理由**: `".zip,.jar"`（`input.accept`，`multiple=true`）。
依据 `ModsDialog.java` L157 `FileChooser.open("zip", "jar")` —— 原版 v146 只有这两个扩展名过滤（全仓库 mod 代码中不存在 ".mindustry" 扩展名；任务描述中的 `.mindustry` 系猜测，按 1:1 铁律未采用）。`multiple` 依据 `FileChooser.java` submitMulti L92 `allowMultiple = true`。

## 2. 根因分析（JS 端为何移动端没弹出选择器）

- **没有任何代码用过 `showOpenFilePicker`**（全仓 grep 为空）——桌面/移动走的是同一个隐藏 `<input type=file>` 路径（旧实现 `mods-dialog.ts pickFiles`，`display:none` + `input.click()`）。
- 真正根因：arc 场景把 DOM 指针事件**入队，在 rAF 应用循环里 drain**（`arc/input/input.ts` `WebInput` queue → `update()`；`boot/launcher.ts` L562 `input.update()`）→ `Button.clicked()` 回调运行在 rAF 中，**不在浏览器 DOM 用户激活窗口内**。移动 Safari/iOS 对 `<input type=file>.click()` 要求处于用户手势内，rAF 里调用被**静默忽略** → 点导入文件按钮无任何反应。
- 同类先例（本仓库已验证的修法）：W17-A9 R9-20 移动软键盘打不开 —— `widgets.ts` `installTextFieldGestureFocusHook`（L1436-1469，DOM pointerdown capture + `scene.hit()` 命中测试，同步在真实手势里执行 focus）。W22-M2 复用同一修法形状。

## 3. JS 端修改

### 新增 `src/game/arc/scene/file-picker.ts`（~210 行，手势安全的文件选择器）
- `markFilePickerTarget(el, request)`：WeakMap 给场景元素打标（accept/multiple），首次调用安装 window `pointerup` capture 钩子。
- 钩子：仅主键；仅 canvas 目标；`Core.scene.hit(x,y,true)` 命中测试（与 TextField 手势钩子完全同路径）→ 沿 parent 链找打标元素 → 未禁用 → **在 DOM 手势内同步** `input.click()` —— 移动端/桌面系统选择器在此刻打开（对应 Java 三平台从 tap 直接开原生选择器）。
- `openFilePickerFor(request, onPicked)`：按钮 clicked()（rAF）里的消费入口 —— 绑定到手势已开的会话；覆盖两种时序：文件在回调之前选好（iOS rAF 被系统面板挂起，change 先到）与之后到（Android/桌面，页面持续运行）。取消的会话不重开、不导入（等价 Java 取消 chooser 时 submitMulti 不跑）。无会话（钩子未命中）时直接开 input —— 桌面回退路径（tap 的 transient activation 仍存活）。
- 会话状态机 `open/picked/closed`；僵尸会话自愈（旧 iOS 可能不触发 `cancel` → 旧会话 open 挂着 → 新 tap 直接替换，绝不阻塞后续导入）。input 采用"已渲染但不可见"样式（fixed/1px/opacity .01 —— 与 TextField hidden input 同款），规避 `display:none` 的 WebKit 激活怪癖。

### 修改 `src/game/mods/loader/mods-dialog.ts`
- 删除本地 `pickFiles`（display:none 版本，移动端无效路径）。
- `showImport()`：导入文件按钮回调改为 `openFilePickerFor(MOD_IMPORT_REQUEST, files => this.importFiles(files))`；按钮元素 `markFilePickerTarget(fileCell.get(), MOD_IMPORT_REQUEST)`。
- 导入循环原样抽出为 `importFiles(files)`（Java L158-168 逐文件 try/catch → `importZipBytes` → `setup()`）——**唯一导入入口不变**：仍是 `mod-store.ts importZipBytes`（zip-reader 解析 + IndexedDB 存储），无重复实现。
- `MOD_IMPORT_REQUEST = { accept: '.zip,.jar', multiple: true }`（见上依据）。
- UI 无样式破坏：input 完全隐形（1px fixed），不触碰现有界面布局；入口绑定不变（`mainmenu.ts` L288/L381 → `UI.mods.show()` → `ui.ts` L56/L392 `modsDialog()` loader 版，已核实）。

### 双路径策略
- **主路径（全平台）**：`<input type="file" accept=".zip,.jar" multiple>`，在 DOM pointerup 手势内 `click()` 触发（移动端全浏览器唤起系统选择器；桌面同样走此路）。
- **桌面增强（File System Access API）**：现状核查 —— 全仓**不存在** `showOpenFilePicker` 使用；任务条件"若已有则保留"不成立，故未新增（避免双实现+激活语义分叉；input 路径桌面已可用）。后续如需桌面增强可替换 `openInput()` 内部实现，`openFilePickerFor` API 不变。
- **回退路径**：手势钩子未命中（罕见）时 clicked() 内直接 `input.click()`（桌面 transient activation 有效；iOS 在该路径静默无效——属兜底而非常规路径）。

## 4. 验收证据
- `bun run lint`：**通过**（exit 0；中途两次 SIGKILL 为沙箱内存争用——其他并行 agent 的 tsc/eslint + 两个 Java 实例占满 4GB，等待后重跑干净通过；两个改动文件单独 eslint 亦 exit 0）。
- `bun run typecheck`：改动文件 0 错误（仓库现存 3 个预存错误在 `src/game/mods/mdtx/tooltable.ts`，与本次无关，工作区里另有该未提交修改）。
- bun 冒烟测试（mock DOM/Scene，完整状态机）全绿：
  - T1 手势开选择器（accept/multiple 正确）；T2 iOS 时序（change 先于回调）投递；T3 Android 时序（回调先绑定）投递；T4 取消：不导入、不重开；T5 钩子未命中→桌面回退单开；T6-T9 无堆叠/右键忽略/禁用忽略/非 canvas 忽略；R1 僵尸会话自愈。
- 真机（iOS Safari / Android Chrome）验证**待人工**：沙箱无法模拟移动浏览器激活语义。

## 5. 遗留 / 后续
- `dialogs-schematics.ts`(L185)、`dialogs.ts`(L836)、`dialogs-mods.ts`(stub, L170)、`vars.ts showFileChooser`(L188) 等仍是旧 rAF-click 模式，移动端同样可能弹不出选择器 —— 通用机制已就位（`file-picker.ts`），后续 wave 可逐个接入 `markFilePickerTarget`+`openFilePickerFor`（不在 W22-M2 范围，未动）。
- 仓库预存 `mdtx/tooltable.ts` 3 个 typecheck 错误（未动，属上游 wave 的未提交修改）。
- 自动备份钩子已把本次改动收进 auto-backup 提交（主控管理，非本人执行 git 操作）。

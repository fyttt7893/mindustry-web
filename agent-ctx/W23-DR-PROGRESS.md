# W23-DR — 多人服务器核心体验 UI（Esc 菜单 / 玩家列表 / 聊天深化）

## Java 查证（v160.8 权威源 /home/z/mindustry-ref/mindustry）

### 1) Esc/暂停菜单 — PausedDialog.java（不是 Menu.java；真实类 = ui/dialogs/PausedDialog.java）
- L20-49 ctor：`super("@menu")`、shouldPause、clearChildren → titleTable 行 + stack(cont, book-overlay)、shown→rebuild、addCloseListener
- L27-37 book 按钮：`Icon.book` size 70 tooltip "@customize"，visible `state.rules.allowEditRules && (net.server() || !net.active())`
- L60-113 desktop 分支：
  - L61 tpad=-60；L73-74 `dw=220`，defaults width(dw) height(55) pad(5)
  - L76-80 `showObjective` → "@objective" Icon.info；L82-84 "@abandon" Icon.cancel `.disabled(b -> net.client() || state.gameOver)`
  - L86-87 "@back" Icon.left name=back；"@settings" Icon.settings name=settings
  - L89-93 非战役非编辑器："@savegame" Icon.save；"@loadgame" Icon.upload `.disabled(b -> net.active())`
  - L98-105 "@hostserver"（编辑器 "@hostserver.mobile"）Icon.host，colspan(2).width(dw*2+10)，`.disabled(b -> !((steam && net.server()) || !net.active()))`，update 文本 steam 服务器 "@invitefriends"
  - L107-112 编辑器：worldprocessors 按钮
  - L114-116 "@quit" Icon.exit colspan(2).width(dw+10)，update → `control.saves.getCurrent().isAutosave() ? "@save.quit" : "@quit"`
  - L118-158 mobile 分支（back/settings/save/load(net→database)/hostserver.mobile/quit）
- L161-172 showQuitConfirm：confirmExit → ui.showConfirm("@confirm","@quit.confirm",quit)
- **菜单上没有 players 按钮/玩家数显示**（v160.8 无；玩家列表=Tab 键，见下）→ 不加

### 2) 玩家列表 — PlayerListFragment.java（不是 PlayerListDialog）
- UI.java L47/L196/L246：`listfrag = new PlayerListFragment(); listfrag.build(hudGroup)`（hudGroup 顺序：hudfrag→chatfrag→minimapfrag→**listfrag**→consolefrag）
- DesktopInput.java L233-234：`net.active() && keyTap(Binding.playerList=tab) && (focus==null || focus.isDescendantOf(ui.listfrag.content) || focus.isDescendantOf(ui.minimapfrag.elem)) → ui.listfrag.toggle()`
- HudFragment.java L406-420：mobile pause 键 net.active() 时换 Icon.players → listfrag.toggle()
- Fragment 主体（已 1:1 移植于 dialogs-players.ts，本次补缺口）：
  - L31 content.name="players"；L51 计数 label 用 **Groups.player.size()（未过滤总数）**
  - L41-47 20-tick Interval 重建 + content.pack()
  - L135 `"[#"+user.color()+"]"+name`；L139 Icon.admin visible `user.admin && !(!user.isLocal() && net.server())`
  - L149-239 admin/server 侧 Icon.menu 每玩家管理弹窗（ban/kick/trace/team/admin）—— 需 AdminRequest 包（W23-I 范围，缺口记录）
  - L240-246 客户端 votekick 锤子（!local && !admin && net.client() && ≥3 && 同队）
  - **v160.8 玩家列表无 ping 列**（任务文本 ping 字段：仅数据模型占位，不渲染）
- NetClient.java L306-329：sendMessage(message) 包到达 → `ui.chatfrag.addMessage(message)` + Sounds.uiChat

### 3) 聊天 — ChatFragment.java
- L27 messagesShown=10；L36 offsetx/y=Scl(4) chatspace=Scl(50)；L38 textspacing=Scl(10)
- L50-60 visible：`net.active() && hudfrag.shown()`；!net.active()&&messages>0 → clearMessages+hide
- L62-86 update：Binding.chat(enter) toggle（含 !hasOtherFocus && !lastFrameHadFocus && !consolefrag.shown）
  - L70-78 **Up/Down 历史导航**（chatHistoryPrev/Next，Binding.java L103-104）；历史草稿存 history[0]
  - L79-81 **chatMode（Tab）**→ nextMode()；ChatMode 枚举 L321-352：normal(""/"")、team("/t")、admin("/a", player::admin)
  - L82 **scrollPos = clamp(scrollPos + axis(chatScroll), 0, messages.size - messagesShown)**（Binding.java L105 = KeyCode.scroll 轴）
- L115-117 布局：bottom().left() marginBottom(4) marginLeft(8)，fieldlabel padBottom(6)，chatfield padBottom(4) padLeft(4) growX padRight(4) height(28)
- L147-199 draw：chatopacity 设置；shown 时输入框后景 rect；**绘制顺序 i=scrollPos 递增 → theight 递增 → 最新消息(下标 0)在最下方**（消息底→上排列）；淡出 `fadetime -= delta/180`，`fadetime - i < 1` 时 alpha=(fadetime-i)*opacity
- L201-219 **checkPing "x,y [text]"** → Call.pingLocation(player, x*tilesize, y*tilesize, text)
- L221-237 sendMessage：trim→空(含纯前缀)不发送→history 去重插入→formatIcons→checkPing→ClientChatEvent→Call.sendChatMessage
- L239-267 toggle：开启 focus+fireClick；关闭 **Time.runTask(2f)** 后 focus=null、scrollPos=0、sendMessage（#1943 workaround）
- L311-319 addMessage：insert(0) + `fadetime = min(fadetime+1, 10) + 1`；scrollPos>0 时 ++
- 服务端回显格式 NetServer.java L77：`"[coral][[" + player.coloredName() + "[coral]]:[white] " + message`；队伍 L376 `[#teamColor]<T> `；管理员 L387 `[#Pal.adminChat]<A> `
- PlayerComp.java L454-456 coloredName() = `"["+color.toString().toUpperCase()+"]"+name`

## 现状盘点（开工时）
- dialogs.ts PausedDialogImpl L2586-2817：单机版完整，但 net 分支全按"net 永不激活"硬编码；@hostserver 槽位被 restart 按钮占位（旧波次记录的偏差）
- dialogs-players.ts（502 行）：PlayerListFragment 主体已 1:1，但 **未接线**（ui.ts 不 build、inputhandler.ts 无 Tab 键）；计数 label 用过滤后数量（Java 用总数）；votekick 动态 import 的 sendPlayerChat 在 hud.ts 中不存在（会崩）
- hud.ts ChatFragmentImpl L3333-3518：基础聊天有（Enter/T 开关、10 行淡出），缺：Up/Down 历史、Tab 模式、滚轮 scrollPos、checkPing、net 发送路径、回显格式（现为 [accent]name:[white] 而非 Java [coral][[色]name[coral]]:[white]）、**日志行序倒置**（新消息在顶，Java 在底）
- net-client.ts：sendChatMessage/sendPingMessage/onChatMessage 包层已就绪，但 JoinDialog 的 handlers 未挂 onChatMessage → chatfrag

## 进度
- [x] 读现状 + Java 三块查证（上文行号）
- [ ] Esc 菜单 net 分支 1:1
- [ ] 玩家列表接线（ui.ts build + inputhandler Tab + 计数/名字修正）
- [ ] 聊天深化（历史/模式/滚动/ping/回显格式/行序）
- [ ] 验收截图 ×3 + lint

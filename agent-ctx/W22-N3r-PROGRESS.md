# W22-N3r 进度（Issue 4 部分：服务器下发弹窗/消息渲染）— 重试版

前次 W22-N3 超时；本次为收尾+复核运行。实现主体（前次已落盘）本次全部复核通过并修正 2 处文档/命名错误。

## 1. Java 查证（行号均来自 /home/z/mindustry-ref/mindustry/core/src/mindustry/…）

### 1a. 包清单事实（v146 目录结构）
- **不存在** `net/packets/` 目录（任务给的 `ls` 路径不存在）。v146/v160 vanilla 全部 Packet 类为 `net/Packets.java` 的嵌套类，共 9 个：
  Connect(L51) / Disconnect(L61) / WorldStream(L70) / TextureStream(L74) / AssetRequirementStream(L78) / AssetStream(L82) / StreamBegin(L91) / StreamChunk(L121) / ConnectPacket(L144)。
- **不存在** `InfoMessagePacket.java` / `VoteMessagePacket.java` / `ConfirmMessagePacket.java`（全仓库 rg 0 命中）。
- **结论（如实记录，无脑补）**：vanilla **没有**"规则同意(Confirm)"机制包，也没有专用投票弹窗包。服务器→客户端弹窗/消息全部走 **@Remote CallPacket**（`Call.*`），打包进 `mindustry/gen/Call.java` 生成类。

### 1b. 消息/弹窗族 @Remote 方法（客户端 handler 侧源码）
| 方法 | Java 位置 | 客户端行为 |
|---|---|---|
| announce(String) | ui/Menus.java L290-295 | `ui.announce`（core/UI.java L631-633：duration=3） |
| infoMessage(String) | ui/Menus.java L297-302 | `ui.showText("", msg)` |
| infoPopup 7 参(无 id, unreliable) | ui/Menus.java L314-317 → L325-337 | `ui.showInfoPopup`（UI.java L422-445） |
| infoPopup 8 参(带 id, unreliable, ≥v158) | ui/Menus.java L304-307 | 同上（id 可替换/删除） |
| infoPopupReliable / 2 (TCP) | ui/Menus.java L309-312 / L319-322 | 同上 |
| infoToast(msg,dur) | ui/Menus.java L354-359 | `ui.showInfoToast` |
| setHudText / setHudTextReliable / hideHudText | ui/Menus.java L272-277 / L284-288 / L279-282 | hudfrag.setHudText / toggleHudText(false) |
| menu(menuId,title,msg,String[][]) | ui/Menus.java L141-148 → L165-208 | newMenuDialog 选项框；选项回 `Call.menuChoose(player,menuId,option)`（L234-242） |
| followUpMenu / hideFollowUpMenu | ui/Menus.java L150-157 / L159-163 → L210-232 | 同上，按 menuId 键控替换 |
| textInput 6 参 / 7 参(≥v153) | ui/Menus.java L244-247 / L249-260 → UI.java L309-357 | `ui.showTextInput` → `Call.textInputResult`（L262-270） |
| sendMessage(String,String,Player) | core/NetClient.java L306-320 | `chatfrag.addMessage` + Sounds.uiChat + 玩家头顶原文(lastText) |
| sendMessage(String) 1 参 | core/NetClient.java L322-329 | 同上（无 sender） |
| openURI / copyToClipboard | ui/Menus.java L368-373 / L375-380 | `ui.showConfirm` → app.openURI / setClipboardText |

**投票**：`NetServer.VoteSession`（core/NetServer.java L1435-1476）的投票进度/结果全部用 `Call.sendMessage` 普通聊天行（L1445/L1460/L1468），玩家以 `/vote <y/n>` 投票；vanilla 无专用投票 UI/包 → JS 端按聊天行渲染即 1:1，无额外投票弹窗（如实记录）。

**发送侧 wire 格式**：`annotations/remote/CallGenerator.java` makeWriter/makeReader（参数按声明序用 TypeIO 写）；`TypeIO.readStringArray`（io/TypeIO.java L1373-1385）：`[ub rows][ub cols][string|null]…`。`@Remote` 语义（Annotations.java L232-243：targets 默认 Loc.server = Server→Client）。

### 1c. 包 id 事实（v160.8 注册表）
本移植宣称 Version.build=160 → 采用 mindustryx/assets/packets.jsonl（active@160 = 173 条，行序即 wire id 序；W21-A8 反射 dump 复核）。本次用脚本独立重算 active@160 id 并与 JS 常量逐一比对：**23/23 全部一致**（见 §3 验证）。注意 `ObjectiveCompletedCallPacket`（`until:153`）在 build 160 不占 id，其后 id 相对行号 -1（W22-N2 已修正）。

## 2. JS 端修改的文件

| 文件 | 内容 |
|---|---|
| `src/game/mindustry/net/packet-io.ts` | 消息族 23 个 PACKET_* id 常量（L108-158，全部带 Java 行号注释）；`PacketReader`/`PacketWriter`（arc Reads/Writes + TypeIO 游标类，L483-568）；`readStringArray`（L468-480 = TypeIO L1373-1385）。**本次修正**：`PACKET_SEND_MESSAGE=106`（SendMessageCallPacket=1 参）/`PACKET_SEND_MESSAGE_2=107`（SendMessageCallPacket2=3 参）——常量名此前与包名互换（id 与 handler 映射一直正确，仅命名误导）；同时修正"3 参 sendMessage 是 UNRELIABLE/UDP"的错误注释——Java 两处 @Remote（NetClient L306/L323）均无 unreliable=true，**均为可靠 TCP** |
| `src/game/mindustry/ui/dialogs-net.ts` | 客户端 handler 全量：newMenuDialog/showMenu/showFollowUpMenu（Menus L165-232）、showTextInput（UI.java L309-357）、showInfoPopup（UI.java L422-445 的 id 键控/时长/HUD 门控语义）、`handleNetMessagePacket` 分发（23 id）、`isNetMessagePacket`（预载 packetQueue 门控）、`initNetMessagesUI`（hud.ts L1337 调用注册 dispatcher + ResetEvent 清理）。**本次修正**：两个 sendMessage case 与常量名对齐 |
| `src/game/mindustry/net/net-client.ts` | in-world 分发骨架（`InWorldPacketDispatcher` 注册 L744-757、`routeInWorldPacket` = Net.java L322-334 的 clientLoaded 队列语义 L776-785、TCP `handleFrame` L1069-1072 分发、UDP 分支 L1288-1316）；客户端→服务器 `netSendChatMessage`/`netMenuChoose`/`netTextInputResult`/`netPingLocation`（L807-851）。**本次修正**：UDP 注释 setHudText id 116→115（115 才是 unreliable 变体） |
| `src/game/mindustry/net/protocol-map.ts` | packets.jsonl 内嵌注册表（发送侧 `getId`/接收侧 `mapId`），消息族 23 个名字全在册（本文件未改动） |

## 3. 验证证据（本次运行）
- `bun run lint` → **通过**（无输出；无 SIGKILL，未触发重试）
- `bun run typecheck`（tsc --noEmit）→ **通过**
- id 交叉校验脚本（jsonl active@160 重算 vs PACKET_* 常量）：`failures: 0`（此前为 2，即 sendMessage 命名互换；id↔handler 映射前后均正确）
- bun 运行时往返测试：menu 载荷（含 readStringArray 嵌套选项/剩余字节=0）、infoMessage 字符串、null 字符串、LZ4 压缩 TCP 帧解码（id 75=Menu）、未压缩帧（id 59=InfoMessage+正文还原）全部 ✓

## 4. 未完成 / TODO（如实记录）
- MenuBuilder* 包（id 76-78，≥v160，Menus.java L48-139）：流式 NodeBuilder/UiTreeBuilder UI 树子系统未移植（大系统，独立任务）
- label*/removeWorldLabel（L324-352）与 warningToast（L361-366）：世界坐标文本需实体/WorldLabel 层（in-world sync 未移植）
- sendMessage 3 参的玩家头顶浮动文字（playersender.lastText L315-316）：需在线玩家实体，当前仅聊天行+音效（dialogs-net.ts L392-396 注释标注 TODO）
- MENU_CHOOSE 服务端广播（id 79）：解析后忽略（vanilla 客户端 listener 列表为空，语义一致）

## 5. 断点续传提示
实现已全部落盘且 lint/typecheck 通过；剩余项均为依赖未移植层的 TODO，无需为此再派发补丁任务。

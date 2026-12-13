# W22-N2r 进度 — Issue 4（部分）：聊天协议完整实现（N2 重试版）

任务：ChatPacket 发送路径 + 服务器→客户端聊天显示（玩家名着色 / fadeout 对齐 Java 常量）+
聊天 UI（Enter 展开/收起 + 历史栈）+ `/` 命令原样发送 + lint。

**结论先行**：前次 N2 运行（超时）的代码改动已全部落在工作树并被主控提交（git status clean，
代码内含 "W22-N2" 修正注释：kick 65/66 方法映射、packet id 偏移 +1 修正、netActive 门控）。
本重试轮 **未发现新的行为缺口**：四个子路径全部按 Java 源码逐行复核通过，补齐了缺失的
Java 行号证据表、端到端 wire round-trip 冒烟与 lint 验证。**无新代码改动**（除本进度文件）。

---

## 1. 关键事实：v146 没有 ChatPacket.java

任务描述假设 `net/packets/ChatPacket.java` 存在 —— **不存在**（`find` 全仓库无此文件）。
v146/v160 的聊天走 @Remote 注解处理器生成的 CallPacket（`mindustry/gen/…`，构建期产物）：

| 方向 | 生成包 | 触发 |
|---|---|---|
| 客户端→服务器 | `SendChatMessageCallPacket` (v160.8 id **105**) | `ChatFragment.sendMessage` L236 `Call.sendChatMessage(message)` |
| 服务器→客户端 | `SendMessageCallPacket` (id **106**, 1 参) / `SendMessageCallPacket2` (id **107**, 3 参) | `NetClient.sendChatMessage` L380 `Call.sendMessage(fmt, msg, player)` |

## 2. Java 源码查证表（/home/z/mindustry-ref，本轮逐条复核）

| # | 文件:行号 | 内容 |
|---|---|---|
| 1 | `net/…/NetClient.java` **L332-336** | `@Remote(called=Loc.server, targets=Loc.client) sendChatMessage(Player, String)` — 客户端发送目标 |
| 2 | 同上 L336-343 | 500ms/connect 门槛 + chatSpamLimit 20/2s → kick+blacklist（服务器侧，客户端无需实现） |
| 3 | 同上 L347-351 | `message.length() > maxTextLength` → ValidateException；`replace("\n","")` |
| 4 | 同上 L362-380 | 命令分流：`clientCommands.handleMessage` → noCommand 时 `admins.filterMessage` + `Call.sendMessage(chatFormatter.format(player,message), message, player)` |
| 5 | `core/NetServer.java` **L77** | 默认 ChatFormatter：`"[coral][[" + player.coloredName() + "[coral]]:[white] " + message`（着色名格式来源） |
| 6 | `NetClient.java` **L306-320** | `@Remote(targets=Loc.server, variants=Variant.both) sendMessage(msg, unformatted, playersender)` 接收：`chatfrag.addMessage(message)` + `Sounds.uiChat.play()` + playersender.lastText 悬浮字 |
| 7 | 同上 **L322-329** | 1 参 `sendMessage(message)`：同显示、无 sender（命令回包走 PlayerComp L462-470） |
| 8 | `ui/fragments/ChatFragment.java` **L27** | `messagesShown = 10` |
| 9 | 同上 **L311-319** | `addMessage`：`messages.insert(0, msg)`；`fadetime += 1f; fadetime = min(fadetime, 10) + 1f` |
| 10 | 同上 **L196-198** | `if(fadetime > 0 && !shown) fadetime -= Time.delta / 180f;` |
| 11 | `arc/util/Time.java` **L26** | `deltaimpl = deltaTime * 60` → fadetime 每 3 秒减 1（10 条阶梯淡出，最新条 ~33s） |
| 12 | `ChatFragment.java` **L221-237** | `sendMessage()`：trim → 前缀空守卫(L226) → 历史 push 去重(L228) → `UI.formatIcons`(L230) → `checkPing`(L232) → `Events.fire`+`Call.sendChatMessage`(L234-236) |
| 13 | 同上 **L239-267 / L269-273** | `toggle()`（Enter/开合，闭包时 2f 延迟 workaround）/ `hide()` 清空 |
| 14 | 同上 **L70-82 / L321-352** | 历史上/下键、TAB ChatMode（normal `""` / `/t` / `/a` admin-only） |
| 15 | `input/Binding.java` **L102-106** | chat=enter, history_prev=up, history_next=down, scroll=滚轮, mode=tab |
| 16 | `annotations/…/CallGenerator.java` **makeWriter L114-116** | `!ent.where.isServer && i==0 → continue`：**发送方跳过首个 Player 参数**（sendChatMessage 的 payload 只剩 `TypeIO.writeString(message)`） |
| 17 | 同上 **L139-166** | 参数逐个走 ClassSerializer 定位 TypeIO writer |
| 18 | `io/TypeIO.java` **L554-557** | `writeEntity(Entityc)` = `i32 id`（-1=null）——@Remote 中 Player 参数（如 playersender）的线上格式 |
| 19 | `net/ArcNetProvider.java` PacketSerializer **read L493-541 / write L543-577** | `[u8 id][u16 uncompressedLen][u8 comp][payload]` —— TCP 帧与 UDP 数据报同一函数（UdpConnection.readObject 无 u16 长度前缀）；≥36B LZ4 |
| 20 | `NetClient.java` L80(头部注释)/`ChatFragment` L50-57 | `!net.active()` 时清空消息并关闭聊天 |

## 3. JS 端实现映射（现状，前次 N2 已落库；本轮逐行复核）

| JS 文件 | 对应 Java | 要点 |
|---|---|---|
| `net/packet-io.ts` L139-158 | Call 注册表 | `PACKET_SEND_CHAT_MESSAGE=105`、`PACKET_SEND_MESSAGE_2=106`、`PACKET_SEND_MESSAGE=107`（+85 pingLocation、79 menuChoose、146 textInputResult）；W22-N2 修正注释（ObjectiveCompleted `until:153` 使 +1 偏移归位） |
| 同上 `PacketWriter.str` L538-566 | TypeIO.writeString | `[b exists][u16 修改UTF8字节长][utf8]`（3 字节 CJK 字节数已验证 `000f`=15） |
| `net/net-client.ts` `netSendChatMessage` L799-809 | ChatFragment L236 | `sendCallPacket('SendChatMessageCallPacket', PacketWriter().str(message))` —— 与 CallGenerator L114-116 的跳参序列化一致；reliable TCP |
| 同上 `sendCallPacket` L792-797 | Net.getPacketId | 经 ProtocolMap.getId（mock 协议下重映射） |
| 同上 UDP 接收 L1288-1316 | UdpConnection.readObject | 数据报走 `decodeFrameBody`（同 PacketSerializer body）；107 若经 UDP 到达同样解码 |
| `ui/dialogs-net.ts` L497-507 | NetClient L306-329 | 107:`[str][str][i32]`→`callSendMessage3`；106:`[str]`→`callSendMessage1`（playersender=i32 对齐 TypeIO.writeEntity） |
| 同上 L386-403 | 同上 | `chatfrag.addMessage(message)` + `getSound('uiChat').play()`（显示+音效 1:1） |
| `ui/hud.ts` `ChatFragmentImpl` L3342-3707 | ChatFragment 全类 | messagesShown=10；fadetime `+=1→min(10)+1`；`Time.delta/180` 淡出（Time 语义=dt*60 已对齐 arc L26）；Enter/T 开合；↑↓ 历史；TAB ChatMode；checkPing "x,y [text]"→pingLocation；前缀空守卫；`!netActive` 边沿清空 |
| 同上 `chatFormatPlayer` L3371-3375 | NetServer L77 + PlayerComp coloredName | 单机回显 `[coral][[[#AARRGGBB]name][coral]]:[white] msg` |
| `net/protocol-map.ts` L157-159 + getId/mapId | MindustryX ProtocolMap | 实测：105/106/107/85/79/146 全部命中 v160.8 注册表 |

`/` 命令：`netSendChatMessage` 原样发送整条消息（含 `/` 前缀与 `/t`、`/a` ChatMode 前缀），
服务器 `clientCommands.handleMessage` 解释 —— 与 Java 一致（客户端不做任何命令解析）。

## 4. 验收证据（本轮新增）

1. **wire round-trip 冒烟**（bun 脚本，临时已删）：
   - sendChatMessage payload hex = `01 0007 2f 76 6f 74 65 20 79`（= `[1][len=7]["/vote y"]`）✓
   - 107 回显包解码：`[coral][[[#FFC53D9B]alpha[coral]]:[white] hi` / `hi` / sender=-1 / remaining=0 ✓
   - CJK 修改 UTF8（`中文测试✅` → 15 字节 `000f`）✓；≥36B LZ4 压缩帧 round-trip ✓
2. **tsc --noEmit**：`src/` 0 错误（仅 agent-ctx/ 旧脚本与 skills/ 预存错误，均不在构建内）。
3. **`bun run lint`**：PASS（exit 0，eslint 无输出）。

## 5. 遗留 TODO（超出本任务范围，已在代码注释标记）

- **playersender 头顶悬浮字**（NetClient L313-316 `lastText`+`textFadeTime`）：依赖未移植的
  in-world 实体同步（dialogs-net.ts L388-390 TODO）。
- **chatScroll 滚轮回溯**（ChatFragment L82 scrollPos）：端口固定显示最新 10 条（无回滚差异极小）。
- **toggle 关闭的 2f 延迟 workaround**（ChatFragment L259-265，issue #1943）：端口即时发送
  （浏览器无焦点竞争问题，行为等价）。
- 真实服务器联机聊天端到端（需主控统一调度，W22 通用约定）。

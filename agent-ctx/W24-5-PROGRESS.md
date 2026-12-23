# W24-5 — Esc 暂停菜单 NET 分支 + Host Game（@hostserver → HostDialog）1:1 移植

## 任务
Esc 菜单在 NET 语境下与 Java v160.8 1:1：net.active()/net.client()/net.server() 分支（abandon/load 的 disabled、书按钮可见性、@hostserver 的存在/disabled/点击行为）+ HostDialog（host() 点击目标）。全部真实浏览器验证。

## 一、Java 行号对照表（权威 /home/z/mindustry-ref/mindustry，v160.8）

### PausedDialog.java → dialogs.ts PausedDialogImpl
| Java 行 | Java 逻辑 | port 实现（改动后） |
|---|---|---|
| L27-38 | book 按钮，visible = `state.rules.allowEditRules && (net.server() \|\| !net.active())` | `overlay.setVisible(() => state.rules.allowEditRules && !playerListNetActive())`（net.server() 在 port 不可达 → 化简 !net.active()；W24-5 改为 mock 感知源） |
| L82-84 | @abandon `.disabled(b -> net.client() \|\| state.gameOver)` | `.disabled(() => playerListNetActive() \|\| state.gameOver)`（port 的 netActive 即 client） |
| L89-93 | @savegame/@loadgame，load `.disabled(b -> net.active())` | load `.disabled(() => playerListNetActive())` |
| L98-103 | @hostserver 点击：steam 服务器→inviteFriends，否则 `ui.host.show()` | `() => hostDialog().show()`（steam 恒 false → 只有 else 支路可达） |
| L104 | `.disabled(b -> !((steam && net.server()) \|\| !net.active()))` | `.disabled(() => playerListNetActive())`（steamless 化简 = net.active() 时禁用） |
| L105 | update 文本 steam 服务器 "@invitefriends" | steam 恒 false → 静态标签（原样保留） |
| L98/104 | colspan(2).width(dw*2+10)（非 editor；editor 支路 1:1 保留） | `.colspan(2).width(dw*2+10)` 不变 |

### HostDialog.java（106 行，实测确认：**只有名字+端口+host+?+back，无地图/模式选择**）→ dialogs.ts HostDialogImpl（新增）
| Java 行 | Java 逻辑 | port 实现 |
|---|---|---|
| L16 | `float w = 300` | `private readonly w = 300` |
| L18-19 | `super("@hostserver")` | `super(bundleGet('hostserver'), javaDialogStyle())`（bundle.properties L268 "Host Multiplayer Game"） |
| L21 | `addCloseButton()` | `this.addCloseButton()` |
| L23-38 | 名字行：@name + field（`player.name(text)`+settings+`ui.listfrag.rebuild()`，setMaxLength(40)）+ 54px palette 按钮（imageUpColor=player.color） | t.field(…40).grow().pad(8) + `playerlist.rebuild()` + PaletteDialog().showPalette(color→player.color+settings color-0)，button.update 同 Java L37 |
| L40-47 | steam friends-only 勾选框 | steam 恒 false → 不构建（注释说明） |
| L49-60 | 端口行：@server.port + field（max 5 位、valid 1..65535、存 settings "port"、默认 6567=Vars.port） | 逐字段 1:1（parseIntSafe 回退语义 = arc Strings.parseInt(text, def)；valid 规则 `p>=1&&p<=65535`） |
| L62-64 | row + `cont.add().width(65f)` 左空位 | `this.cont.add().width(65)` |
| L66-73 | @host 按钮：空名→`ui.showInfo("@noname")`，否则 runHost()；`.disabled(b -> !portField.isValid()).width(300).height(70)` | 1:1（javaTextButton 显式 defaultt 样式；`.disabled(() => !(this.portField?.isValid() ?? false))`） |
| L75-79 | 非 steam：`?` 按钮 65x70 padLeft(6) → showInfo("@host.info") | 1:1 |
| L81-85 | shown：`Core.settings.getBoolOnce("hostinfo", () -> ui.showInfo("@host.info"))`（Core.app.post 包裹） | `Core.app?.post(() => appSettings().getBoolOnce('hostinfo', …))` |
| L88-105 | runHost()：loadfrag "@hosting" + Time.runTask(5f) → `net.host(port)` + player.admin=true + HostEvent；catch→showException(addressinuse) | **诚实降级**（见下）：Log.warn + [scarlet] 页脚，对话框保持打开 |

### UI.java
| Java 行 | port（ui.ts） |
|---|---|
| L61 `public HostDialog host;` | `host!: BaseDialog` 字段 |
| L213 `host = new HostDialog()` | `this.host = hostDialog()`（懒单例，port 惯例） |

## 二、host 能力现状结论（开工盘点 + 移植后不变）
- `src/game/mindustry/net/` 仅有 net-client.ts / network-io.ts / packet-io.ts —— **全部是 CLIENT（join 方向）**；全 src/game 无 NetServer / net.host 实现。
- 浏览器无法监听 TCP/UDP（W15-D1 bridge 只转发 join 方向）→ **本地开服能力不存在**。
- 诚实降级（文档化偏差）：HostDialog UI 1:1；确认 host 时 `Log.warn('NetServer', "net.host(port) requested … rejected")` + 对话框底部常驻 `[scarlet]Web build: hosting not available[]` + gray 替代路径提示行；不弹 loadfrag、不假开服。将来 bridge 支持宿主方向时，runHost() 是唯一接线点。
- mock 源复用：net.active() 的统一 mock 感知源 = dialogs-players.ts `playerListNetActive()`（W23-DR 既有）——Esc 分支全部改读它（真实 join 与离线 mock 一致生效）。

## 三、改动文件
1. `src/game/mindustry/ui/dialogs.ts`：新增 HostDialogImpl + hostDialog() 单例 + javaTextButton/parseIntSafe 辅助；PausedDialogImpl 的 4 处 net 分支改 mock 感知（book L37 / abandon L84 / load L92 / hostserver L104）+ hostserver 点击改开真 HostDialog；删除 showHostUnsupported() 旧偏差（无 bundle 的提示弹窗）；文件头注释更新。
2. `src/game/mindustry/ui/ui.ts`：UI.host 字段 + init 接线（Java UI.java L61/L213）；从 dialogs 导入 hostDialog。

## 四、实测截图（agent-ctx/，真实点击/按键，共享 Chrome + flock）
| 文件 | 内容 | 验证点 |
|---|---|---|
| W24-5-01-esc-menu.png | caldera 游戏内 Esc 菜单（离线） | Back/Settings/Save Game/Load Game/Host Multiplayer Game/Quit 全在；Load/Host **enabled**（Java 离线行为）；无 restart 旧偏差按钮；元素树坐标+disabled 转储同拍 |
| W24-5-02-host-dialog.png | 点击 Host Game 后的 HostDialog（含 hostinfo 首次弹窗） | 标题 "Host Multiplayer Game"；Name:/Port: 6567/Host/?/Back；**getBoolOnce("hostinfo") 首次弹 @host.info**（Java L81-85） |
| W24-5-02b-host-dialog-clean.png | 关闭 info 弹窗后的干净 HostDialog | 全字段 1:1 + [scarlet] 页脚两行 |
| W24-5-02c-host-noname.png | 空名点 Host → "@noname" 弹窗 | Java L67-70（"Pick a[accent] player name[] first." 实测出现） |
| W24-5-02d/02e-host-*.png | 设名后点 Host → runHost | 对话框**保持打开**（诚实降级不假关）；console 出现 `[NetServer] net.host(6567) requested from HostDialog — no server implementation in the web build (net layer is client/join-only); request rejected` |
| W24-5-03-esc-menu-net.png | `__seedMockPlayers()` 后重开 Esc 菜单 | **Load Game dis=true、Host Multiplayer Game dis=true**（Java L92/L104 客户端态）；Back/Settings/Save/Quit 不禁用 |
| W24-5-03b-book-hidden-mocknet.png | mock-net + allowEditRules=true | 书按钮（Icon.book 70px）**隐藏**（Java L37 客户端不可见） |
| W24-5-04-book-visible-offline.png | 离线 + allowEditRules=true | 书按钮**可见**（IB 42,560 w=70，overlay bottom-left，Java L27-38） |

实测操作序列：startGame(caldera) → Esc（真实按键）→ 截图 → 鼠标点击 Host Multiplayer Game → HostDialog 打开（+hostinfo 一次弹窗）→ 点击 Host（空名→noname；设名→runHost/Log.warn）→ Back 关闭 → 种 mock → Esc → 禁用态验证。
（过程注记：共享浏览器期间另代理的 Fast Refresh 风暴多次重置页面/对话栈，最终各流程均在单次 flock 会话内闭环重做；JoinDialog 一度被其他流程打开，已 hide 后不影响证据。）

## 五、lint / typecheck
- `bun run lint` ✅ 通过（0 错误）。
- `bun run typecheck`：本波未新增错误（余 37 条全部为 mdtx/unitfactory 34 + inputhandler/console/dialogs-join 遗留行，均非本次改动行——对照确认）。

## 六、进度勾选
- [x] 读 W24-SHARED-BRIEF + W23-DR-PROGRESS
- [x] Java PausedDialog/HostDialog/UI 权威行号查证（表见上）
- [x] host 能力盘点（无 NetServer → 诚实降级，结论见上）
- [x] HostDialogImpl 1:1 移植（dialogs.ts）
- [x] PausedDialogImpl net 分支 mock 化 + hostserver 点击 → HostDialog
- [x] ui.ts UI.host 字段
- [x] lint（通过）+ typecheck（无新增）
- [x] 浏览器实测截图 ×8（离线 Esc/Host 对话框/noname/runhost/mock-net 禁用态/书可见性对照）

## 七、遗留/移交
- net 服务器方向（NetServer/bridge 宿主转发）仍不存在——runHost() 留了唯一接线点与 Log.warn；这是全 port 已知能力边界（W15-D1/W23-I 交接一致）。
- Esc 菜单 campaign 分支（research/planetmap 的 W13-D2 D1 偏差）维持现状，未在本波范围。

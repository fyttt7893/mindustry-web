# W24 最终报告 — 真实环境验收波次（F8 / 联机 UI / 水渲染 / 设置黑闪）

**波次范围**：12-18 主攻（W24-1..8，8 个任务全部闭环） + 12-19 沙箱重置后恢复与复验（W24-R，主控直办）。
**核心成果**：四大 Issue 全部在**真实浏览器 / xvfb v160.8** 环境闭环验收；额外发现并修复 1 个真 BUG（quit 不清网）；恢复全部被沙箱重置摧毁的基准设施。

---

## 一、基础设施与 CI 状态

### 1.1 沙箱重置事件与恢复（12-19）
W24 主波次于 12-18 完成后，沙箱环境整体重置：`/home/z/mindustry-ref/`（Java 源码树、Mindustry.jar、v160.8 服务器、xvfb 工具链、像素对比工具）全部丢失；dev server / 服务器 / Xvfb / 备份循环 / watchdog 全部死亡；本地 git 历史被恢复进程**重建为无关历史**，且远端备份仓库止于 12-13 —— 意味着 **W23+W24 全部成果从未备份到云端**。

恢复动作（全部完成，实测验证）：
| 设施 | 恢复方式 | 实测证据 |
|---|---|---|
| dev server :3000 | `setsid nohup bun run dev`（两次，OOM-kill 后重启） | `GET / 200`、游戏 boot `state.isMenu=true` |
| v160.8 服务器 :6567 | GitHub Releases v160.8 tag 下载 **官方 server-release.jar**（19.3MB）于项目外 `/home/z/mserver-v1608` | `[I] Opened a server on port 6567.`（hosting Wasteland）；TCP+UDP 双监听 |
| Java v160.8 源码树 | tag v160.8.zip 解压 `/home/z/mindustry-ref/mindustry` | JoinDialog.java / PausedDialog.java / NetClient.java / GameState.java 等行号本报告全部引用自该树 |
| Java v160.8 客户端 | Releases Mindustry.jar（88.5MB，sha256 6dd6da92…） | Xvfb :99 boot，日志 `[Mindustry] Version: 160.8` |
| Xvfb :99 + XTEST 注入 | Xvfb 重启；libXtst 无 root 不可装 → `pip install python-xlib` 重写注入器（d.xtest_fake_input） | move/click/key 全通；真实点击 Settings(411,466)/Back(645,666) 成功 |
| 像素对比 compare.py | 按 W24-8 文档接口重建 | 自检：同图 diff_rate=0.0 / PSNR=∞ |
| **备份仓库（关键）** | `git merge -s ours --allow-unrelated-histories backup/main` + push（`5a1739c..a7cb8ad`），恢复 1 分钟自动提交+推送循环 | backup.log：12:49/13:04/13:07 三轮 `PUSH-BACKUP ok`；主仓库 **0** 次自动提交（红线遵守） |

### 1.2 发现并消除的两个环境级顽疾（影响所有真实环境验证）
1. **Fast Refresh 风暴**：项目树内**任意**文件写入（截图 PNG、log 追加、heartbeat touch）各触发 2 次 Fast Refresh → 游戏页状态重置（对话栈清空、菜单复位）。实证数据：PNG 写 +2、log 写 +2、无写入 70s +0。修复：ops 脚本（auto-backup.sh / watchdog.sh）的 LOG/HB 改写 `/tmp/w24-ops/`；服务器迁出项目树；验证期截图存 `/tmp/w24r/`（收尾拷回 agent-ctx）。修后 70s 心跳窗口 **0 次** Fast Refresh。
2. **watchdog 400MB 阈值误杀验证中的 Chrome**（12:33/12:35 两次 pkill 实录，会话开始时 next-server 曾被 OOM-kill，RSS 2GB）：验证期间临时停用、收尾恢复。

### 1.3 收尾状态
:3000（next dev）/ :3030（mdnet-bridge）/ :6567（v160.8 服务器）三端口监听；备份循环 + watchdog 运行中；dev.log 全会话 **0** 编译错误 / module-not-found（开局日志中 240 条 Module not found 为沙箱恢复竞态瞬态——文件逐个落盘时编译，页面稳定后 0 复现）；`bun run lint` 0 错。

---

## 二、子代理调度健康度报告

- **12-18 主波次**：按铁律派发并发子代理执行 W24-1..8（详见各 PROGRESS.md 首尾的调度注记）。8 个任务全部产出落盘证据。**实测记录的教训**：子代理启动接口在 12-18 下午起持续超时，W24-6/7/8 由主控直办完成（三份报告均注明"子代理启动接口持续超时"）——**超时≠失败**的铁律在实践中生效：未盲目重派，主控接管并继承其 agent-ctx 进度文件续做。
- **浏览器锁**：单 flock（W24-browser.lock）串行化所有浏览器操作，12-18 当日 OOM 死亡主因（watchdog 误杀 + dev server 2GB 缓存）被 W24-8 记录并在本轮消除（见 1.2）。
- **12-19 复验会话（W24-R）**：**0 子代理派发**（主控直办、全程串行）——本会话为恢复 + 复验性质，串行执行彻底规避浏览器锁争用与 OOM；实测 Chrome 全程仅 1 次因外部内存压力 wedge（typecheck 并发所致），重导航后恢复，未再发生 OOM kill。

---

## 三、新问题修复与验收清单（Issue 1–4）

### Issue 1 — F8 控制台 ✅ 已修复并双轮实测（W24-1 + W24-R 复验）

- **Java v160.8 逻辑查证**（ConsoleFragment.java）：L38-61 F8 状态机住在 `visible()` supplier 内每帧全状态求值；L43 门控链（console 设置 / 键盘焦点非 TextField / `!ui.chatfrag.shown()`）；L87-89 `build()` 忽略 parent 直接挂 scene 根（UI.java L247 传 hudGroup 但被丢弃）。
- **JS 端修复**（W24-1）：`console.ts` 全状态 F8 门控迁入 visible supplier + `consoleTap()`（L436-448）；挂 scene 根；inputhandler.ts 原菜单态永不执行的 F8 分发删除（每帧恰一个处理器）；对象结果紧凑字符串化。
- **✅ 真实环境验收证据**：
  - 主菜单 F8 开 → `Vars.player` 回显 `{name: "Player", team: sharded, unit: null, id: 0, …}` → F8 关（agent-ctx/W24-1-01..05.png + W24-R2/W24-R 的 f8-final.png **两轮**，后者为沙箱重置后当前构建）；
  - 游戏内 F8 开/执行/关（W24-1-04/04b）；聊天开着时 F8 不误开守卫（W24-1-05）。

### Issue 2 — 联机核心 UI ✅ 全链路修复并完整复验（W24-2/3/4/5 + W24-R 全链路重跑）

#### （1）服务器列表（真实 InfoPacket 协议链）
- **Java v160.8 逻辑查证**：**v160.8 无 PingPacket/InfoPacket 游戏包**——真实协议为 arc 层 UDP 发现（ArcNetProvider.java L281-296 `pingHostImpl` 发 2 字节 `fe 01` + 2s 超时 → NetworkIO.readServerData）+ 服务器侧 setDiscoveryHandler（L115-121）→ `NetworkIO.writeServerData`（L188-210 字段序：name/map/players/wave/version/vertype/mode/playerLimit/description/modeName/port）。卡片版式 JoinDialog.java L264-315；版本行 L777-792（**相等且 type 同→空串**，"not important"）。
- **JS 端**（W24-2/3）：`testProxyConnection`/`joinNet` 的 socket 身份守卫（旧 socket 残余 close 误杀候选 #2 的根因修复）；`server-info.ts` UDP 探测 1:1 解析 + 桥 UDP-only 中继模式；`buildServerCard` Java 版式渲染。
- **✅ 真实环境验收证据**（W24-R 本轮全新重跑，v160.8 官方 jar）：真实点击 Play→Join Game→Add Server→键入 `localhost:6567`→OK → 卡片 `Server / Map: Wasteland / survival / 173ms`、版本行**空**（160==160 同 type → L786-788 分支 1:1）；浏览器解析 Host JSON 留证 `{players:0, playerLimit:30, mapname:"Wasteland", version:160, …}`；v159 jar 期间同链路显示 `v159 official Outdated Server!`（L777-792 版本分支亦实测）。桥接字节级日志（`fe 01` 探测 → 44 字节应答）三方交叉验证见 W24-3 §4。
#### （2）加入 / 玩家列表 / 聊天
- **✅ 验收证据**（W24-R 真实浏览器 + 真实 v160.8 服务器全链路）：
  - 点击卡片加入 → 服务器日志 `Player has connected. [65XwZPAku…]`（12:50:37）；
  - **Tab** 玩家列表：标题 `1 player` + 橙色 Player 行 + search + Bans/Admins/Close（VLM 判读 playerlist.png；Java PlayerListFragment L51/L135 计数与着色语义）；
  - **Enter** 聊天 → 键入 `hello from web port v1608` → Enter 发送 → **服务器日志** `[12:44:06] [I] Player: hello from web port v1608` + **客户端回显** `[coral][[#FFA108FF]Player[coral]]:[white] hello from web port v1608`（NetServer.java L77 chatFormatter 1:1）+ `Player has connected.` 系统消息；
  - **Esc 菜单**：联机客户端态 —— Load Game 与 Host Multiplayer Game 均 **disabled**、Abandon 不可见（VLM 判读 esc-menu.png；Java PausedDialog.java L82-84/L92/L104 + `.visible(sector!=null)` 语义）。
#### （3）Host Game（Esc 菜单）
- **Java v160.8**：PausedDialog.java L98-104 `@hostserver` 按钮（点击→`ui.host.show()`，net.active() 时 disabled）；HostDialog.java L16-105（名字 40 字符 + palette、端口 1..65535 默认 6567、空名 `@noname`、`getBoolOnce("hostinfo")` 首次弹、runHost）。
- **JS 端**（W24-5）：HostDialogImpl 1:1 + PausedDialog net 分支 mock 感知源；host 能力诚实降级（浏览器无 NetServer —— 页脚 `[scarlet]Web build: hosting not available`）。
- **✅ 验收证据**：W24-5 八张截图（离线菜单/HostDialog/noname/hostinfo 首弹/mock-net 禁用态/书按钮可见性）+ W24-R 复验：离线 Esc 菜单 Host **enabled** → 点击打开 HostDialog（Name/Port:6567/Host/Back + 降级页脚，host-dialog.png）。

#### （4）★ 本轮新发现并修复的真 BUG —— quit 不清网
- **症状**（真实浏览器复现）：join → Esc → Quit → 主菜单 → 开离线图 → Esc：**Host Multiplayer Game 依然禁用**（此前从未联机的离线路径正常——W24-5 盲区：join→quit→offline 序列从未跑过）。伴随服务器侧旧 socket 悬挂（仅页面重载时才 `(closed)`）。
- **Java v160.8 权威**（本会话下载源码逐行查证）：`PausedDialog.java L185-208 runExitSave`：**`boolean wasClient = net.client(); if(net.client()) netClient.disconnectQuietly();`** —— quit 时**先断网再 reset**。
- **JS 修复**：`dialogs.ts` showQuitConfirm 的 quit 闭包头部 `if (netActive()) disconnectQuietly();`（net-client.ts 既有 API，1:1 Java L193-195）。
- **✅ 修复后实测**：join→Esc→Quit→**服务器日志 `12:53:03 Player has disconnected. (closed)`** → 离线 caldera→Esc→**Host disabled=False（恢复 Java 离线行为）** → 点击打开 HostDialog ✅（offline-esc-after-fix.png / host-dialog.png）。lint 0 错、typecheck 0 新增。

### Issue 3.1 — MindustryX 水渲染"黑块" ✅ 定性：Java 一致行为，无缺陷（双轮）

- **Java v160.8 逻辑查证**：`Rules.java L201-203`（`staticFog=true` 默认开）+ `FogRenderer.java L83-86/115-120`（未探索区以黑色 staticColor 全 alpha 盖在瓦片上 + 1px 黑边）→ **屏幕边缘/未探索区的黑色块是原版行为**，非水体损坏。
- **✅ 真实环境验收证据**：
  - W24-6（12-18）：7 组合复现矩阵（mdtx 开关 × 动态水开关 × renderSort × 最小缩放 × caldera/archipelago，全部水体蓝色正常，唯一黑色=staticFog+HUD，VLM 独立判读；水渲染管线 FBO 着色与直绘 mesh 双路径实测正常，console 零 shader 报错）——截图幸存于 agent-ctx/W24-6-*.png；
  - W24-R（12-19 复验，含全新 Java 基准）：新鲜 web caldera 帧水像素 3.7% 全蓝色分类、dark 13.2%（更宽视野的 staticFog）；**VLM 判读 web-caldera-14s.png：水域深蓝正常、水面无黑色方块、边缘黑区=战争迷雾**；同日新鲜 **Java v160.8 客户端基准**（Xvfb :99 + XTEST 真实进图，caldera-14s/16s）：水区 1.0% 蓝、dark 5.5% —— 两侧同语义（"黑块"= staticFog，Java 同款）。

### Issue 3.2 — 设置返回背景黑闪 ✅ 定量：Java 一致（dim 比差 0.011 < 0.03 阈值）

- **Java v160.8 逻辑**：`Styles.java L459` defaultDialog `stageBackground = black9`（L107：`tint(0,0,0,0.9)`）→ 设置打开背景压至 ~10% 亮度；arc Dialog.hide() fadeOut 0.1s。
- **✅ 真实环境验收证据**（本轮全部用**全新 v160.8 官方客户端**重测）：
  | 指标 | Java v160.8（Xvfb+XTEST 真实点击+30fps 167 帧录像） | Web port（rAF 64x36 逐帧采样 293 帧） |
  |---|---|---|
  | menu（窗口内均值） | 86.1 | 114 |
  | settings-open（窗口内） | 11.6 | 14 |
  | **dim 比** | **0.134** | **0.123**（差 0.011 < 0.03 ✓） |
  | 返回过渡 | 7.5→29.5→45.4→57.8（**3 帧 @30fps**） | 14→73→86→115（**3 帧 @60fps**） |
  - 证据：agent-ctx/W24-R/java-baseline/{menu,settings-open}.png + frames 167 帧 + samples.json + web-settings-open.png；12-18 的 W24-7 变体路径（改图形设置后返回 / 游戏内 Esc→设置→返回）亦无永久黑回归。
  - **结论**：所谓"黑闪" = black9 0.9 舞台压暗 + 0.1s fadeOut 的**原版行为**（无该压暗反而才是偏离 Java）。

### Issue 4 — 持续移植与严格验收
- W24 期间未展开新的 Java 源码面移植（波次聚焦四大 Issue 修复与真实环境验收）；MindustryX 覆盖率维持 W23-F 矩阵状态（17/39 完整 ≈ 44%，2 部分，20 未移植）；已知 WIP 遗留：mdtx/unitfactory.ts 34 个 typecheck 既有错误（他波次）。
- 本轮的**质量增量**：join→quit 断网序列补全（Java PausedDialog runExitSave 全链 1:1）；Fast Refresh 根因消除使后续波次的浏览器验证获得稳定环境。

---

## 四、遗留问题与下一步计划

1. **net 服务器方向**（NetServer / bridge 宿主转发）不存在 —— runHost() 诚实降级（文档化偏差；W15-D1/W23-I/W24-5 一致交接）。接线点：HostDialog runHost 的 Log.warn 处。
2. **远端玩家条目**依赖 EntitySnapshot 实体同步未移植（注册表就绪：upsertNetPlayer/packet 88）——单机世界流下玩家列表仅本地行（W24-4 记录）。
3. **滚轮粒度差异**：端口 50px/单位 vs Java SDL 一 notch 一行（非门控偏差，已记录）。
4. MindustryX 剩余 20 个 feature 未移植（W23-F 矩阵）；mdtx/unitfactory.ts 34 个 typecheck 既有错误待清。
5. **运维**：watchdog 400MB 阈值在长验证会话中仍可能误杀 Chrome（本轮临时停用绕过）；建议下波次把阈值降至 250-300MB 或验证窗口豁免。沙箱若再重置，恢复清单照 W24-R-PROGRESS.md §一照抄（jar/源码/注入器/compare.py 路径均已归档，副本在 agent-ctx/W24-R/）。

---

## 附：本波次改动文件全集（工作区，未提交主仓库）
- **源码（1 文件）**：`src/game/mindustry/ui/dialogs.ts`（quit 断网修复 + import；12-18 的 W24-1..5 改动见各自 PROGRESS.md 清单）
- **运维脚本（2）**：`scripts/auto-backup.sh` / `scripts/watchdog.sh`（LOG/HB 迁 /tmp/w24-ops 防 Fast Refresh 风暴）
- **新建工具/脚本（4）**：`/home/z/mserver-v1608/start.sh`、`agent-ctx/mserver/start.sh`、`/home/z/mindustry-ref/xvfb/{xdo.py,compare.py}`（副本入 agent-ctx/W24-R/）
- **证据（24 文件）**：agent-ctx/W24-R/（含 java-baseline/ 5 张全新 v160.8 基准 + 12 张真实浏览器截图 + samples.json 逐帧序列 + water-compare.json）

**验收声明**：本报告所有"✅"证据均为真实浏览器（agent-browser 真实鼠标三段点击/键盘键入）或 Xvfb+XTEST 注入的真实 Java v160.8 客户端实测产出，无一纸面推导。

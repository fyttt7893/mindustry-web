# W24-R — 沙箱重置后恢复 + 真实环境复验 + 新 bug 修复（主控直办）

## 背景
W24 主波次（W24-1..8，见各 PROGRESS.md）在 12-18 完成后，沙箱环境于 12-19 重置：
`/home/z/mindustry-ref/`（Java 源码树 / jar / 服务器 / xvfb 工具链）全部丢失；
`/home/z/my-project` 工作区（含全部 W23/W24 成果与 agent-ctx 证据）完整保留，但
dev server / v160.8 服务器 / Xvfb / 备份循环 / watchdog 全部死亡。本会话（主控直办，
子代理接口本会话未派发 —— 全部操作为串行真实环境操作，规避浏览器锁争用与 OOM）。

## 一、基础设施恢复（全部完成）
| 设施 | 恢复方式 | 状态 |
|---|---|---|
| dev server :3000 | `setsid nohup bun run dev` 重启 | ✅（重启 2 次：OOM-kill 后 + Java 捕获期让内存） |
| v160.8 服务器 :6567 | 先用幸存的 agent-ctx/mserver jar（**发现是 build 159**）；后从 GitHub Releases 下载 **v160.8 官方 server-release.jar** 于 /home/z/mserver-v1608 | ✅ `host` 命令后 "Opened a server on port 6567"（Wasteland） |
| Java v160.8 源码树 | GitHub tag v160.8.zip 下载解压 /home/z/mindustry-ref/mindustry | ✅（JoinDialog.java/PausedDialog.java/NetClient.java 等行号可查证） |
| Java v160.8 客户端 jar | 同 Releases Mindustry.jar（88.5MB, sha256 6dd6da92…） | ✅ Xvfb :99 上 boot（日志 "Version: 160.8"） |
| Xvfb :99 | 1280x720x24 重启 | ✅ |
| XTEST 注入器 | libXtst 丢失（无 root 不可装）→ `pip install python-xlib` 重写 xdo.py（d.xtest_fake_input，事件码 6/2/3/4/5） | ✅ move/click/key 全通 |
| 像素对比工具 compare.py | 按 W24-8 文档接口重建（numpy diff-rate/MSE/PSNR/grid/heatmap/crop） | ✅ 自检：同图 diff 0.0 / PSNR ∞ |
| mdnet-bridge :3030 | 沙箱重启后自带 | ✅ |
| 备份仓库 | 本地 git 历史与 backup 远端**历史无关**（恢复进程重建）；远端止于 12-13（W23/W24 从未推过）→ 丢失风险！已 `git merge -s ours --allow-unrelated-histories backup/main` + push（5a1739c..a7cb8ad）+ auto-backup-loop 重启 | ✅ 每分钟心跳（写 /tmp/w24-ops，见下） |
| watchdog | 重启 | ✅（验证期间临时停用防误杀，后恢复） |

## 二、发现并修复的环境级问题（影响所有后续真实环境验证）
1. **Fast Refresh 风暴根因**：项目树内**任意**文件写入（png 截图、.log 追加、heartbeat touch）
   每次触发 2 个 Fast Refresh → 游戏页状态被重置（对话栈清空）。实证：png 写 +2、log 写 +2、
   无写入 70s +0。修复：ops 脚本（auto-backup.sh / watchdog.sh）的 LOG/HB 全部改写到
   /tmp/w24-ops/；服务器迁出项目树（agent-ctx/mserver → /home/z/mserver-v1608）；截图改存
   /tmp/w24r（收尾拷回 agent-ctx）。验证：70s 心跳窗口 Fast Refresh **0 次**。
2. **watchdog 400MB 阈值误杀验证中的 Chrome**（12:33:01、12:35:06 两次 pkill chrome 实录）
   → 验证期间停用，收尾恢复。

## 三、四大 Issue 真实环境复验（全部通过，证据 agent-ctx/W24-R/）

### Issue 1 — F8 控制台 ✅
- 主菜单 F8 开（cfShown true）→ 键入 `Vars.player` → Enter 执行
  （回显 `{name: "Player", team: sharded, unit: null, id: 0, …}` + `[lightgray]> Vars.player`）
  → 再 F8 关。修复代码（W24-1）在重置后的工作区中完好，无需改动。
- 证据：f8-final.png（当前构建）、W24-R2-f8-menu-exec.png；修复后构建再验一轮全通过。

### Issue 2 — 联机全链路 ✅（真实浏览器 + 真实 v160.8 服务器）
1. **服务器卡片**：真实点击 Play→Join Game→Add Server→键入 `localhost:6567`→OK；
   v159 jar 显示 "v159 official Outdated Server!"（版本分支渲染正确）→ 换 **v160.8 jar** 后
   卡片 `Server / Map: Wasteland / survival / 173ms`，版本行空（160==160 且 type 相同 →
   Java JoinDialog.java L786-788 "not important" 分支 1:1）。Host JSON 留证。
2. **加入**：真实点击卡片 → 服务器日志 `Player has connected. [65XwZPAku…]`。
3. **玩家列表**：Tab 真实按键 → "1 player" 标题 + 橙色 Player 行 + search + Bans/Admins/Close
   （VLM 判读 playerlist.png）。
4. **聊天**：Enter 开 → keyboard type "hello from web port v1608" → Enter 发 →
   服务器日志 `Player: hello from web port v1608`（12:44:06）+ 客户端回显
   `[coral][[#FFA108FF]Player[coral]]:[white] hello from web port v1608`
   （NetServer.java L77 chatFormatter 1:1）。
5. **Esc 菜单**：联机态 Load Game/Host Multiplayer Game 均 disabled、Abandon 不可见
   （Java PausedDialog.java L82-84/L92/L104 语义，VLM 判读 esc-menu.png）；
   HostDialog 离线路径完整打开（Name/Port:6567/Host/Back + 诚实降级页脚）。

### **新发现并修复的真 BUG（本轮成果）：quit 不清网（join→quit→离线 Esc 菜单卡死禁用）**
- **症状**：真实 join→真实 Esc-Quit→主菜单→开离线 caldera→Esc：Host Multiplayer Game
  依然 disabled=True（此前 W24-5 只测过"从未联机"的离线路径，此序列从未跑过）。
- **Java 权威（v160.8 本会话下载源码查证）**：`PausedDialog.java L185-208 runExitSave`：
  `boolean wasClient = net.client(); if(net.client()) netClient.disconnectQuietly();`
  —— **先断网再 reset**；且服务器侧佐证：quit 后旧 socket 悬挂，直到页面重载才 `(closed)`。
- **修复**：dialogs.ts showQuitConfirm 的 quit 闭包头部加 `if (netActive()) disconnectQuietly();`
  （net-client.ts 既有 API，1:1 Java L193-195）。
- **修复后实测**：join→Esc→Quit→（服务器日志 `12:53:03 Player has disconnected. (closed)`）→
  离线 caldera→Esc→**Host Multiplayer Game disabled=False**（恢复 Java 离线行为）→
  点击打开 HostDialog ✅。lint 0 错、typecheck 无新增。

### Issue 3.1 — 水渲染 ✅（无缺陷定性复验）
- 新鲜 web caldera 帧（web-caldera-14s/16s.png）：水像素 3.7% 全蓝色分类；
  VLM 判读：水域深蓝正常、**水面无黑色方块**、边缘黑区=staticFog（Java 同款）；
  新鲜 Java v160.8 基准（java-baseline/caldera-14s.png）：同图水区 1.0% 蓝、
  dark 5.5%（含 staticFog）——两侧同语义。
- 佐证：W24-6 的 7 组合复现矩阵（截图幸存于 agent-ctx/W24-6-*.png）。

### Issue 3.2 — 设置黑闪 ✅（Java 一致定量复验）
- 新鲜 Java v160.8 基准（xvfb :99 + XTEST 真实点击 Settings (411,466) / Back (645,666)，
  ffmpeg x11grab 30fps 167 帧录像，frames/f001-f167）：menu 窗口均值 86.1 → settings-open
  窗口 11.6（**dim 比 0.134**）；Back 过渡 7.5→29.5→45.4→57.8（**3 帧 @30fps ≈ 0.1s**）。
- Web rAF 逐帧采样器（64x36，samples.json 293 帧）：menu 114 → settings-open 14
  （**dim 比 0.123**）；Back 过渡 14→73→86→115（**3 帧 @60fps**）。
- 判定：dim 比差 0.011 < 0.03 阈值；过渡帧数两侧均 3 帧。**黑闪=Java black9 0.9 舞台压暗 +
  0.1s fadeOut 的原版行为**（Styles.java L459/L107），非缺陷。

## 四、改动文件（本会话）
1. `src/game/mindustry/ui/dialogs.ts` — quit 闭包 disconnectQuietly 修复 + import（唯一源码改动）。
2. `scripts/auto-backup.sh` / `scripts/watchdog.sh` — LOG/HB 路径迁 /tmp/w24-ops（防 Fast Refresh 风暴）。
3. `agent-ctx/mserver/start.sh`、`/home/z/mserver-v1608/start.sh` — 服务器（项目外）启动脚本。
4. `/home/z/mindustry-ref/xvfb/xdo.py`、`compare.py` — 工具链重建（副本存 agent-ctx/W24-R/）。

## 五、lint / typecheck
- `bun run lint` ✅ 0 错；`bunx tsc -p tsconfig.check.json`：全部既有错误（34×mdtx/unitfactory.ts +
  1×inputhandler.ts L3443），本会话改动文件 **0 新增**。
- dev.log 全会话 **0** module-not-found / 编译错误（开局 240 条 Module not found 为沙箱恢复
  竞态瞬态 —— 文件逐个落盘时编译；后续 0 复现）。

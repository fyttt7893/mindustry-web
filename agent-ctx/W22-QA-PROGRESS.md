# W22-QA — 最终质量门验证（纯验证轮，零代码改动）

任务：W22-QA 六项检查（lint / typecheck / dev server / browser e2e / backup / watchdog）。
日期：2026-12-13 14:30–14:56 UTC。**总判定：6/6 PASS。**

## 检查表

| # | 检查 | 结果 | 证据摘录 |
|---|---|---|---|
| 1 | lint | **PASS** | `bun run lint`（eslint .）→ **exit 0**，无任何输出（两次独立运行确认） |
| 2 | typecheck | **PASS** | `bun run typecheck`（tsc --noEmit -p tsconfig.check.json）→ **exit 0**，无输出 |
| 3 | dev server | **PASS** | `curl http://localhost:3000/` → **200**（<1s）；dev.log 尾部持续 `GET / 200 in 28-81ms (render: 25-76ms)`；未重启（遵循 W22-CONTEXT） |
| 4 | browser e2e | **PASS**（经 Playwright 完成截图+eval；见 §2 环境注记） | boot 日志 `[boot] Total time to load: 21953ms`；`typeof __game` → **"object"**；`__game.state` → `{isMenu:true, isGame:false, rendererOk:true, uiOk:true, coreOk:true, canvasCount:1}`；`__game.state.map` → `{"name":"","tags":{}}`（主菜单态空图）；**PAGE_ERRORS 0**、console 0 条 [error]；截图 1280×720 PNG 242KB（`agent-ctx/W22-QA-home.png`，非空白） |
| 5 | backup 循环 | **PASS** | `agent-ctx/backup.heartbeat` mtime 14:53:54（距检查 ~56s < 2min）；进程存活：PID 1856 `bash -c while true; do /home/z/my-project/scripts/auto-backup.sh; sleep 60; done`；`git log --oneline -2` → `0771d2b / fb8045d` 均为 auto-backup 提交；`git push backup main --quiet` → exit 0，**BACKUP-PUSHED**；backup.log 尾部 `14:53:56 / 14:54:59 PUSH-BACKUP ok` |
| 6 | watchdog | **PASS** | `pgrep -f watchdog.sh` → PID 1849 `bash scripts/watchdog.sh` 存活；watchdog.log 活跃（最近条目 14:53:35 `:3000 up, dev active -> skip preventive restart`） |

## 1. VLM 截图判定（glm-5.3-flash，`z-ai vision`）

对 `agent-ctx/W22-QA-home.png` 三问三 ✅：
1. **是否正常渲染** — ✅ 正常：MINDUSTRY 像素 logo、背景演示地图（矿石/石块/飞行单位）纹理与光照正常，UI 图标/字体清晰，无花屏撕裂。
2. **是否主菜单界面** — ✅ 是：Play / Database / Editor / Mods / Settings / Quit 六项菜单，顶部版本号，左下 Discord 图标，动态演示图背景。
3. **有无白屏/崩溃/明显异常** — ✅ 无白屏无崩溃。仅两处非异常可留意点（左下 "N" 圆形按钮、右上紫色小飞船 = 菜单动态背景一部分）。
VLM 原文结论："Web 移植版成功加载并正常进入主菜单，渲染质量良好，无需修复。"

## 2. 环境注记（重要发现，非游戏缺陷）：agent-browser Chrome 被 watchdog 低内存收割

- agent-browser（chrome-for-testing 158, `--use-angle=swiftshader-webgl`）多轮会话在游戏 boot 完成进入主菜单渲染后整体死亡（URL → about:blank，`[agent-browser] relaunched browser`），截图多次拍到空白页（3420B/1453B PNG）。
- 精确定时轮询定位：死亡发生在 `[boot] Total time to load` 打出后数秒内（菜单 WebGL 渲染拉高内存时）；640×360 视口可存活更久（>24s）。
- **根因实锤（watchdog.log）**：`LOW-MEM <400MB -> pkill chrome` 于 14:43:54、14:46:59、14:48:04、14:49:39、14:50:15、14:50:50、14:52:55、14:53:30 反复触发 —— 与 agent-browser 死亡时间一一对应。内核 dmesg 另有 13:56–13:58 4 次 chrome renderer OOM-kill（前序会话）。即：**浏览器死 = watchdog 保 dev server 的内存保护行为，非页面崩溃**。
- 在一次存活的 agent-browser 会话中仍直接完成了规定 eval：`typeof __game` → "object"、`__game.state.map` → `{"name":"","tags":{}}`、`agent-browser errors` → 空（0 条）。随后会话被 pkill。
- **替代路径**：Playwright chromium（同 W22-R6r 已验证路径）一次性跑完规定五步（boot 等待/截图/typeof __game/map/errors/console），全部通过；脚本与产物：
  - 脚本 `agent-ctx/W22-QA-e2e.cjs`；截图 `W22-QA-home.png`（主用）、`W22-QA-home-b.png`（+2s 复核，两帧均 242KB 有内容）；console 全录 `W22-QA-e2e-console.txt`（尾部：`maps: 114 default maps` → `Total time to load: 21953ms` → `[Audio] Audio locked — playback calls dropped until first user gesture`（预期行为，等待用户手势）。
- **建议（移交主控）**：① 浏览器类 QA 在内存紧张时段改用 Playwright（本次已验证可靠）；② 若要 agent-browser 稳定，watchdog 的 `pkill chrome` 可改为豁免指定 PID/会话或阈值调低；③ next-server RSS ~1.75GB（42%）是内存紧张主源，长期可考虑 dev 构建缓存瘦身。

## 3. 规定动作执行明细

- lint/typecheck 各跑两遍（一遍含管道 tail、一遍直跑存 /tmp/lint.log /tmp/tc.log）双确认 exit 0。
- dev server：curl 200 ×1；dev.log 尾 5 行正常；未触发重启分支（>30s 无响应才走 watchdog 查杀流程）。
- agent-browser：open/wait 25000/screenshot/eval×2/errors 均执行过（round1-3 + 640×360 round + 计时轮询诊断）；无 daemon 无响应情况，无需 close-重试；页面"wedged/空白"两轮重启重试已用尽 → 转入 Playwright 完成（结果见 §检查表 #4）。
- 备份：heartbeat/进程/git log/git push backup（仅 backup 远端，未碰 origin，符合 W22-CONTEXT"主仓库仅人工提交"红线）。
- watchdog：进程存活 + 日志活跃。
- 未启动/重启 dev server、未启动 Java xvfb 游戏、未改任何 src/ 代码（纯验证任务）。

## 4. 本轮产物清单（全部 agent-ctx/）

| 文件 | 说明 |
|---|---|
| `W22-QA-e2e.cjs` | Playwright 端到端验证脚本（boot 等待 + eval + 双截图 + console/pageerror 收集） |
| `W22-QA-home.png` | 主菜单截图 1280×720 242KB（VLM 判定对象） |
| `W22-QA-home-b.png` | +2s 复核截图（非空白佐证） |
| `W22-QA-e2e-console.txt` | 浏览器 console 全录（0 error / 0 pageerror） |
| `W22-QA-PROGRESS.md` | 本文件 |

## 5. 结论

**六项质量门全部 PASS**：lint exit 0、typecheck exit 0、dev 200、浏览器端到端（__game=object、isMenu=true、0 fatal、VLM 三问全过）、备份循环心跳+push 正常、watchdog 存活。唯一注记为环境级：watchdog 低内存 pkill chrome 使 agent-browser 不稳，已用 Playwright 完成同等验证并留改善建议。

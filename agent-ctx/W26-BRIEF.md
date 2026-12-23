# W26 共享简报（所有子代理必读）

## 环境（2026-12-20 主控已验证）
- 工作区: `/home/z/my-project`（Next.js 16 dev，:3000 已在跑 —— **严禁重启/kill dev server**，严禁 `bun run build`）
- mdnet-bridge :3030 运行中（联机用，本波次非必需）
- v160.8 服务器 :6567 运行中（/home/z/mserver-v1608，当前 hosting Fortress，非本波必需）
- Xvfb :99 运行中（1280x720x24；XTEST 注入需 `DISPLAY=:99` + python-xlib 已装）
- Java 原版参考源码: `/home/z/mindustry-ref/Mindustry-160.8/core/src/mindustry/...`
- MindustryX 参考源码: `/home/z/mindustry-ref/MindustryX/src/mindustryX/...`
- v160.8 官方客户端: `/home/z/my-project/Mindustry.jar`（88.5MB）
- 像素对比工具: `agent-ctx/W24-R/compare.py`；XTEST 注入: `agent-ctx/W24-R/xdo.py`
- **内存极度紧张（可用 <700MB）**：严禁多开 Chrome 标签；严禁并行第二个浏览器代理

## 浏览器锁（绝对红线）
- 锁文件: `agent-ctx/browser.lock`。启动浏览器前：若文件存在且内容不是自己且 mtime < 30 分钟 → 等待或转静态工作；获锁 = `echo "W26-X $(date +%s)" > agent-ctx/browser.lock`；释放 = `rm -f agent-ctx/browser.lock`
- agent-browser CLI 已安装（v0.45.0），daemon 常驻。**同一时间只有一个代理使用 agent-browser**

## 游戏状态探针（主控已验证可用，照抄即可）
```bash
agent-browser open http://localhost:3000          # 或 ?mdtx=true / ?device=mobile
agent-browser wait --load networkidle; sleep 8    # 等 boot
# 状态读取:
agent-browser eval "(() => { const g=window.__game; return JSON.stringify({menu:g.state.isMenu,playing:g.state.isPlaying}); })()"
# 快速开局（随机地图，无需 UI 驱动）:
agent-browser eval "window.__game.startGame(null,{}) ? 'STARTED':'FAIL'"; sleep 12
# 对话框控制（UI 键: settings/paused/database/loadGame/research/schematics/editor/maps/mods/campaign/host/join/about/chatfrag...）:
agent-browser eval "window.__game.UI.settings.show()"
agent-browser eval "window.__game.UI.settings.hide()"
# 场景状态:
agent-browser eval "(() => { const s=window.__game.Core.scene; return JSON.stringify({hasDialog:s.hasDialog(),hasField:s.hasField(),rootChildren:s.root.children.length}); })()"
# 输入活性探针（Issue 1 标准判据）:
agent-browser eval "(() => { const u=window.__game.control.player.unit; return JSON.stringify({px:u.x.toFixed(2),py:u.y.toFixed(2)}); })()"
agent-browser keydown w; sleep 2; agent-browser keyup w
agent-browser eval "(() => { const u=window.__game.control.player.unit; return JSON.stringify({px:u.x.toFixed(2),py:u.y.toFixed(2)}); })()"
#   → y 坐标增加 ≈ 250-350 = 输入正常；不变 = 输入冻结！
# 鼠标真实点击: agent-browser mouse move X Y; agent-browser mouse down left; agent-browser mouse up left
# 截图（一律存 /tmp/w26-ops/shots/，严禁写项目树）: agent-browser screenshot /tmp/w26-ops/shots/xxx.png
# 控制台: agent-browser console / agent-browser errors
```
- 内容注册表: `g.content.byType(0)` = items、`(1)` = blocks、`(2)`=liquids、`(5)`=units（ContentType enum 顺序）
- 世界: `g.world.tiles.get(x,y)`；放置建筑: `tile.setBlock(block, teamObj, rotation)`（teamObj 取自已有建筑 `t.build.team`）
- `__game` 完整导出见 `src/game/boot/launcher.ts` L632-657

## 已验证的基线事实（Phase 1 主控直办）
1. **typecheck 基线**: `bunx tsc --noEmit -p tsconfig.check.json` = **35 错误**（34 个在 `src/game/mods/mdtx/unitfactory.ts` — W25 半成品死代码，未接线进 bundle + 1 个 `inputhandler.ts:3443` BuildPlan/BuildPlanLike）。lint = 0 错。CI 用 `bun run typecheck`（同 tsconfig.check.json）→ 当前推送必红。
2. **Issue 1 未复现路径**（桌面模式）: ESC 暂停菜单开关 / settings.show()+hide() / settings 内 Back 按钮真实点击 / chat(Enter+Escape) —— WASD 探针全部正常。
3. **Issue 1 高嫌疑代码**: `src/game/arc/scene/dialog.ts` L418-426 —— hide() 时若 `fadeDuration>0 && color.a>0` 挂 `ignoreTouchDown` 捕获监听（吞掉全部输入），声称"下次 show() 时移除"(L362)。若淡出中断（remove 前 color.a 永不归零 / act 停跑）→ **永久冻结**。另查: `mdtx/overlayui.ts` 窗口、`hud.ts` 层叠全屏元素、全局事件监听器泄漏。
4. **Issue 2 未复现路径**: 机械钻放铜矿 lastDrillSpeed=0.0046 正常。嫌疑: `production.ts` L454 BurstDrill `progressv/(delay-20)` 除零、L617 `stringsFixed(NaN)` 渲染为乱码、`item.hardness` undefined → drillTimeOf NaN。需遍历 6 种钻头 × 多矿石实测。
5. **Issue 3/4**: mdtx=true boot 无报错；overlay（Z 键）+ Add Panel（+ 按钮）+ Quick Settings 窗口全部正常。**设置行数 ≈ 11-37 行 vs 目标 71+/89**。MindustryX Java 参考: `features/SettingsV2.kt`（全量设置项清单）。W23-F 覆盖矩阵: `agent-ctx/W23-F-COVERAGE.md`。
6. **git**: 主仓库 remote = `main-repo`（HEAD 490155f = W22），备份 = `backup`。**主仓库严禁自动 push**（Phase 5 主控人工执行）。

## 铁律（每个代理必须遵守）
1. **轮次预算**: P0 ≤ 50 轮、P1 ≤ 80、P2 ≤ 100。触顶 → 停止 + 写入已有成果到 PROGRESS + 标记"部分完成"。**严禁无限延长**。
2. **进度心跳**: 每个实质步骤前后写 `agent-ctx/W26-<ID>-PROGRESS.md`（时间戳 + 动作 + 结果）。
3. **临时文件隔离**: 一切截图/日志/脚本输出 → `/tmp/w26-ops/`。**严禁写 src/ 或项目根**（Fast Refresh 风暴会重置游戏页面）。
4. **严禁 `bun run build`**、严禁 kill dev server、严禁 3000 以外端口开 Next。
5. 修复后**必须真实浏览器验证**（探针方法见上），截图证据存 `/tmp/w26-ops/shots/`。
6. 改完代码后 `bunx tsc --noEmit -p tsconfig.check.json` 必须 0 错（不新增错误）+ `bun run lint` 干净。
7. 最终报告写入 `agent-ctx/W26-<ID>-FINAL.md`（中文）。

# W20-R 共享简报（第二波）— Mindustry JS 移植

## 0. 当前基线（必读）
- 第一波 W20（A1-A9/B1-B2）已完成大量工作，随后沙箱再次重置。主控已完整恢复：
  **当前基线 = git `8d5bd61` + 每分钟自动备份**。tsc 全绿（0 错误）、eslint 全绿、dev :3000 HTTP 200。
- 仓库铁律（已落实）：**主仓库 `fyttt7893/mindustry-web` 只接受主控人工审查后的手动提交，任何代理绝对禁止一切 git 写操作**（commit/push/checkout/reset 都不行；自动备份脚本每分钟 `git add -A` 把你的文件上云）。只允许 `git log`/`git show` 读操作。
- 第一波成果（全部在树上）：A2 战役退出保存（sector-save.ts 349 行）、A3 MindustryX `?mdtx=true`（mods/mdtx/ 10 文件）、A4 v160.8 内容层移植（部分）、A5 CI（.github/workflows/ci.yml）、A6 Erekir 载荷经济、A7 战役发射方块（launch.ts 等）、A8 海军碰撞层修复、B1 炮塔/防御 6 修复、B2 电力/热/状态 8 修复。
- **未完成（本波任务）**：A1 挖矿/建造互斥 live repro（用户 New Issue 1 核心）、A2/A3/A6/A7 的浏览器端验证、A4 内容层完整性、W19 遗留 Live 验证、v160.8 行为层增量、新领域深度审计。

## 1. 地面规则（违反=任务失败）
1. **只编辑 `/home/z/my-project/src/**` 与 `/home/z/my-project/mini-services/**`**。
2. **绝不 kill/restart dev server**（:3000 由主控+watchdog 管理，Turbopack 热更新）。改完等 5-10 秒再验证。
3. **文件所有权独占**（见 §4）。碰别人的文件=竞态事故。根因落在别人文件：不要改，写进最终报告"移交"节。
4. **TDZ 防范**：禁止模块作用域注册回调依赖其他模块值；禁止新建循环 import；跨模块 hook 走 `world/blocks/behavior-bridge.ts` 的 var-hoisted registry 模式。
5. **lint 必须过**：`cd /home/z/my-project && bun run lint`（只对改的文件负责）。
6. **typecheck 不得回红**：`bunx tsc --noEmit -p tsconfig.check.json`（当前 0 错误；tsc 占 ~1GB 内存，收尾时跑一次即可，平时用 lint）。
7. 修复代码必须带 Java 引用注释：`// Java: Unit.java L123-130 — exact behavior`。
8. **严禁脑补**：用户问题原样描述（见 §5），必须先在 Java 源码找到确切逻辑（类+方法+行号）再动手。
9. **新文件防丢失警告**：平台清洁工曾删除恢复后 2 分钟内的文件（只发生过 upload/ 遗留目录一例，src/ 文件从未被删）。新建文件后 90 秒请再确认存在；若消失立即重建（自动备份 60 秒一轮是你的保护网）。

## 2. Java 参考库（已克隆完毕，立即可用）
- **v159.7 基线**（1:1 对照基准）：`/home/z/mindustry-ref/mindustry`（sparse: core/src + server/src）
- **arc 框架**（v159.7 锁定提交 208a754）：`/home/z/mindustry-ref/arc`
- **v160.8 最新官方**（仅 R6/R7 使用）：`/home/z/mindustry-ref-latest/mindustry`
- **MindustryX**（仅 R10 使用）：`/home/z/mdtx-ref`
- grep 示例：`rg -n "mineTile" /home/z/mindustry-ref/mindustry/core/src/mindustry --type java`

## 3. 浏览器互斥锁（4GB 内存，同时仅 1 个会话）
```bash
LOCK=/home/z/my-project/agent-ctx/W20-browser.lock
while ! mkdir "$LOCK" 2>/dev/null; do sleep 20; done
echo "W20-R1 $(date +%s)" > "$LOCK/owner"
# 持有上限 20 分钟；owner epoch 距今>1200s 可 rm -rf 后重抢
# 用完立即：agent-browser close; rm -rf "$LOCK"
```
- 静态优先：能用 Java 对照+grep 确证的不用浏览器。**R3 是浏览器主力**；R1/R2/R4/R5 仅在收尾验证时抢锁，抢不到就排队/降级静态。
- 会话 `--session W20R-XXX`；截图存 `agent-ctx/W20R-{ID}-*.png`。
- 环境坑（W19/W20 备忘）：probe eval 输出需 JSON 双解码；KeyboardEvent 必须带 `code`；worldToScreen 有 ~1 tile 漂移，用 `inputHandler.mouseWorldAt(px,py)` 往返校准；move 后 sleep ≥1 帧再 press；watchdog 在 available<400MB 时会杀 chrome（正常，稍后重试）。
- 进入游戏：菜单 → Play → Custom Game → 选地图；战役 = Play → Campaign → 选星球 → 选 sector → Launch。移动端模拟 `?device=mobile`。

## 4. 文件所有权表（W20-R 第二波；"只读"=可读禁改）
| 代理 | 独占文件/目录 | 任务 |
|---|---|---|
| R1 | input/**（inputhandler/commandmode 等）, entities/unit.ts, ai/types/miner-ai.ts, ai/types/builder-ai.ts | New Issue 1 挖矿/建造互斥 live repro + 修复 |
| R2 | game/sector-save.ts, io/**, ui/dialogs.ts（仅退出段） | New Issue 2 战役退出保存 浏览器端验证 + 缺口修复 |
| R3 | 只读+截图（缺陷写报告不改码；仅 ui/** 完全无人认领文件的一行级小修允许，dialogs.ts 禁改） | W19 遗留 Live 验证清单 |
| R4 | world/blocks/payloads.ts, world/blocks/units.ts, ai/index.ts, ai/types/assembler-ai.ts, ai/types/prebuild-ai.ts, entities/bullets-extra.ts, ui/blockconfig.ts | Erekir 载荷经济端到端验证 + 缺口补齐 |
| R5 | world/blocks/launch.ts, content/blocks.ts（仅 launch 段）, world/blocks/storage.ts, ui/dialogs-campaign.ts, game/research.ts | 战役发射方块浏览器验证 + 缺口修复 |
| R6 | content/units.ts, content/blocks-def.ts, core/vars.ts（仅版本字段段）, content/statuses.ts（若 v160.8 有 diff） | v160.8 内容层完整性收尾 |
| R7 | world/blocks/distribution.ts, world/blocks/crafters.ts, world/blocks/production.ts, world/blocks/liquids.ts, entities/bullets.ts, entities/damage.ts, entities/effects.ts | v160.8 行为层增量移植（自有域） |
| R8 | 只读审计（不改码，产出报告） | 深度审查③ logic/游戏状态域（logic.ts, core/state.ts, core/game.ts, core/logic? 对照 Logic.java/GameState.java/GameControl.java） |
| R9 | 只读审计（不改码，产出报告） | 深度审查④ 渲染域（graphics/**: renderer/worldrenderer/unitrenderer/minimap 对照 Java） |
| R10 | mods/mdtx/**（独占；集成只经既有 launcher.ts 挂载点，不得改 launcher.ts） | MindustryX 第二批功能（RenderExt 过滤器/雷达/小地图增强） |
| R11 | scripts/**, .github/**, /home/z/clone-*.sh（基础设施；禁改游戏码） | 基础设施：参考库校验、CI 监控修复、仓库健康 |
| 共享 | behavior-bridge.ts（尾部原子追加）、content/blocks.ts 除 launch 段外只读（R6 在 content/blocks.ts 的非 launch 段改动需与 R5 错开编辑时机） | |

## 5. 用户问题原样描述（严禁脑补）
- **New Issue 1（纠正 W19 误判）**："我指的是**不应该可以一边挖矿一边建造**。请查阅原版 Java 中玩家输入处理（Player / InputHandler）或单位状态机，找到挖掘与建造互斥的确切逻辑，并在 JS 端实现 1:1 还原。"
- **New Issue 2**："我发现在战役中打一半 Esc -> 退出，**不会保存地图数据、玩家位置等信息**。请查阅原版 Sector、SaveIO、Control 或 Esc 菜单退出时的状态保存逻辑（如自动保存或退出时保存 sector state），实现战役中途退出的状态持久化。"
- **New Req 1**：MindustryX 移植（?mdtx=true）。**New Req 2**：升级到 v160.8。**New Req 3**：CI（typecheck+lint+build）。
- **Continuation**：W19-C2 P1 清单 + W19 遗留 Live 验证（"待视觉确认"→"已确认"）。

## 6. 关键路径
- 游戏代码 `/home/z/my-project/src/game/**`；dev 日志 `dev.log`（读尾部）
- 第一波进度：`agent-ctx/W20-A{1..9}-PROGRESS.md`、`agent-ctx/W20-B{1,2}-PROGRESS.md`（R1 必读 A1、R2 必读 A2、R3 必读 A9、R4 必读 A6、R5 必读 A7、R6/R7 必读 A4 + W20-A4-diff-core.txt/modified-files.txt、R10 必读 A3）
- W19 线索：`agent-ctx/W19-*-PROGRESS.md`（C2.md=P1 清单、H1*=挖矿误判史、A7/A8/A9/A10=Live 待验证）
- 探测脚本先例：`agent-ctx/tmp-w19*/`、`agent-ctx/tmp-w20a7-nav.sh`

## 7. 进度协议（断点续派）
1. 启动即建 `/home/z/my-project/agent-ctx/W20R-{ID}-PROGRESS.md`（首行：ID、任务、所有权文件、开始时间）。
2. **每完成一小步立即追加**（做了什么/文件+行号/验证结果/下一步）。
3. 范围只做分内任务。完成后写最终报告 `/home/z/my-project/agent-ctx/W20R-{ID}.md`（**中文**）。
4. 报告格式：问题 → {原版 Java 逻辑查证（类/方法/行号）, JS 修复方案（文件+行号）, 验证状态（lint/tsc/浏览器截图）, 未完成→移交说明}。

# W20 共享简报 — Mindustry v159.7 JS 移植（恢复波次 + 新需求 + 遗留清算）

## 0. 灾难通报与当前基线（必读）
- W19 波次完成后，沙箱被重置：工作区回退到 W19 中期状态、Java 参考库丢失、所有后台进程死亡。
- 主控已从备份仓库完整恢复：**当前基线 = git `6a0e07f`（W20 restore）**，174 个 ts 文件 / 171070 行，W19 全部成果（A0-A10/B1-B4/C1-C2/D1/F1-F2/G1/H1系列/R1-R3/S1-S2）都在。
- **typecheck 已全绿（0 错误）**，dev server :3000 正常，自动备份循环（每分钟 → 仅备份仓库）与 watchdog v3 已重启。
- 仓库新规：**主仓库只接受人工手动提交；任何代理绝对禁止 git commit/push/checkout/reset 等一切 git 写操作**（自动备份脚本会用 git add -A，你的文件落地 1 分钟内自动上云）。只允许读 git log。

## 1. 地面规则（违反=任务失败）
1. **只编辑 `/home/z/my-project/src/**` 与 `/home/z/my-project/mini-services/**`**。
2. **绝不 kill/restart dev server**（:3000 由主控+watchdog 管理，Turbopack 热更新生效）。改完等 5-10 秒再验证。
3. **文件所有权独占**（见 §4）。碰别人的文件=TDZ 竞态事故。根因落在别人文件里：不要改，写进最终报告"移交"节。
4. **TDZ 防范**：禁止模块作用域注册回调依赖其他模块值；禁止新建循环 import；跨模块 hook 走 `world/blocks/behavior-bridge.ts` 的 var-hoisted registry 模式。新文件自查 import 图无环。
5. **lint 必须过**：`cd /home/z/my-project && bun run lint`（只对你改的文件负责，历史无关错误可忽略但报告注明）。
6. **typecheck 不得回红**：`bunx tsc --noEmit -p tsconfig.check.json`（当前 0 错误；tsc 占内存 ~1GB，全波次只在**收尾时跑一次**，平时用 lint 迭代）。
7. 修复代码须带 Java 引用注释：`// Java: Unit.java L123-130 — exact behavior`。
8. **严禁脑补**：用户问题原样描述（见 §5），必须先在 Java 源码找到确切逻辑（类+方法+行号）再动手。

## 2. Java 参考库（W20 新布局，旧 /tmp/mindustry-ref 已不存在）
- **v159.7 基线**（所有 1:1 对照的基准）：`/home/z/mindustry-ref/mindustry`（sparse checkout：`core/src/**` + `server/src/**`，807 java 文件；assets 未检出，勿自行 sparse add 大目录）
- **arc 框架**（v159.7 锁定提交 208a754）：`/home/z/mindustry-ref/arc`（582 java 文件）
- **v160.8 最新官方**（**仅 W20-A4 允许使用**）：`/home/z/mindustry-ref-latest/mindustry`（823 java 文件）
- **MindustryX**（仅 W20-A3 使用）：`/home/z/mdtx-ref`（TinyLake/MindustryX depth-1，src/ 46 java + patches/ + docs/）
- grep 示例：`rg -n "mineTile" /home/z/mindustry-ref/mindustry/core/src/mindustry --type java`

## 3. 浏览器互斥锁协议（4GB 盒子，同时仅 1 个会话；W18 曾 13 并发 OOM 杀机）
```bash
LOCK=/home/z/my-project/agent-ctx/W20-browser.lock
while ! mkdir "$LOCK" 2>/dev/null; do sleep 20; done
echo "W20-A1 $(date +%s)" > "$LOCK/owner"
# 持有上限 20 分钟；owner epoch 距今>1200s 可 rm -rf 后重抢
# 用完立即：agent-browser close; rm -rf "$LOCK"
```
- 静态优先：能用 Java 对照+grep 确证的不用浏览器。W20-A9 是浏览器主力；其他代理仅在收尾验证时抢锁。
- 会话 `--session W20-XXX`；截图存 `agent-ctx/W20-{ID}-*.png`。
- 环境坑（W19-H1 备忘）：probe eval 输出需 JSON 双解码；KeyboardEvent 必须带 `code`；worldToScreen 有 ~1 tile 漂移，用 `inputHandler.mouseWorldAt(px,py)` 往返校准；move 后 sleep ≥1 帧再 press；watchdog 在 available<400MB 时会杀 chrome（正常现象，稍后重试）。

## 4. 文件所有权表（W20；"只读"=可读禁改）
| 代理 | 独占文件/目录 | 任务 |
|---|---|---|
| A1 | input/**, entities/unit.ts, ai/types/miner-ai.ts, ai/types/builder-ai.ts | New Issue 1 挖矿/建造互斥 |
| A2 | io/**, ui/dialogs.ts（暂停菜单退出钩子）, 新建 game/sector-save.ts | New Issue 2 战役退出保存 |
| A3 | 新建 src/game/mods/**, boot/launcher.ts, core/vars.ts（URL 参数段） | New Req 1 MindustryX (?mdtx=true) |
| A4 | content/units.ts, content/blocks-def.ts, core/vars.ts（版本字段段） | New Req 2 v159.7→v160.8 |
| A5 | .github/workflows/ci.yml（新建）, package.json（scripts 段）, next.config.ts | New Req 3 CI |
| A6 | world/blocks/payloads.ts, world/blocks/units.ts, ai/index.ts, ai/types/assembler-ai.ts, ai/types/prebuild-ai.ts, entities/bullets-extra.ts | P1#1 Erekir 载荷经济 + P1#2 三孤儿接线 |
| A7 | content/blocks.ts（launch 段）, world/blocks/storage.ts, 可新建 world/blocks/launch.ts, ui/dialogs-campaign.ts, game/research.ts | P1#3 战役发射方块 |
| A8 | entities/physics.ts, entities/groups.ts | P1#4 单位互推物理 |
| A9 | 只读+截图（发现缺陷写报告，不改代码；仅 ui/** 中无人认领的小修允许） | W19 遗留 Live 验证 |
| B1 | world/blocks/turrets.ts, world/blocks/defense.ts, world/blocks/apply.ts（仅 gap 注册表清理）, entities/bullets.ts（仅 stale TODO 清理） | 深度审查①炮塔/防御 |
| B2 | world/blocks/powerblocks.ts, world/blocks/power2.ts, world/blocks/heat.ts, graphics/blockrenderer.ts（仅 drawDestroyed）, content/statuses.ts | 深度审查②电力/热/液体 |
| 共享 | behavior-bridge.ts（尾部原子追加）、content/blocks.ts 除 launch 段外只读 | |

## 5. 本波次任务（用户 W20 指令，原样描述严禁脑补）
- **New Issue 1**：我指的是**不应该可以一边挖矿一边建造**。请查阅原版 Java 中玩家输入处理（Player / InputHandler）或单位状态机，实现挖掘与建造的互斥逻辑。
- **New Issue 2**：我发现在战役中打一半 Esc->退出，**不会保存地图数据、玩家位置等信息**。请查阅原版 Sector、SaveIO、Control 或 Esc 菜单退出时的状态保存逻辑（如自动保存或退出时保存 sector state），实现战役中途退出的状态持久化。
- **New Req 1**：移植 TinyLake/MindustryX，通过 URL 参数（`?mdtx=true`）开启/关闭。
- **New Req 2**：更新游戏版本到最新官方 release（v160.8），diff 当前 JS 版本差异，增量移植。
- **New Req 3**：主仓库 CI：typecheck + lint + standalone & static build。
- **Continuation**：W19-C2 P1 清单（Erekir 载荷经济后半段、战役发射方块、单位互推物理等）+ W19 遗留 Live 验证脚本执行（"待视觉确认"→"已确认"）。

## 6. 关键路径与工具
- 游戏代码：`/home/z/my-project/src/game/**`；dev 日志 `/home/z/my-project/dev.log`（读尾部）
- W19 线索：`agent-ctx/W19-*-PROGRESS.md`（尤其 C2.md=P1 清单、H1-PROGRESS.md=挖矿问题 W19 处理（有误判，本轮纠正）、A8/A9/A10/A7=Live 待验证项、S1/S2=infra）
- 进入游戏：菜单 → Play → Custom Game → 选地图；战役 = Play → Campaign → 选星球 → 选 sector → Launch。`?device=mobile` 模拟移动端。
- 场景树探测、触摸合成等工具脚本：`agent-ctx/tmp-w19*/`、`agent-ctx/*.sh`
- 版本标识：`core/vars.ts`（v159.7 固定值）

## 7. 进度协议（断点续派）
1. 启动即建 `/home/z/my-project/agent-ctx/W20-{ID}-PROGRESS.md`（首行：ID、任务、所有权文件、开始时间）。
2. **每完成一小步立即追加**（做了什么/文件+行号/验证结果/下一步）。
3. 范围只做分给你的任务。完成后写最终报告 `/home/z/my-project/agent-ctx/W20-{ID}.md`（**中文**）。
4. 报告格式：问题 → {原版 Java 逻辑查证（类/方法/行号）, JS 修复方案（文件+行号）, 验证状态（lint/tsc/浏览器截图）, 未完成→移交说明}。

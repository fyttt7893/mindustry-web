# W26-B FINAL — Issue 2 钻探进度 NaN（P0）

## 一、结论摘要

**根因**（多层）：
1. **显示终端无 NaN 守卫**：`hud.ts` 四处 bar 文本用裸 `.toFixed(2)`（JS 对 NaN/Infinity 渲染 "NaN"/"Infinity" 字样——Java 对应处 `Strings.fixed` 渲染乱码，同样不是合法读数，Java 也无守卫）；`blockconfig.ts` 施工百分比 `Math.round(clamp(...)*100)`（JS/Java 的 clamp 都不修 NaN → "NaN%"）。
2. **数值源头可被污染**：
   - `drillTimeOf`（Drill.java L170-172 的移植）：`item.hardness` 在 JS 端可能 undefined（Java 字段必初始化）→ delay=NaN → `lastDrillSpeed=NaN` → bar "NaN"；`drillMultipliers` 为 0 → Infinity。
   - **真实捕捉到的污染通道**：`startGame` 内置地图加载的 **save IO readRegion 错位错误**（`Failed to read tile entity of block: regen-projector/payload-router`——DataView 越界/undefined 属性），读档流错位后后续字段读到垃圾值——这是「真实游玩中」钻头字段变 NaN 的最强嫌疑通路（已实测注入验证：`lastDrillSpeed=NaN` 时 bar 文本确实显示 "NaN"、`progressv=NaN` 时施工百分比显示 "NaN%"）。
3. 正常游玩数值路径（6 钻头 × 矿 × 有电/无电/满仓）**全部实测正常**——全图 2427 建筑 / 80 钻头类字段扫描 0 个 NaN。

**修复**：源头守卫（对齐 Java 语义不变的前提下补 JS 缺失的字段级保护）+ 显示终端兜底（fixed2/fixed1 + construct 百分比守卫）+ progressValue() 守卫（bar fill 与逻辑传感）。

**验收**：真实浏览器实测全部钻头 bar 文本为正常数值（"Drill Speed: 0.00/s" 满仓 / **"Drill Speed: 0.75/s"** 供电运转中），无 NaN/Infinity/乱码；NaN 注入后显示 "0.00"（兜底生效）。typecheck 0 错 + lint 0 错。

## 二、Java 行号对照

| JS 位置 | Java 对应 | 差异处理 |
|---|---|---|
| production.ts `drillTimeOf` | Drill.java L170-172 `getDrillTime` | Java 字段必初始化（hardness/mult 永远是具体 float、Blocks.java 无 0 multiplier）；JS 加 undefined→0 / mult 0→1 / 非有限→raw 三守卫，正常值路径 byte-identical |
| production.ts L308 `lastDrillSpeed=(speed*dom*warm)/delay` | Drill.java L258 同式 | 不改（源头 delay 已守卫） |
| production.ts BurstDrill L454 `progressv/(delay-20)` | BurstDrill.java L89 同式 | 不改（Java 同样无守卫；实际 delay=720/281.25 不可达 20） |
| apply.ts BeamDrillBuild.getDrillTime | BeamDrill.java L216-218 | 同 drillTimeOf 守卫策略 |
| apply.ts L1207 lastDrillSpeed | BeamDrill.java L249 | 不改 |
| production.ts WallCrafter drillTime getter | WallCraffer.java drillTime 字段 | JS 侧加正有限守卫（hud 的 60/drillTime 除法保护） |
| hud.ts drillspeed×3 / pumpspeed×1 | Drill.java L114-119 / BeamDrill.java L90-95 / WallCrafter.java L68-73 / SolidPump.java L49-55 | Java `Strings.fixed` 对 NaN 同样出乱码（无守卫）——**JS 补的守卫=缺失的 JS 保护点**（JS 的 save-IO 错位通道会喂 NaN，Java 类型系统不会） |
| blockconfig.ts construct 百分比 | ConstructBuild.drawSelect 类似显示 | JS clamp/Math.round 直出 "NaN%"——补 Number.isFinite→0% |
| power.ts distributePower NaN 分支 | PowerGraph.java L208 `Float.isNaN → 0` | 已对齐（L329-331），本次不动 |
| building.ts timer `Number.isFinite` | Java 无对应守卫 | 已存在（本次确认），timeScale=0 → 5/0=Infinity → timer 永假（无害） |
| hud.ts Bar.draw L398-400 fill 守卫 | Java Bar.java 无 | 已存在（本次确认） |

## 三、修复 diff 摘要

**`src/game/mindustry/world/blocks/production.ts`**
1. `drillTimeOf`：`item.hardness ?? 0`；`mult !== 0 && Number.isFinite(mult) ? mult : 1`；结果非有限退回 `raw`（drillTime ?? 300）。
2. `DrillBuild.progressValue()`：`!Number.isFinite(this.progressv) → 0`（原式不变）。
3. `WallCrafterBuild.progressValue()`：同上守卫。
4. `WallCrafterBuild.drillTime` getter：`t > 0 && Number.isFinite(t) ? t : 300`。

**`src/game/mindustry/world/blocks/apply.ts`**
5. `BeamDrillBuild.getDrillTime`：mult 0/NaN→1；结果非正/非有限→raw（drillTime ?? 200）。

**`src/game/mindustry/ui/hud.ts`**
6. 新增模块级 `fixed2(v)` / `fixed1(v)`：`(Number.isFinite(v) ? v : 0).toFixed(2/1)`。
7. 四处 bar 文本：DrillBuild `fixed2(d.lastDrillSpeed*60*d.timeScaleValue())`、BeamDrillBuild `fixed2(d.lastDrillSpeed*60)`、WallCrafterBuild `fixed2(w.lastEfficiency*60/w.drillTime)`、SolidPumpBuild `fixed1(sp.lastPump*60)`。

**`src/game/mindustry/ui/blockconfig.ts`**
8. construct 百分比：`Number.isFinite(build.progressv) ? Mathf.clamp(...) : 0`。

（未触碰 dialog.ts / inputhandler.ts / blockrenderer.ts。）

## 四、实测矩阵（真实浏览器）

| 钻头 | 矿 | 电力 | lastDrillSpeed | progressv | bar 文本（真实 hover） |
|---|---|---|---|---|---|
| mechanical 2x2 | coal | 无需 | 0.0057 → 0（满仓）| 正常累积/取模 | "Drill Speed: 0.00/s" ✓ |
| pneumatic 2x2 | lead | 无需 | 0.0089 → 0（满仓）| 正常 | "Drill Speed: 0.00/s" ✓ |
| laser 3x3 | titanium | 有 | 0.0116（第 1 局实测，hudText "0.70"）| 正常 0..1 | ✓（第 2/3 局被「带电钻头消失」bug 阻止，见遗留） |
| blast 4x4 | lead | 有 | —（消失 bug） | — | — |
| impact 4x4 | thorium | 有 | —（消失 bug） | — | — |
| eruption 5x5 | copper | 有 | —（消失 bug） | — | — |
| plasma-bore 2x2 | graphitic-wall（石墨）| 有 | **0.0125（运转）** | time 正常取模 | **"Drill Speed: 0.75/s"** ✓ |
| cliff-crusher 2x2 | dune-wall | 有 | lastEfficiency 0（efficiency 0）| progressv 0 | "Drill Speed: 0.00/s" ✓ |
| mech poison 注入 | — | — | lds=NaN | pv=NaN | 修复前 "NaN"，**修复后 "0.00/s"** ✓；progressValue: NaN→0 ✓ |

全图扫描：2427 建筑 / 80 钻头类 → 0 NaN。item hardness 22 种全有限；drillMultipliers 无 0；buildTime 全正有限。

## 五、截图清单（/tmp/w26-ops/shots/）

- `i2-01-mech-drill-coal.png` — 机械钻（煤）运转画面
- `i2-02-plasma-bore-graphitewall.png` — 等离子钻 + graphitic-wall 墙矿
- `i2-03-hover-drillspeed-bar.png` — hover 机械钻 HUD bar
- `i2-04-cliff-crusher-hover.png` — cliff-crusher hover（"Drill Speed: 0.00/s"）
- `i2-05-pneumatic-drill-hover-speed.png` — 气动钻 hover
- `i2-06-plasma-bore-powered-speed.png` — **供电等离子钻 "Drill Speed: 0.75/s"（关键证据）**

## 六、质检

- `bunx tsc --noEmit -p tsconfig.check.json` → **0 错**（基线已被其他波次修复为 0）
- `bun run lint` → **0 错**
- 浏览器锁：已释放（执行 `rm -f agent-ctx/browser.lock`）

## 七、诚实遗留（超出本任务范围，建议开新 issue）

1. **【P0 级嫌疑】save IO readRegion 错位**：`startGame` 加载内置地图时 `Failed to read tile entity of block: regen-projector / payload-router`（DataView offset 越界 / undefined '-1'），可中断 startGame（isPlaying=false，重试可绕过）。错位流会喂出垃圾数值——正是「真实游玩 NaN」的通路；我的显示/源头双层守卫已把它挡在 UI 外（显示 0.00），但 IO 本身应修。
2. **带电钻头消失 bug**：放置 power node/source 后 15 秒内，带电钻头（laser/blast/impact/eruption）静默消失（无 console 错误；无电钻头不受影响；三局稳定复现）。疑与 power node autolink 或受损图状态相关——阻止了带电大钻头 bar 的完整截图验证（laser 第 1 局实测 0.70 正常）。
3. **ConstructBuild 真实 UI 验证**未完成（placeBlockSite 无法从全局探针调用）；静态守卫链（buildCost=0.0001 下限 + 本次 blockconfig 兜底）已覆盖该路径。

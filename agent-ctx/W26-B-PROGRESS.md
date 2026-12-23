# W26-B PROGRESS — Issue 2 钻探进度 NaN

## 时间线（P0，50 轮预算）

### 静态排查（复用主控结论 + 新增）
- drillTimeOf（production.ts L735）：`(drillTime + hDM*hardness)/mult` —— hardness undefined→NaN、mult=0→Infinity
- BeamDrill（apply.ts L1207）：lds = facingAmount*mult*ts/drillTime*eff
- hud.ts L3010/3018/3044：`.toFixed(2)` → NaN 输入显示 "NaN"（stringsFixed 路径才出 "N.aN" 乱码）
- blockconfig.ts L424：clamp 不修 NaN → "NaN%"
- **Bar.draw（hud.ts L398-400）已有 fill 的 NaN 守卫；label 文本无守卫**（新发现）

### 实测（真实浏览器，agent-browser）
1. **第 1 局**（随机图）：mech@coal 0.0057、pneu@lead 0.0089、laser@titanium 供电后 0.0116（hudText "0.70"）—— 全部正常；无电钻头=0 正常；blast/impact/eruption/bore/crusher 被地图敌方基地摧毁（放置位置距敌 <15 tiles）
2. **全图 NaN 扫描**：2427 建筑、80 钻头类 → **0 个 NaN/Infinity 字段**（正常游玩状态无自发性 NaN）
3. **item.hardness 全检**：22 种 item 全部为有限数字（无 undefined）
4. **drillMultipliers**：impact/eruption 只含 beryllium:2，无 0 值
5. **buildTime 全检**：10 种钻头 buildTime 全部有限正数（construct 路径除法安全）
6. **「施工中」分析**：ConstructBuild progressv 全部经 clamp+有 0.0001 buildCost 守卫，理论无 NaN（除读档污染）
7. **第 2/3 局**（换图）：mech/pneu/bore/crusher 数值正常；**带电钻头（laser/blast/impact/eruption）反复「放置后消失」**（power node/source 放置后 15s 内 NOBUILD，无 console 错误——未解，见遗留）
8. **startGame 间歇失败 + IO 错误**：`readRegion: Failed to read tile entity of block: regen-projector/payload-router` —— 内置地图 tile entity 读取抛错（独立 bug，**同时是 NaN 的最强嫌疑源头：读档错位 → 后续字段读到垃圾值**）
9. **NaN 注入复现**（模拟读档污染）：`lastDrillSpeed=NaN` → hud bar 文本 **"NaN"**；`progressv=NaN` → progressValue=NaN、construct 百分比 **"NaN%"**（未修复前行为确认）

### 修复（已实施）
- production.ts drillTimeOf：hardness ?? 0、mult 0/NaN→1、结果非有限→退回 raw（源头守卫）
- production.ts DrillBuild.progressValue / WallCrafterBuild.progressValue：progressv 非有限→0
- production.ts WallCrafterBuild.drillTime getter：非正/非有限→300（保护 hud 的 60/drillTime 除法）
- apply.ts BeamDrillBuild.getDrillTime：mult 0/NaN→1、结果非正/非有限→raw
- hud.ts：新增 fixed2/fixed1 显示兜底；drillspeed×3 + pumpspeed×1 四处 bar 文本改用守卫格式
- blockconfig.ts construct 百分比：progressv 非有限→0%

### 修复后验证
- `bunx tsc --noEmit -p tsconfig.check.json` = 0 错；`bun run lint` = 0 错
- **真实浏览器（热更后）**：
  - hover mech → HUD bar label = "Drill Speed: 0.00/s"（满仓 0，正常数字）
  - hover plasma-bore（供电）→ **"Drill Speed: 0.75/s"**（lds=0.0125*60，数字正确）
  - hover cliff-crusher → "Drill Speed: 0.00/s"（无电 0，正常）
  - hover pneu → "0.00/s"（满仓）
  - **NaN 注入（修复后）**：lds=NaN → 显示 "0.00"（fixed2 兜底 ✓）；progressv=NaN → progressValue()=0（守卫 ✓）
  - Bar fill 的 NaN 守卫原有（L398-400）
- 截图：/tmp/w26-ops/shots/i2-01..06（6 张）

### 诚实遗留（未解，非本任务范围）
1. **带电钻头消失 bug**：放 power node/source 的区域，钻头 15s 内消失（无 console 错误）；无电钻头不受影响。三局复现。疑与 power node autolink 或本局读图错位相关。
2. **startGame 间歇失败**：内置地图 readRegion tile entity 读取抛错（regen-projector/payload-router）→ startGame 中断 isPlaying=false，重试可绕过。**该 IO 错位是「读档 NaN」最强源头嫌疑**——建议开独立 issue 修 io read。
3. 施工中（ConstructBuild）真实 UI 验证未完成（placeBlockSite 无法从全局探针调用）——静态分析（clamp+守卫链）+ blockconfig 兜底已覆盖。

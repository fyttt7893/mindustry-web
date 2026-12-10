# W19-A4 Progress — Bars 状态不全 (#10) + B1/B2 移交项（第 2 次派发）

- ID: W19-A4, 任务: #10（建筑悬停右下角物品栏上方 Bars 显示状态不全，例如电力节点的电力增加等）
- 独占文件: ui/hud.ts, world/block.ts, world/building.ts, world/power.ts, world/blocks/power2.ts
- 开始: 2026-12-09 18:24 UTC
- 移交待办: ① B2/F4 hud.ts L400-405 Bar 标签 parentAlpha；② B1 §5 building.ts L604-607 relativeToEdge 语义反转；③ #10 残余 bars 缺口

## Step 1 — 现状核查（W18-A4 merge 回的 7 项修复）
- grep hud.ts: displayBuildingBars 已含 PowerNode(balance+batteries+connections)/PowerSource/BeamNode/
  PowerGenerator/ConsumeGenerator/NuclearReactor/Drill/BeamDrill/Pump/SolidPump/WallCrafter/
  GenericCrafter/AttributeCrafter/HeatCrafter/HeatProducer/HeatConductor/ForceProjector/
  OverdriveProjector/Turret-heat/ItemTurret-ammo/Unloader+ItemSource+LiquidSource+LiquidJunction+
  LiquidVoid+DirectionalUnloader 移除/UnitFactory/Reconstructor/PayloadDeconstructor/CoreBlock-capacity
  → W18-A4 的修复已全部在基线。✓
- Java setBars 全量清单（grep /tmp/mindustry-ref 41 处 override）已取得，逐项对照结论：
  - 已覆盖 31/41（含 base 链）；4 个 gapped 不可达（launch-pad/landing-pad/accelerator/
    unit-cargo-loader/unit-assembler/payload-loader/constructor 家族 — 无 build 类）；
  - **4 个真实缺口（build 已存在且已接线但 bars 未挂）**：impact-reactor（power2.ts
    ImpactReactorBuild，blocks.ts L3107 buildType）、diode（PowerDiodeBuild，blocks.ts L2962）、
    flux-reactor（heat.ts VariableReactorBuild，pinHeatBuild）、neoplasia-reactor（heat.ts
    HeaterGeneratorBuild）。→ 本轮补 4 个 setBars。
  - BaseTurret activationtimer：vanilla 无块设 activationTime（Blocks.java grep 0 命中）——死代码，跳过。
  - 传送带 items bar：Java base 链 items 条件是 hasItems&&configurable，conveyor 两者不同时满足 →
    Java 中传送带本就无 items bar，port 一致，无需动作。
  - Pal.sap=#665c9f（Pal.java L16）；bundle 键 bar.instability/heatpercent/input/output 均在
    bundle_zh_CN L1295/1297/1302/1303 ✓。
  - power2.ts 顶部注释确认 impact-reactor/diode 经 blocks.ts buildType 接线（apply.ts gap() 不触
    buildType）；heat.ts L939-955 pinHeatBuild 同理。
- TDZ 自查：hud.ts → power2.ts 新 import 链（power2 → state/vars/events/building/effects/bullets/
  logic/powerblocks/behavior-bridge）无任何模块 import ui/hud（grep 全仓只有 ui.ts/
  dialogs-messages.ts/inputhandler.ts import hud）——无环。heat.ts 已是 hud.ts 现有 import，扩列表安全。

## Step 2 — 修复落地（18:40 UTC）
1. **F4 (B2 移交)** — hud.ts Bar.draw L403-413: 标签 draw 从纯白改为
   `Bar.labelColor.set(1,1,1,this.parentAlpha)`（新增 static scratch L326-328）。
   Java Bar.java L129-132: font.setColor(1,1,1,1) → cache.addText → cache.draw(parentAlpha)。
2. **relativeToEdge (B1 移交)** — building.ts L604-617: 边从 OTHER 的块算
   （Edges.getFacingEdge(other.block, other.x, other.y, this.tile)），方向用
   tile.absoluteRelativeTo（多块感知浮点变体）而非 strict Tile.relativeTo。
   Java BuildingComp.java L547-549 + L551-553、Edges.java L57-60。旧实现对 1×1 恒 -1。
   全仓无调用方（distribution.ts 用本地 relativeToEdgeOf）——零行为风险。
3. **#10 残余缺口 4 个 setBars**（hud.ts displayBuildingBars）：
   - PowerDiode.setBars（PowerDiode.java L30-34）→ back/front 输入/输出电池百分比条
     （L2869-2881，用 power2.ts PowerDiodeBuild.sideBarFraction = Java bar(Building) L44-45）
   - ImpactReactor.setBars（ImpactReactor.java L45-48）→ power 条替换为净输出
     （production − consPower.usage，≥0）（L2909-2924）
   - HeaterGenerator.setBars（HeaterGenerator.java L39-42）→ +heat（heatv/heatOutput）
     （L2925-2933，neoplasia-reactor）
   - VariableReactor.setBars（VariableReactor.java L54-59）→ +instability(Pal.sap #665c9f)
     +heat(heatpercent)（L2934-2948，flux-reactor）
   - 新 import L86-91（heat 扩列表 + power2 新边，TDZ 自查无环）；PalSap L1723-1725。
4. lint: bun run lint 全仓 0 输出 ✓；bunx tsc --noEmit 独占文件 0 新错误 ✓。

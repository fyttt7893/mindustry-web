# W27-C2 FINAL — 游戏逻辑视觉类 4 项设置接线（真实生效）

Task: W27-C2 (P1) · MindustryX 41 项"空转"设置实质化 · 我的 4 项（游戏逻辑视觉类）。
产出：4/4 接线完成，tsc/lint 本任务文件双 0。

## 一、上游读值点（/home/z/mindustryx-ref/）

| 键 | 上游声明 | 上游读值点/语义 |
|---|---|---|
| `gameUI.transportScan` | RenderExt.java L68 `CheckPref`（默认 off） | RenderExt.draw **L173** `if(transportScan.get()) NewTransferScanMode.INSTANCE.draw()`；实现全文 **NewTransferScanMode.kt L45-416**：悬停建筑 → `Drawf.selected(build, Pal.accent)` → 4 个遍历 pass（item 输出 80ff00 绿 / liquid 输出 00ffff 青 / item 输入 ff8000 橙 / liquid 输入 4080ff 蓝），24 类 BuildingAdaptor 分发（conveyor/duct/router/sorter/gate/bridge/junction/stack/massdriver/unloader/ductBridge/source/void/crafter/default…），连线 `Lines.line`+脉冲 alpha、起点圆点、方向三角箭头，maxStack=128 |
| `block.overdriveZoneTransparency` | RenderExt.java **L76** `SliderPref(0..100, step 2, 默认 0)`；L94 fallback 名 `overdrive_zone` | RenderExt update **L121** `overdriveZoneTransparency = get()/100f`；消费点 **patches/client/0015** OverdriveProjector.java draw **L147-161**：`realBoost()>1 && α>0` → `Draw.z(Layer.overdrive=127)`（0015 同 patch 给 Layer.java 加的层）→ animateShields：`Fill.circle(x,y,realRange)`（进 effectBuffer 盾 shader）；否则 `Lines.circle + Fill.circle(α*0.2)` |
| `block.mendZoneTransparency` | RenderExt.java **L77**（同上，fallback `mend_zone`） | update **L122** `/100f`；patch 0015 MendProjector.java draw **L148-152**：`status()==BlockStatus.active && α>0.02` → `Tmp.c1 = baseColor（phaseHeat>0 时 lerp phaseColor 0.5）`，`Draw.color(c, α); Lines.dashCircle(x,y,realRange)`（当前 z=block 层，无 Draw.z） |
| `block.showOtherTeamState` | RenderExt.java **L80** `CheckPref`（默认 off） | update **L132** `showOtherInfo = get()`；消费点 ①**ArcUnits.java L57** `if(unit.team()==player.team() || RenderExt.showOtherInfo)` 门（单位血条/状态图标），②**patch 0058 BlockRenderer.drawBlock L760-766** `if(build.team==player.team() || showOtherInfo){ if(renderer.drawStatus && block.hasConsumers) build.drawStatus(); }`（他队建筑状态小方块；vanilla L825-833 的 pass 本身只收本队 tileWithConsumerView），③patch 0058 BuildingComp.display L1574 他队信息表门（hud.ts 域，未动，见遗留） |

## 二、JS 接线点（/home/z/my-project/）

### 1. transportScan → `src/game/mods/mdtx/transfer-scan.ts`（新建，624 行）
- **draw()**（L501-518）：mouseWorld()（mouseinfo 复用）→ `world.tileWorld` → `build.isDiscovered(player.team)` 门 → `Drawf.selected(build.tileX, build.tileY, block, Pal.accent)`（端口字坐标重载=Java Building 重载同几何）→ 4 pass（drawOutput×2 / drawInput×2，visited 边集合 L514-517 逐 pass clear，与 Kotlin L69-72 一字不差）
- **drawOutput/drawInput**（L521-575）：递归 + `visited.add(id*10007+prevId)` 去重 + maxStack=128 + isEndPoint 用 drawColor selected（不再展开）；主动输出（previous ? getOutputsFrom : getOutputs）+ 被动拉取（proximity activeInput）；输入侧 activeInputs + 邻居 canInput(,to)+canOutput
- **drawConnection**（L589-617）：`Draw.color(color, α*(absin(Time,4,1)*0.4+0.6))`、stroke 1.5、`from.tile.drawx()` 图心连线、dst>tilesize && Lod.l1 时起点圆点 1.8 + 中点方向三角 `Fill.poly(...,3,3,angle)`
- **getWrapper**（L445-494）24 分支 when 顺序保留；端口偏差（文件头全部记录）：liquid-void 在端口是 LiquidRouterBuild 子类（apply.ts）→ name 判断提前；LiquidBridgeBuild/DirectionLiquidBridgeBuild 继承关系与 vanilla 相同 → 子类先判；ItemBridge `arcCheckAccept`(patch 0042)=端口 protected `checkAccept(source, world.tile(link))`；MassDriver `arcLinkValid`=端口 `linkValid()`；StackConveyor outputRouter 读 StackConveyorStats；`build.nearby(dir)`=端口 `nearbyRot(dir)`；UnitCargoUnloadPoint/Incinerator 未移植（gap，落 default 分支=上游 else）
- **注册**：`index.ts` L92 `initTransferScan()`（drawOverlays 回调，门 `transportScanPref.get() && !isMenu && !isEditor`；上移 player.unit==null 对应 RenderExt.draw L170 的 dead 门）
- 设置 UI 行已有：tooltable.ts L377 `checkRow('gameUI', …, transportScanPref)`

### 2. overdriveZoneTransparency → `src/game/mindustry/world/blocks/defense.ts` L524-552
- `OverdriveProjectorBuild.draw()` 基础贴图后、top 前（=patch 0015 插入位置）：`realBoost()>1 && α>0` → `realRange = range+phaseHeat*phaseRangeBoost`，色 `phaseHeat>0.2 ? phaseColor : baseColor` → `drawZ(OVERDRIVE_LAYER=127, …)`（L448 常量=patch 0015 Layer.java；端口 layer.ts 队在 flushZUpTo(fogOfWar=155) 前冲刷 → shields(125) 之上、雾之下，与 Java z 排序同槽）
- animateShields 分支（FxFlags.animateShields）：直接 Fill（端口无 effectBuffer/盾 shader——与 ForceBuild.drawShield 同偏差，注释已记）；else 分支 `Draw.color(c,α); Lines.circle; Draw.alpha(α*0.2); Fill.circle` 逐行同上游
- pref 读取 `overdriveZoneTransparencyPref.get()/100`（=RenderExt L121）；settings.ts 导入为**只读共享**（不改 settings.ts）
- 设置行已有：tooltable.ts L314-315 `sliderRow('block', …, 0,100,2, percentOrOffLabel)`

### 3. mendZoneTransparency → `defense.ts` L348-363
- `MendProjectorBuild.draw()` base 贴图后：`status()===BlockStatus.active && α>0.02` → `realRange`、`mendZoneTmp.setc(baseColor)`（phaseHeat>0 时 `lerp(phaseColor, 0.5)`）、`Draw.color(c, α); Lines.dashCircle(x,y,realRange); Draw.reset()`（当前 z=block 层，无 Draw.z——同上游）；status() 闪烁语义=Java（激活期闪烁显示）

### 4. showOtherTeamState → `src/game/mods/mdtx/renderext.ts`（两半）
- **单位条**：`renderUnitBars()` L535-540：`u.team!==player.team` 时 `showOtherTeamStatePref.get()` 放行（=ArcUnits.java L57），敌方加 `inFogTo(player.team)` 迷雾过滤（Java 在 fog 过滤后的 group draw pass 内调用）；模块头 L57-74 偏差记录已更新
- **状态方块**：`initRenderExt()` L606-627 包装 `renderer.blocks.drawStatusPass`：原 pass（本队 consumerView，=vanilla L825-833）先跑，pref 开时遍历 `tileview` 给**他队** `hasConsumers && wasVisible` 建筑补 `build.drawStatus()`（=patch 0058 L760-766 的他队半）；整 pass 仍受 vanilla `renderer.drawStatus`（blockstatus 设置，默认 off）门——与上游双重门一致
- （上游另一半 ArcBuilds.turretDraw L59 他队炮塔射程圈/Ammo 显示：端口无 ArcBuilds 移植，该半不在本轮范围；hud.ts 域的 BuildingComp.display 表门见遗留）

## 三、验证（主控浏览器步骤；dev :3000 需主控重启——执行期发现已 down，遵守铁律未动）

前置：`http://localhost:3000/?mdtx=true` → Play → 沙盒 Wasteland。

1. **transportScan**：摆物流链 钻头→传送带×3→路由器→熔炉；再加 水泵→管道×3。MindustryX 设置（quickTool 齿轮→设置）：gameUI→“物流扫描” ON。悬停钻头：橙色=来源方向、绿色线=去向（钻头→带→路由→熔炉端点被绿色框选）；悬停管道：蓝/青液体链。连线脉冲+中点箭头。移开鼠标消失；关掉开关消失；刷新页面设置保留（localStorage `mdtx.gameUI.transportScan`）。
2. **overdriveZoneTransparency**：放 超速投影仪+电力节点+电力源（有电 realBoost>1）。设置 block→“超速区透明度”滑条 0→50：出现 feb380 橙范围圈（默认 animatedshields=on → 实心盘近似；去 设置→图形 关“盾牌动画”后为 圆圈线+20% 填充）。0=无圈（vanilla 观感）；100 最实。
3. **mendZoneTransparency**：放 修复投影仪+供电。设置 block→“修复区透明度”→50：84f491 绿虚线圈=range（按 status 闪烁节律）。0=无。
4. **showOtherTeamState**：
   - 单位条：设置 entityRender→“单位血条” ON + block→“查看其他队伍建筑状态” ON；等敌方波次单位出现（或攻击图）：敌单位显示血条/状态图标（迷雾内不显示）；关掉他队开关→敌单位条消失。
   - 状态方块：再开 vanilla 设置→“方块状态”（blockstatus，默认 off）；控制台放置他队消费者建筑：
     ```js
     const w=__game.world,c=__game.content;
     const crux=__game.state.teams.active.find(d=>d.team.name==='crux').team;
     w.rawTile(60,60).setBlock(c.getByName(1,'duo'),crux,0);  // 敌方双炮
     ```
     开关 ON→敌炮右下角状态小方块出现；OFF→消失（本队仍显示）。
5. 回归：四项默认值（0/off）时画面与 vanilla 无差异（pref 默认短路）。

## 四、验证记录（代码级）
- tsc：全仓一次 0 错（含我全部改动）；最终快照仅 `mods/mdtx/payloadhint.ts` 1 错（并行代理正在写的新文件，非我域——我的 4 文件 0 错）
- eslint：我的 4 文件定向 lint 0 错（全仓 lint 在并行 tsc 风暴 OOM，未复跑全量）
- dev server :3000 执行期间已 down（未重启，遵守“严禁重启 dev”铁律）→ 浏览器验证步骤交主控
- renderext.ts 与并行代理（arcPlacementEffect 放置特效项）共存编辑，改动交错落盘无冲突

## 五、遗留 / 边界
- ArcBuilds.turretDraw L59 的他队炮塔射程/弹药/目标线门：端口无 ArcBuilds 移植（上游本身是独立未移植特性簇）——不在本 4 项范围
- patch 0058 BuildingComp.display L1574 的他队信息表门在 hud.ts（A3/C4 域，禁改）——本轮用 ArcUnits L57+BlockRenderer L760 两个等价上游消费点完成接线；hud 侧门留给 hud.ts 域代理（一条 if 的极小改动：`if (team === Vars.player.team)` → `|| showOtherTeamStatePref.get()`）
- overdriveZone animateShields 分支无 effectBuffer/盾 shader（端口既有架构限制，ForceBuild.drawShield 同偏差已注释）
- defense.ts 静态导入 mods/mdtx/settings（pref 只读）：与 title-manager.ts 导 mdtx-bundle 同模式；mdtx 关闭时 pref=默认(0/off) → 行为零差异

# W27-C5 FINAL — 游戏规则类 4 项设置接线（真实生效）

Task: W27-C5（P1）｜Mindustry Java→JS 移植｜上游参考 /home/z/mindustryx-ref/
状态: **4/4 项接线完成**；tsc/eslint 本任务文件 0 错误（详见 §6）

## 0. 总览

| # | 上游键 | JS pref（settings.ts，只读未改） | 接线点（JS） | 上游补丁 |
|---|---|---|---|---|
| 1 | `allUnlocked` | `allUnlockedPref` L196（`mdtx.allUnlocked`） | research.ts `contentUnlockedNow`/`placementUnlocked` + block.ts `isVisible` + gamerules.ts 门 | patches/client/0040 |
| 2 | `staticShieldsBorder` | L195（`mdtx.staticShieldsBorder`） | defense.ts `ForceProjectorBuild.drawShield` + `BaseShieldBuild.drawShield` | patches/client/0017 |
| 3 | `block.logicDisplayNoBorder` | L165（`mdtx.block.logicDisplayNoBorder`） | logicblocks.ts `LogicDisplayBuild.draw` | patches/client/0016 |
| 4 | `block.arcPlacementEffect` | L180（`mdtx.block.arcPlacementEffect`） | renderext.ts `onSetBlock`（TileChangeEvent 监听 + placementEffect） | RenderExt.java L102-114/L229-250 + ArcOld.java L34 |

新辅助文件: **`src/game/mods/mdtx/gamerules.ts`** — 4 个 pref 只读门
（`allUnlockedActive/staticShieldsBorderActive/logicDisplayNoBorderActive/arcPlacementEffectActive`），
vanilla 侧文件只 import 该惰性数据模块（同 title-manager→mdtx-bundle 先例；无 eval 期副作用）。

## 1. allUnlocked（全解锁——无视 research 进度）

**上游**（/home/z/mindustryx-ref）:
- `src/mindustryX/VarsX.kt` L80 `val allUnlocked = CheckPref("allUnlocked")`（bundle: `settingV2.allUnlocked.name = 显示所有内容(含隐藏)`）
- `patches/client/0040-FC-LogicExt-worldCreator-allUnlocked.patch`:
  - UnlockableContent.java L268-272 `unlockedNowHost()` → `allUnlocked.get() || !state.isCampaign() || unlockedHost()`
  - L279-283 `unlockedNow()` → `allUnlocked.get() || unlocked() || !state.isCampaign()`
  - Block.java L1040-1043 `isVisible()` → `allUnlocked.get() || !isHidden() && (…)`
  - PlacementFragment.java L784-787 `unlocked(block)` → `allUnlocked.get() || block.unlockedNowHost() && …`
  - （DatabaseDialog/ItemSelection 为 UI 侧同类门——见 §7 范围外）

**JS 接线**（1:1 前置 `||` 子句）:
- `src/game/mindustry/game/research.ts`
  - `contentUnlockedNow()` (L290-292)：`allUnlockedActive() || !state.isCampaign || contentUnlocked(c)` — 即上游 unlockedNow/unlockedNowHost（port 单机主机合一）
  - `placementUnlocked()` (L305-307)：`allUnlockedActive() || contentUnlockedNow(block) && placeablePlayer && environmentBuildable && supportsEnv` — 即上游 PlacementFragment.unlocked
  - 消费面自动生效：inputhandler（建造菜单/桥接/回收）、hud（液体条/核心物品数/悬停）、blockconfig（物品/单位选择）、units.ts（工厂/升级链）、launch.ts —— 全走 contentUnlockedNow
- `src/game/mindustry/world/block.ts` `isVisible()` (L1298-1304)：`allUnlockedActive() || !this.isHidden() && (…)` — 上游 Block.java 同名改动；建造菜单 getByCategory 的 isVisible 过滤随之放行隐藏方块
- 未改 research 主体（tech tree spend/研究图本身不动，与上游一致——上游也不改 `unlocked()` 研究态）

## 2. staticShieldsBorder（静态护盾边界显示）

**上游**:
- VarsX.kt L77 `val staticShieldsBorder = CheckPref("staticShieldsBorder")`
- `patches/client/0017-FR-staticShield.patch`: shield.frag 增加 `uniform float u_static`，`u_static >= 1.0` 时跳过 `T += vec2(sin(coords.y/3.0 + u_time/20.0), sin(coords.x/3.0 + u_time/20.0)) / u_texsize` 波纹扰动；Shaders.java L274+ ShieldShader.apply() 设 `setUniformf("u_static", VarsX.staticShieldsBorder.get() ? 1 : 0)`（vanilla Renderer.java L372-376：animateShields 时整个 Layer.shields 层经 effectBuffer.blit(Shaders.shield) 后处理——所以该 shader 影响全部护盾）

**JS 接线**（`src/game/mindustry/world/blocks/defense.ts`）:
- `ForceProjectorBuild.drawShield()` L1316 + `BaseShieldBuild.drawShield()` L1454：分支条件 `if (FxFlags.animateShields && !staticShieldsBorderActive())` —— pref 开时强制走静态边界分支（`Lines.stroke(1.5)` + 低 alpha `Fill.poly` + `Lines.poly` 边框线）
- **记录的偏差**: port 无 shield shader / Layer.shields blit 后处理（渲染波未移植该 pass），波纹扰动不存在；"静态边界"在 port 的实质化即强制 animateShields=false 的边框线渲染分支（任务书描述「固定边界线渲染而非动态波纹」的对应实现），ForceProjector/BaseShield 两处为 defense.ts 域内全部护盾渲染点
- 单位护盾（unitrenderer.ts ForceFieldAbility）与 forceShrink 特效不在本任务域（effects.ts/unitrenderer.ts 归属其它 agent）——上游因 shader 是整层后处理会一并受影响，port 域内只接线 defense.ts 两处，差异已在代码注释记录

## 3. block.logicDisplayNoBorder（逻辑显示器无边框）

**上游**:
- `src/mindustryX/features/RenderExt.java` L81 `logicDisplayNoBorder0 = CheckPref("block.logicDisplayNoBorder")`（L99 fallback 名；L123 每帧 `logicDisplayNoBorder = logicDisplayNoBorder0.get()` 缓存进 L47 static 字段）
- `patches/client/0016-HR-RenderExt-logicDisplayNoBorder-arcDrillMode.patch` LogicDisplay.java:
  - L101-103 `draw()`: `if(!RenderExt.logicDisplayNoBorder) super.draw();`（跳过方块体绘制=外框）
  - L112-117: pref 开时内容矩形 `(buffer.getWidth()+16) * Draw.scl`（放大 16px 覆盖原边框区）

**JS 接线**（`src/game/mindustry/world/blocks/logicblocks.ts` `LogicDisplayBuild.draw()` L1030-1049）:
- `if (!logicDisplayNoBorderActive()) { findRegion→Draw.rect }` —— pref 开时跳过 block sprite（=上游 `super.draw()` 跳过）
- **记录的偏差**: port 的 display 缓冲回放未移植（W8-I3 已记录缺口；logicblocks.ts 头注释「buffer playback is the renderer wave's job」），故上游 +16px 放大内容矩形半侧无实现——pref 开时显示器本体不可见（与上游 no-border + drawDisplays=off 的角案一致）；tile-logic-display/large-logic-display 经 apply.ts L729-730 共用 LogicDisplayBuild，同受影响

## 4. block.arcPlacementEffect（Arc 放置特效）

**上游**:
- `src/mindustryX/features/ArcOld.java` L34 `showPlacementEffect = CheckPref("block.arcPlacementEffect")`（L40 fallback "arcPlacementEffect"）
- `src/mindustryX/features/RenderExt.java`:
  - L102-114 `placementEffect = new Effect(0f, e -> { Draw.color(e.color); float range=e.rotation; Lines.stroke((1.5f-e.fin())*(range/100)); if(e.fin()<0.7f) Lines.circle(e.x,e.y,(1-Math.pow((0.7f-e.fin())/0.7f,2))*range); else { Draw.alpha((1-e.fin())*5f); Lines.circle(e.x,e.y,range);} })`
  - L229-232 `placementEffect(lifetime)` helper：`placementEffect.lifetime = lifetime; .at(x,y,range,color)`
  - L234-250 `onSetBlock(TileChangeEvent)`: BaseTurret→120f/t.range/team.color；Radar→120f/t.fogRadius*tilesize/team.color；CoreBlock→180f/t.fogRadius*tilesize/team.color；MendProjector→120f/t.range/Pal.heal；OverdriveProjector→120f/t.range/t.baseColor；LogicBlock→120f/t.range/t.mapColor
  - L138 `Events.on(TileChangeEvent.class, RenderExt::onSetBlock)`（RenderExt.init 内注册）

**JS 接线**（`src/game/mods/mdtx/renderext.ts`，上游 RenderExt 归属域）:
- `placementEffect` Effect L451（initRenderExt 内创建，遵守「无模块作用域注册」铁律）+ 渲染 lambda L547-557 与上游逐行 1:1
- `placementEffectAt()` L462-466 = 上游 L229-232
- `onSetBlock()` L487-512：事件 `TileChangeEvent`（tile.ts L955-958 `fireChanged()` → `Events.fire(tileChangeEvent)`，`!world.isGenerating()` 门与 Java 一致）；multiblock 边缘 tile 事件 build=null 自动跳过（Java 同）；按 BUILD 类派发（= 上游 block instanceof；每族方块只挂自家 build 类）：TurretBuild→`st<TurretStats>.range ?? 80`（BaseTurret.java L21 默认）；RadarBuild→`(st<RadarStats>.fogRadius ?? 10) * tilesize`（Radar.java L33）；CoreBuild→`block.fogRadius * tilesize`（blocks-def.ts L3178 与 vanilla CoreBlock.java L158 同式）；MendProjectorBuild→`range ?? 60` + `Pal.heal`；OverdriveProjectorBuild→`range ?? 80` + `baseColor ?? feb380`（L30 默认）；LogicBuild→`range ?? 8*10`（LogicBlock.java L49）+ `block.mapColor`
- `initRenderExt()` L546-559: Effect 惰性创建 + `Events.on(TileChangeEvent, onSetBlock)`（=上游 RenderExt.init L138）
- **记录的偏差**: LogicBlock 的 mapColor port 停留 Block.java 默认黑（vanilla L1544 从 sprite 中心像素提取，port 未做 sprite 取色）——处理器放置圈为黑环（上游为灰环）；Effect.update/render 由既有 effects 波驱动（game/logic.ts L230 / renderer.ts renderRange）无新接线

## 5. 主控浏览器验证步骤（?mdtx=true 加载，Settings→MindustryX 设置对话框）

前置: `http://localhost:3000/?mdtx=true` → 进任意战役局（Serpulo 新档，未研究科技）。

1. **allUnlocked**: 设置对话框（quickTool 窗齿轮 / `__mdtx.showMindustryXSettings()`）勾选「显示所有内容(含隐藏)」→ 打开建造菜单：分类里出现未研究/隐藏方块（如 erekir 方块出现在 serpulo 局），全部可选可放置；放置一个未研究方块成功建造。关掉 → 菜单恢复 vanilla（未研究方块消失）。科技树本身仍显示锁定（上游同样不改研究图）。
2. **staticShieldsBorder**: 建一个 force-projector（电力）等护盾充能展开 → 观察护盾为纯色实心六边形（animated 分支）；勾选「静态护盾边界」→ 立即变为低透明度填充+亮边框线的静态边界样式；shield-projector（erekir）/large-shield-projector 同样切换。取消勾选恢复。
3. **logicDisplayNoBorder**: 放置 logic-display（3×3）→ 勾选「逻辑显示器无边框」→ 该显示器与其后放置的显示器 sprite（外框）不再绘制（本体不可见，鼠标悬停仍有方块响应）；取消勾选 sprite 恢复。
4. **arcPlacementEffect**: 勾选「建筑放置特效」→ 放置任意炮塔（duo）：从炮塔中心一圈渐扩圆环（120 帧寿命，range=炮塔 range）后定格渐隐；放置 radar（fogRadius×8 圈）/核心（180 帧）/mend-projector（绿色圈）/overdrive-projector（橙色圈）/micro-processor（黑色小圈）各出对应范围圈。取消勾选后放置无圈。

（浏览器锁：本 agent 未启动浏览器；以上为主控操作步骤。）

## 6. tsc / lint

- `npm run typecheck`（tsc --noEmit -p tsconfig.check.json）: **本任务 7 个改动文件 0 错误**；工作树余 4 个错误全部位于并行 agent in-flight 文件——`input/commandmode.ts`×3（W27-C3 域）+ `mods/mdtx/transfer-scan.ts`×1，与 W27-C5 改动无类型关联（git 快照 3cb932d 同批带入，非本任务引入）
- `npx eslint <7 个改动文件>`: **0 问题**；全仓 `eslint .` 在沙箱被 OOM Killed（内存限制，非本任务文件导致）

## 7. 范围外（上游补丁同类门，不在本 4 项验收面）

- DatabaseDialog（dialogs-info.ts 本地 contentUnlocked 副本）/ItemSelection 的 allUnlocked 门 —— UI 侧，后续轮次可加
- 上游 0040 的 Build.validPlaceIgnoreUnits / isPlaceable 的 worldCreator 分支 —— LogicExt.worldCreator（创世神）属 W27 其它项
- unitrenderer.ts（ForceField 单位护盾）与 effects.ts（forceShrink）的 staticShieldsBorder 联动 —— 其它 agent 域
- Display 缓冲回放（logicDisplayNoBorder 的 +16px 内容放大半侧）—— W8-I3 既有缺口

## 8. 文件清单

| 文件 | 变更 |
|---|---|
| `src/game/mods/mdtx/gamerules.ts` | **新增**（4 pref 只读门） |
| `src/game/mods/mdtx/renderext.ts` | arcPlacementEffect：imports + placementEffect/onSetBlock/placementEffectAt + initRenderExt 注册 |
| `src/game/mindustry/game/research.ts` | allUnlocked：import + contentUnlockedNow/placementUnlocked 前置子句 |
| `src/game/mindustry/world/block.ts` | allUnlocked：import + isVisible 前置子句 |
| `src/game/mindustry/world/blocks/defense.ts` | staticShieldsBorder：import + 2×drawShield 分支条件 |
| `src/game/mindustry/world/blocks/logicblocks.ts` | logicDisplayNoBorder：import + LogicDisplayBuild.draw 跳过 sprite |
| `src/game/mods/mdtx/tooltable.ts` | 注释更新（4 行 inert→real 标注；无逻辑改动） |
| `agent-ctx/W27-C5-FINAL.md` / `W27-C5-PROGRESS.md` | 本报告 + 心跳 |

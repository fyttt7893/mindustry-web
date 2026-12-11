# W20-R9 进度 — 渲染域深度审计（只读）

- ID: W20-R9
- 任务: 渲染域 1:1 深度审计（graphics/**: renderer/worldrenderer/unitrenderer/minimap/fog/effects 对照 Java v159.7）
- 所有权: 只读审计，不改任何游戏代码
- 开始时间: 2025-06-14 (沙箱时间)

## 审计范围
- renderer.ts ↔ ClientLauncher/Renderer.java
- worldrenderer/ ↔ Renderer.java blocks 层 + FloorRenderer.java
- blockrenderer.ts ↔ BlockRenderer.java
- unitrenderer.ts ↔ UnitRenderer.java
- minimap.ts ↔ MinimapRenderer.java
- fogrenderer.ts ↔ FogRenderer.java
- effects.ts / entities/effects.ts ↔ Effects.java / Effect.java
- drawf.ts ↔ Drawf.java, drawparts.ts ↔ DrawPart.java
- layer.ts ↔ Layer.java（常量值核对）

## 进度日志

### 已完成
1. **layer.ts ↔ Layer.java** — 逐常量核对：min/-11, background/-10, floor/0, scorch/10, debris/20,
   blockUnder/29.5, block/30, blockCracks/30.1, blockAfterCracks/30.2, blockAdditive/31, blockProp/32,
   blockOver/35, blockBuilding/40, turret/50, turretHeat/50.1, groundUnit/60, power/70, legUnit/75,
   darkness/80, plans/85, flyingUnitLow/90, bullet/100, effect/110, flyingUnit/115, overlayUI/120,
   buildBeam/122, shields/125, weather/130, light/140, playerName/150, fogOfWar/155, space/160,
   end/200, endPixeled/210, max/220 — **全部 1:1**。
2. **renderer.ts ↔ core/Renderer.java（638 行）** — 主循环/shake/zoom/minimap/LandAnimator/截图。
   发现分歧（详见最终报告）：
   - R9-01 P2: shake 缺 settings "screenshake" 乘数且多一层 random（renderer.ts L543 vs Java L210-211）
   - R9-02 P3: per-frame settings 读取只做了 laserOpacity（Java L165-177 还有 unitLaser/bridge/
     drawStatus/drawLight/pixelate 等 13 项）
   - R9-03 P3: NaN 相机回退用世界中心而非 player（Java L310-312）
   - R9-04 P3: Lod.update() 只在 drawStatus 分支调用（Java L201 每帧）；JS 用 use-time 重算兜底
   - 已记录的偏差（bloom/pixelate/weather/background/lights/objective markers）= 文档化
3. **blockrenderer.ts ↔ BlockRenderer.java + FloorRenderer.java**（结构/关键方法）：
   - processBlocks/drawBlocks/drawShadows/drawDarkness/drawDestroyed(B2)/drawStatusPass/cracks/
     teamTop/team border/prop shadows/tall blocks — 逐行核对，与 Java 引用一致
   - drawCracks 公式/颜色/rotation 完全一致（BuildingComp.java L1237-1245）
   - drawStatus 一致（Lod.alpha2 硬编码 1，文档注明）
   - 发现分歧：
     - R9-05 P2: 视野外 PowerNode 邻居不进 tileview（Java L592-598 的 power-connection 扩展
       无 JS 等价 → 屏外电力节点激光不画）
     - R9-06 P3: recacheWall 缺 darkEvents/minimap.updatePixel（Java L403-414）
     - R9-07 P3: Drawf.underwater / FloorRenderer.drawUnderwater + underwaterBlend 未移植
       （FloorRenderer.java L182-184, L245-259; Drawf.java L64-66; BulletComp.java L320;
       UnderwaterMoveComp.java L19; vanilla UnitTypes.java L2006 有 underwater 子弹）→ 水下子弹
       全不透明画在水面之上
     - R9-08 P3: effects.ts Drawf.shadow 用 Fill.circle 硬圆（Java Drawf.java L360-364 是
       circle-shadow 软贴图）；drawf.ts 缺 shadow(x,y,rad)/squareShadow（被 effects.ts 局部版
       覆盖调用方）
   - FloorRenderer: chunkSize 30/预缓存/dirty/边界 ±tilesize/2/LAYER_DRAW_ORDER 顺序（Java
     CacheLayer.init L62-72: water,mud,tar,slag,arkycite,cryofluid,space,normal — JS 数组一致）、
     walls growSprites 0.04、isDarkened data>=5 跳过 — 1:1
4. **drawf.ts ↔ Drawf.java** — selected/liquid/dashCircle/circles/square/laser/spinSprite/
   construct(Bands CPU 评估)/buildBeam/additive 逐条核对一致；construct 原生尺寸（#15 修复在位，
   drawf.ts L616-617 regionScl）；Lines 默认 stroke=1（arc Lines.java L12）确认。
5. W19 修复符合性（#22/#23: W18-B1 引擎修复+W19-A1 live 验证记录；#15: drawf construct 原生尺寸在位）
   — 其余（#11/#29/#10 Bars）待查 distribution/crafter/bars 相关代码。

### 第二轮（unitrenderer/minimap/fog/effects/drawparts/W19 复核）
6. **unitrenderer.ts ↔ UnitType.java draw 家族 + Weapon.java + BulletComp/BulletType.draw**：
   - body/cell/outline/engines/weaponOutlines/weapons(under/over parts, flip, heat additive)/
     buildBeam(BuildWeapon 分支)/mech sway/leg 预通道(legs.ts drawLegs=Java L1824-1898 逐行)/
     shield bubble/drawShield、basic/laser/sap/continuousLaser/shrapnel 子弹 — 均逐条核对一致
   - 分歧：R9-09 飞行单位阴影 z（JS 59 vs Java min(80, flyingLayer-1)=80）、R9-10 单位尾迹
     Trail 不绘制（trailLength 数据在、drawTrail 无）、R9-11 ability draw 循环缺失
     （ForceField/RepairField/ShieldArc… elude/corvus/aegires 护盾罩不可见）、R9-12 坦克履带
     drawTank 全缺（stell/locus/precept/vanquish/conquer）、R9-17 drawItems 简化、
     R9-18 drawShadow 缺 drownTime/canShadow 淡出、R9-19 softShadowRegion 选区差异、
     R9-20 地面单位 y 排序 vs Java 插入序
7. **minimap.ts ↔ MinimapRenderer.java** — 批更新/2tick/colorFor/realBlock fog 门/getRegion/
   zoom/drawEntities(fog overlay NEAREST/dynamicColor 0.5 floor)/drawSpawns/attack indicators/
   camera rect — 1:1；偏差：单位画方块非图标（文档化）、labels/pings/objectives 未移植（文档化）
8. **fogrenderer.ts ↔ FogRenderer.java（165 行）** — drawFog 全流程逐行 1:1（早退/resizeCheck/
   copyFromCpu/dynamic 每帧+1px scissor/static events/renderEvent 0.5 offset/LINEAR/
   fog.frag verbatim/static 半格偏移 quirk）。无分歧。
9. **effects.ts ↔ Effect.java + EffectStateComp/DecalComp** — 生命周期（create/at/add/update/
   delay/followParent/rotWithParent/renderRange 子通道/renderDecals 曲线淡出）1:1；
   layerDuration Java 侧也是死字段 ✓；分歧：R9-21 create 缺相机 clip 裁剪（Java L148）
10. **drawparts.ts ↔ DrawPart.java + RegionPart.java** — PartParams/PartProgress 全组合子
    （inv/slope/delay/curve/sustain/shorten/compress/blend/mul/min/sin/absin/mod/loop）
    + RegionPart.draw 逐行 1:1（moves/mirror/origin 修正/outline/color/mix 链/heat
    turretHeatLayer/children）；HaloPart 在 turrets.ts（smite/malign）✓；EffectSpawnerPart
    vanilla 无使用 ✓
11. **渲染层级大项**（JS 非排序批次 → 回调顺序即绘制顺序）：
    - R9-13 P2 建造计划幽灵/线预览画在 overlayUI(120)（Java Layer.plans=85，
      Renderer.java L370 + OverlayRenderer.drawBottom L75-89）→ 幽灵盖住子弹/飞行单位
    - R9-15 P1 水洼（puddles.ts L592 经 drawOverlays）画在 overlayUI 段（Java
      PuddleComp.draw L127-128 z=Layer.debris-1=19）→ 水洼覆盖墙体/单位/子弹
    - R9-14 P3 火焰（fires.ts L327）画在 overlayUI 段（Java FireComp L112 z=110）→ 盖过飞行单位
    - R9-16 P3 建造中预览在 block 层内联绘制（Java Layer.blockBuilding=40 + blockbuild
      shader 动画条纹；JS CPU 近似静态渐变）
12. **W19 修复符合性复核（静态）**：
    - #11: blocks-def.ts DuctRouter.rotatedOutput=false ↔ DuctRouter.java L71-74 ✓（基类
      默认=rotate ↔ Block.java L615-617 ✓）
    - #29: ItemSourceBuild.draw ↔ ItemSource.java L77-87 逐行 ✓（cross-full/填色/框在上/
      drawItemSelection darkGray 双绘 ✓）
    - #15: UnitFactory.draw（units.ts L392-431）↔ UnitFactory.java L372-389 逐行 ✓；
      Drawf.construct 原生尺寸 ×regionScl（drawf.ts L616-617）✓
    - #10: 纯 UI 域（hud.ts displayBuildingBars），两侧均无世界空间血条绘制，符合；
      修复落地情况以 W19-A4 报告为准（4 个 setBars 待 live）
    - #22/#23: 引擎级（shaders/region/batch），非 graphics/**，W19-A1 已验证；本轮 Layer/
      blend 公式复核未见回归
13. **planet3d.ts**：菜单/战役行星视图（PlanetRenderer/g3d），不在世界渲染循环内 — 未深度
    审计（超出本域核心范围，注明）。

### 结论
渲染域总体结构高度 1:1（Layer 常量 100%、fog/minimap/drawparts/Drawf≈95-98%），主要缺口集中在
(a) 层级架构差异的残留（puddles/plans/fire 的回调段错位）、(b) 单位渲染的内容缺口（履带/尾迹/
ability 罩）、(c) 少量公式偏差（shake）。详见 W20R-R9.md。

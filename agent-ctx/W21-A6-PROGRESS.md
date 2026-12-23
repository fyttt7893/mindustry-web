# W21-A6 PROGRESS — W20 遗留清单机械化推进（Issue 6）

- 状态: **任务完结**（11:05 UTC）。最终报告: agent-ctx/W21-A6.md
- 验证终态: lint exit 0 / tsc 0 错误 / dev :3000 HTTP 200 / 无 git 写操作 / 未用浏览器
- 逐项: ①bullets-extra 接线 done（唯一缺口 bullets.ts removedBullet → 移交 patch 已附）②deselect done（hook+hud 注册）③D1 复核已有（W20R-F1）④D2/D3 复核已有（W20R-F1）⑤block.ts 3 字段+UnitSorts 全表+getClustered done ⑥M1 LaunchPad.display done

- ID: W21-A6 | 开始: 1797072091 (2026-12-12 10:41 UTC)
- 所有权（独占）: entities/bullets-extra.ts、content/blocks.ts（仅 ammo 数据段）、world/blocks/turrets.ts（仅 ammo/findTarget 排序段；draw 段归 B1）、world/building.ts（仅 deselect）、core/teams.ts + game/waves.ts + game/logic.ts（仅 D1/D2/D3 口径段）、world/block.ts（仅新字段）
- Java 参考: v159.7=/home/z/mindustry-ref/mindustry；v160.8=/home/z/mindustry-ref-latest/mindustry（仅 R7 移交项）
- 禁浏览器（W21 波次 1 只有 A8 有权限）。验证= lint + tsc(tsconfig.check.json) + curl :3000

## 任务清单（from W20R-R4/R5/R7/R8 移交）
1. bullets-extra.ts 接线（R4 移交）→ 进行中
2. Building.deselect() stub（M2, R5 移交）→ 未开始
3. D1 单位计数链 P0（R8）→ 未开始
4. D2 intersect attackAfterWaves + D3 enemies 口径（R8 P1）→ 未开始
5. R7 移交 v160.8：Block.allowedInPayloads/diagonalConfigInventory/maxConsecutive + UnitSorts.grouped → 未开始
6. M1 LaunchPad.display hover 面板（hud.ts）→ 时间允许，否则移交

## 步骤日志
- [t0] 读 W21-SHARED-BRIEF + W20R-R4/R5/R7/R8 移交段 + W20-A6-PROGRESS ✓
- [t1] 目标文件 mtime 记录（1797071600 = 沙箱恢复基线，全部一致）✓
- [t2] **D1/D2/D3 已被 W20R-F1 在树上修复**（teams.ts L536-601 updateTeamStats 含 Groups.unit 全量重算+countUnit 递归+bosses waveTeam 过滤=D4；logic.ts L113-125 enemies 口径 type.isEnemy=D3；logic.ts L259-275 intersect attackAfterWaves 分支+findSectorPreset=D2）。本任务只需复核确认，无需改动。✓
- [t3] **bullets-extra 接线完成**：
  - 查证：v159.7 全 content 唯一 bullets-extra 类实例化点 = titan oxide EmptyBulletType 对（Blocks.java L4771/L4776）；Multi/Point/Interceptor 为 modding API 零 vanilla 使用（grep content/*.java 验证）。v160.8 同（L4802/L4807）。
  - turrets.ts：import EmptyBulletType（de-孤儿）+ switch 加 'EmptyBulletType' case + AmmoDataExtra 补 20 个嵌套字段消费（fragBullet/intervalBullet 递归物化+WeakMap 共享实例、fragOnHit/fragVelocity*/fragLifeMin/fragSpread/fragRandomSpread、bulletInterval/intervalBullets/intervalAngle/intervalSpread/intervalRandomSpread、hitSize/hittable/collides/instantDisappear/pierceArmor/scaledSplashDamage/lightningLengthRand/lightningCone、unitSort）
  - blocks.ts ammo 数据 1:1：breach carbide 嵌套 fragBullet(L4413-4435)、titan carbide 嵌套 fragBullet+fragLifeMin 1.5(L4710-4733)、titan oxide EmptyBulletType 双层链(L4770-4787)、afflict 共享 fragBullet=intervalBullet 子弹+interval 参数(L5044/L5066/L5087-5096)、disperse surge intervalBullet 闪电弹(L4952-4965)、disperse velocityRnd=0.11（Java 双括号作用域怪癖：ammo 体内的 velocityRnd 写的是外层 Turret 字段，末值 0.11，L4851/L4878/L4904/L4935）
  - 运行时链路核验：interval 弹的 splash/闪电经 init() despawnHit=true（port bullets.ts L689-691 已有=Java L832-834）→ despawnedBullet→hitBullet 生效 ✓；**缺口：frag-on-despawn（Java BulletType.java L651-658 removed()）port removedBullet 是 stub（bullets.ts L1022-1025）** → afflict fragOnHit=false 的 20 frag 与各炮塔 max-range 空爆 frag 不触发 → bullets.ts 非本任务所有权 → **移交**（报告附 6 行 patch）
- [t4] **UnitSorts 排序接线完成**：turrets.ts findBestUnit — ammo.unitSort 优先于 block.unitSort（v160.8 Turret.java L641-643）；UnitSorts 全表 9 项（closest/farthest/strongest/weakest/mostArmor/leastArmor/mostShield/leastShield + v160.8 grouped(0.003)）；teams.ts TeamData.getClustered/clusterKey/ClusterChunkSize=70（v160.8 Teams.java L272/L282-283/L477-494，10-tick 刷新、仅地面单位）。blocks.ts 已有的 titan per-ammo unitSort 数据（前人所加）由此激活。
- [t5] **Building.deselect 实现完成**：building.ts — BuildingConfigFragmentApi hook+setBuildingConfigFragment（building.ts 不能直接 import ui/blockconfig：blockconfig→blocks/storage→building 模块环 TDZ；同 building-hooks.ts 模式）+ deselect 1:1（Java BuildingComp.java L400-404，Vars.headless 门）；hud.ts L1062-1066 blockConfig.build 后注册单例（M1 授权 hud.ts 编辑）。5 个既有调用点（powerblocks/logicblocks/transport2/launch×2/onConfigureBuildTapped）自动生效。
- [t6] **block.ts 3 个 v160.8 基类字段完成**：allowedInPayloads=true(L71，canPickup 加 @deprecated 注 L177-179)、diagonalConfigInventory=false(L271)、maxConsecutive=2(L395)。
- [t7] **M1 LaunchPad.display 完成**：hud.ts displayBuilding 尾部 launch-pad 行（Java LaunchPad.java L163-177）— isCampaign+己方队伍门、labelWrapProv 动态 label、bundle launch.destination/sectors.nonelaunch（bundle 文件已验证存在）、dest.hasBase→research.hasSectorBase、dest.name()→SectorPreset content registry（同 dialogs-gameover L119-133 模式）+PlacementFragment.sectorNameOf。
- [t8] 验证：lint / tsc / curl（见下）

## 移交
1. **bullets.ts removedBullet stub（P1，阻塞 afflict 空爆 frag + 各炮塔 max-range frag-on-despawn）**：entities/bullets.ts L1022-1025 改为 Java BulletType.java L651-658 实现（报告附精确 patch）。blocks-def AmmoData 顺带建议加 hitSound?/shrinkX?/shrinkY? 字段（titan hitSound=explosionTitan L4656、titan frag shrinkY L4732/L4672 目前无法表达）。
2. M2 wiring 的 blockconfig.ts 侧：ui/blockconfig.ts L446-448/L479-481 两处局部直调 blockConfig.hideConfig() 可改回 this.deselect()（可选清理，行为等价）。

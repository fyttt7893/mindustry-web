# W27-C5 PROGRESS — 游戏规则类 4 项接线

- Task: W27-C5（P1）｜轮次预算 ≤100
- 状态: **4/4 完成**（接线代码全部落地；FINAL.md 已出）

## 上游侦查（完成）

| # | 键 | 上游定义 | 上游接线 |
|---|---|---|---|
| 1 | `allUnlocked` | VarsX.kt L80 `CheckPref("allUnlocked")` | patch 0040：UnlockableContent.unlockedNow/unlockedNowHost 前置 `\|\| allUnlocked.get()`；Block.isVisible 前置；PlacementFragment.unlocked 前置；DatabaseDialog/ItemSelection 同类 |
| 2 | `staticShieldsBorder` | VarsX.kt L77 | patch 0017：shield.frag 加 `u_static` uniform，≥1 时跳过 sin 波纹扰动；Shaders.java ShieldShader.apply() 设 uniform（Layer.shields 整层 blit 后处理） |
| 3 | `block.logicDisplayNoBorder` | RenderExt.java L81（fallback 名 logicDisplayNoBorder；L123 每帧缓存到 static 字段 L47） | patch 0016：LogicDisplay.draw `if(!RenderExt.logicDisplayNoBorder) super.draw()`（跳过边框体绘制）+ 内容矩形 +16px 放大覆盖边框区 |
| 4 | `block.arcPlacementEffect` | ArcOld.java L34 `showPlacementEffect = CheckPref("block.arcPlacementEffect")`（fallback arcPlacementEffect） | RenderExt.java L102-114 effect 定义 + L229-250 `onSetBlock(TileChangeEvent)`（turret/radar/core/mend/overdrive/logic 六类范围圈特效，lifetime 120/180） |

## JS 端接线点（已定位）

1. **allUnlocked** → `game/research.ts` L281 `contentUnlockedNow` + L292 `placementUnlocked`（=上游 unlockedNowHost/PlacementFragment.unlocked）+ `world/block.ts` L1296 `isVisible()`（=上游 Block.java 同名改动）；pref 读门放新辅助文件 `mods/mdtx/gamerules.ts`（settings.ts 只读，不改）
2. **staticShieldsBorder** → `world/blocks/defense.ts` L1242 / L1376 两个 drawShield 的 `FxFlags.animateShields` 分支——pref 开时强制走静态边界线分支（port 无 shield shader 波纹，静态边界分支即该设置的实质化）
3. **logicDisplayNoBorder** → `world/blocks/logicblocks.ts` L1028 `LogicDisplayBuild.draw`——pref 开时跳过 block sprite（上游 super.draw() 跳过的 1:1；内容 +16 半侧未移植，注释记录）
4. **arcPlacementEffect** → `mods/mdtx/renderext.ts`（上游 RenderExt 归属域）：注册 `Events.on(TileChangeEvent, onSetBlock)`（tile.ts L958 fireChanged 已有事件），placementEffect Effect 1:1（e.color/e.rotation=range/e.fin 分段圆）

## 纪律检查
- 禁改清单：mdtx/settings.ts（只读 ✓）、java-shim/、net/、inputhandler.ts、hud.ts、buildblock.ts/building.ts、production.ts — 均未触碰
- 主战场：defense.ts / logicblocks.ts / renderext.ts + research.ts/block.ts 最小 3 处 2 行级改动
- 无浏览器启动、无 git 操作

## 状态: **4/4 完成**（接线代码全部落地；FINAL.md 已出）

- tsc: 本任务 7 文件 0 错误（余 4 错在并行 agent 域：commandmode.ts×3 / transfer-scan.ts×1，快照 3cb932d 同批带入非本任务引入）
- eslint: 本任务 7 文件 0 问题（全仓 lint OOM Killed——沙箱内存限制）
- 纪律: 禁改清单未触碰；无浏览器启动；无 git commit/push；临时文件仅 agent-ctx/

## 待办
- [x] 上游行号证据收集
- [x] gamerules.ts + 4 项代码
- [x] tsc/lint（本任务文件双 0）
- [x] FINAL.md

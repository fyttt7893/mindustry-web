# W27-C4 PROGRESS — HUD 类 4 项设置接线

**Task**: minimapSize / itemSelectionHeight+Width / noPlayerHitBox 空转设置实质化
**状态**: 进行中（上游考证完成，JS 接线编码中）

## 上游考证（/home/z/mindustryx-ref/）

| 键 | 上游定义 (VarsX.kt) | 上游使用处 | 行号 |
|---|---|---|---|
| minimapSize | `SliderPref("minimapSize", 140, 40, 400, 10)` L68 | patches/client/0031-FC-minimap.patch → mindustry/ui/Minimap.java `act()`: `int size=VarsX.minimapSize.get(); mapCell.size(size); setSize(Scl.scl(size));` + `sizeChanged(){mapCell.getTable().invalidate();}` | patch L91-106 |
| gameUI.itemSelectionHeight | `SliderPref(..., 4, 4, 12)` L86 | patches/client/0058-ARC-merged.patch → PlacementFragment.build(): `int maxRow=VarsX.itemSelectionHeight.get()`; `blockPane = blocksSelect.pane(...).height(maxRow*46f+10f)`（vanilla 194f=4*46+10）; update lambda `itemSelectionHeight.changed() → rebuild()` | patch L1958-59, 2109-10, 1950 |
| gameUI.itemSelectionWidth | `SliderPref(..., 4, 4, 12)` L91 | 同上: `int rowWidth=VarsX.itemSelectionWidth.get()`（vanilla `final int rowWidth=4` 字段删除）; 块网格 `f++%rowWidth`; 指令按钮行 `% (rowWidth+2)`（vanilla %6） | patch L1927/1958, 2032/2041 |
| noPlayerHitBox | `CheckPref("noPlayerHitBox")` L83 | patches/client/0043-FC-noPlayerHitBox.patch → async/PhysicsProcess.java end(): `if(entity instanceof Unitc unit && unit.isLocal() && noPlayerHitBox.get()) continue;`（跳过本地玩家单位的碰撞位移） | patch L30 |

## JS 端接线点

1. **minimapSize** → `ui/hud.ts` MinimapRegionElement.act() + sizeChanged() + Minimap ctor 绑 cell（140 硬编码 → pref 每帧重应用）
2. **itemSelectionHeight** → `ui/hud.ts` PlacementFragment.build() L1957 `.height(194)` → `.height(maxRow*46+10)`；**itemSelectionWidth** → rebuildCategory() L2444 `rowWidth=4` → pref；设置变化 → full rebuild（stamp 检测，对应上游 changed()）
3. **itemSelectionWidth 副作用** → `input/commandmode.ts` L521/L541 `% 6` → `% (rowWidth+2)`（上游同 patch）
4. **noPlayerHitBox** → `entities/physics.ts` endPhysics() 玩家单位 skip（PhysicsProcess.end 1:1）

## 待办

- [x] 上游 grep 考证
- [ ] hud.ts minimapSize 接线
- [ ] hud.ts itemSelection H/W 接线
- [ ] commandmode.ts rowWidth+2
- [ ] physics.ts noPlayerHitBox
- [ ] tsc/lint 双 0
- [ ] W27-C4-FINAL.md（含验证步骤）

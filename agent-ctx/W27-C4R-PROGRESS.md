# W27-C4R PROGRESS — HUD 类 4 项设置接线（收尾重派）

**Task**: minimapSize / itemSelectionHeight+Width / noPlayerHitBox 空转设置实质化
**状态**: 完成（复核 + 补齐 + 双 0 验证通过）

## 现场复核结论（重派时 git 考古）

W27-C4 实际上落了盘（commits c39961c + 9971b63；后续 6824ae8/e27766d 补了
mdtxEnabled 门控、W27-D2 3373dc5 重构了 physics 并保留了 skip）——只是它没写
FINAL、PROGRESS 没勾选，主控视角 = "未落盘"。本轮工作 = 逐项 1:1 复核 + 补齐
上游遗漏的 maxRow>5 zoom 按钮 + 清理 stale "inert" 注释 + 双 0 验证。

## 接线状态（全部生效）

| 键 | 接线文件 | 机制 |
|---|---|---|
| minimapSize | ui/hud.ts L532-534 | MinimapRegionElement.act() 每帧读 pref → mapCell.size + setSize(Scl.sclx)；sizeChanged→invalidateHierarchy |
| itemSelectionHeight | ui/hud.ts L2001→2094 | blockPane.height(maxRow*46+10)（vanilla 194）；stamp 检测→rebuild |
| itemSelectionWidth | ui/hud.ts L2585(rebuildCategory) + input/commandmode.ts L600/L623 | 网格 `%rowWidth`；指令按钮行 `% (rowWidth+2)` |
| noPlayerHitBox | entities/physics.ts L375-379 | physicsBegin() move 循环 skip 本地玩家 ref（vanilla v160.8 该循环在 begin()，patch hunk L81-86 位置 1:1） |
| (补齐) maxRow>5 zoom 按钮 | ui/hud.ts L2148-2171 + unitfactory.ts export contentSelectOnce | patch 0058 L811-818：>5 行时类别网格顶部出现搜索按钮→ContentSelectDialog（动态 import 防 hud↔unitfactory 环） |

## 验证

- [x] bun agent-ctx/w27c4-probe.ts — 16 passed, 0 failed（mdtx 页 + vanilla 门控语义全覆盖）
- [x] tsc --noEmit -p tsconfig.check.json — exit 0
- [x] npm run lint（全项目 eslint）— exit 0
- [x] dev :3000 存活（curl 200，未动）

## 待办

- [x] 复核上游 patch（0031 / 0058 / 0043）——四个键上游全部使用点已 grep 枚举完毕（无遗漏）
- [x] minimapSize 接线复核
- [x] itemSelectionHeight/Width 接线复核
- [x] commandmode rowWidth+2 复核
- [x] noPlayerHitBox 接线复核
- [x] 补齐 maxRow>5 zoom 按钮（上游 0058 缺失子项）
- [x] tsc/lint 双 0
- [x] W27-C4R-FINAL.md（含主控浏览器验证步骤）

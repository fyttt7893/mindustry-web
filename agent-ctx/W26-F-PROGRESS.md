# W26-F 进度心跳（StaticWall 2×2 split 转置疑点查证）

## 环境确认
- [2026-12-20 14:50] 启动。纯静态查证，不使用浏览器。轮次预算 P2 ≤ 100。全程未触碰 W26-A-R 禁区文件（mdtx/unitfactory.ts、arc/scene/dialog.ts、inputhandler.ts L1162 一带、production.ts drill 逻辑）。

## 心跳
- [14:50] 读取 W26-BRIEF.md 完成，确认铁律（无浏览器、无 build、临时文件→/tmp/w26-ops/）。
- [14:50] Java 基准定位：`world/blocks/environment/StaticWall.java` 全文已读。关键点：
  - StaticWall 继承 Prop，**size=1（单格环境块）**，"2×2" 指 `large` 精灵的 2×2 split 贴图（load: `split = large.split(size, size)`，size=width/2）。
  - drawBase 非 autotile 分支：`split[tile.x % 2][1 - tile.y % 2]`（Java L61）。
- [14:55] **决定性证据 1**：Arc master `TextureRegion.java` L289-309（GitHub raw 拉取到 /tmp/w26-ops/）：
  `TextureRegion[][] tiles = new TextureRegion[sw][sh]; … tiles[cx][cy]` —— **Arc split 是 [x列][y行]（image y-down）**，与 libGDX 的 [row][col] 不同。
- [14:55] **决定性证据 2（Java 自洽交叉验证，无转置）**：
  - TiledWall.java L117 `regions[cx][size-1-cy]`、Floor.java L402+L421-422 `edges[rx][2-ry]`（rx=1-dx, ry=1-dy）、StaticWall.java L61 三处 Java 代码在 [col][rowTop] 读法下全部视觉自洽 → **Java 端无转置错误**。
- [15:00] JS 端核对：
  - blockrenderer.ts L1554-1575 `splitGridUV`：`grid[row][col]`，row 0 = 图像顶（vTop = max(v,v2)；region.ts L21-37 "v2 = image top edge"）→ JS 网格是 Arc 的**转置布局**。
  - blockrenderer.ts L1399 `split[tile.x % 2]![1 - tile.y % 2]!` —— Java 下标照抄到 [row][col] 网格 → **StaticWall large split 转置 bug 实锤**（组左下/右上象限互换）。
- [15:05] **决定性证据 3（项目内 ground truth）**：
  - W4-a 报告（agent-ctx/W4-a-menubg.md L20-28）早在菜单渲染器上发现同一类转置 bug（"edge blending was TRANSPOSED"）并修复。
  - menubg.ts L548-552 正确访问 `edges[1 + d8y[i]]![1 - d8x[i]]!`；L621-623 正确访问 `large[1 - (y % 2)]![x % 2]!`；头注释 L65-71 明确警告 "NOT edges[1 - dx][1 + dy] (that is the transpose)"。
  - menubg.ts L479-482 splitGrid 注释："arc TextureRegion.split is [col][row] — this port stores the transpose; all index sites account for it"。
- [15:05] **同类扩散发现**：blockrenderer.ts L1270 与 L1307 地板 `-edge` 3×3 网格访问 `edges[rx]![2 - ry]!`（rx=1-dx）—— 同一转置（边缘格 180° 错位，8 方向中 6 个选错格）。
- [15:10] linkedTiles 逻辑侧查证（用户疑点的另一解读，全部排除）：
  - Java Tile.java L521-533 getLinkedTilesAs ↔ JS tile.ts L676-688 getLinkedTilesAsCons：dx 外层/dy 内层、`world.tile(x+dx+o, y+dy+o)` 逐行一致。
  - Java Block.java L1450-1451 `offset=((size+1)%2)*ts/2`、`sizeOffset=-((size-1)/2)` ↔ JS block.ts L1573-1574 **逐字一致**（含整除语义）。
  - Java Tile.java L240-299 setBlock 双 pass 多格铺设（锚点 build 归属+代理瓦片 `other.build=entity`）↔ JS tile.ts L466-527 **逐行一致**。
  - Java Tile.java L552-554 nearby(dx,dy)=world.tile(x+dx,y+dy) ↔ JS tile.ts L703-705 一致；d8/d4 方向数组与 Arc Geometry 完全一致。
  - 多格块 size 抽样：copper-wall-large 2✓、scrap-wall-gigantic 4✓、large-shield-projector 4✓、impact-reactor 4✓、neoplasia-reactor 5✓（Java Blocks.java ↔ JS blocks.ts）。
- [15:15] **执行修复**（blockrenderer.ts，3 处，全部 1:1 对齐 Java+menubg ground truth）：
  1. staticWallDrawBase：`split[tile.x % 2]![1 - tile.y % 2]!` → `split[1 - tile.y % 2]![tile.x % 2]!`。
  2. floorDrawEdges：`edges[rx]![2 - ry]!`（rx=1-d8x, ry=1-d8y）→ `edges[1 + d8y[i]]![1 - d8x[i]]!`。
  3. floorDrawNonLayer：同 2。
- [15:20] **穷举证明**（/tmp/w26-ops/transpose-proof.ts，bun 运行 PASS）：修复后 StaticWall 4/4 象限 + Floor 边 8/8 方向与 Java pick 完全一致；修复前 StaticWall 2/4 象限错（左下↔右上互换）、Floor 边 6/8 方向选错格（仅 NW/SE 对角巧合命中）。
- [15:25] **tsc/lint 终态**：`bunx tsc --noEmit -p tsconfig.check.json` = **0 错误**（输出 0 行；基线 35 错已由并行的 W26-A-R 清掉，本次修复未新增任何错误）；`bun run lint` = **0 错误**。
- [15:30] 写最终报告 W26-F-FINAL.md。未做浏览器视觉验证（任务禁止——留给后续波次；预期视觉变化见最终报告 §5）。

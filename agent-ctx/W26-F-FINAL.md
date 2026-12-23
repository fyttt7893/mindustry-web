# W26-F 最终报告 — Issue 5：StaticWall 2×2 split 转置疑点查证（含修复）

Task ID: W26-F（P2）。日期：2026-12-20。方法：纯静态 Java v160.8 ↔ JS 对照（未用浏览器）。
**结论：b —— 存在真实转置错误（视觉贴图 split 索引），已直接修复（3 处，1:1 对齐 Java + 项目内 menubg ground truth）**；用户疑点中"linkedTiles/占位瓦片 (dx,dy) 被转置"的解读被证据**排除**（逻辑侧逐行一致）。

---

## 1. 疑点定性：StaticWall 不是多格块

`StaticWall.java`（v160.8）继承 `Prop`，**size=1**（单格环境墙）。"2×2 split" 指的是 `load()` 里把 64×64 的 `<name>-large` 精灵用 `large.split(size, size)` 切成 2×2 象限，在 4 格对齐同墙组（`eq()` 通过、`randomSeed(pack(rx,ry))<0.5` 命中）时按格绘制。因此疑点落在**贴图象限选取**，而非 linkedTiles 占位逻辑。

## 2. 关键事实链（三条独立证据互相印证）

| # | 证据 | 内容 |
|---|---|---|
| E1 | Arc `TextureRegion.java` L289-309（GitHub Anuken/Arc master） | `TextureRegion[][] tiles = new TextureRegion[sw][sh]; … tiles[cx][cy]` —— **Arc 的 split 是 [x列][y行]（图像 y 向下）**，与 libGDX [row][col] 相反 |
| E2 | Java 自洽交叉验证 | TiledWall.java L117 `regions[cx][size-1-cy]`；Floor.java L402+L421-422 `edges[rx][2-ry]`（rx=1-dx, ry=1-dy → 列=1-dx、行=1+dy）；StaticWall.java L61 —— 三处在 [col][rowTop] 读法下全部视觉正确 → **Java 无转置** |
| E3 | 项目内 ground truth | W4-a 报告（agent-ctx/W4-a-menubg.md L20-28）早已在**菜单渲染器**上发现同一类转置 bug 并修复；menubg.ts L548-552 用 `edges[1+dy][1-dx]`、L621-623 用 `large[1-y%2][x%2]`；menubg.ts L479-482 注释明示 "arc split is [col][row] — this port stores the transpose; all index sites account for it" |

JS 端网格布局：`blockrenderer.ts` `splitGridUV`（L1554-1575）产 `[row][col]`、row 0 = 图像顶（`vTop = max(v,v2)`；region.ts L21-37 "v2 = image top edge"，绘制时 vTop 映射到世界上方，画面不镜像）。**JS 网格 = Arc 布局的转置**，但 blockrenderer 的 3 个访问点把 Java 的 `[col][row]` 下标原样照抄 → 真实转置 bug（W11/W12 波 FloorRenderer 移植时引入，commit a2ea648d，2026-11-30；W4-a 的教训没有传导到游戏内渲染器）。

## 3. 对照矩阵（Java ↔ JS 逐项）

### 3.1 视觉 split 侧（转置所在）

| 项 | Java（v160.8） | JS 修复前 | JS 修复后 | 判定 |
|---|---|---|---|---|
| split 网格布局 | Arc `split` = **[col][rowTop]** | `splitGridUV` = [rowTop][col]（转置布局本身无问题，menubg 同款） | 不变 | 布局差异是根源 |
| StaticWall 2×2 象限选取 | StaticWall.java L61 `split[x%2][1-y%2]`（组左下→图像左下象限…4/4 正确） | `split[x%2]![1-y%2]!` = [rowTop=x%2][col=1-y%2] → **组左下/组右上象限互换（2/4 错）** | `split[1-y%2]![x%2]!` 4/4 对齐 | **修复 ✅** |
| 触发条件（eq/seed/large 存在性） | StaticWall.java L60（isFound+eq+randomSeed<0.5+split≥2×2） | blockrenderer L1395-1398（wallEq+`(rx<<16)|(ry&0xffff)`+<0.5；splitGridUV(2) 恒 2×2 等价） | 不变 | 一致 ✅ |
| wallEq 2×2 组判定 | StaticWall.java L113-118 | blockrenderer L1365-1373 wallEq | 不变 | 一致 ✅ |
| variant 兜底路径 | StaticWall.java L62-63 `variantRegions[randomSeed(pos,0,len-1)]` | L1412-1415 `randomSeedIndex(pos, variants-1)+1` 名字拼接 | 不变 | 一致 ✅ |
| 地板 `-edge` 3×3 边格选取（drawEdges/drawBlended） | Floor.java L402+L421-422 `edges[rx][2-ry]` = 列=1-dx、行=1+dy | `edges[rx]![2-ry]!`（rx=1-dx 当 row 用）→ **8 方向中 6 个选错格（180° 旋转错位）** | `edges[1+d8y[i]]![1-d8x[i]]!`（= menubg L552）8/8 对齐 | **修复 ✅（同根因扩散）** |
| 地板边格选取（drawNonLayer 路径） | 同上（Java drawBlended(checkId=false)） | `edges[rx]![2-ry]!` 同错 | 同上修复（= menubg 公式） | **修复 ✅** |
| d8/d4 方向数组顺序 | Arc Geometry d8=(1,0),(1,1),(0,1),(-1,1),(-1,0),(-1,-1),(0,-1),(1,-1)；d4=E,N,W,S | blockrenderer L173-178 / menubg L149-154 完全一致 | 不变 | 一致 ✅ |

### 3.2 逻辑 linkedTiles 侧（疑点的"占位瓦片转置"解读，全部排除）

| 项 | Java | JS | 判定 |
|---|---|---|---|
| 2×2 块 4 子瓦枚举顺序 | Tile.java L521-533：dx 外层 0..1 / dy 内层 0..1，`world.tile(x+dx+o, y+dy+o)`，o=sizeOffset（2×2 时=0，锚点=组左下） | tile.ts L676-688 getLinkedTilesAsCons 逐行一致（含 o 语义） | ✅ 一致，无转置 |
| sizeOffset / offset | Block.java L1450-1451 `offset=((size+1)%2)*ts/2`（**像素中心偏移**，偶数尺寸=ts/2）；`sizeOffset=-((size-1)/2)`（**格数偏移**，整除） | block.ts L1573-1574 `((size+1)%2)*(tilesize/2)`、`-Math.trunc((size-1)/2)` | ✅ 一致（注：任务描述里"offset=(size-1)/2"实为 sizeOffset 的整除式，两端口均已精确对齐） |
| setBlock 多格铺设（锚点 build 归属，其余瓦片引用同一 build） | Tile.java L240-299：双 pass（先清后设），pass2 `other.build=entity; other.block=block`，锚点=this；team 归 build | tile.ts L466-527 逐行一致（pass2 L510-511） | ✅ 一致，无转置 |
| nearby 语义 | Tile.java L552-554 `world.tile(x+dx, y+dy)`；nearby(rotation) L556-563 | tile.ts L703-705 及 nearbyRot | ✅ 一致 |
| drawx/drawy（绘制中心） | Tile.java L175-181 `block.offset + worldx/y` | tile.ts L414-419 | ✅ 一致 |
| isMultiblock/isStatic | Block.java L1027 (`size>1`) / L1121 | block.ts L1292 / L1366 | ✅ 一致 |
| 多格块 size 抽样 | copper-wall-large=2、scrap-wall-gigantic=4、large-shield-projector=4、impact-reactor=4、neoplasia-reactor=5（Blocks.java） | blocks.ts 全部同值（2/4/4/4/5） | ✅ 一致 |

## 4. 修复摘要（blockrenderer.ts，3 处；其余文件零改动）

```diff
// staticWallDrawBase（StaticWall.java L61 的 1:1 移植）
-    d.rect(split[tile.x % 2]![1 - tile.y % 2]!, tile.worldx(), tile.worldy());
+    d.rect(split[1 - tile.y % 2]![tile.x % 2]!, tile.worldx(), tile.worldy());

// floorDrawEdges（Floor.java L402+L421-422 的 1:1 移植 = menubg L548-552）
-        const rx = 1 - d8x[i];
-        const ry = 1 - d8y[i];
-        const cell = edges[rx]![2 - ry]!;
+        const cell = edges[1 + d8y[i]]![1 - d8x[i]]!;

// floorDrawNonLayer（同根因）
-        const rx = 1 - d8x[i];
-        const ry = 1 - d8y[i];
-        const cell = edges[rx]![2 - ry]!;
+        const cell = edges[1 + d8y[i]]![1 - d8x[i]]!;
```
每处均补注释注明 Arc split=[col][row]、本港网格=[row][col]、menubg 行号引用与 W26-F 标记。

**穷举证明**（/tmp/w26-ops/transpose-proof.ts，bun 运行 PASS）：修复后 StaticWall 4/4 象限 + 地板边 8/8 方向与 Java 的 pick 完全一致；修复前 StaticWall 2/4 错（组左下↔组右上互换）、地板边 6/8 方向选错格（仅 NW/SE 对角巧合正确）。

## 5. 视觉影响与后续验证建议（本任务禁用浏览器，留给后续波次）

- **StaticWall large**：约 50% 满足条件的 2×2 同墙组（如 stone/dune/regolith 等有 `-large` 精灵的环境墙）的左下↔右上象限互换——表现为大墙贴图对角镜像（`-large` 贴图四象限差异通常细微，故此前像素对比未暴露）。修复后与原版一致。
- **地板混合边**：影响所有 `-edge` 地板过渡（此前每个边格 180° 旋转错位——横邻边画成竖条、对角格镜像，与 W4-a 当年在菜单背景里看到的 "torn/absent blending" 同款症状在游戏内存在）。修复后过渡方向应与原版一致；**建议后续持有浏览器锁的代理在含石/沙/矿石混合的地图截图对比地板过渡带与大墙贴图**。
- tsc/lint 终态：`bunx tsc --noEmit -p tsconfig.check.json` = **0 错误**（未新增；基线 35 错已由并行 W26-A-R 消除）；`bun run lint` = **0 错误**。

## 6. 约束遵守情况

- 未使用浏览器/agent-browser；未 `bun run build`；未重启 dev server；临时文件全部在 /tmp/w26-ops/。
- 未触碰禁区：mdtx/unitfactory.ts、arc/scene/dialog.ts、inputhandler.ts（任何位置）、production.ts drill 逻辑。仅修改 `src/game/mindustry/graphics/blockrenderer.ts` 3 个索引表达式+注释。
- 轮次消耗约 25/100（P2 预算内）。

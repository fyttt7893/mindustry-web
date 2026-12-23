# W21-A2 PROGRESS — FloorRenderer autotile + atlas LINEAR（Issue 2: 地板贴图撕裂/缝隙/错位）

> 由继任者 **W21-A2b** 于 2026-12-12 补写。前任 W21-A2 完成了代码但未写任何进度/报告即死亡；
> 本文件前半部分为 A2b 依据 git 历史（auto-backup 聚合提交 229f11f 10:54 / 78ee2b0 10:56 /
> 213802f 11:03，均为只读取证，零 git 写操作）+ 逐行 Java 对照**重建**的过程记录，后半部分为
> A2b 的核实与补全。

## 0. 任务定义（交接时状态）

- 独占文件：`src/game/mindustry/graphics/floorrenderer.ts`（新建）、`renderer.ts`、
  `blockrenderer.ts` 的 floor 段（注意 blockrenderer.ts 的 `queueBuildingUnderPass` 是
  W21-A1 的工作，A2/A2b 均未触碰）。
- 修复对象：metal-tiles-1…13 / colored-floor / metal-wall-1…3 / colored-wall 的
  贴图缝隙（black gaps）/ 错位（wrong sprite pieces）/ 撕裂感（boundary shimmer）。

## 1. 前任 A2 已落地内容（A2b 逐项核实，全部在树、全部完成）

### 1.1 floorrenderer.ts（227 行，commit 229f11f 10:54 新建）— 有 1 处半成品，见 §2
- `TILE_BITMASK_VALUES`：TileBitmask.java L8-25 的 256 项查表移植（**前任抄漏了
  第 0 行后半 8 项 —— A2b 修复**）。
- `autotileRegions/autotileVariantRegions/autotileMidRegions`：TileBitmask.load L27-33
  （`name-0…name-46`）、loadVariants L35-44（`name-v-i`）、Floor.load L160-165 /
  StaticWall.load L99-104（`name-13` + `name-mid-N`），按名缓存 + reload 时清空。
- `floorAutotileRegion`：Floor.drawMain autotile 分支（Floor.java L258-273）——
  autotileVariants>1 选变体网格行（L261），d8 八邻位累加 bits（L263-268），
  `values[bits]` → 精灵，bit==13 且 midVariants>1 走 mid 变体（L270-271）。
- `wallAutotileRegion`：StaticWall.drawBase autotile 分支（StaticWall.java L41-55），
  checkAutotileSame = `other != null && other.block() == this`（L79-81）。
- `checkFloorAutotileSame`：Floor.java L281-283 —— `this == tile.floor() ?
  other.floor() : other.overlay()` 的 blendGroup 比较（用 content id 等价实现，
  Floor.java L60 `blendGroup = this` 默认 / L179 `blendId = blendGroup.id`）。
- `variant(tile, max)` = `randomSeedIndex(tile.pos(), max-1)`：Floor.java L289-291 /
  StaticWall.java L75-77 的 `Mathf.randomSeed(Point2.pack(x,y), 0, max(0,max-1))`
  INT 重载；tile.pos() = Point2.pack(x,y)（Tile.java L72-75；Point2.java L40-42
  x<<16|y，与 W12-R8 D2 锁定一致）；layer.ts randomSeedInt 为位精确移植
  （Mathf.java L297-303，含 2 的幂丢弃一次 nextInt）。
- 文件头声明的偏差（A2b 核实属实）：ColoredFloor/ColoredWall 的 extraData 每格
  着色/平滑混合是编辑器功能（ColoredFloor.java drawBase/ColoredWall.java drawBase），
  port 的 Tile 无 extraData → 画未着色 autotile 网格（此前是完全不画）；tilingVariants
  （Floor.java L254-257）无原版内容使用，未移植（不变）。

### 1.2 blockrenderer.ts floor 段（commits 229f11f + 78ee2b0）
- `floorDrawMain` autotile 分支（L1191-1204）：`floor.autotile` → `floorAutotileRegion`
  → 画 quad；非 autotile 的 `name1…nameN` 变体路径（L1205-1210）保持原样。
- `staticWallDrawBase` autotile 分支（L1386-1408）：`wallAutotileRegion`；78ee2b0 把
  早期的 `return` 改为 if/else，使 wall-ore 尾巴（StaticWall.java L69-72，在
  if/else 之外）继续执行 —— 与 Java 一致。
- `FloorRendererImpl.reload` 里 `clearAutotileCaches()`（L1640），与
  edgeGridCache/splitGridCache 同步清空。
- **未动 A1 的 queueBuildingUnderPass**（A2b 复核确认未触碰）。

### 1.3 renderer.ts atlas LINEAR（commit 78ee2b0 10:56）
- `applyAtlasFilterSetting()`（L317-326）：settings 键名 `'linear'`（Java
  SettingsMenuDialog.java L545 `checkPref("linear", !mobile)`，默认桌面 ON），
  对 `Core.atlas.textures` 每页 setFilter(linear/nearest)。
- 调用时机：`initGL` 内 **inited guard 之前**（L238），canvas 交换重初始化也会
  重新应用到新纹理；Java 启动块 L552-557 只在 ON 时设 linear（port 在 OFF 时显式
  设 nearest，幂等超集，无害）。
- 安全性：release atlas 每区域带 1px 复制边（MultiPacker.java L24 `new
  PixmapPacker(..., 2, true)` padding=2 duplicateBorder=true），LINEAR 不串色。

### 1.4 内容侧（非 A2 改动，A2b 核实在树且正确）
- blocks.ts L1433-1497 metalTiles1-13 / metalWall1-3 / coloredFloor / coloredWall
  的 autotile/autotileVariants/autotileMidVariants/drawEdge 标志 —— 2026-11-27
  (1245c93) 已存在，与 Blocks.java L841-952 逐项一致（metalTiles7 mid=9、
  metalTiles8 mid=2、metalTiles11 variants=3、metalTiles12 variants=4、
  metalTiles13 mid=6、metalWall2 mid=2，其余默认 1）。

## 2. A2b 发现并修复的半成品（本次改动，唯一代码改动）

**floorrenderer.ts L71 `TILE_BITMASK_VALUES` 第 0 行只有 8 项（总数 248 ≠ 256）。**
- 证据：node 逐项比对 → TS 248 项 vs Java 256 项，idx≥8 全部错位（TS[i] =
  Java[i+8]），共 160 处不等；idx 248-255 → undefined。
- 后果（前任若上线即是灾难）：bits≥8（几乎所有有邻接的瓦片）精灵错位 —— 例如
  N+W 邻接（bits=20）画 26 而非 17；bits≥248 → `bit === undefined` → 返回 null
  → quad 跳过 —— **完全被包围的内部瓦片（bits=255，最高频情形）会重新变黑缝**。
- 修复：第 0 行补齐为 16 项 `39,36,39,36,27,16,27,24, 39,36,39,36,27,16,27,24`
  （Java 第 0 行原样，行内两半对称）。修复后 256/256、0 diff。
- 验证：见 §4 smoke（含 完全包围=13、孤立=39、单边 E/N/W/S、内角 E+NE+N=24）。

## 3. A2b 核实结论（前任修复完整性总评）

| 项 | 结论 |
|---|---|
| a. 256 位表 ↔ 47 精灵映射 | **前任漏抄 8 项（已由 A2b 补齐）**；其余行/命名/变体网格全对 |
| b. StaticWall autotile + checkAutotileSame | ✅ 完整（StaticWall.java L41-55/L79-81/L96-105 逐行一致；wall-ore 尾巴在 if/else 外亦一致） |
| c. renderer.ts filter | ✅ 完整（键名 'linear'、默认 !mobile、initGL guard 前调用、幂等） |
| d. FloorRendererImpl chunk 缓存 | ✅ 完整，**无需 pad**（查证见下） |
| e. 普通地板 name1…nameN 变体路径 | ✅ 完好（floorDrawMain L1205-1210，randomSeedIndex 位精确） |

**d 的 Java 查证（FloorRenderer.java，v159.7 与 v160.8 逐字一致）**：
- chunksize=30（L37）→ port chunkSize=30 ✅；
- `pad = tilesize/2`（L43/L129/L132-135）是**视野范围** pad（drawFloor/drawLayer
  的 minx/maxx 计算）→ port viewRange() L1775-1781 同式 ✅；
- `packPad = tilesize*8`（L42，L506-508 `Pack.packUv((x+packPad)/packWidth, …)`）
  是**顶点打包归一化**偏移（Java 把位置压进单个 float UV），port 的 MeshRecorder
  用 float32 顶点，不适用 —— 不是 chunk 渲染 pad；
- cacheChunk 的 1 瓦片扫描重叠 `max(cx*chunksize-1,0) … +1`（L267-268，仅用于
  探测该 chunk 用到哪些 CacheLayer）→ port L1697-1700 同式 ✅；
- walls 层 growSprites：`if(layer==walls) growSprites=true`（L306）+ 批次里
  `grow=0.04`（L425-431）→ port `rec.grow = 0.04`（L1736）✅ —— 这是 Java 唯一的
  防墙缝手段，与 atlas duplicateBorder 无关；
- **Java 没有任何 chunk 边界绘制 pad**（chunk 间几何严格相接，floor 层不 grow）→
  port 不需要加 pad。
- 缓存失效：Java WorldLoadEvent→reload（L98/L346-386）+ recacheTile 脏标记
  （L106-116，drawFloor 首遍处理 L150-153）→ port WorldLoadEvent→reload（L2016）、
  TileFloor/OverlayChange→recacheAround（L2041-2052/L2055-2063）、TileChange→
  recacheWall、drawFloor 首遍处理 dirty（L1810-1812）✅。

**v160.8 对照**：TileBitmask.java 逐字节一致；Floor.java 仅多 `supportsBeingOverlaid`
字段、edges @Nullable、3×3 edges 合法性检查（L172-180），**autotile 分支 L258-273
不变**；StaticWall.java 一致；FloorRenderer.java chunksize/pad/packPad 一致；
SettingsMenuDialog linear 块一致（L540-543）。无版本差需要跟进。

**atlas 精灵核实**（public/assets/sprites/sprites.aatls 二进制扫描）：
metal-tiles-1-0…46（48 项含 -edge）、metal-tiles-7-mid-2…9（8+基础13=9 ✅）、
metal-tiles-11-1-0…46（47 ✅ 变体网格1）、metal-tiles-12-2-0…46（47 ✅）、
metal-wall-1-0…46、metal-wall-2-mid-2（1+基础13=2 ✅）、colored-floor-0…46、
colored-wall-0…46 —— 全部存在，`name-v-i` / `name-mid-N` 命名与查表一致。

## 4. 验证状态（A2b，2026-12-12）

- `bun run lint` → exit 0 ✅
- `bunx tsc --noEmit -p tsconfig.check.json` → exit 0 ✅
- `curl http://localhost:3000/` → 200 ✅（dev.log 无 error/warn）
- 运行时 smoke（项目根临时脚本，已删）：import floorrenderer 通过（依赖链完整），
  256 项 + 8 组语义抽查全过 ✅
- 浏览器验证：**按波次规则禁用**（W21 波次 1 仅 A8 有权限），交 V1。

## 5. 移交 / 遗留

- **dialogs.ts（非本任务文件）**：L1526 已注册 `'linear'` pref（默认 !mobile）但
  无实时回调；Java L546-550 切换时即时改 filter。建议 dialogs 拥有者接线
  `renderer.applyAtlasFilterSetting()`（renderer.ts 已导出，注释 L312-315 亦注明）。
- **ColoredFloor/ColoredWall extraData 着色**：编辑器功能，Tile 无 extraData，
  画未着色网格（文档化偏差，floorrenderer.ts 文件头 L42-48）。
- **tilingVariants**（Floor.java L254-257）：无原版内容使用，未移植（保持现状）。
- metal-tiles 无原版 .msav 使用（已扫 public/assets/maps）；出现于 serpulo 攻击
  区域的 crux 基地生成 + Planets.java L158-161 sectorCaptureReplacements
  （metalTiles12→11、metalTiles6→10）。V1 验证建议见 W21-A2.md §5。

## 6. 状态

- 代码改动：floorrenderer.ts 1 处（L71 表第 0 行补 8 项）。其余核实无需改动。
- 全绿：lint / tsc / dev 200。
- 本文件 + W21-A2.md 已写入（90 秒存活复核已完成，见 §7）。

## 7. 收尾记录（11:14-11:24）

- 11:14 lint 0 / tsc 0 / dev 200（我改动后的首验，全绿）。
- 11:18-11:19 两报告写入；11:21 复核仍存在（PROGRESS 10265B / REPORT 9739B，
  floorrenderer 表 256 项）。
- 11:20 二次 tsc 出现 8 个错误，全部位于 `src/game/mods/mdtx/overlayui.ts`
  （mtime 11:20:43，他人正在编辑的独占文件，非本任务域，未触碰）；
  11:21:49 该文件被其拥有者修复，11:24 复验 **tsc exit 0 / 0 错误**、无任何
  graphics/ 报错、dev 200。基线恢复全绿，与本任务改动无关。
- 最终状态：lint 0 / tsc 0（真 exit code）/ dev :3000 200 / smoke 全过。任务完成。

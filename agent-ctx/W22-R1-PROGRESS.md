# W22-R1 PROGRESS — 渲染基线场景工厂（autorun mod v1.1）

- 任务：编写 Mindustry JS mod（autorun 扩展），Java 原版 v146 进图后自动摆放
  "渲染基线场景"并标记状态，供主控在 Xvfb 截图作像素级基线（Issue 6）。
- 启动：W22 波次。本文档记录 Java 源码查证、场景布局、JS↔Java 对应关系、已知风险。
- 交付：全部写文件，**未启动/未重启 Java 游戏**（主控统一执行；mod 改动需重启游戏生效）。

## 1. 交付文件清单

| 文件 | 内容 |
|---|---|
| `~/.local/share/Mindustry/mods/autorun/scripts/main.js` | 新版场景工厂（458 行，`node --check` 语法通过） |
| `~/.local/share/Mindustry/mods/autorun/mod.json` | 版本 1.0→1.1，描述更新 |
| 运行时产物 `~/.local/share/Mindustry/autorun-state.txt` | 状态机：`script-loaded → menu → map-found → playmap-called → in-game → scene-A-ready → scene-B-ready → done`，错误写 `error:<阶段>:<异常>` |
| 运行时产物 `~/.local/share/Mindustry/autorun-scene.txt` | 场景描述符（map/core/sceneA/sceneB/每条 place/floor/overlay/items/liquid 指令 + 相机/缩放），供 JS 端 1:1 复刻同一场景做像素对比 |

mod 目录其余未动。未做任何 git 操作；未动 /home/z/my-project 代码。

## 2. Java 源码查证记录（全部来自 /home/z/mindustry-ref/mindustry，v146）

### 2.1 世界 tile 编辑 API（core/src/mindustry/world/Tile.java）
- `setBlock(Block type, Team team, int rotation)` — **Tile.java:236**；内部 `setBlock(type, team, rotation, type::newBuilding)` (:240)。
  多方块（multiblock）在 :260-293 自动把邻接 tile 的 `build/block` 指到中心实体。
- `setBlock(Block)` (Team.derelict) — :305；`setBlock(Block, Team)` — :301。
- `setFloor(Floor type)` — **Tile.java:309**：换 floor → `recache()`(:319) → `renderer.blocks.floor.recacheTile`
  （FloorRenderer 标记 chunk dirty）+ `floorChanged` 事件（:327-329）。
- `setOverlay(Block block)` — **Tile.java:426**（cast `(Floor)block` :431）。
- `setAir()` — :341（→ setBlock(Blocks.air)）；`remove()` — :379；`clearOverlay()` — **:449**。
- `changed()` — **Tile.java:672-693**：`build.updateProximity()` + `fireChanged()`
  （TileChangeEvent → BlockRenderer.java:124 recacheBuilding）→ **直接改 tile 后渲染自动刷新**。
- 网络 API 与单机等价性：`Call.setTile(tile, block, team, rot)` — **Tile.java:848**（@Remote called=Loc.server）
  体内就是 `tile.setBlock(block, team, rotation)`（:850）；`Call.setFloor` :832、`Call.setOverlay` :838、
  `Call.removeTile` :843。单机（非 net.client）直接 `world.tile(x,y).setBlock(...)` 与 Call 路径
  等价（测试 ModTestAllure.java:29 也直接 world API）。
- `world.tile(x,y)` — **World.java:121-124**（@Nullable，越界返回 null，JS 需判空）；
  `world.build(x,y)` — :136；`width()/height()` — :90/:94。

### 2.2 建筑放置的"真实路径"（ConstructBlock.java）
- `constructFinish(Tile, Block, Unit, byte, Team, Object)` — **ConstructBlock.java:72**：
  :86 `tile.setBlock(block, team, rotation)`；:108-110 本地玩家建造时调 `tile.build.playerPlaced(config)`。
- `constructed(...)` — **ConstructBlock.java:151-155**：`Call.constructFinish(...)` 之后 `tile.build.placed()`。
  → 本 mod 的 `place()` = `setBlock` + `t.build.placed()`（对应 :86 + :154）。
- `Building.placed()` — BuildingComp.java:1361（电力节点 auto-link；本场景块无电力，安全）。
- `playerPlaced(Object)` — BuildingComp.java:1355（空默认）。

### 2.3 桥（管道跨皮带的关键）
- `ItemBridge.ItemBridgeBuild.playerPlaced` — **ItemBridge.java:224-233**：`findLink(x,y)` →
  `link.build.configure(tile.pos())` 自动互链；`findLink` — :180-186（用静态 `lastBuild`）。
- `linkValid` — :152-164；`positionsValid` — :166-178（同列/同行且 |Δ|≤range；
  bridge-conduit `range=4` Blocks.java:2380，(4,5)↔(4,9) 相距 4 ✓）。
- `LiquidBridge extends ItemBridge` — LiquidBridge.java:7（content 名 "bridge-conduit" Blocks.java:2375）。
- 桥的 span 绘制读 `link`（ItemBridge.java:389-411），横跨中间 tile（含皮带 tile）→ 恰是
  "管道贴图与建筑重叠"目标场景。

### 2.4 传送带物品（W21"物品显示不全"）
- `Conveyor` 常量：itemSpace=0.4、capacity=3 — **Conveyor.java:27-28**；`itemCapacity=capacity` :44。
- `ConveyorBuild` 字段 `ids/xs/ys/len` — **Conveyor.java:125-128**（public，可直接写中流状态）。
- `handleStack(Item, int, Teamc)` — **Conveyor.java:338-350**：填 ids/xs/ys（ys[0]=i*itemSpace）+ items.add。
- 绘制：`draw()` — Conveyor.java:144-177（:165-176 按 ys/xs 逐个画 `item.fullIcon`）。
- **`Call.setItem` 不适用**：InputHandler.java:186 `setItem(build,item,amount)` 只写
  `build.items`（计数模块），**不写 ids/ys/xs 视觉数组** → 传送带上看不到物品；
  必须用 handleStack + 直写 ys/xs（本文 mod 采用，任意单调 ys∈[0,1] 都是合法中流状态，
  updateTile Conveyor.java:268-289 会在放行时经过这些位置）。
- 角/转弯混合位形在 `onProximityUpdate` → `buildBlending`（Conveyor.java:212-219），
  由 setBlock 的 changed()→updateProximity 自动触发（Tile.java:672-676）。

### 2.5 管道液体显示
- `LiquidRouter.LiquidRouterBuild.draw` — LiquidRouter.java:30-38（:33 只有
  `currentAmount()>0.001` 才画液体帧）。
- `LiquidModule.add(Liquid, float)` — LiquidModule.java:118-125（**无容量钳制**，直接累加）。
- 液体帧索引 `Liquid.getAnimationFrame()` — Liquid.java:106-107（用 `Time.time` → 暂停后冻结）。
- 液体填充渲染 alpha = currentAmount/liquidCapacity（LiquidBlock.java:82-83）；
  容量：conduit 20（Blocks.java:2325）、liquid-router 120（:2348）、bridge-conduit 100（:2382）、
  liquid-container 700（:2356）。liquid-junction 无液体绘制（LiquidJunction.java:39-41 仅画 region），
  容量默认 -1（Block.java:79）→ 本 mod 给它填 25 只是状态记录（视觉无效，无害）。

### 2.6 内容注册表 / 名称查证（content 名 ≠ 字段名 的陷阱）
- `ContentLoader.block(String)` — **ContentLoader.java:292**（getByName）；`item(String)` :304；
  `liquid(String)` :316。`blocks()` :284。
- 本场景用到的 content 名（Blocks.java 行号）：conveyor :2070、junction :2099、router :2140、
  bridge-conduit :2375、conduit :2323、liquid-router :2346、liquid-junction :2370、
  liquid-container :2355、mechanical-drill :2884（size2）、copper-wall :1708、stone-wall :597、
  dune-wall :616。地板：stone :348、basalt :360、**sand-floor :384（字段 sand，名是 "sand-floor"）**、
  darksand :390、grass :547、mud :398、**shallow-water :224（字段 water）**、deep-water :210。
  矿覆盖：ore-copper :979（OreBlock(Items.copper) → "ore-"+item.name，OreBlock.java:26-28）、
  ore-lead :985、ore-titanium :999、ore-coal :993。物品（Items.java）：copper :16、lead :22、
  graphite :31、titanium :49。液体 water — Liquids.java:13。

### 2.7 Team / 地图 / 状态 / 相机 / 渲染刷新
- Team：derelict/sharded/crux — Team.java:33-35；`Rules.defaultTeam=Team.sharded` — Rules.java:215。
- 内置地图列表 `defaultMapNames` — **Maps.java:40**（18 张：maze, fortress, …；**groundZero 不在
  其中**，它是 SectorPreset — SectorPresets.java:22；可用 `maps.loadInternalMap("serpulo/groundZero")`
  — Maps.java:121，测试用法见 ApplicationTests.java:108）。`Map.name()` — Map.java:127（读 tag
  "name"，fortress 的显示名是 "Fortress" → mod 内用 toLowerCase 比较）。
- `Control.playMap(map, rules, playtest)` — Control.java:400-426（loadAnd → logic.reset →
  world.loadMap → state.rules → logic.play）；`Logic.play()` — Logic.java:269-297（state=playing、
  起始资源入核）。`Map.applyRules(Gamemode)` — Map.java:87。
- 暂停冻结模拟：`Logic.update` **Logic.java:524** `if(!state.isPaused())` 跳过全部模拟，
  **:544 Time.update() 也被跳过** → 暂停后 Time.time 不再前进（传送带帧 Conveyor.java:145、
  液体帧 Liquid.java:106 都由 Time.time 派生 → 冻结）。`GameState.set(State)` — GameState.java:60；
  enum :119-121。
- 主线程投递：`Core.app.post(Runnable)` — arc Application.java:117（SdlApplication.java:361
  入主循环队列）→ 所有摆场/相机/暂停都在渲染线程执行，规避 Rhino+Timer 后台线程改世界的竞态。
- 相机：`Core.camera` — arc Core.java:27；相机跟随玩家只在未暂停时发生（DesktopInput.java:283-289
  `else if((!player.dead()||...) && !panning)` 分支；暂停时走 :277-282 仅响应输入轴，Xvfb 无输入
  → 相机停在放置时设定值）。缩放：`Renderer.targetscale/camerascale` — Renderer.java:57-61
  （update 每帧 lerp :162-164，两值同置即可）。
- 渲染自动刷新：setFloor → `Tile.recache` :363-377 → FloorRenderer.recacheTile :106-116 标 dirty
  chunk；`FloorRenderer.drawFloor` :150-153 在相机可见时重建 dirty chunk（**不可见 chunk 推迟到
  可见时重建**，故相机必须先切到场景区域再截图）。方块：TileChangeEvent → BlockRenderer.java:124-131
  recacheBuilding。
- 地板变体确定性：`Floor.variant(x,y)` — Floor.java:300-302 `randomSeed(Point2.pack(x,y))`
  （位置确定）；`OverlayFloor.drawBase` — OverlayFloor.java:23 `randomSeed(tile.pos())`（确定）。

### 2.8 地图选择（determinism 决策）
- **fortress（主选）**：meta 无 `genfilters`/`oregen` tag（实测解析 default/fortress.msav：
  keys 无 genfilters）→ `World.FilterContext.applyFilters`（World.java:681-694，`filter.randomize()`
  :689 随机）为 no-op → **每次加载字节级相同的世界**；256x256（msav meta 实测）；
  teams:{1:{}}（sharded 有核），playerteam=1，nocores=false。
- **groundZero（备选）**：meta 带 genfilters（scatter 石头 chance 0.015×5 类）+ oregen=1 →
  每次加载地形随机 → **像素基线不可复现**，仅作 fortress 缺失时的 fallback（loadInternalMap）。
- 两图都是 256x256（python 解析 msav meta 实测：fortress "Fortress" / groundZero "Ground Zero"）。

## 3. 场景布局（ASCII 坐标图）

锚点：`core = state.teams.cores(Team.sharded).first()`（Teams.java:115；tileX/Y BuildingComp.java:172/178）。
- 场景 A：16×14，锚 `(cx+12, cy-8)`（clamp 到世界边界）
- 场景 B：16×12，锚 `(cx+12, cy+8)`（A 北面隔 2 格）
- 相机：A 中心 `(ax+8, ay+7)` zoom=4（可见 40×22.5 格）；B 中心 `(bx+8, by+6)` zoom=4；
  done 时 `(ax+8, (ay+7+by+6)/2)` zoom=3（可见 53×30 格，A+B 全入镜）。
- 旋转：0=东(+x) 1=北(+y) 2=西 3=南（Tile.nearby — Tile.java:556-564）。

### 场景 A（管道/建筑重叠 + 传送带物品 + 桥跨皮带）
```
dy13:  .  .  .  .  [c] .  .  .  .  .  .  .  .  .  .  .   c=conduit(4,13) rot3
dy12:  . [D1 D1] [LR] [LJ] [D2 D2] [LC LC] .  .  .  .  .  .  .  .  .
       钻头2x2@(1,12)+(5,12)；LR=liquid-router(3,12)；LJ=liquid-junction(4,12)；
       LC=liquid-container 2x2@(7,12) —— 管道与钻头/容器边贴边
dy11:  . [D1 D1] .  [c] .  [D2 D2] [LC LC] .  .  .  .  .  .  .  .  .   conduit(4,11) rot1
dy10:  .  .  .  .  [c] .  .  .  .  .  .  .  .  .  .  .   conduit(4,10) rot1
dy9:   .  .  .  .  [LB] .  .  .  .  .  .  .  .  .  .  .   bridge-conduit(4,9) rot3 ─┐ 桥对
dy8:   .  .  .  .  ~   .  .  .  .  .  .  .  .  .  .  [v]   ~ = 桥跨度(4,6..8)     │ 跨过
dy7:   [b][b][b][b][b][b][b][b][J][b][b][b][R][b][b][v]   传送带dy7行 rot0；       │ 皮带行
       dx0..7 belt；J=junction(8,7)；dx9..11 belt；R=router(12,7)；dx13,14 belt；   │ (4,7)在桥下
       v=(15,7) conveyor rot1（东端转北角）                                        ┘
dy6:   .  .  .  .  ~   .  .  .  .  .  . [v] .  .  .  .   conveyor(12,6) rot1（router北出口）
dy5:   .  .  .  .  [LB] .  .  .  .  .  . [v] .  .  .  .   bridge-conduit(4,5) rot1；(12,5) rot1
dy4:   .  .  .  .  [c] .  .  .  .  .  .  .  .  .  .  .   conduit(4,4) rot1
dy3:   .  .  .  .  [LR].  [sw].  .  .  .  .  .  .  .  .  .  LR=liquid-router(4,3)；sw=stone-wall(6,3)
dy2:   [b][b][b][b][b][b] [cw] .  .  .  .  .  .  .  .  .  堵死皮带走 dx0..5 + copper-wall(6,2)
dy1:   .  .  .  .  .  .  [sw].  .  .  .  .  .  .  .  .   stone-wall(6,1)
dy0:   .  .  .  .  .  .  .  .  .  .  .  .  .  .  .  .
```
- 液体（water，LiquidModule.add）：conduit(4,13)=8、LR(3,12)=80、LJ(4,12)=25、LC(7,12)=350、
  conduit(4,11)/(4,10)/(4,4)=12、桥(4,9)/(4,5)=30、LR(4,3)=80。
- 传送带物品（handleStack + 直写 ys/xs；容量 3）：见 main.js beltLoad 表
  （含 (4,7) 桥下皮带带物品、(15,7) 转角皮带 xs=1 侧偏移物品、堵死行 6 条全满
  ys=[0.2,0.6,0.95] 靠近 tile 边界的裁剪压力位形）。

### 场景 B（地板边界矩阵 + 墙 + 矿覆盖）
```
dx:     0    1    2    3    4    5    6    7    8    9   10   11   12   13   14   15
dy11: [sw] grass [sw] [dw] .  .  .  . [sw] . [sw] .  . [cw] [cw] .  .   ← 墙行
dy10:  grass grass grass darksand …            stone …     basalt …
dy9:   grass grass grass darksand …            stone …     basalt …   + 矿覆盖
dy8:   sand  sand  sand  darksand …            stone …     basalt …
dy7:   sand  sand  sand  shallow-water ×6      stone …
dy6:   sand  sand  sand  shallow-water ×6      stone …
dy5:   sand  sand  sand  deep-water ×6         stone …
dy4:   sand  sand  sand  deep-water ×6         stone …
dy3:   sand  sand  sand  mud ×6                stone …
dy2:   sand  sand  sand  mud ×6                stone …
dy1:   sand  sand  sand  mud ×6                stone …
dy0:   sand  sand  sand  mud ×6                stone …
```
边界组合（FloorRenderer 边缘混合路径全覆盖）：grass|darksand、darksand|stone、stone|basalt、
sand|grass、sand|darksand、sand|shallow-water、shallow|deep-water、deep-water|mud、mud|stone、
sand|mud（dy8↔dy7 dx0-2 为 sand；dy3 变 mud 列在 dx3 起）等。
矿覆盖：ore-copper×2（grass）、ore-titanium×2（darksand）、ore-lead×2（stone）、ore-coal×3（sand）。
墙：stone-wall×4、dune-wall×1、copper-wall×2（Team.sharded，StaticWall→邻格暗化 Tile.staticDarkness
:595-597）。

## 4. 摆场 JS ↔ Java 对应表

| mod JS | Java 1:1 依据 |
|---|---|
| `Vars.control.playMap(map, rules, false)` | Control.java:400（MapPlayDialog.java:52 applyRules） |
| `Vars.maps.all()` 名字匹配 | Maps.java:86 all()；Map.name() Map.java:127 |
| `Vars.maps.loadInternalMap("serpulo/groundZero")`（fallback） | Maps.java:121-129 |
| `t.setBlock(B(n), Team.sharded, rot)` | Tile.java:236（=Call.setTile 路径 Tile.java:848） |
| `t.build.placed()` | ConstructBlock.java:151-155（真实放置收尾） |
| `b.playerPlaced(null)`（桥自动互链） | ConstructBlock.java:108-109 + ItemBridge.java:224-233 |
| `t.setAir()/clearOverlay()` | Tile.java:341 / :449 |
| `t.setFloor(B(n))/t.setOverlay(B(n))` | Tile.java:309 / :426 |
| `b.handleStack(item, n, null)` | Conveyor.java:338（W21-V1 同法，distribution.ts 侧已 1:1） |
| `b.ys[i]/b.xs[i] = …`（中流状态） | Conveyor.java:125-128（updateTile :268-289 证明这些位置可达） |
| `b.liquids.add(L("water"), n)` | LiquidModule.java:118 |
| `Vars.state.teams.cores(Team.sharded)` | Teams.java:115 |
| `core.tileX()/tileY()` | BuildingComp.java:172/178 |
| `Vars.state.set(GameState.State.paused)` | GameState.java:60（Logic.java:524 冻结模拟） |
| `Time.time=0`（暂停后） | arc Time.java:17；Logic.java:544 暂停时不更新 → 冻结 |
| `Core.camera.position.set(x,y)` | arc Core.java:27；DesktopInput.java:277-289（暂停时相机不动） |
| `Vars.renderer.targetscale/camerascale = z` | Renderer.java:57-61, :162-164 |
| `Core.settings.put("animatedwater", false)` | Renderer.java:168 每帧读；SettingsMenuDialog.java:529 默认 true |
| `Core.app.post(run(fn))` | arc Application.java:117（主线程执行所有世界修改） |
| `Timer.schedule(run(fn), s)` | arc Timer.java:84（现有 autorun 同款） |
| `Vars.dataDirectory.child(...).writeString` | Arc Fi（Rhino ClassShutter 禁 java.io，W21 已验证） |

## 5. 状态机（autorun-state.txt 时间线）

```
script-loaded → menu → (3s) map-found:Fortress → playmap-called:Fortress
→ in-game|256x256|map=Fortress → (4s) scene-A-ready|map=…|anchor=…|cam=…|zoom=4|paused
→ (3s) scene-B-ready|…zoom=4|paused → (3s) done|…|zoom=3|paused
错误前缀 error:playmap / error:timeout-no-world-load / error:scene-begin /
error:scene-B / error:done（均含异常字符串）
```
主控截图建议：轮询 state 文件出现 `scene-A-ready` → shot sceneA；`scene-B-ready` → shot sceneB；
`done` → shot final。（放场与暂停在同一主线程 runnable 内原子完成，状态写入时画面已定格。）

## 6. 已知风险 / 待办

1. **未实机验证**（任务要求不启动游戏）：Rhino 层的运行时行为（`const`、JS 对象、Java 数组元素写、
   `function(){}`→Cons/Runnable 适配）与现有 autorun 同款写法，风险低但需主控首跑确认
   （看 autorun-state.txt 是否推进到 done；出错会带异常字符串）。
2. **mod 重载需重启游戏**：主控统一执行（scripts/main.js 在启动时求值一次）。
3. **水/液体动画帧**：暂停后 Time.time 冻结在 0 → 传送带帧/液体帧/桥箭头全部定格；但截图前若有
   3 秒窗口内渲染（未暂停时段）无影响——本 mod 在放置同一帧内暂停，不存在未暂停渲染窗口。
   `animatedwater=false` 让水 shader 路径静态（ShaderLayer.begin 直通，CacheLayer.java:97-103）；
   JS 端复刻时需设置同项。
4. **剩余非确定项**：核心区玩家单位（spawn 于核心、静止、无输入）与 HUD——两边同状态即可对齐；
   若像素对比仍差在玩家单位姿态，可在 port 侧复刻同位 spawn（scene 文件已记录 core 坐标）。
5. **fortress 的 sharded 核位置**未预知（运行时探测）；scene 文件写绝对坐标供 port 复刻。
   若 clamp 后场景与地图原有建筑重叠（清除即可，已 setAir 清场）。
6. **liquid-junction 填液体无视觉效果**（LiquidJunction.java:39-41 只画 region；容量默认 -1
   Block.java:79）——保留状态记录，视觉无害。
7. groundZero fallback 路径的 genfilters 随机性会导致世界非确定（仅 fortress 缺失时才走到，
   首选路径不会）。
8. 后续可加 duct/erekir 场景（未在本期范围；W21 bug 列表为管道/地板/皮带三项）。

## 7. 复刻指引（主控/后续任务）

Java 基线截图完成后，JS 端像素验收流程：
1. port 加载同一 fortress msav（public/assets/maps/default/fortress.msav，与 Java 端内置同名同数据）。
2. 读 `autorun-scene.txt`：逐行 `place|block|x|y|rot|team` → `tile.setBlock(...)` + `build.placed()`；
   桥对先 (4,5) 后 (4,9) 并 playerPlaced 互链；`items|x|y|item|ys|xs` → handleStack + ys/xs 直写；
   `liquid|…` → liquids.add；`floor|…`/`overlay|…` → setFloor/setOverlay。
3. `settings|animatedwater=false`；`state.set(paused)`；`Time.time=0`；相机/zoom 按 scene 文件
   `sceneA/sceneB` + 状态文件里的 cam/zoom 值。
4. 截图 → `python3 scripts/xvfb/compare.py <java.png> <port.png>`。

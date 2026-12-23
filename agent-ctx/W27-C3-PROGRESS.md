# W27-C3 进度心跳（交互类 4 项接线）

任务：invertMapClick / extendedCommandTable / maxSchematicSize / autoSelectSchematic 与游戏底层逻辑真实接线（P1）。

## 上游语义核对（/home/z/mindustryx-ref/）
- **invertMapClick** `gameUI.invertMapClick`：LogicExt.java L26/L51（每帧同步到静态 flag）+ patches/client/0031-FC-minimap.patch
  - Minimap.java act L95-97：`listener.setButton(invert? mouseLeft : mouseRight)`（相机平移监听）；`listener2.setButton(invert? mouseRight : mouseLeft)`（开全屏图 tap 监听）
  - MinimapFragment.java L87/L98：pan 分支与 touchDown panTo 的按钮判等 `invert? mouseLeft : mouseRight`
  - bundle L113-114：反转后左键拖动、右键打开
- **extendedCommandTable** `gameUI.extendedCommandTable`（默认 true）：patches/client/0058-ARC-merged.patch L2023+L2045-2094 — PlacementFragment 命令表 arcExtra 行：高/低血量、进攻/辅助、飞行/陆军/海军 子筛选按钮（arcSelectUnits L2175-2194：左键保留匹配、右键移除匹配 + announce mdtx.rts.selected/removed）+ mobile 全选行
- **maxSchematicSize**：VarsX.kt L101-104 SliderPref(default Vars.maxSchematicSize, 64..257, 257=无限)；Hooks.java L85 每帧 `Vars.maxSchematicSize = >256? MAX_VALUE : v`；Schematics.create L391 normalizeArea 传 maxSchematicSize；patch 0027 导入校验 `total > max(max²,128²)`、宽高 128→1024
- **autoSelectSchematic**：patch 0058 L1455-1459（对话框内快捷开关）+ L1471 列表过滤 `pref && input.block != null && !s.containsBlock(block) → continue`；bundle L139「打开蓝图时自动筛选」

## JS 接线点（已定位）
| 项 | 文件 | 位置 |
|---|---|---|
| invertMapClick | ui/hud.ts | MinimapRegionElement L453-500（pan.setButton L478）+ Minimap tap listener L528-564 + MinimapFragmentImpl touchDown/dragged L676-696 |
| extendedCommandTable | input/commandmode.ts | rebuild() stances 段后（L527-544 之后、L545 else 之前） |
| maxSchematicSize | ui/dialogs-schematics.ts + input/inputhandler.ts | L604-622（const 64 + createSchematicFromWorld）→导出 effectiveMaxSchematicSize()；导入校验 L701-730；inputhandler 三处硬编码 64（L1795/L5189/L5737） |
| autoSelectSchematic | ui/dialogs-schematics.ts | rebuildPane 过滤 L1281-1283 + Schematic.containsBlock + 标签行快捷开关 L1247 |

## 状态
- [x] 上游 grep + 语义确认（4/4）
- [x] JS 端接线点定位（4/4）
- [x] 确认 settings.ts 四个 pref 已存在（invertMapClickPref L169 / maxSchematicSizePref L201 / autoSelectSchematicPref L202 / extendedCommandTablePref L203，只读不改）
- [ ] 代码接线（进行中）
- [ ] tsc/lint 双 0
- [ ] W27-C3-FINAL.md

## 纪律
- 未动 mdtx/settings.ts / java-shim / net；inputhandler.ts 只动 schematic 相关行（L1795/L5189/L5737 三处 64）；hud.ts 避开 A3 的 ESC gate（L1136-1175）
- 所有接线统一 `mdtxEnabled` 门（无 ?mdtx=true 时字节级原样行为，防止 localStorage 残留值泄漏到 vanilla 会话）
- 浏览器锁遵守：不启动 Chrome/Xvfb/agent-browser；dev :3000 不动；验证步骤写入 FINAL.md 由主控执行

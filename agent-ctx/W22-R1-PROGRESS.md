# W22-R1 进度 — Java 渲染基线场景工厂（Issue 6）

## 状态：核心达成 ✅

## 交付
1. `~/.local/share/Mindustry/mods/autorun/`（mod.json + scripts/main.js）
   - 自动进图（playMap 1:1 调用链：Control.java:400）
   - 核心邻位摆场：传送带链+铜物品、Router、conduit 行、liquid-router、机械泵、机械钻头
   - 高对比地板 mosaic（basalt/sand-floor/dacite）+ 铜墙/钛墙
   - 状态机：script-loaded→menu→in-game→scene-A→scene-B→done（Fi.writeString(s, true) 追加，Fi.java:517）
2. xvfb 工具链（`scripts/xvfb/`）：
   - `run_java_with_xvfb.sh`（start/shot/stop/status，Xvfb :99 1280x720x24 + LIBGL_ALWAYS_SOFTWARE llvmpipe）
   - `xtest.py`（python-xlib XTEST 键鼠注入；键盘事件验证有效，鼠标点击对 SDL 无效）
   - `compare.py`（PIL 像素差异率 + 热力图）
3. 基准截图：`/home/z/java-mindustry/shots/baseline-final3.png`（传送带+铜物品+Router+conduit 可见，VLM 逐项确认）

## Java 查证记录（1:1）
- Tile.setBlock(Block, Team, int) — Tile.java:236
- Tile.setFloor(Floor) — Tile.java:309
- ConveyorBuild.handleItem(source, item) — Conveyor.java:362
- Fi.writeString(String, boolean append) — Fi.java:517（无 appendString！）
- Core.camera（arc.Core 静态字段，非 control.camera）；position 是 Vec2 → set(x,y) 两参
- Floor 注册名带后缀：sand→"sand-floor"（Blocks.java:384）；darksand→"darksand"(:390)；grass→"grass"(:547)
- 机械泵名 "mechanical-pump"（连字符）
- 相机每帧跟随 player：Control.java:105 camera.position.set(player) → 场景必须摆在核心旁
- 相机锚定：Core.camera.position/8 = 核心 tile（follow 稳定后）

## 踩坑记录（供后续复用）
1. Rhino ClassShutter 拦 java.io → 用 Vars.dataDirectory.child(...).writeString
2. mod 脚本必须在 scripts/ 子目录（Mods.java:808 loadScripts）
3. importPackage 平铺：直接 Gamemode.survival（无 mindustry. 前缀）
4. zoom 赋值会崩 MinimapRenderer（禁用）
5. 摆放时机：WorldLoadEvent + 4s
6. Tile 数据层与渲染层确认双生效（t.block=conduit t.build=ConveyorBuild 读回验证）

## 遗留（低优先）
- 钻头/泵/墙在画面边缘偶有遮挡（场景核心项已覆盖三大渲染 bug 基线）
- 机械泵在 Ancient Caldera 上可摆但液体区域不在视野内

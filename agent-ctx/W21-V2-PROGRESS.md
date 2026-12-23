# W21-V2 PROGRESS — 玩法验证（Issue4 指挥/附身 + Issue5 战役重进单位数）

- 启动：2026-12-12 12:56 UTC。V2 = 浏览器实测指挥/附身/AI + 战役重进单位数。
- 已读：W21-SHARED-BRIEF.md（锁协议/红线）、W21-A4.md（附身链修复+§4 验证建议）、
  W21-A5.md（重进修复+V2 步骤）、W21-B2.md §9（5 单位验证清单）、
  tmp-w20r2/{lib,probes,enter}.sh + tmp-w21a8/e2e5.sh（mem gate/viewport/lock 模式）。

## 关键代码结论（脚本准备期静态核对）
- commandMode 键 = **Shift 左（按住）**（inputhandler.ts L942-967，Java Binding.commandMode=shiftLeft）。
  G=全选，V=unitClear 重生，Ctrl+左键=附身（L1102-1130），右键=commandTap（L1704-1717）。
- 单位计数探针：`state.teams.get(team).unitCount / .units`（每帧 updateTeamStats 刷新，logic.ts L140）；
  全队明细 `content.byType(15)`（team=ContentType 15）；byType 明细 `data.unitsByType`。
- spawn API：`content.getByName(6,'dagger').spawn(team,x,y)`（units.ts L1628，Java UnitType.spawn 1:1）。
- 鼠标→世界：`control.input.mouseWorld()` 现算（L4617-4629）→ 用 2 点标定仿射 `window.__w2c`。
- Custom Game 入口：`g.UI.custom.showMap(map)`（私有方法运行时可调）→ fireClick 'Sandbox'/'Play'
  （dialogs.ts L2094/L2149，MapPlayDialog startGame(map,{rules,mode})）。
- 命令条仅 commandMode 时可见（hud.ts L1974-1983 mainStack 切换）；命令按钮=ImageButton+tooltip
  （command.move/repair/rebuild/assist/mine 等 bundle 已确认）。
- 暂停退出：campaign= 'Save & Quit'，custom='Quit'（dialogs.ts L2714）+ 确认 'OK'。
- sector 存档：IDB "mindustry-web"/"files" store，key 含 sector-serpulo-170（前缀运行时确认）；
  banks=settings sector-{items,base,captured}-serpulo-170（probes.sh BANK 同款）。
- T3 攻击命令用**静态敌方建筑**（crux copper-wall @CX+25）作右键目标，避免移动目标的 ±2 命中窗口问题。
- e2e5 教训：单次 eval 内连发 down/move/up 无效（同帧合并）——所有 pointer 事件分次 eval + sleep。

## 脚本（tmp-w21v2/）
- lib.sh：锁(20min 上限+1140s 自杀定时器)/mem gate 850MB/viewport 900x650/evc(双层 JSON 解码)/
  keydown/pev(pointer 按钮支持)/wclick/wrclick/wdrag(世界坐标点击)/walkui/uibtn(fireClick)/imgbtn(tooltip 查找)/calib。
- run-i4.sh：[1]boot [2]sandbox 水图(islands 优先) [3]layout [4]spawn 5 类单位
  [5]T1 框选+移动 [6]T2 命令条按钮(poly rebuild/holdPosition) [7]T3 攻击(crux 墙)
  [8]T4 flare/risso/mega(修墙治疗) [9]T5 附身(Ctrl+点/W 移动/V/杀死自动重控)
  [10]AI 观察(flare wobble 采样/crux dagger 接敌/risso 水面) → W21-V2-i4-result.json。
- run-i5.sh：[B1]退 custom [B2]清 IDB+banks+reload [B3]GZ 首进 N0 [B4]spawn 3 → N1
  [B5]Save&Quit→重进 N2 [B6]再退再进 N3 [B7]附身 dagger→存→重进 N4+玩家单位类型
  → W21-V2-i5-result.json。

## 日志
- [12:56] 读文档+代码核对完毕；V4 持锁（13:03 起，i7 域）。脚本三件套写好。
- [13:13] 等锁中（V4 owner=W21-V4 i7, age 10min；其自杀定时器 ~14min → 预计 13:17 前释放）。

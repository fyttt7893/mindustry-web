# W19-F2 PROGRESS — 全波次 live 视觉验证收尾（统一验证全家桶）

- ID: W19-F2（live 验证收尾代理）
- 任务: 按优先级串行验证 A9-#16 / A4-#10 / A2-#11+#29 / A5-#14+#31+#12(视F1) / B3-#32-36 / C1-#27 / A10-#9 / A7-#18 / A6-#17+A8-#19
- 所有权: 本代理原则上不改代码；小 bug 顺手修（inputhandler.ts 归 F1、ai/** 归 S2 勿动）
- 开始时间: 2026-12-09 21:04 UTC

## 环境备忘
- watchdog v3 已上线（<400MB 才杀 chrome），误杀停止；dev server :3000 健康（200）
- 20:45-20:53 仍有几次 <400MB 真临界 pkill（281/341/367/350MB）——低内存窗口仍要快
- 浏览器锁 W19-F1 持有（20:45:50 起），progress 无更新 → 21:06 后按 1200s 规则接管
- workaround（S1）: boot ~15s；MENU 出现立即操作；每轮验证后 close 释放；available>1300 再开
- S1 probe 方法：scene.touchDown/touchUp 直调可驱动 UI（真实 CDP 鼠标也有效）

## 验证日志

- [21:04] 启动：读 SHARED-BRIEF / S1-PROGRESS / R3-巡检。静态准备中。

## 环境关键发现（21:26 重要）
- **watchdog v3 的 `pkill -f chrome` 仍能杀死 hbw-main 会话**：hbw-main 本体不匹配，但其子进程 `chrome_crashpad_handler`（cmdline 含 "chrome"）被杀 → 标签页崩溃（about:blank）。21:19:15/21:21:51/21:23:56 三次 LOW-MEM(<400MB) pkill 与我方 3 次标签页死亡时间精确吻合。
- **唯一生存条件：全程 available >400MB**。当前 next-server 1651MB + postcss 296MB + java mserver 194MB，游戏 in-world 峰值 ~600-650MB + dev server 会话期增长 ~250MB → 必触 400 线。
- **对策**：停止一切 :3000 访问 40 分钟 → watchdog 预防性重启 dev server（释放 ~1.5GB）→ 之后 available ~2600MB，浏览器会话预算充足。dev.log mtime 是判据，curl 也会刷新它——验证期间绝不 curl :3000。
- 21:26-22:06 静态工作窗口：VLM 分析已有截图 + 写全部剩余会话脚本 + 查 F1 inputhandler 改动。

## 验证日志（续）

### [1] A9-#16 单位上限（21:14-21:25，3 次会话）
- **菜单→Play→Campaign→星球选择弹窗 全链路真实点击 OK**（s1/s1b：Play(243,114)→Campaign(473,114)→Serpulo 卡片(477,106)→OK(640,537) 均有响应；截图 W19-F2-01-menu/02-playmenu/03-campaign-first）。UI 为英文 locale（非 S1 记录的中文）。
- 星球 3D 视图渲染期内存尖峰 → 21:19:15 LOW-MEM pkill 杀标签页（环境性，非代码 bug）。
- **S1 probe 绕过成功**（s1c）：`UI.campaign.selectSector(GZ); playSelected()` → **成功进入 campaign groundZero**（PLAY 状态，截图 W19-F2-05-ingame-gz 168KB）。
- **#16 数据链 live PASS**：`{sector:"serpulo-170", campaign:true, rulesUnitCap:0, variable:true, dataUnitCap:8, cores:1, firstCore:"core-shard/mod8/sz3"}` → **有效单位上限 = 0+8 = 8 ≠ 0**。W16 unitCap getter 修复在 campaign GZ 实机确认。R3 的 nolaunch 断点定性为环境问题（内存屠杀+弹窗卡片定位错误），非代码回归。
- **工厂 bar 视觉确认未完成**：s1c/s1d 会话中 build/placeAt probe 输出空 + 页面在 ~60-90s 后被 LOW-MEM pkill 杀死（21:21:51/21:23:56）。待 dev server 重启后重做（s1e 脚本已就绪，改用 world.tile.setBlock 直放绕过研究门控）。
- **新发现 bug（A0 域，勿动文件）**：launchanim.ts L698 `r.emoji()` — sectorResources() 返回的 Content 对象无 emoji 方法 → campaign 发射/降落 announce 的 "Resources:" 行构建抛 `TypeError: r.emoji is not a function`（Time.run task error，console 已证）。游戏不崩溃但 announce 文本缺资源行。**移交 A0/主控**。

## 静态准备阶段（21:26-21:35）
- 已写 6 个会话脚本（tmp-w19f2/s2-a9a4.sh / s3-a2a5c1.sh / s4-b3-mobile.sh / s5-a10-splash.sh / s6-a7-join.sh / s7-a6a8.sh），等 dev server 预防性重启（预计 ~22:05）后串行执行。
- 关键 API 备忘（eval 可达）：`g.UI.campaign`(PlanetDialog: selectSector/playSelected)、`g.UI.custom/loadGame/join`、`g.content.getByName(1, 'block-name')`（ContentType.block=1）、`g.control.pickBlock/placeAt/cancelPlace/playerUnit`、`g.world.tile(x,y).setBlock(block,team,rot)`、`g.state.rules.defaultTeam.core()/cores()/data().unitCap`、`g.renderer.camera.project({x,y})`、`g.renderer.targetscale`。
- 移动端强制：URL `?device=mobile`（vars.ts L335 模块加载时读，boot 固定）+ `set device "iPhone 14"`。
- VLM 已确认 W19-F2-05-ingame-gz.png：核心可见、任务目标面板（"Obtain 0/15 Copper"）、小地图、建造菜单正常；黑色圆形块 = GZ 地图的 boulder（atlas 有 boulder1-3 46px 圆形贴图，非缺贴图——方形才是缺贴图表现）；"1 Issue" 红badge = Next.js dev overlay（开发模式 UI，非游戏 bug）。
- W18-A8-r4 splash 参考（VLM 描述已存）：暗底+金色菱形 logo+SYSTEM/MAPS 文本面板+瓦片进度网格+chevron 带。
- A2 #11 期望：duct 首块贴 duct-router 的 blend 位（rotatedOutput=false 修复后应与 vanilla 一致）；#29 期望：item-source 四态（未配置 cross-full / 配置染色）。
- F1 inputhandler 改动已核实（c8b9334 20:44:08：isAutotiler ghost 名单 +duct-bridge/duct-unloader/plastanium-conveyor/surge-conveyor），working tree 干净 → A5-#14/#31/#12 可验证。

# W20-A9 — W19 遗留 Live 验证（浏览器验证专员）

- ID: W20-A9
- 任务: 执行 W19 遗留 Live 验证脚本，"待视觉确认"→"已确认"；截图证据 + 结论（已确认/缺陷/无法验证）
- 所有权: 只读+截图（不改游戏代码；仅 ui/** 无人认领文件一行级小修允许）
- 开始时间: $(date)
- 浏览器锁: 已持有（W20-browser.lock）

## 待验证清单（复核中）
1. W19-A8: #19 输入框 Ctrl+A 全选高亮 + shift+arrows；#20 mobile tap TextField → 软键盘 + focus + 回灌
2. W19-A10: 加载动画 #9 首帧时序（网络节流下 splash）
3. W19-A7: 多人 #18 join live、in-world 冻结、connectfail 文案
4. W19-A9: #21 编辑器画图→reload→WIP 恢复、Quit confirm 丢弃；#16 单位上限探针；#24 战役 sector 捕获解锁
5. W19-H1: 校准点击挖矿/建造链（注意 W20-A1 互斥修复中——同时挖+建记录现状即可）
6. W19-A1/A2/A3/A4: #22 传送带贴图、#23 地板贴图、#11 erekir 管道首格、#29 物品源渲染、#15 坦克工厂贴图、#30 出口堵塞、#10 Bars 电力节点、#13 建造中建筑悬停
7. W19-A5: #8 滚轮缩放、#12 管道拖动、#14 路由器预览、#31 管道预览连接

## 验证记录
（进行中）

## 16:05 续作会话（Continuation 2）接手 — 静态准备

- 接手者：W20-A9 续作（前轮完成 #9 后中断）。
- **环境**：dev :3000 间歇 500（A6/A7 修 WIP 类型错误中）；浏览器锁 owner=W20-A8（206s 前，活跃不可抢）。
- **#9 前轮截图复查（重要）**：前轮 15:55-56 留下 W20-A9-19*.png ×9 + 19b*.png ×4，但像素分析显示全部截图选中色(#989AA4)像素恒为 196（=UI 背景固有），ctrl+a 与 caret-only 无差异 → **前轮 #19 验证未成功**（无高亮证据，progress 未记录即中断）。#19 需重做。
- 已读 W19-A8/A9/A7/A1/A2/A3/A4/A5/A6/D1 报告 + W20-B1/B2 报告要点。#13 = production/buildblock/mapobjectives 三站世界文本 1/4/Scl.scl + try/finally（桌面不变，移动端待验）。
- W20 新修复已落地确认：vars.ts 版本 160.8 ✓；B2 钍堆冷却 ambientCooldownTime=1200 + 电池 DrawPower 发光 ✓；B1 F1 disperse 钍弹射程 190 + F5 wave 灭火索敌 ✓。

## 验证计划（每会话 ≤20min，锁空闲即做）

- S2: #19 Ctrl+A/shift+arrows（loadGame 搜索框）+ #20 mobile OS 键盘条（?device=mobile tap TextField）
- S3: #21 编辑器画图→reload→WIP 恢复
- S4: Serpulo GZ：#16 unitCap 探针 + factory bar、#22/#23 贴图快查、#8 滚轮、#13 建造中文本、#10 电力节点 bars、菜单版本 160.8 截图
- S5: Erekir：#11 duct 首格、#29 物品源四态、#14 DuctRouter ghost、#31 管道预览、#12 桥拖线
- S6: #15 坦克工厂贴图 + #30 出口堵塞（造坦克观察）+ B2/B1 抽查（电池发光/钍堆冷却视觉/disperse 射程/wave 灭火——视时间）
- S7: #18 多人 join（需重启 mserver :6567 + proxy :3001 进程，沙箱重置后已死）
- S8: #24 战役 sector 捕获解锁（最难，探针辅助）

## 16:22 基础设施准备（无锁操作）

- mserver 已重启：`agent-ctx/mserver/`，`tail -f cmd.fifo | java -Xmx360m -jar server-release.jar`，16:21:48 "Opened a server on port 6567"（地图 Tendrils，pid 11225）——S7 就绪。
- proxy :3001 存活（bun pid 1344，沙箱重置后未死）；gateway :81 存活。
- dev :3000 16:10 恢复 200（A6/A7 修复间歇期后）。
- 浏览器锁：A8 16:20 释放 → A1 立即抢走（epoch 1796919600）。等 A1 会话结束（≤16:40）再抢。

## 15:35 Session 1 启动（#9 splash 节流时序 + #19 Ctrl+A/shift+arrows）
- 脚本 tmp-w20a9/s1.sh（复用 W19-R1-cdp.ts 注入+节流、W19-H1 校准经验）
- 环境基线：dev 200、available 1053MB、无 chrome 进程、锁在我手

## [S1-A] #9 加载动画节流时序 — ✅ 已确认（15:50）
- 方法：CDP 持久会话（tmp-w20a9/cdp-timeline.ts）注入 new-document 计时器 + Network.setCacheDisabled + emulateNetworkConditions 768KB/s/120ms → Page.reload → 1s 采样
- 结果（s1-timeline.json + W20-A9-09-*.png）：
  - 静态 #prejs-splash 0→1.77s（display:none @1771ms）→ canvas LoadRenderer 接管
  - 下载期 1.77s→44.6s：rAF frames 33→1165 连续推进（无停滞），250 个资源 25.3MB 下载中
  - 菜单就绪 t+46s
  - 像素：canvas-start/mid-a/b/c mean RGB≈(56-61,40-42,12) = tech screen 画像（W18-A8 对照：静态帧 14/11/7，canvas tech 68/47/14）
  - 帧差：canvas-start vs mid-a 1.94%、mid-b vs mid-c 4.81% 像素变化 = 动画运动
  - VLM（mid-c）：确认 diamond lattice/四角面板/红橙发光方块网格/tech 字体 "[ SYSTEM ]"/"(RELEASE 150.0)" = LoadRenderer tech screen 完整内容
- 结论：JS 下载阶段已显示"活的"tech screen 加载动画（原版 v159.7 LoadRenderer 行为），不再是静态近黑帧。#9 修复（lazy boot + tech 字体解耦）live 验证通过

## 续作会话 3（接手，浏览器验证推进）

- 环境：dev :3000 200 ✓、mserver :6567 pid 11225 ✓、proxy :3001 ✓（426=WS 正常响应）、available ~967MB。
- 锁状态：W20-A1 持有（epoch 1796919600），A1 正做挖矿/建造互斥 live repro（其 progress R4 已声明）→ 其互斥项由 A1 自验，我不重复。
- 已读：W19-A8-PROGRESS（#19/#20 修复明细+验证方法）、W19-A9-PROGRESS（#21/#16/#24）、W19-A7-PROGRESS（#18 三根因+修复）、W20-A2-PROGRESS（战役退出保存已落地，Round 3 完成，待浏览器验证 → 纳入本会话抽查清单）。
- 本会话计划（锁空闲即执行，每段 ≤20min）：
  1. S2: #19 Ctrl+A/shift+arrows + #20 mobile OS 键盘条 + 菜单版本 160.8 截图（s2.sh 已备）
  2. S3: #21 编辑器 WIP 恢复（s3.sh 已备）
  3. S4: GZ 批量 #16/#8/#22/#23/#10/#13（s4.sh 已备，需按探针结果调整）
  4. S5+: Erekir #11/#29/#14/#31/#12；#15/#30 坦克工厂；#18 多人；#24 战役捕获；A2 战役退出保存抽查

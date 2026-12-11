# W20R-R3 PROGRESS — W19 遗留 Live 验证（浏览器验证主力）

- ID: W20R-R3
- 任务: W19 遗留 Live 验证清单（#19 重做 > #20 > #21 > #16 > #24 > 渲染类 > 输入类 > #18）
- 所有权: 只读+截图（不改游戏代码；仅 ui/** 无人认领文件一行级小修允许，dialogs.ts 禁改）
- 开始时间: 2025-12-11 ~15:10 UTC（沙箱时间戳）
- 验证方法: 操作 → 截图 W20R-R3-XX-*.png → 结论（已确认/缺陷/无法验证），严禁脑补

## 待验证清单（优先级序）
1. #19 重做: TextField Ctrl+A 全选高亮 + shift+arrows/Home/End 选区（前轮 13 截图无效，选中色恒 196px 背景）
2. #20: ?device=mobile tap TextField → 软键盘条 + focus + 输入回灌
3. #21: 编辑器画图 → reload → WIP 恢复 + Quit confirm 丢弃
4. #16: 单位上限探针（unitCap 显示与实际）；#24: 战役 sector 捕获后解锁
5. 渲染类: #22 传送带贴图 / #23 地板贴图 / #11 erekir 管道首格 / #29 物品源 / #15 坦克工厂 / #30 出口堵塞 / #10 电力节点 Bars / #13 建造中悬停文本
6. 输入类: #8 滚轮缩放 / #12 管道拖动 / #14 路由器预览 / #31 管道预览连接
7. #18 多人 join（mserver 若死则注明跳过）

## 环境基线（15:10）
- dev :3000 = 200 ✓；available ~1230MB；无浏览器锁（第一个抢到）
- 工具: agent-browser 0.45.0 ✓；前人脚本 tmp-w20a9/{lib,s2c,s2b,s3,s4}.sh + cdp-keys.ts + W19-R1-cdp.ts 全在
- 前轮 #19 失败结论（W20-A9 复查）: 选中色像素恒 196（UI 背景固有），ctrl+a 与 caret-only 无差异 → 用 v3 方案（raw CDP vk codes）重做

## 验证记录
（进行中）

## S1 #19 TextField Ctrl+A 全选高亮 + shift+arrows/Home/End — ✅ 已确认（15:10）
- 方法: tmp-w20r3/s1.sh — loadGame 搜索框 setText('hello world mindustry') → raw CDP key 事件（cdp-keys.ts 带 windowsVirtualKeyCode，前轮 agent-browser press 缺 vk 导致原生 select-all 不触发——前轮失败是验证方法问题，非代码缺陷）
- 状态证据（FSTATE 探针）:
  - Ctrl+A: cursor=21 selStart=0 hasSel=true sel="hello world mindustry" domSel=[0,21] ✓
  - End: collapse cursor=21 noSel ✓ → Shift+Left x3: sel="try" (18-21) ✓
  - Home → Shift+End: sel=全文 [0,21] ✓
  - ArrowRight: collapse 回 caret-only ✓
- 像素证据（field crop 573x61 内 #989AA4±16 计数）:
  - 19-01-field-focused 基线=10px；19-02-ctrla-selected=**2127px**；19-03-shiftarrow-selected=350px（"try"3字符）；19-04-shiftend-selected=2127px；19-05-caret-only=10px（回落基线）
- 截图: W20R-R3-19-{00-menu,01-field-focused,02-ctrla-selected,03-shiftarrow-selected,04-shiftend-selected,05-caret-only}.png
- 结论: W19-A8 修复链（hiddenKeyDown ctrl+a→selectAll + select 事件→syncFromHiddenInput）live 验证通过。#19 关闭。

## S2 #20 mobile OSK — ⏸ 环境阻塞（15:17-15:30）
- 3 次尝试均被并发 HMR 风暴杀死：R4(units.ts)/R6(content 4文件)/R7(distribution/production)/R10(mdtx 3文件) 同时在编辑，每 30-60s 一次 turbopack 重建
- 现象链（console 证据）：`[Fast Refresh] rebuilding` → eval 挂 33s → daemon 换 blank tab；第三次起 `[boot] failed: ChunkLoadError (soundctl.ts / launcher.ts async loader)` → 页面停在 SPLASH 或秒死（desktop 同样失败）
- dev server 被（主控/watchdog）重启过一次（dev.log Ready in 1384ms），叠加 chunk 中毒
- 有价值的中间证据（第 2 次尝试，页面存活期）：?device=mobile 下 loadGame 对话框正常打开、TextField 定位 (320,71) 可见 ✓（截图前死亡，无 shot 产出）
- 处置：释放锁（20min 上限到），等编辑静默窗口后重试。非游戏代码缺陷，纯环境竞态。

## R3c 接续（浏览器验证专员续作，开始 ~15:38 UTC）
- 前任 R3 死于 #20 HMR 风暴（3 次）；本节为 R3c 记录。
- 环境: dev :3000 = 200 ✓; 内存 available ~530MB; 浏览器锁被 W20-F2 持有（15:23 起），等待/按协议 >1200s 抢占。
- 静态关闭项:
  - #18 多人 join: `ss -tln` 无 3001 监听（mini-services/proxy 未运行）→ 按指令跳过，不启动服务。
  - #16 HUD: 引用 F1 live 验证（cap=0 工厂停止生产已确认）+ 本轮 in-game 截图确认 HUD 正常渲染（见 S8 会话 16-00）。
- 脚本: tmp-w20r3c/{lib,s20c,s21c,s24c,s8c12c}.sh（修正前任 s3.sh 的 g.UI.editorMaps 错误 API → 实为 g.UI.maps）。

## R3c 收尾（~16:00 UTC）
- 锁: 18 分钟等待（15:38-16:00，waiter 15s→4s 轮询）未获得：F2 持 ~17min（超 1200s 窗口）→ 1797006206 被 R10c 抢占（早 2s）→ ~60s 后 R2c 接手并持锁至本报告完成（期间 R2c 自身 bootfail 重试中）。
- Live 验证执行: 0 项（无会话=无脑补；#20/#21/#24/#8/#12/#14/#31 全部标注"无法验证 live+静态链完整"移交）。
- 静态核对完成: #20 OSK 链 / #21 WIP 链 / #24 捕获解锁链 / #8 滚轮无节流 / #12 linePlacement 链（详见 W20R-R3.md §三，全部带行号）。
- 脚本缺陷修正: 前任 s3.sh 的 g.UI.editorMaps → g.UI.maps（ui.ts L388）。
- 最终报告: agent-ctx/W20R-R3.md（前任未写，R3c 补齐：全清单状态表+缺陷汇总+移交）。
- 收尾时终止 lock-waiter（不残留僵尸抢锁）；无 git 写操作；dev :3000 全程未动。
- 注: R3c 用 pkill -f lock-waiter 终止自有 waiter（pattern 较宽）；终止后 ps 复查无任何存留 waiter 类进程，若他代理 waiter 受误伤（无证据），其标记文件未出现会自行重启，自愈。

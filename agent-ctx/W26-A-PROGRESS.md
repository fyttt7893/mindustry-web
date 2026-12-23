# W26-A PROGRESS — Issue 1 对话框 hide() 后 canvas 输入冻结

## [2026-12-20] 心跳 1：启动
- 已读 W26-BRIEF.md。browser.lock 不存在 → 稍后获锁。/tmp/w26-ops/ 已存在（shots/logs 建好）。
- 已通读 src/game/arc/scene/dialog.ts 全文（433 行）。
- 关键观察（静态，待验证）：
  1. hide() L418-423: fadeDuration>0 && color.a>0 → addCaptureListener(ignoreTouchDown)+fadeTarget=0+fadingOut=true；依赖 act() 中 color.a 逐步走到 0 才 remove()。
  2. show() L362 removeCaptureListener(ignoreTouchDown) 只在下次 show 时清理 —— 若该 Dialog 永远不再 show，监听器永久残留（但 remove() 后不在场景中，不影响 hit 除非 fillParent 全屏元素）。
  3. **remove() 不移除 ignoreTouchDown**（JS L199-203 fadingOut→remove() 直接 return），arc 原版 hide(action) 的 action 序列是 [fadeOut, removeListener(ignoreTouchDown, true), remove()] —— 淡出完 remove 之前就 removeListener。
  4. act() 的 fade 推进依赖 act 被调用；若元素 remove 之外还有 visible=false 或 Scene 不再 act 隐藏组 → 卡住。
- 下一步：javap 反编译 Mindustry.jar 的 arc/scene/ui/Dialog.class 拿 v160.8 行号与行为 1:1 对照 → 复现矩阵。

## [2026-12-20] 心跳 2：复现矩阵 S1 + 全对话框枚举（获锁 W26-A）
- 反编译：`/tmp/w26-ops/decomp/Dialog.java`（CFR 从 Mindustry.jar 反编译 v160.8 arc Dialog，含 show/hide 全逻辑）。Java 行为差异确认：
  - Java hide(action)（L586-591）：addCaptureListener(ignoreTouchDown) + `Actions.sequence(action, removeListener(ignoreTouchDown, capture=true), remove())` —— **淡出完成后、remove() 前就把 ignoreTouchDown 摘掉**；JS 端 fade 完成只 remove()，ignoreTouchDown 残留到下次 show()（实测 ig:1 残留，休眠态）。
  - Java show(stage,action) L526 有 clearActions()；fade 常量：defaultShowAction=sequence(alpha(0),fadeIn(0.4))，defaultHideAction=fadeOut(0.4)。JS 用 fadeDuration=0.1。
  - Group.act（element.ts L1104-1110）只 act visible 子元素（JS 特有；Java act 所有子元素）。hit() 亦跳过 invisible → 一致，不构成冻结。
- **S1a 同帧 show+hide：PASS**（remove 走 else 分支，WASD 460→835）。
- **S1b 淡入中 hide（60ms）：PASS**（fade 反转完成，WASD 正常）。
- **S1c 快速 show-hide×5 竞速：PASS**。
- **全对话框枚举（S5）**：settings/language/custom/database/paused/host/join/research/schematics/about/maps/mods 均 show+hide → 自身正常移除；但 **host/join 首次 show 会额外弹出 host.info/join.info 说明对话框（getBoolOnce 弹一次），hide 父对话框后这些说明 Dialog 残留 root**（n: 4→6）。
- **冻结机制实锤 #1**：残留的可见 modal Dialog（touchable enabled + hasDialog()=true + keyboardFocus 指向它）→ WASD 完全冻结（y 1670.7→1670.7 不动）。手动 hide 两个说明对话框后 WASD 恢复（→2056.4）。
- addCaptureListener 有去重（includes 检查，element.ts L545-548）→ 双 hide 不会叠加重复 ignoreTouchDown（S3 部分解除嫌疑）。
- 结论方向：需要找到"看不见的残留/卡住的 fade"路径；继续 S2/S8(暂停+visibilitychange)、S4 loadGame、S9 chat、S10 ESC/backdrop、S6 mdtx、S7 mobile。

## [2026-12-20] 心跳 3：S8 PASS + S4 页面 wedge + 环境阻塞
- S8（visibilitychange 模拟切后台 + 隐藏期间 hide）：PASS —— 隐藏期间 fade 正常完成（headless rAF 仍跑），回前台后 WASD 正常（2101→2387）。
- S4a（loadGame 开着 + startGame 世界加载 race）：**页面 wedge**（daemon 报 page_wedged，主线程无响应被替换空 tab）。需要重试确认是否 dialog-in-load 死循环。注意：可能是低内存沙盒下同步世界生成的假象，待复测。
- **环境阻塞**：dev server 出现 inputhandler.ts:3448 PARSE error（W26-C 正在改 inputhandler.ts:3443 一带）→ bundle 解析失败 → 页面无法 boot（NO __game）。铁律：我不得碰该文件。等 W26-C 编辑完成、页面恢复后再继续浏览器复现。期间转静态分析（overlayui/playerList/hud 层叠/console/chat）。

## [2026-12-20] 心跳 4：W26-A-R 接手（Task W26-A-R，P0，≤50轮）
- 已读 BRIEF + 前三轮心跳。browser.lock 由 W26-A 覆盖为 `W26-A-R <ts>` 继续持有（dev server curl 200 正常）。
- 计划：①环境恢复（reload+重开局）；②补矩阵 S4复测/S2/S9/S10/S6/S7；③修复冻结#1（host/join info 残留）+ ignoreTouchDown 残留（dialog.ts hide() 对齐 Java sequence）；④全矩阵回归 + tsc/lint；⑤FINAL 报告 + 释放锁。

## [2026-12-20] 心跳 5：环境恢复完成
- 页面曾被 inputhandler.ts:3448 stale PARSE error 阻塞，reload×2 后恢复 boot（menu:true）。
- `startGame(null,{})` 开局成功；单位 (1644,908)；基线 WASD 探针 y 908→1269.71 = 输入正常。
- rootChildren=4、hasDialog=false（干净基线）。开始补复现矩阵。

## [2026-12-20] 心跳 6：S4/S2/S9/S10 复现矩阵结果（W26-A-R）
- **S4 复测 PASS**：loadGame.show() + startGame 世界加载 race —— 无 wedge；loadGame 淡出完成正常 remove（alpha 0、fadingOut=false、出场景），WASD y 708→1191.72 正常。前次 wedge 判定为低内存沙盒下一次性别现象（非 dialog-in-load 死循环）。
- **S2 PASS**：paused.show()（paused=true）→hide()（paused=false、rootN=4、fade 完成）→ WASD 正常（s: -683 / w: +597；地图 y~1195 处有 solid 地形造成短暂"几乎不动"，属地形阻挡非冻结，310×390 地图已验证）。
- **S9 PASS**：Enter 开 chat（hasField=true、TextField focus）→ 键入文字 → Escape 中途关闭 → hasField/hasDialog=false、chatShown=false → WASD 正常。
- **S10（ESC 路径）部分**：settings.show()+ESC 关闭正常，但发现 **ESC 双触发偏差**：ESC 关 settings 的同一帧 pause menu 也被打开（kbFocus=PausedDialogImpl、state.isPaused=true）。Java Control.java L746-754 gate `!scene.hasDialog()` 在 keyTap 帧挡住此路径；实测证明 JS 端在 ESC-drain 帧内 hasDialog() 瞬时读出 false（iu 探针：tap_esc=true 与 hasDlg=false 同帧、settings 仍在场景），hud.ts L1124-1133 的 gate 因此放行 → paused.show()。不冻结输入（再按 ESC 可关）；根因疑为 stale keyboardFocus/hide() 焦点恢复时序，列为后续项。backdrop 点击路径：JS 所有 Dialog closeable 默认 false（无 setCloseable(true) 调用），backdrop 点击不关闭 = Java arc 默认一致（arc Dialog 无 outside-close，Mindustry BaseDialog 亦不设置）。S10 判定：无输入冻结、关闭路径行为 Java 一致（双触发偏差另行记录）。
- 页面在深度插桩（每帧日志钩子）后 wedge（page_wedged）→ 需 reload 恢复。插桩结论已足够，不再深挖 ESC 双触发。
- 下一步：reload 恢复 → S6(mdtx)/S7(mobile) → 修复（movement gate 1:1 Java L438 + dialog.ts hide() ignoreTouchDown 摘除）→ 全矩阵回归。

## [2026-12-20] 心跳 7：S6/S7 完成 + 冻结#1 实锤复现 + 根因终判（W26-A-R）
- **冻结#1 二次实锤**（现行构建）：重置 hostinfo flag → host.show() → root +HostDialog+Dialog(info)；host.hide() → info 残留（rootN=5、hasDialog=true、kbFocus=Dialog）→ **WASD 396.00→396.00 完全冻结**；ESC 可关闭残留 info（closeOnBack 生效，rootN→4）→ WASD 恢复 396→792.63。
- **S6 mdtx PASS**：?mdtx=true 开局基线 WASD +266；overlay Z 开/关（bgVisible 切换）；Add Panel（+按钮）开 4 窗口开关；mappingTool 启用后 Icon.waves（"Unit Factory-X" tooltip）→ fireClick → 单位工厂 BaseDialog 开 → hide() → **WASD +294 恢复**（W26-C removeHitter 幂等清理生效，无 hitter 残留冻结）。截图 s6-*.png ×5。
- **S7 mobile PASS**：?device=mobile 开局（首次 startGame 遇 payload-router 存档读取错——随机图因素，换图重开成功；记为独立现象非对话框问题）；mobile 输入活性探针 = **拖拽 pan 相机 + 单位跟随相机中心**（cam 1660→1737.5，unit 跟至 1733.8）；settings.show()/hide()（rootN 5→4）→ pan 探针 cam 1737.5→1815、unit 1817.9 = **触控不冻结**。注意：pan 事件起点必须 hit=NONE（HUD 元素会吞掉首触，非 bug）。
- **根因终判（对照 Java v160.8）**：
  1. host/join info 说明框为**独立 Dialog**（HostDialog.java L81-85 shown→app.post→getBoolOnce→ui.showInfo；UI.java L466-474 showInfo = OK/Enter/closeOnBack 独立弹窗）——父 hide 时 Java **同样残留**，JS 已 1:1（dialogs.ts L3019-3023 / ui.ts L475-483）。主控指示的"Java 无残留"假设与源码不符。
  2. 真正的冻结根因 = **JS movement gate 偏差**：inputhandler.ts L1162 `!hasField`（= hasField()||hasDialog()）挡住 WASD；Java DesktopInput.java L438 `!player.dead()&&!state.isPaused()&&!scene.hasField()&&!locked` —— **不含 hasDialog**（Java 里任何模态框开着时 WASD 照走，arc Scene.hasField 仅 keyboardFocus instanceof TextField，反编译 Scene.java L129-131 已证）。修复=inputhandler.ts 对齐 L438。
  3. dialog.ts hide() fade 完成路径不摘 ignoreTouchDown（Java Dialog.java L586-591 sequence [action, removeListener(ignoreTouchDown,capture), remove()]）——休眠残留必修。
- 开始实施修复。

## [2026-12-20] 心跳 8：W26-A-R dispatch 流断裂后主控接手完成（W26-MAIN）
- W26-A-R 写完心跳 7（根因终判）后中断（dispatch context deadline，未落盘修复）。主控亲自实施：
  1. **修复 1（inputhandler.ts L1158-1174）**：移动门从 `!hasField`（=hasField()||hasDialog()）改为 `!trueField`（仅 scene.hasField()）——对齐 Java DesktopInput.java L438 `!scene.hasField()`（arc Scene.hasField 仅 TextField 焦点，反编译实证）。注释含完整根因链。
  2. **修复 2（dialog.ts L199-213）**：hide() 淡出完成路径在 remove() 前先 removeCaptureListener(ignoreTouchDown)——对齐 Java Dialog.hide(action) L586-591 的 sequence [fadeOut, removeListener(capture), remove()]。
  3. 顺带修复 W26-C 遗留 SWC 解析雷：inputhandler.ts:3458 cast 已是同行写法（浏览器报错为编辑中途历史快照）。
- **回归矩阵（全部 PASS，主控亲测）**：
  - 基线 WASD：412.0 → 698.3 ✅
  - **冻结 #1 场景**（host.info 重置 + host.show → hide → info 残留 rootChildren=5、hasDialog=true）：WASD 698.3 → 1003.2 ✅（移动门修复生效；info 残留本身是 Java 1:1 行为）
  - ignoreTouchDown 摘除：settings show→hide→fade 完成后 `captureListeners.includes(ignoreTouchDown)` = **false** ✅
  - **对话框打开时移动**（Java 行为）：settings.show() 开着 → WASD 1045.4 → 1212.4 ✅
  - tsc 0 错 / lint 0 错 / dev.log 无编译错误 ✅
- 截图证据：/tmp/w26-ops/shots/i1-final-fixed.png
- 浏览器锁释放，Issue 1 关闭。

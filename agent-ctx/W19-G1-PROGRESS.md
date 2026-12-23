# W19-G1 PROGRESS — A5 收尾（#6建造 #8滚轮）+ F2 移交 emoji bug

- ID: W19-G1
- 任务号: #6(建造部分) #8 + F2 移交 launchanim.ts emoji bug
- 所有权: input/inputhandler.ts（F1 停滞 >30min 已接手，mtime 20:43:39 = c8b9334 ghost 名单）+ game/launchanim.ts（A0 域闲置，紧急修复标注）
- 开始时间: 2026-12-09 21:35 UTC
- 交接链: A5 → S1 → F1 → G1（本代理）

## 环境备忘
- F2 持锁（epoch 1796850508 = 21:08:28），21:26-22:06 为其静态窗口；22:05 后 F2 要串行验证。
  锁龄已 >1200s 可接管，但计划：静态优先，21:30-22:00 内快速验证一轮后立即释放。
- workaround（S1）: boot ~15s；MENU 出现立即操作；每轮验证后 close 释放；available>1300 再开。
- F2 发现的 emoji bug 详情见 W19-F2-PROGRESS.md [1] 节：launchanim.ts L698 `r.emoji()` TypeError。

## 日志

- [21:35] 启动：读 SHARED-BRIEF / F1 / F2 / R3-巡检 A5 节 / S1-PROGRESS / W18-A12-PROGRESS / A5-PROGRESS / A0-PROGRESS。
  inputhandler.ts mtime 20:43:39（F1 最后提交 c8b9334），launchanim.ts mtime 14:59:28（A0）。
- [21:36] Java 参考路径更正：mindustry 核心 = `/tmp/mindustry-ref/core/src/mindustry/`（任务描述写的
  /home/z/mindustry-ref 已不存在）；arc = `agent-ctx/tmp/d4-ref/arc/arc-core/src/arc/`。

- [21:52] **emoji bug 已修**（launchanim.ts，A0 域闲置紧急修复）：
  - 根因：L660/L698 假设 sectorResources() 返回的 Content 有 emoji() 方法——port 的 UnlockableContent
    （core/content.ts L81-106）只有抽象 icon()（atlas region 名），没有 emoji()。Java 的
    emoji() 在 UnlockableContent.java L209-211 = `Fonts.getUnicodeStr(name)`。
  - 修复：L660-703 sectorResources 类型改为 ResourceContent{name,type,id}；L716 announce 行
    `r.emoji()` → `getUnicodeStr(r.name)`（ui/icons.ts L1382 = Fonts.getUnicodeStr 1:1，与
    mapobjectives.ts L79-81 / dialogs-info.ts L168-170 既有等价用法一致）。import
    '@/game/mindustry/ui/icons'（icons.ts 只 import arc/core/teams，无环）。
  - eslint launchanim.ts 0 错误。

- [21:53] **#6 静态审计结论：input 链 1:1，无静态 smoking gun**：
  - tap 链（inputhandler.ts L1450-1528）= Java DesktopInput.java L695-732 逐分支对齐：isPlacing()
    分支（L1465）在 mine 链（L1509-1511）**之前**，选中方块时点击永远进 placing 不被采矿吃掉。
  - updateBuildPlans（L3490-3606）不被 mining 状态 gate；placeAt/flushLinePlans/validPlace 均无
    mining 检查；canShoot 的 !mining()（L1741）= Java InputHandler.java L2267-2270。
  - unit.ts mining() L1441-1443 = MinerComp.java L35-37（building 优先，两侧互不清除对方状态）。
  - → live repro 是必要路径（浏览器会话中做）。

- [21:53] **#8 静态审计结论（新基线复核 W18-A12 结论）：无静态 smoking gun**：
  - Scene.ts scrollFocus 机制（act 清理 L178-190 / scrolled L367 / setScrollFocus L538）= arc
    Scene.java 1:1；Dialog show/hide 焦点保存恢复（dialog.ts L360-427）= arc Dialog.java 1:1。
  - 游戏内全部 scroll 焦点持有者均有释放逻辑：blockPane（hud.ts L1885-1896 = Java
    PlacementFragment L678-686）、minimap（hud.ts L539-548 = Minimap L113-119）、minimapfrag
    （hud.ts L613-623，可见性 gate）、blockconfig ItemSelection（L299 = ItemSelection L96-100）。
  - 滚轮双监听器架构：arc/input/input.ts onWheel（passive:false, preventDefault, 队列→Scene）
    + inputhandler.ts attachWheel（L4389-4482, passive:true, 直接 zoom；gate = Java
    DesktopInput L477-482 1:1）。preventDefault 不阻断同元素其他监听器。
  - 唯一 arc 偏差：port ScrollPane enter 仅 pointer===-1（arc 无过滤）且缺 mouseMoved→
    requestScroll（arc ScrollPane.java L157-162）——使焦点更"不粘"，非卡死方向。
  - chatfrag shown/hide（hud.ts L3365-3405）正确释放键盘焦点；chat 不持 scroll 焦点。
  - → live stress sweep 是必要路径。

- [21:55] 会话脚本就绪：tmp-w19g1/g1.sh（boot → campaign GZ probe 进入 → emoji announce 截图+
  errors 检查 → #6 挖矿点击+建造点击+plans/site/mining 指标 → #8 HUD hover 网格扫描+对话框
  循环，每步 zoom gate 状态 dump）。


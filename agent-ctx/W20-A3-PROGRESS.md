# W20-A3 进度 — MindustryX 移植 (?mdtx=true)

- ID: W20-A3
- 任务: New Req 1 — 克隆并研究 TinyLake/MindustryX，将核心客户端 QoL 功能移植到 JS 项目，通过 URL 参数 `?mdtx=true` 控制开关
- 所有权文件: 新建 src/game/mods/**、boot/launcher.ts、core/vars.ts（仅 URL 参数段）
- 参考库: /home/z/mdtx-ref（depth-1）
- 开始时间: 2025-07-14

## 步骤日志

### 1. 读取共享简报 + mdtx-ref 目录结构
- 已读 W20-SHARED-BRIEF.md（地面规则/所有权/互斥锁协议确认）
- mdtx-ref 结构: src/mindustryX/features/**（~46 java/kt 文件）+ patches/{client,arc,picked}/（80 个 patch）+ docs/ + assets/

### 2. MindustryX 功能清单研究（README/AGENTS/patches/features 源码）
分类清单（详见最终报告）：
- **客户端 QoL**: TimeControl(变速), DamagePopup(伤害跳字), WaveInfoDisplay+ArcWaveSpawner(波次预览), ArcSpawnerShow(出怪点显示), ArcRadar(雷达), NewToolTable/AdvanceToolTable(悬浮工具栏), AutoFill, AdsorptionSystem(自动吸附), mouseInfo(鼠标坐标), RenderExt 系列(unitHide/noBulletShow/blockRenderLevel/deadOverlay/arcDrillMode/massDriverLine/drawBars/healthBar), WaveInfoDialog 扩展, NewCoreItemsDisplay, BlockInventoryFragment 扩展, minimap 增强, placeShiftReplacement, keybind 组合键
- **服务端优化**: ArcNetProvider 跳过低优先级包, Multithreading, Weather render 优化, Building.updatePowerGraph, no-bullet-create-when-hidden, Fonts/Batch 优化 — 全部不移植（无意义）
- **API/基建**: HealthChangedEvent, SendPacketEvent, PlayerTeamChangedEvent, LogicAssembledEvent, ReplayController, PingService, AutoUpdate, GithubAcceleration, MetricCollector, InternalMods, LoaderMod — 除 HealthChangedEvent 语义外不移植

### 3. 选型决策（客户端可见 QoL 优先 + JS 可行性）
已选 5 个功能 + 框架：
1. timecontrol.ts ← TimeControl.java L16-88（变速 /2 ×2 S N + announce + ResetEvent 重置；跳过 fpsLock——浏览器 rAF 同步刷新率无意义）
2. damagepopup.ts ← DamagePopup.java L29-268（伤害/治疗跳字；偏离：JS 无 HealthChangedEvent patch → 每帧轮询 Groups.unit 血量差分，等效 playerOnly=false 模式；跳过 splash 变体）
3. waveinfo.ts ← WaveInfoDisplay.java + ArcWaveSpawner.java L19-181（波次构成预览 + HP/有效HP/DPS 估算 + </>/R 浏览；跳过分享按钮/跳波作弊）
4. spawnshow.ts ← ArcSpawnerShow.java L29-83（鼠标近出怪点画空投圈+倒计时弧+飞行来向线；HUD 表格改为世界空间文字）
5. mouseinfo.ts ← RenderExt.java L333-342 drawMouseInfo（鼠标坐标+距离）
6. tooltable.ts ← NewToolTable.kt（顶部悬浮工具栏，所有开关入口）
+ mdtx-bundle.ts（bundle-mdtx.properties zh/en 子集）、settings.ts（SettingsV2 CheckPref 简化）、index.ts（activate 入口）

不移植及原因（详报告）：服务端/网络/更新器类（无对应物）、编辑器/逻辑类（LogicExt/PicToMindustry/exportBlockData 范围过大）、unitHide 等渲染过滤器（需改 unitrenderer/groups 非我所有权且价值低）、AutoFill/AdsorptionSystem（需改 input/** = A1 所有权冲突）、ArcRadar（复杂度高，后续可加）

### 4. JS 端挂载点确认（全部只读使用，无所有权冲突）
- URL 参数：vars.ts L249-260 readForcedDevice 旁加 mdtxEnabled（我的所有权段）
- 激活：launcher.ts doBootGame app.start() 之后 dynamic import（零关闭影响）
- 事件：Events.on(UnitDamageEvent/WaveEvent/ResetEvent/WorldLoadEvent)、Trigger.afterGameUpdate（logic.ts 每帧非暂停时触发）
- 绘制：renderer.drawOverlays 公开回调数组（Layer.overlayUI 世界空间）；世界文字 Font.drawWorld + setScale 模式（mapobjectives.ts L125-199 worldLabelDrawAt 范式）
- UI：UI.hudGroup（公开字段）+ Table/button/tooltip/Styles.black6/flatToggleMenut/cleart + UI.announce + appSettings().putBool/getBool
- 变速：Time.setDeltaProvider 包装 launcher 的 provider（launcher.ts L491-494 已设 ClientLauncher clamp）

### 5. 实现完成
已创建 src/game/mods/mdtx/ 10 个文件：
- index.ts（activate 入口，对应 Hooks.onClientLoad）
- mdtx-bundle.ts（zh/en 双语字符串，对应 bundle-mdtx.properties）
- settings.ts（CheckPref 简化版，mdtx.* 键持久化）
- drawtext.ts（世界空间文字 helper，对应 FuncX.drawText；复用 worldLabelDrawAt 的 setScale/finally 恢复范式）
- timecontrol.ts（TimeControl.java L16-88）
- damagepopup.ts（DamagePopup.java L29-268，轮询差分替代 HealthChangedEvent）
- waveinfo.ts（WaveInfoDisplay.java + ArcWaveSpawner.java L19-181）
- spawnshow.ts（ArcSpawnerShow.java L29-83）
- mouseinfo.ts（RenderExt.java L333-342）
- tooltable.ts（NewToolTable.kt 悬浮工具栏）

挂载点：
- vars.ts L262-287：readMdtxEnabled() + mdtxEnabled 导出（?mdtx=true/1/yes，大小写不敏感）
- launcher.ts L596-607：app.start() 之后 `if (mdtxEnabled) void import('../mods/mdtx').then(m => m.activate())`

### 6. lint + tsc
- `bun run lint` → exit 0（全绿，无输出）
- `bunx tsc --noEmit -p tsconfig.check.json` → 第一次报 2 个我的错误（UnitType 应从 content/units 导入而非 type/types）+ 6 个他人文件错误（payloads.ts=A6/powerblocks.ts=B2，非我所致）；修复后第二次 **0 错误全绿**（他人错误也已被对应代理修复）

### 7. 浏览器验证（进行中）
- dev server :3000 恢复正常（曾短暂无响应，等待重编译后 200）
- [进行中] 抢锁 → ?mdtx=true 功能验证截图 + 无参数 vanilla 对照截图

### 8. 续作代理接手（W20-A3续）
- 复核：src/game/mods/mdtx/ 10 文件全部在位（1122 行）；vars.ts L262-287 mdtxEnabled + launcher.ts L596-607 动态 import 挂载点在位
- lint：exit 0 全绿
- tsc（tsconfig.check.json）：错误 58 个全部在他人 WIP 文件（launch.ts 31=A7、units.ts 21=A6、payloads.ts 3=A6、blocks.ts 2=A7 launch 段、blockconfig.ts 1=ui）；我的 mods/**、boot/launcher.ts、core/vars.ts 均 0 错误
- dev server :3000 = 500（根因 A7 的 launch.ts L43 `import { Vars, tilesize }` — tilesize 不是 vars.ts 导出，A7 WIP 未修完）；按指示等 2-3 分钟重试

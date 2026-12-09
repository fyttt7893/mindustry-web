# W19-B3 PROGRESS

- ID: W19-B3（重试会话 17:00 接管；前次会话静态分析 + webapp.ts webglcontextlost 已落地并 commit）
- 任务: #4 #32 #33 #34 #35 #36 + R4(safe insets) + R10(gesturedetector 门) + #5 移交项(F6 webglcontextlost 已落)
- 所有权: src/game/mindustry/input/{mobileinput,gesturedetector}.ts, src/game/mindustry/ui/{mobileui,styles}.ts, src/game/arc/input/input.ts, src/game/platform/webapp.ts
- 所有权外但 R4 必需（W18-A3 先例：最小增量 + 注释声明）: core.ts(GraphicsApi), platform/graphics.ts, ui.ts(load/resize 调用点)

## 前次会话已完成的结论（保留，避免重复劳动）
1. 用户反馈针对的部署 = git ccddb7c（无 mobileui/mobileinput/gesturedetector/blockinv）→ #32-36 全部是旧部署缺文件的必然表现；当前树已含 §0.5 merge 的 W17/W18 修复（animScale 家族、cancelPressed 1:1、R9-35 live-read、removals 直读 animScale）。
2. #36 轴向考证：arc 输入 Y-UP（AndroidInput L362 翻转）vs port gesturedetector Y-DOWN CSS → mobileinput.ts L927-928/L949-950 的 `shiftDeltaY -= deltaY` / `cam.position.y += deltaY` 翻转正确（W18-A1 t1 + 本会话双重确认）。
3. mobileui.ts/mobileinput.ts/gesturedetector.ts 与 Java 逐行 1:1（本次重读全文复核）。
4. webapp.ts webglcontextlost（B2 §5.6 F6 移交）已落地（L180-206）+ boot first-resize guard（L51-64）——git 已提交，仍在位（17:05 复核）。

## 本会话日志（17:00 起）
- 17:00 接管。读 W19-SHARED-BRIEF/B2/B4/A7-progress。**A7 持浏览器锁**（epoch 1796835521，16:58 起第三会话，正在定位 join 后 in-world 渲染死；其嫌疑方向含 webapp.ts rAF 链——**本会话不动 webapp.ts frame 循环**，除非 A7 移交）。
- 17:05 全文重读 6 个所有权文件 + scene.ts(hasMouseAt/touchDown/margin) + element.ts(ClickListener) + input.ts(WebInput) + blockinv.ts + hud.ts 分类区。
- 17:10 静态结论（对照 Java，全部带行号）：
  - **#32 暂停按钮**：mobileui.ts L239-246(顶栏 pause)/L429-438(左下 pause-building) 与 HudFragment.java L406-420/MobileInput.java L293-297 逐行一致；ClickListener(element.ts L172-210)=arc ClickListener.java L40-85 1:1（touch 任意 pointer 均可点击，pointer===0 门只影响鼠标键过滤）→ 静态无死点，需 live 复测（重点：是否有元素遮挡 hit、disabled 条件）。
  - **#33 分类区**：hud.ts L1893-1900 已含 W17-A2 撕裂修复（Scl.sclx(3) 阈值 + draw height-scl3，PlacementFragment.java L697-702 1:1）；blockinv.ts 全文 = BlockInventoryFragment.java 1:1（无分类区，分类区在 hud.ts）。需 live 复测。
  - **#34/#35**：W18-A1 修复链在位（inputhandler.ts animScale + selectPlans 弹入 pass；mobileinput.ts removals animScale L407-414/L1166-1179 + cancelPressed L1404-1413；mobileui.ts live-read L156-180）。需 live 复测。
  - **R10 gesturedetector 门**：gesturedetector.ts L548 `scene.hasMouseAt(x,y)`（hit≠null 即丢）≠ Java 语义（Scene.touchDown 返回 event.handled——落在无监听 touchable 元素上的触摸 Java 会继续传给 GestureDetector，Scene.java L282-308）。已确认 arc Scene.java L298-307 语义。候选修法见步骤 R10。
  - **R4 safe insets**：Java UI.java L257-273 updateMargins（insets + uiEdgePadding Scl.scl + 竖/横屏分支）、loadSync L127 调用、resize L277-283 调用；arc Graphics.java L103 getSafeInsets L-R-T-B；port scene.ts L37-46 margin 字段在位且 act L143-146 已消费（root.y=marginTop 是 y-down 正确翻转；Java Scene.java L156-159 root.y=marginBottom y-up）。全仓 0 写入方 → 待重建。
  - Java 参考注意事项：/tmp/mindustry-ref 是 sparse checkout（14%），缺 mindustry/core/**（UI.java 等）——用 `git -C /tmp/mindustry-ref show v159.7:core/src/mindustry/core/UI.java` 从 git 对象读（已导出 /tmp/W19B3-UI.java）。
- 17:12 待办：R4 重建（core.ts + platform/graphics.ts + mobileui.ts updateSceneMargins + ui.ts 调用点）→ R10 gesturedetector 门 → 抢锁 live 验证 → 报告。

## R4 重建落地（17:25-17:40）
- app/layout.tsx: viewport + `viewportFit: "cover"`（env(safe-area-inset-*) 前置条件；无 notch 桌面无影响）
- core.ts: GraphicsApi + getSafeInsets(): number[]（L-R-T-B，arc Graphics.java L103-106）
- platform/graphics.ts: WebGraphics.getSafeInsets() = env() 探针元素实现（每 resize 一次，非每帧）
- **新建 ui/safemargins.ts**: updateSceneMargins() = Java UI.java L257-271 逐句（insets + uiEdgePadding Scl.sclx + 竖/横屏分支）。放独立模块而非 mobileui.ts 的原因：ui.ts 需要调用它，而 mobileui.ts import ui.ts —— 直接反向 import 成环（地面规则 4）；叶模块无环。
- ui.ts: init() 开头 + resize() 开头调用 updateSceneMargins()（Java loadSync L127 / UI.resize L277-281 两个调用点）
- styles.ts: +paneRight（atlas "pane-right"，Java Tex.paneRight）
- mobileui.ts: buildMobileHudButtons 顶部 paneRight 安全条（HudFragment.java L361-367，y-down 翻转 [y-mt, y]）+ buildMobileInputOverlays[2] 底部 black6 安全条（MobileInput.java L318-322，y-down [y, y+mb]）；头注更新
- blockinv.ts updateTablePosition / blockconfig.ts updateTableAlign: setPosition 减 scene.marginLeft/marginTop（Java BlockInventoryFragment.java L236 / BuildingComp.java L1685 的 y-down 等价——Java y-up 减 marginBottom）
- 待验证：lint + tsc + 浏览器（锁被 A7 持有）

## R10 + F1 落地（17:40-17:55）— gesturedetector 改 WebInput 队列驱动（真 multiplexer 语义）
- input.ts: WebInput +`fallthrough` 处理器（setFallthroughProcessor，InputApi 新成员）；drain() 的 TouchDown/TouchDragged/TouchUp 改为「Scene 返回 handled? 否则转发 fallthrough」（Java InputMultiplexer [Scene, detector, InputHandler] 顺序，InputMultiplexer.java L61-155）。桌面 fallthrough=null 行为不变。
- input.ts (W18-B2 F1): acquirePointerIndex touch 指针改最低空闲号 ≥1（原单调递增 → tap-count 永不累计 + scene.pointerTouched[20] 越界增长）。
- gesturedetector.ts: 删除 DOM 自挂监听 + scene.hasMouseAt 门（W18-B2 F8 根因：落在无监听 touchable 元素上的触摸被吞——Java Scene.touchDown 返回 event.handled（Scene.java L282-308），未处理的会继续给 detector）；改为 attach(InputApi) 注册为 WebInput fallthrough；queueProcessor 适配器：webPointer→detector idx（最低空闲 0 基）、osInputOpen 仅在 down 时门、idx>1 的 down 显式转发 rawProcessor（Java 第三腿 MobileInput.java L518 对每个未处理指针都跑，GestureDetector.java L93 机器只认 ≤1）；blur 释放逻辑保留。
- mobileinput.ts: begin() 改 attach(Core.input)；头注架构说明更新。
- 验证：eslint + tsc 对 3 文件零输出 ✓。桌面模式零影响（fallthrough null）。
- 待办：浏览器锁（A7 持有，17:14 仍在活跃工作——不强制接管）→ 移动视口逐项 live 验证。

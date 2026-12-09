# W18 Wave — Shared Context Brief (READ FIRST, ALL AGENTS)

## Mission
Mindustry v159.7 1:1 web port (TypeScript, 100% client-side `src/game/**`, Next.js 16).
Round-11 user feedback = items 4-36 below (VERBATIM — do not reinterpret, verify against
the real game/Java source). Goal: code behavior + visuals 1:1 (100%) with the real Java
game at the same moment. MAXIMUM review depth: compare every small detail vs Java source
+ live screenshots.

## CRITICAL CONTEXT — W17 recovery
A prior wave (W17) ran in a lost session; its CODE was pushed to GitHub and is now
merged into this tree. Its reports were lost. Git tags for reference:
- `git show w17-mid --stat`  (ef0bf9a: command mode, Erekir build/mine beams, unit
  factory construct 1:1 + payload dump, full bars system + item/liquid source draw,
  autotiler plan-region ghosts (duct/conveyor/conduit/router), scroll-focus release
  (zoom wedge), mobile input fixes (slide dir, removal fade, rotation arrow),
  removeSelection flush, TextField selection+OSK focus, pre-JS LoadRenderer splash,
  legacy saves v1-3, MP packet-io/network-io partial)
- `git show w17-final --stat` (6a2292d: fonts physical-px rasterization + exact mobile
  metrics (R9-5 root cause), power z-queue flush isolation + laserOpacity, campaign
  stale-rules live getters + capture listener, editor playtest round-trip, MP join chain
  complete (58 tests), command-mode UI fragment + CommandAI obedience, legs/mech system
  (968 LOC, 20 unit types), mobile promptText OSK bar + rotate icon + removal fade,
  item-source rate limit, hud Scl.scl(3))
YOUR JOB per assigned item: (1) locate W17 implementation (if any) via git show above;
(2) VERIFY it live with agent-browser screenshots + Java-source comparison;
(3) FIX all remaining deviations 1:1; (4) report. User re-reported every item, so
NOTHING is assumed working. Verify everything.

## User items 4-36 (VERBATIM, round-11)
4. 移动端还是存在部分内容超出屏幕的问题
5. 移动端部分字体渲染有问题，例如菜单页面版本号，以及地图上的文本、选中建筑后物品栏上方状态条中文本等消失（图标还在），电脑端无此问题
6. 挖东西的时候不能建东西吧？而且也没有飞船指向目标建筑的光
8. 似乎随机性出现鼠标滚轮无法缩放地图问题
9. 在加载 JS 的时候的加载动画和原版完全不符
10. 建筑悬停右下角物品栏上方的 Bars 显示状态还是不全，例如电力节点的电力增加等
11. 诶里克尔管道平行贴着输出物品的建筑的首个管道贴图选择还是有问题，仔细调研
12. 管道在拖动接入另一个管道的时候我记得原版有特殊处理来着
13. 建造中建筑悬停时上方文本还是字体很大
14. 物品管道路由器的建造预览很奇怪
15. 坦克制造厂的制造中的坦克贴图太大
16. 似乎单位上限总是 0
17. 指挥模式功能很不全
18. 多人游戏总是"无法连接到服务器""连接超时""连接已关闭"
19. 输入框选中文本没有高亮
20. 移动端点击输入框没有软键盘
21. 似乎没有保存打了一半的地图的状态？
22. 赛普罗传送带物品贴图撕裂
23. 地图地板贴图有些撕裂
24. 赛普罗第一章地图无法正常解锁上方内容（提示"向上扩张以继续推进任务"后也不行）
25. 传送带/管道/移动端/字体渲染问题特别多，请你重新最大力度最完整进行彻头彻尾的审查
26. 还有一些你发现的历史遗留问题也都一并修复
27. 继续推进对于剩余未覆盖的 Java 源码的移植工作
28. 继续严格推进已经移植代码的质量检查和覆盖率检查工作
29. 物品源渲染有问题
30. 坦克制造厂造的坦克会堵在出口
31. 管道预览时没有处理管道连接
32. 移动端暂停按钮无法正常点击
33. 移动端物品栏分类区撕裂
34. 移动端在建筑预览阶段点击建筑取消建造没有动画
35. 移动端建筑预览阶段放弃更改按钮点击无效
36. 移动端滑动更改预览建筑位置方向和滑动方向相反

## Paths
- Project: `/home/z/my-project` (game entry `src/app/page.tsx` → `src/game/boot/launcher.ts`)
- Java reference v159.7 (READ-ONLY, restored this wave):
  `/home/z/mindustry-ref/core/core/src/mindustry/**`
- arc engine Java mirror (READ-ONLY): `/home/z/my-project/agent-ctx/tmp/d4-ref/arc/arc-core/src/arc/**`
- Original assets: `/home/z/my-project/public/assets/**` (atlas png+txt, fonts incl.
  bundle_zh_CN, 114 .msav maps)
- Prior reports: `/home/z/my-project/agent-ctx/W*.md`, `W15-SUMMARY.md`, W16-*-PROGRESS.md
- TCP↔WS proxy mini-service :3001 (restarted; check `curl localhost:3001/healthz`=ok;
  restart: `cd mini-services/proxy && (nohup bun run dev > ../../agent-ctx/proxy-w18.log 2>&1 &)`)

## Ground Rules (MANDATORY)
1. Dev server RUNNING on :3000. NEVER restart it, NEVER `bun run build`. After edits
   check `tail -30 /home/z/my-project/dev.log` for compile errors.
2. File ownership STRICT (below). Needed fix elsewhere → "CROSS-TASK REQUESTS" in report.
3. No test files. No new npm packages.
4. TypeScript strict. `bun run lint` at end — fix errors in YOUR files only.
5. Comments cite Java: `// Java: mindustry.graphics.X.method() L123`.
6. No indigo/blue UI colors (game's own Pal.java palette IS correct).
7. agent-browser: ALWAYS `--session <yourTaskId>`; close session when done.
8. Transient tool failures: retry a few times; report persistent infra failures.
9. PROGRESS PROTOCOL (user-mandated): create
   `/home/z/my-project/agent-ctx/<TASK-ID>-PROGRESS.md` IMMEDIATELY at start (task list,
   findings, file:line of each fix as you land it). APPEND AS YOU GO, never batch at end.
10. Prefer verbatim Java ports over approximations. Verify EVERY fix live (screenshot +
    reasoning; `z-ai vision` when visual). Static "should work" = not done.
11. Boot takes ~15-75s. Be patient; use console command to check boot progress.

## Verification Toolchain (user-space, proven)
```bash
agent-browser --session <ID> open http://localhost:3000/   # wait for boot
agent-browser --session <ID> set viewport 960 540
agent-browser --session <ID> screenshot /home/z/my-project/agent-ctx/<ID>-shot.png
agent-browser --session <ID> console        # game logs
agent-browser --session <ID> eval "<js>"    # evaluate in page
agent-browser --session <ID> set device "iPhone 16"   # mobile emulation (then reload)
z-ai vision -p "question" -i <shot.png> -o <out.json>  # VLM screenshot review
```
- Click at coords: `mouse move x y` → `mouse down left` → `mouse up left`.
- Game global `__game` (.scene, .Core, .renderer, .state, .logic, .control, .batch,
  .maps, .world, .content, .loader, .research, .net if present).
- Scene-tree probe (buttons/labels + absolute coords):
```js
const out=[];const walk=(el)=>{if(/^(TextButton|ImageButton|Label|CheckBox|Slider)$/.test(el.constructor?.name||'')){let p=el.parent,px=0,py=0;while(p){px+=p.x||0;py+=p.y||0;p=p.parent;}out.push({c:el.constructor.name,t:String(el.getText?.()??el.text??'').slice(0,24),x:Math.round(px+el.x+el.width/2),y:Math.round(py+el.y+el.height/2)});}el.children?.forEach(walk);};walk(__game.scene.root,0);JSON.stringify(out)
```
- Enter game: Play → Custom Game → map card → Play. Erekir campaign: Play → Erekir → sector.
- Mobile page: `http://localhost:3000/?device=mobile`.

## File Ownership Map (STRICT)
- A1 (mobile input): input/mobileinput.ts, input/gesturedetector.ts. Items 20*, 34, 35, 36
  (*OSK hidden-input bridge REGION of arc/scene/widgets.ts focusHiddenInput — A8 owns the
  rest of widgets.ts; coordinate via progress files).
- A2 (distribution render): world/blocks/distribution.ts (incl. ItemSource class L2900),
  world/autotiler*, world/draw.ts buildBlending callers, world/floor.ts + floor/block
  render layers in graphics/renderers*. Items 11, 12, 14, 22, 23, 29, 31.
- A3 (mobile UI layout): ui/mobileui.ts, arc/scene/scene.ts mobile branches,
  ui/mainmenu.ts (version label region), app/layout.tsx. Items 4, 32, 33 (layout half).
- A4 (hover/bars/unit cap): ui/blockinv.ts, ui/hud.ts. Items 10, 13, 16.
- A5 (multiplayer): net/net-client.ts, net/packet-io.ts, net/network-io.ts, join dialog
  region of ui/dialogs.ts, mini-services/proxy/**. Item 18.
- A6 (command mode): input/commandmode.ts, command regions of input/inputhandler.ts,
  entities control AI. Item 17. (hud.ts hook changes → cross-task to A4.)
- A7 (Erekir core unit): entities/unit.ts core-unit regions, world/blocks/storage.ts,
  graphics/drawf.ts buildBeam, graphics/unitrenderer.ts. Item 6.
- A8 (TextField + splash): arc/scene/widgets.ts (TextField regions: caret/selection/
  display; NOT focusHiddenInput), app/page.tsx splash, boot/launcher.ts splash handoff.
  Items 9, 19.
- A9 (canBreak + editor save): canBreak region of input/inputhandler.ts,
  ui/dialogs-editor.ts, maps/maps.ts editor save flow. Items 21 + R9-3 canBreak verify.
- A10 (campaign unlock): ui/dialogs-campaign.ts, campaign regions of core/game.ts +
  game/logic.ts + game/research.ts. Item 24.
- A11 (unit factory): world/blocks/payloads.ts, world/blocks/units.ts,
  construct helpers of world/draw.ts. Items 15, 30. (draw.ts buildBlending = A2's.)
- A12 (wheel zoom): zoom/scroll regions of input/inputhandler.ts + arc input wheel
  dispatch (arc/input/input.ts). Item 8.
- A13 (leftovers): graphics/fogrenderer GC, ui PlanConfigDialog, 4 blocks missing -ui
  regions in content/blocks-def.ts, MapView grid/brush visuals (ui/lcanvas.ts?).
  Item 26.
- A14 (font stack): arc/graphics/font.ts, arc/util GlyphLayout, font loading/atlas,
  font_jp loading, mobile font metrics. Item 5 (font half) + supports 33.
- B1/B2/B3 (AUDITORS, review-only): may ONLY fix files NOBODY above owns. Report everything else.
- C1/C2 (COMPARATORS, compare-only): no edits at all; produce diff reports.
- D1 (porter): NEW files only + coverage report. Items 27, 28.

## Report Format → `/home/z/my-project/agent-ctx/<TASK-ID>.md`
1. Fixed/audited (file:line list, each with Java citation)
2. Java sources consulted
3. Evidence (screenshots + VLM verdicts)
4. Remaining gaps + CROSS-TASK REQUESTS
5. Verified-by commands (so orchestrator can re-run)

## ⚠️ W18 R7 INFRA UPDATE (orchestrator, 08:35)
- **PORT 3000 IS DEAD** (unkillable D-state next-server holds it; node_modules was
  accidentally wiped and RESTORED via `bun install`; cause: stale FUSE ossfs mount at
  `/home/z/my-project/upload` hangs any process that walks the project root —
  NEVER `ls`/`stat`/walk upload/ and never run `next dev` from /home/z/my-project).
- **USE PORT 3005 INSTEAD**: a hardlink-farm shadow project runs at `/home/z/proj-run`
  (real files hardlinked to my-project — edits to /home/z/my-project/src are LIVE there).
  Start/check: `curl localhost:3005/` (if dead: `cd /home/z/proj-run && (setsid nohup node
  node_modules/next/dist/bin/next dev -p 3005 > /home/z/my-project/agent-ctx/dev-3005.log
  2>&1 < /dev/null &)`).
- **ALL agent-browser opens use http://localhost:3005/** (add ?device=mobile for mobile).
- New files created in my-project/src after 08:35 need syncing into proj-run: run
  `cd /home/z/proj-run && cp -aln /home/z/my-project/src/. src/ 2>/dev/null` (no-clobber
  hardlink sync; cheap) if you add NEW files — edits to existing files are already live.
- Dev-log for :3005 = agent-ctx/dev-3005.log. Proxy :3001 + MP server :6567 alive.
- When port 3000 frees (check `ss -tlnp | grep ':3000 '`), notify via your report;
  the orchestrator will restore the canonical server there.

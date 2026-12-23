# W21-V4 PROGRESS — 模组 UI (Issue7 mdtx) + 模组加载 (Issue9) 浏览器验收

- 启动：2025-12-12 12:56 UTC。任务：A. Issue7 MindustryX UI 十项截图验证（A7 报告 §5 清单）；
  B. Issue9 浏览器 10 模组加载验收（A9 报告 §6 手册）。
- 已读：W21-SHARED-BRIEF.md（锁协议/mem 约束）、W21-A7.md、W21-A9.md、
  A8d e2e.sh（浏览器脚本模式 + watchdog 约束：available<400MB 会 pkill chrome，须 mem gate）。
- mdtx-ref 无原版截图（README 仅 icon/badge）→ 按 A7 报告行号级结构描述逐项 VLM 对照。

## 计划
1. 锁：W21-browser.lock（12:56 时无人持有，V1/V2/V3 无产出文件 → 直接获取）。
2. tmp-w21v4/：lib.sh（A8 模式：mem gate + CDP click/drag + walker 探针）+ serve.py
   （/tmp/mods-test CORS 静态服务 :3009，浏览器 fetch zip 用）+ run-i7.sh + run-i9a/b.sh。
3. i7 关键技术点：?mdtx=true；Z 键/左缘齿轮进入编辑模式；walker 找 canvas 按钮（含
   Button/CheckBox）；CDP 拖拽窗口（trusted 事件）；localStorage['arc-settings'] 验证持久化。
4. i9 关键技术点：monkey-patch HTMLInputElement.prototype.click → 拦 pickFiles 的
   input.click()，用 DataTransfer+File（CORS fetch 的 zip bytes）灌入并派发 change →
   走真实 UI 链（mods-dialog Import File → importZipBytes → IndexedDB）→ reload →
   boot 'mods' 阶段 "[mods] loaded" → Custom Game(sandbox) → 建造菜单/放置模组方块截图。
   4 个完整走通（erekir-junctions/fenadi/gunpowder-and-magic/sapphirium），其余 6 个导入+解析日志。

## 日志
- [12:56] 读文档完毕；检查锁（空闲）；/tmp/mods-test 10 zip 完好；dev :3000 = 200。
- [12:58] 写 lib.sh/serve.py/run-i7.sh；抢锁。

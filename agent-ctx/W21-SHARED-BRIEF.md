# W21 SHARED BRIEF — 所有 W21 子代理必读（地面规则）

## 0. 项目背景（30 秒版）
- Java Mindustry 1:1 移植到 TS/Next.js。源码 `src/game/mindustry/**` + `src/game/arc/**`（arc 框架层）。
- 页面仅 `/`（src/app/page.tsx）。dev server :3000 已运行（`bun run dev`，勿动勿重启）。
- 沙箱已经历 **3 次重置**（W18/W20/W21-pre）。工作区已从备份仓库完整恢复，与 backup/main 一致。
- 基线：tsc 0 错误（tsconfig.check.json），eslint 0 错误，dev :3000 HTTP 200。任何人改动后必须保持全绿。

## 1. Java 参考库（1:1 对照的唯一基准，严禁脑补）
- **v159.7 基线**（所有对照的默认基准）：`/home/z/mindustry-ref/mindustry`（sparse：core/src + server/src，807 java）
- **arc 框架**：`/home/z/mindustry-ref/arc`（注意：HEAD 克隆，与 W20 锁定的 208a754 可能有少量差异，引用时注明 commit）
- **v160.8 官方最新**：`/home/z/mindustry-ref-latest/mindustry`（823 java；仅版本升级相关任务使用，其他任务默认对照 v159.7，除非该功能 v159.7 缺失）
- **MindustryX**：`/home/z/mdtx-ref`（TinyLake/MindustryX depth-1）
- grep 示例：`rg -n "mineTile" /home/z/mindustry-ref/mindustry/core/src/mindustry --type java`
- **铁律**：报告中任何"Java 是 XXX"的论断必须带 文件+方法+行号。查不到就写"未找到"，严禁猜。

## 2. 仓库红线（W21 用户指令，绝对优先）
- **主仓库 fyttt7893/mindustry-web**：绝对禁止自动/子代理 commit/push。只有主控在波次结束时人工审查后手动推。
- **备份仓库 fyttt7893/mindustry-web-backup**：自动备份脚本每分钟推（已在运行，remote 名 `backup`，带 URL 护栏）。子代理**零 git 写操作**（不 commit/push/checkout/reset/gc）。你的改动由 auto-backup 自动上云。
- **CI 隔离**：`.github/workflows/ci.yml` 已有 `if: github.repository == 'fyttt7893/mindustry-web'`（job 级）+ paths-ignore。除 W21-INF 域外无人许改。
- GitHub Token（仅 API 读取用）：存放在仓库外 `/home/z/.ghtoken`（未跟踪、绝不写入仓库内文件——W21 教训：写入 agent-ctx 触发 GitHub Push Protection，备份中断 4 小时）

## 3. 文件所有权与并发协议（防止互相覆盖）
- 每个任务有**独占文件清单**（见任务书）。只许改清单内文件；要改别人的文件 → 写进 PROGRESS 的"移交"段。
- **同文件多代理**（已明确授权的组合）：编辑前 `pgrep -f <对方进程关键词>` 确认无并发 + `stat -c %Y` 记录 mtime，编辑后复核；用多个小 MultiEdit 而非一次大 Write；绝不整文件重写。
- 新建文件 90 秒后必须复核仍存在（沙箱历史上偶发清洁工；防丢失：关键结论同步写进 PROGRESS）。

## 4. 浏览器锁（W20 血泪教训：锁竞争浪费了整个验证波）
- 锁目录：`/home/z/my-project/agent-ctx/W21-browser.lock`
- 抢锁：`while ! mkdir /home/z/my-project/agent-ctx/W21-browser.lock 2>/dev/null; do sleep 15; done; echo "W21-<ID> $(date +%s)" > /home/z/my-project/agent-ctx/W21-browser.lock/owner`
- **持锁上限 20 分钟**（到点必须释放：`agent-browser --session W21-<ID> close; rm -rf .../W21-browser.lock`），单次排队等待上限 12 分钟，超时 → 降级静态验证并在 PROGRESS 写明。
- 浏览器会话：`agent-browser --session W21-<ID> ...`（每任务独立 session，用完 close）。
- **W21 波次 1 中只有 W21-A8 有浏览器权限**（联机 E2E 是其核心交付）。其余修复代理严禁用浏览器（静态验证：Java 行号对照 + lint + tsc）。验证波（V1/V2/V3/V4）稍后派发，届时再抢锁。
- mini-services（如 proxy :3001）：`cd mini-services/proxy && bun run dev`（后台），用完不必杀（A8 域内自主决定）。

## 5. 验证要求（每个修复代理的收尾清单）
1. `bun run lint`（全项目）exit 0
2. `bunx tsc --noEmit -p tsconfig.check.json` exit 0
3. `curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/` = 200（不要重启 dev server；编译错误会出现在 dev.log 尾部）
4. 报告写入 `agent-ctx/W21-<ID>.md` + 进度 `agent-ctx/W21-<ID>-PROGRESS.md`（增量追加，含启动时间/每步骤结论/移交项）
5. 所有 Java 对照带行号；所有"无法验证"如实标注。

## 6. VLM 使用（验证代理）
- Skill(command="VLM") 加载后按说明调用；截图存 `agent-ctx/`，命名 `W21-<ID>-<seq>-<desc>.png`。
- VLM 结论（撕裂/裁剪/重叠判定）存 `agent-ctx/W21-<ID>-vlm-*.json`。

## 7. 断点重派协议
- PROGRESS.md 必须随时可续：写清"已完成/进行中/下一步/移交"。中断后继任者从 PROGRESS 直接接手。
- 锁文件 owner 带 epoch；发现 age>20min 的死锁可接管（rm -rf 后重建，写明接管原因）。

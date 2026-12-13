# W22 共享上下文（所有子代理必读）

## 工作区
- 项目: `/home/z/my-project`（Next.js 16 + TS，Mindustry 1:1 JS 移植，~191k 行 TS）
- dev server 已在 :3000 运行，**不要**自己启动 dev server / build
- 代码检查: `cd /home/z/my-project && bun run lint`（必须通过）
- **绝对禁止**: `git push` / `git commit`（主仓库仅人工提交；备份循环由主控管理）

## 参考源码（1:1 查证铁律）
- Mindustry Java 源码: `/home/z/mindustry-ref/mindustry`（v146，core/src/mindustry/…）
- Arc 引擎源码: `/home/z/mindustry-ref/arc`（arc-core/src/arc/…）
- MindustryX 客户端源码: `/home/z/mindustry-ref/mindustryx`
- **严禁脑补**：每个行为必须引用 Java 源码（类名/方法名/行号），找不到就标记 TODO 待查证

## 项目内关键路径
- 游戏主移植: `src/game/mindustry/`（graphics/world/net/logic/entities/content/ai/io/…）
- 模组系统: `src/game/mods/`（loader/ + mdtx/）
- MindustryX 移植: `src/game/mods/mdtx/`（17 个模块文件）
- 渲染: `src/game/mindustry/graphics/`（layer.ts / floorrenderer.ts / blockrenderer.ts / drawf.ts）
- 网络: `src/game/mindustry/net/`（net-client.ts / packet-io.ts / network-io.ts）
- 方块: `src/game/mindustry/world/blocks/`（distribution.ts=传送带/管道, transport2.ts, …）
- Proxy 服务: `mini-services/proxy/`（Bun 项目，端口见其 package.json）

## 进度持久化（强制）
- 每个子代理完成后写 `agent-ctx/W22-<TASKID>-PROGRESS.md`：
  - 已完成的 Java 源码查证（类/方法/行号）
  - JS 端修改的文件清单与要点
  - 验收证据（lint 通过、代码分析结论）
  - 未完成/待办事项
- 中途发现的所有问题都写进进度文件（断点重派支持）

## xvfb 像素基线（渲染类任务用）
- Java 原版 v146 运行于 Xvfb :99（1280x720），截图脚本 `scripts/xvfb/run_java_with_xvfb.sh`
- autorun mod（自动进图）在 `~/.local/share/Mindustry/mods/autorun/`
- 像素对比: `python3 scripts/xvfb/compare.py <base.png> <cand.png> [diff.png]`
- **不要**自己启动/重启 Java 游戏（主控统一调度，内存有限）

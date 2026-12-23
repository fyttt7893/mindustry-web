# W27-D3 心跳 — Logic 高级指令 (getlink/radar/…) 1:1 对照补齐

**状态**: completed ｜ 轮次预算 ≤120（实际约 40 轮） ｜ 2026-12-23

## 时间线
1. 通读 Java 160.8: LogicOp / LExecutor / LParser / LAssembler / RadarSort / RadarTarget / LStatements / LogicAI / Teams / Units；对照 JS logic/{logic,lparser,lexecutor,env-binding}.ts —— 结论：指令集已在（W10-A4a，基线 v159.7），按 160.8 逐行复核。
2. 基线：tsc=0 / eslint=0（改动前）。
3. 定时器语义核实：Java Time.delta=ticks（ClientLauncher L84-87）→ RadarI `timer.get(30f)`=30t ✓；LogicAI radars 40t 清空 ✓。
4. 审计发现并修复 5 处偏差：
   - A. env-binding units.present() 用 getActive() → 敌队"只有单位无建筑"被雷达漏扫 → 改 state.teams.present（RadarI L778 / Teams.java L246-248）
   - B. units.nearby 缺 `+hitSize/2` 候选边距（Units.java L445-451）
   - C. checkLogicAI 无 160.8 三参 control → ucontrol unbind/within 强接管/失效；unbind 缺 instanceof LogicAI 门（L322-341/L348/L352/L374-378）
   - D. RadarTarget.enemy 的 derelict 恒等比较漏真实 Team.derelict（RadarTarget.java L8 + Team.java id=0）→ isDerelictTeam 双例判定
   - E. uradar mlog 序列化 7 token（隐藏 radar 字段，LogicStatementProcessor L56-57）——测试与 round-trip 固化
5. 验证：/tmp/w27-ops/scripts/w27d3-lexec-getlink-radar.ts **50/50**（getlink 边界/截断、radar 全过滤×排序×缓存窗口、uradar 自身排除+execCache、ubind 轮转、ucontrol unbind/within 无控制器路径、derelict 双单例）；w27d3-op-coverage.ts **123/123**（54 语句关键字全对齐 + 枚举序 + round-trip + 常量）。
   - 调试记录：初版 17 失败中 12 处为测试夹具自身 bug（ipt=0 时 run() 每次仅执行 1 条指令、shield 字段被方法覆写、共享注册表泄漏、期望值算错——pacifist/boss 更近），修正夹具后全绿。
6. tsc / eslint 双 0 ✓（并行代理在途编辑造成过短暂 6 错，均非 logic/ 域，其后归零）。

## 产出
- 代码：lexecutor.ts / logic.ts / env-binding.ts（最小增量）
- 验证：/tmp/w27-ops/scripts/w27d3-{lexec-getlink-radar,op-coverage}.ts（agent-ctx 有副本）
- 报告：agent-ctx/W27-D3-FINAL.md（Java 行号对照表 + 修复清单 + 浏览器验收步骤）

## 遗留/建议
- 浏览器验收步骤已写入 FINAL §4（放 processor+炮塔+message，getlink/radar/uradar 三段 mlog，主控可执行）。
- `RadarSort.distance` 在 JS 用 `other.dst2(pos.x, pos.y)`（UnitLike.dst2），真实 unit 已实现 ✓。
- v160.8 的 `ucontrol` `itemTake` 有 `unit.item() != null` 无关偏差（JS 略严格，W10 遗留，影响极小，未动以保持最小增量）。

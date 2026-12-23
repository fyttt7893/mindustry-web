# W27-B2 FINAL — Java 反射垫片（java.lang.Class / java.lang.reflect 模拟）

Task ID: W27-B2 · P1 · 流水线第 2 站 · 完成 2026-12-23 15:55 · 轮次消耗 ~40/100（全部目标达成，未触顶）

## 一句话结论

**java.lang.Class / java.lang.reflect 的 JS 模拟落地并被真实验证**：`Class.forName → getDeclaredConstructor().newInstance → Field.get/set → Method.invoke` 全链可用，内建 `mindustry.world.Block` 原生构造器把反射实例化桥接到**真 port ContentLoader**（自注册 + ID 分配 + getByName 命中），mod 主类生命周期路径（Mods.java L1189-1204 + loadContent/init 钩子时序）与 B4 解释器挂入缝（setBodyProvider / importJvmClass）全部就位——PoC 26/26 PASS，且被 B5 六级套件用真实 javac-21 字节码交叉验证（L3 15/15、L3.5 8/8）。

## 交付物

| 项 | 路径 | 规模 |
|---|---|---|
| 反射内核 | `src/game/mods/loader/java-shim/reflect.ts` | ~1170 行 |
| Mindustry 类表 + mod 主类生命周期桥 | `src/game/mods/loader/java-shim/mod-bridge.ts` | ~430 行 |
| loader 接线（探针 + re-export） | `src/game/mods/loader/index.ts` | +12 行 |
| PoC 脚本（bun 可跑） | `/tmp/w27-ops/scripts/poc-reflect.ts` | 26 检查点 |
| API 文档（清单+对照+浏览器验收） | `agent-ctx/pipeline/W27-B2-API-SHIM.md` | — |
| 心跳 | `agent-ctx/W27-B2-PROGRESS.md` | — |

## 硬指标

| 指标 | 结果 |
|---|---|
| 任务书 API 面（forName/getName/getSimpleName/getConstructor+newInstance/getDeclaredFields/Methods/Method.invoke/Field.get/set/isAssignableFrom） | ✅ 全部实现，JDK 语义对齐（含异常族同名 + InvocationTargetException cause 保留） |
| JavaClassRegistry（字段/方法签名/注解/静态区元数据） | ✅ + clinit（静态 initializer + staticInit 钩子）+ currentMod/transformName（ContentLoader L184-185） |
| mod 主类实例化路径（mod.hjson main → forName → newInstance → init/loadContent） | ✅ instantiateModMain + invokeHook 三态合同 {invoked, pending, returned, error}（诚实降级不静默） |
| PoC：反射注册自定义 Block → ContentLoader 接受 | ✅ `shim-test-regen-wall` id=447（紧接 447 原版方块）、size/category/health 经 Field.set 生效、getByName 命中 —— **26/26 PASS** |
| 真字节码骨架 + 诚实 pending | ✅ v160.8 server jar Call.class：forName ✓、invoke → JavaMethodBodyPendingError ✓ |
| tsc / lint | ✅ `bunx tsc --noEmit -p tsconfig.check.json` 0 错 + `bun run lint` 0 错（全树，含并行站文件最终态） |
| 分工边界 | ✅ 未动 B3/B4/B5 任何文件（class-reader.ts 是 B4/B5 的，只消费不修改）；loader/index.ts 仅 12 行接线 |

## 架构要点（给下一站/主控）

1. **构造模型**：每实例一次后备对象分配；根原生构造器返回分配物（`mindustry.world.Block.<init>` = `content.handle(new Block(transformName(n)))`，复现 Content.java L20-23 + MappableContent.java L10-13 自注册链），子类 `cons.super(args)` 递归；隐式无参构造器（JLS 8.8.9）与实例字段默认值补种已实现。
2. **B4 挂入缝**（三件套）：`registry.setBodyProvider((cls, method) => body|null)`（解释器按 (类,方法) 供给体）；`registry.importJvmClasses(JvmClassLike[])`（结构化接收 B4 class-reader 全量解析——真描述符签名/构造器/字段类型/静态常量，JvmClassLike 纯结构类型零 import 耦合）；`setMethodBody/setConstructorBody`（显式 JS 声明驱动，B5 Level D 用的正是这条）。
3. **真 mod 骨架**：`importScan`（W23-G scanner，方法名级）/ `importJvmClass`（B4 reader，签名级）都永不覆盖显式 define——"声明优先，观察补充"。
4. **浏览器探针**：`__javaReflect`（forName/defaultRegistry/instantiateModMain/contentCounts），验收步骤见 API-SHIM.md §7（已 bun 镜像验证）。

## 剩余到集成（明确不在本站）

1. **L5 合体桥**（B5 留的下一步）：initMods 内 `instantiateModMain(fullMeta, {classScans})` + `registry.setBodyProvider(B4 解释器)` —— 两个 API 都已在本站交付，纯接线工作（B5 Level E 的 JvmHost 绑定是现成参考实现）。
2. B4 class-reader 补类级 access_flags（激活 importJvmClass 的 isInterface/abstract 判定）+ 实例方法公开入口（B5 报告指出目前仅 callStatic）。
3. 静态块字节码体（@Remote 注册等 clinit 逻辑）执行——依赖 B4 clinit 支持，本站静态区/init 时序已备好。
4. 字段元数据面是诊断子集（Block 11 字段等）；完整面由 importJvmClass 从真 .class 自动补。

## 备注

- dev :3000 未动；未 commit/push（工作区 auto-backup 守护进程会周期快照所有 agent 的文件，非本站行为）；浏览器锁遵守——验证全部代码级（bun）。
- 期间发现并绕开的事实：agent-ctx/modtests 15 zip 均无 .class（B1 报告 §1 证实是源码树快照）；真字节码取自 agent-ctx/w18a5-tmp/jarx（v160.8 server jar 提取物）。

# W27-B5 FINAL — PoC Mod 集成测试 + 概念验证收尾

Task ID: W27-B5（P1，流水线第 5 站）· 收尾 2026-12-23 15:50 · 轮次消耗 ~85/100（诚实记录：JDK 下载/多次套件迭代吃掉余量，触顶前完成全部目标）

## 一句话结论
**"1 个包含简单 Java 逻辑的 Mod 在 JS 端部分逻辑生效"已实证**：PoC mod 的真实 javac-21 字节码被 B4 解释器 + 本站 JvmHost 游戏绑定在 JS 端执行通全链（构造→init→loadContent→方块注册→placeEnded→Fx 粒子+Sounds 音效，85 条指令），六级集成测试全绿（66 断言 0 失败）；剩余缺口 = B2/B4 合体接线（boot 自动链）+ 浏览器视听验收（步骤已备，留主控）。

## 交付物
| 项 | 路径 |
|---|---|
| PoC mod zip（真实字节码） | `/tmp/w27-ops/poc-noise-mod.zip`（sha256 `516e1d27…`） |
| 构建树（源码+stubs+build-mod.sh） | `/tmp/w27-ops/poc-mod/` |
| 六级可重放测试套件 + 汇总器 | `/tmp/w27-ops/scripts/level-{a..f}-*.ts`、`run-all.sh`、`rebuild-and-verify.sh`、`probe-*.ts` |
| 主报告（结构+矩阵+验收步骤+建议） | `agent-ctx/pipeline/W27-B5-POC-MOD.md` |
| 心跳 | `agent-ctx/W27-B5-PROGRESS.md` |

## 集成状态矩阵摘要（细节见主报告 §2）
| 层 | 状态 |
|---|---|
| L0 源码→javac21→zip | ✅（Temurin 便携 JDK——沙箱无 javac 已解决） |
| L1 B2 静态垫片 | ✅ 21/21 |
| L2 JS 加载器全链 + 数据侧注册 | ✅ 12/12 |
| L3 B2 reflect.ts 反射实例化（Mods.java L1204 路径） | ✅ 15/15 |
| L3.5 B2 mod-bridge 官方 API + 诚实 pending 契约 | ✅ 8/8 |
| L4 B4 解释器真字节码执行（★核心证据★） | ✅ 10/10 |
| L5 boot 自动接线（B2↔B4 合体桥） | ⏳ 待队友合体（API 已齐、Level E 已给参考实现） |
| L6 浏览器端到端 | 📋 步骤备妥留主控（浏览器锁） |

## 本站 src/ 改动（最小化，一处）
`java-shim/class-reader.ts`：三遍常量池 resolve 修复（javac 前向引用 `pool #3 is not NameAndType` 全挂→全过；B1 testmod tick(3,2)=59 复核）+ MethodHandle Extract 类型断言。此为 B4 解释器能跑任何 javac 产物的**前置条件**。tsc/lint 自查 0 错（jvm-interpreter.ts 现存 1 错为 B4 进行时工件，非本站引入）。未动 B2/B3 任何文件。

## 下一步（优先级）
1. **B2+B4 合体桥**：initMods 内 instantiateModMain + setBodyProvider→B4 执行（Level E 的 JvmHost 五类绑定=现成参考实现）；B4 需补实例方法公开入口（现仅 callStatic——本站 PoC 靠 mod 自带 selfTest() 绕过）
2. B4 修 `JavaArrayRef.id` 类型错
3. B1 的 BetaMindy/NewHorizon 用六级套件做全量验收
4. 主控浏览器验收（POC-MOD.md §4 步骤 1-8）+ `/tmp/w27-ops` fixture 收录 agent-ctx（防沙箱重置丢失）

## 对流水线的复用价值
PoC mod 体积只有真实 Java mod 的 1/1000 且字段/钩子/INDY/继承链形态与真实 mod 完全一致——**已是 B2/B3/B4 三家的公共最小验收 fixture**（B1 的 testmod 只验证了算术；本 PoC 验证了 mod 加载全形态）。

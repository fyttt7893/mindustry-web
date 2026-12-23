# W27-B4 FINAL — 极简 JVM 字节码解释器 PoC（W27 pipeline 第 4 站）

**结论：PoC 全部达成，轮次 ~30/100。** 完整技术文档见 `agent-ctx/pipeline/W27-B4-JVM-PoC.md`。

## 硬指标验收

| 指标 | 结果 |
|---|---|
| `fib(10) === 55`（javac 21 真字节码，循环版+递归版） | ✅ 55 / fibRec(10)=55 / fib(20)=6765 |
| 解释器 println 输出 vs 真 `java` 运行 | ✅ PoC1 35 行、PoC2 17 行**逐字节一致**（含 int 溢出回绕、2^53+1 long 精度、indy 字符串拼接、Z/C 打印格式） |
| 指令覆盖 | ✅ 实现 **139 条**（`SUPPORTED_OPCODES` 可枚举），PoC main 实际执行 **89 条不同指令** |
| 结构对照（任务要求#1） | ✅ class-reader vs W23-G scanner（thisClass/方法名）vs `javap -v`（每方法 max_stack/max_locals）三类对照全绿 |
| 守卫 | ✅ 步数预算/512 深度/不支持 opcode/除零/NPE 全部响亮抛 `JvmExecutionError`（附方法+pc+opcode） |
| 纯模块边界（任务要求#5） | ✅ 无 DOM/无游戏依赖，可独立 import；B5 负责接入加载链 |
| tsc / lint | ✅ `bunx tsc --noEmit -p tsconfig.check.json` 0 错 + `bun run lint` 0 错 |

## 交付物

- `src/game/mods/loader/java-shim/class-reader.ts`（.class 全量解析：常量池/Code/BootstrapMethods）
- `src/game/mods/loader/java-shim/jvm-interpreter.ts`（解释器 + JvmHost native 桥）
- `/tmp/w27-ops/`：src/*.java（5 源文件）+ classes/**（javac 产物）+ scripts/run-poc{,2,3}.ts + opcode-coverage.ts + out-java*.txt/out-interp.txt + log-poc*.txt
- 文档：`agent-ctx/pipeline/W27-B4-JVM-PoC.md`（指令清单+语义对照表+运行记录+B5/B2 集成建议）

## 集成缝（给并行站）

- **B2**：实现 `JvmHost`（instantiate / getStaticField / callNative）即接管 Java 库面；PoC3 已验证该缝（未加载的 game/Gadget 经 JS 桥返回 42）
- **B5**：`loadClassFiles()` + `runMain/callStatic` 已备好；建议先做"Code 静态扫描→指令子集判定→opt-in 执行"，默认仍走 W23-G 诚实降级
- 已知边界：float/double、athrow/异常表、wide/multianewarray 不支持（响亮报错）；Java 8 mod 的 StringBuilder 链需要补 native

## 流水线衔接实况（并行站已在消费本站产物）

- B5 的 `level-e-real-bytecode.ts`（/tmp/w27-ops/scripts/）已用 `JvmInterpreter + JvmHost` 端到端执行 PoC mod 的真字节码（Log/Sounds/Fx/Block 桥接）
- B2 的 `reflect.ts` 按结构形状对齐了 class-reader 的 JvmClass（尚未 import，接口兼容）
- /tmp/w27-ops/scripts/ 是多站共享目录：B5 曾清理导致本站脚本被误删，已全部恢复（run-poc{,2,3}.ts + opcode-coverage.ts）并复跑全绿

## 备注

- 沙箱无 javac（只有 JRE）→ 从 Adoptium 下载 JDK21 到 /tmp/jdk 完成编译链（临时目录，未触碰项目/未 commit）
- dev :3000 与游戏运行时零接触；class-scanner.ts（W23-G）零改动

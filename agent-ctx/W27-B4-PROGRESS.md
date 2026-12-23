# W27-B4 心跳 — JVM 指令解释器 PoC

- **Task**: W27-B4 · P1 · 极简 JVM 字节码解释器（基础算术+对象+方法调用子集）
- **开始**: 沙箱 jdk 缺 javac → 从 Adoptium 拉 JDK21 tarball 到 /tmp/jdk（207MB，仅 /tmp）
- **R8**: 读完 class-scanner.ts（W23-G，诊断-only，无 Code 属性）→ 决定新写 class-reader.ts 姊妹件，复用其约定与 `classFileJavaVersion`
- **R12**: class-reader.ts 完成（常量池全 tag 两阶段解析 + Code 属性 + ConstantValue + BootstrapMethods）
- **R16**: jvm-interpreter.ts 首版（139 指令 + JvmHost 桥 + 步数/深度护栏）
- **R18**: PoC1 首跑即全绿：W27FibDemo 35 行输出与真 `java` **逐字节一致**，fib(10)=55 ✓（4781 opcodes）；结构对照 scanner/javap 全 OK
- **R22**: PoC2（switch 表/基本类型数组/instanceof/long 移位）逐字节一致；PoC3（JvmHost 桥缝 + 5 个守卫）PASS
- **R26**: tsc --noEmit 0 错（修 1 处 JavaArrayRef.id）+ bun run lint 0 错；三 PoC 复跑全绿，日志存 /tmp/w27-ops/log-poc*.txt
- **R30**: 文档交付：agent-ctx/pipeline/W27-B4-JVM-PoC.md（指令清单/语义对照/运行记录/集成建议）

**状态: DONE** → 见 W27-B4-FINAL.md

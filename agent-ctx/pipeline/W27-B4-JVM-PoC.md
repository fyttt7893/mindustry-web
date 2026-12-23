# W27-B4 — 极简 JVM 字节码指令解释器 PoC（W27 pipeline 第 4 站）

**状态：PASS（3 个 PoC 全绿，tsc/lint 双 0 错）** · 轮次消耗 ~28/100 · 交付物均为纯模块（无 DOM/无游戏依赖）

## 0. TL;DR

`javac 21` 编译的**真实 .class 字节码**，被 TypeScript 解释器逐条执行：

- **`fib(10) = 55` 跑通**（`callStatic('W27FibDemo','fib','(I)I',[10]) === 55`，循环版与递归版 `fibRec(10)` 均 55）
- `W27FibDemo.main` 的 **35 行 println 输出与真 `java` 运行逐字节一致**（含 32 位乘法溢出回绕、long 2^53+1 精度、字符串 invokedynamic 拼接、boolean/char 打印格式）
- 第二个 main（switch 表、byte/char/short/boolean 数组、instanceof、long 移位）同样逐字节一致
- **实现 139 条指令（`SUPPORTED_OPCODES`），两个 PoC main 实际执行到 89 条不同指令**；未支持指令（float/double、athrow、wide、multianewarray 等）带着方法名+pc+opcode 的上下文**响亮报错**
- 三方结构对照：class-reader vs W23-G class-scanner（thisClass/方法名一致）vs `javap -v`（每个方法 max_stack/max_locals 一致）

## 1. 交付物

| 文件 | 说明 |
|---|---|
| `src/game/mods/loader/java-shim/class-reader.ts` | .class 全量解析器（常量池全 tag、方法 Code 属性 `max_stack/max_locals/字节码`、字段 ConstantValue、BootstrapMethods 表） |
| `src/game/mods/loader/java-shim/jvm-interpreter.ts` | 解释器本体（帧循环 + 139 指令 + JvmHost native 桥 + 守卫） |
| `/tmp/w27-ops/src/*.java` | PoC 源码（W27FibDemo / W27SwitchDemo / W27HostDemo / W27GuardDemo / game/Gadget） |
| `/tmp/w27-ops/classes/**.class` | javac 21 编译产物（9 个类） |
| `/tmp/w27-ops/scripts/run-poc{,2,3}.ts`、`opcode-coverage.ts` | bun PoC 脚本 |
| `/tmp/w27-ops/out-java*.txt` vs `out-interp.txt` | 真 JVM 输出 vs 解释器输出（diff 为空） |
| `/tmp/w27-ops/log-poc{1,2,3}.txt`、`log-coverage.txt` | 运行记录 |

javac 取得方式备注：沙箱只有 JRE（无 javac），从 Adoptium 拉 JDK21 tarball 解到 `/tmp/jdk`（207MB，不入库不入项目）。

## 2. 支持的指令清单（139 条，按组）

- **常量（16）**：`nop aconst_null iconst_m1..iconst_5 lconst_0/1 bipush sipush ldc ldc_w ldc2_w`（ldc 支持 int/float/String/Class-mirror；ldc2_w = long/double）
- **加载（32）**：`iload/lload/aload` 及 0..3 快捷形式（ref 值 = JS string / JavaObjectRef / JavaArrayRef / null）
- **数组读（6）**：`iaload laload aaload baload caload saload`（baload/caload/saload 做符号扩展/零扩展）
- **存储（32）**：`istore/lstore/astore` 及 0..3 快捷形式
- **数组写（6）**：`iastore lastore aastore bastore castore sastore`（bastore/castore/sastore 截断到 8/16 位）
- **栈操作（9）**：`pop pop2 dup dup_x1 dup_x2 dup2 dup2_x1 dup2_x2 swap`——按 JVM 规范的**槽位语义**操作（long 在栈上占 value+CAT2_TOP 两槽），未按值类型偷懒
- **int 算术（14）**：`iadd isub imul idiv irem ineg ishl ishr iushr iand ior ixor`+ `iinc`——**imul/idiv/irem 走 BigInt 再 `asIntN(32)`**，保证 2^32 回绕与截断除法精确（PoC 里 `(fib(10)+1)*100000000` → 1305032704 与 Java 一致）
- **long 算术（18）**：`ladd lsub lmul ldiv lrem lneg lshl lshr lushr land lor lxor lcmp` + 转换 `i2l l2i i2b i2c i2s`——long 全程 `BigInt` + `BigInt.asIntN(64)` 回绕（PoC 里 `-20L>>>3` → 2305843009213693859 与 Java 一致）
- **比较/跳转（18）**：`ifeq ifne iflt ifge ifgt ifle`（单值）、`if_icmpXX` 全六种、`if_acmpeq/ne`（JS `===` 身份比较）、`ifnull ifnonnull`、`goto goto_w`
- **switch（2）**：`tableswitch lookupswitch`（4 字节对齐、相对 opcode 地址的偏移；lookupswitch 线性扫）
- **返回（4）**：`return ireturn lreturn areturn`
- **字段/静态（4）**：`getstatic putstatic getfield putfield`——静态字段带 ConstantValue/类型默认值种子 + **`<clinit>` 惰性执行**（`static int counter = 5` 语义正确）
- **调用（5）**：`invokevirtual invokespecial invokestatic invokeinterface` + **`invokedynamic`（javac 9+ `StringConcatFactory` 字符串拼接）**——读取 BootstrapMethods recipe（`\u0001` 动态参数 / `\u0002` 常量），按**参数描述符类型**格式化（boolean→true/false、char→字符、long→十进制）
- **对象/数组（5）**：`new newarray anewarray arraylength`（new 先问 `JvmHost.instantiate`，否则内部 stub 对象并按字段表填默认值）
- **运行时检查（4）**：`checkcast instanceof`（沿类表 super+interfaces 链做可赋值性判定）+ `monitorenter/monitorexit`（pop no-op）

**明确不支持（会带上下文报错）**：float/double 全家族（fconst/fload/fstore/fadd…/fcmp/dreturn）、`athrow`+异常表、`wide multianewarray jsr/ret`、`ldc` 的 MethodType/MethodHandle。错误信息形如
`JvmExecutionError: W27GuardDemo.fops(F)F pc=0 0x22: unsupported opcode 0x22 — outside the PoC subset`。

## 3. 语义对照表（关键决策）

| JVM 语义 | 实现方式 | 验证点 |
|---|---|---|
| int 是 32 位回绕 | `imul` 用 BigInt 乘后 `asIntN(32)`（JS float64 会在 2^53 失真）；`iadd/isub` 用 `(a±b)\|0` | `(fib(10)+1)*100000000` = 1305032704（真实 Java 同值） |
| idiv 向零截断、irem 符号随被除数 | `BigInt(a)/BigInt(b)`（BigInt 除法本身就是向零截断）；除 0 → `ArithmeticException: / by zero` | `fib(30)/5=166408, %5=0` |
| ishr 算术右移 / iushr 逻辑右移 | `a >> (b&31)` / `(a >>> (b&31)) \| 0` | `bits(55)=176` |
| long 64 位精度 | 值即 `BigInt`，栈/局部变量占两槽（第二槽 `CAT2_TOP` 标记） | `9007199254740993L+3` = 9007199254740996（超过 2^53，float 实现必错） |
| 局部变量槽编号按 JVM 槽位 | `lstore 2` 写 slot2+slot3；`iinc` 直接改槽 | javap locals 数全部一致 |
| `String s = "a"+x` → invokedynamic | 解析 BootstrapMethods：MethodHandle→StringConcatFactory，recipe 模板按描述符类型格式化 | `"fib(10) = " + fib(10)` 输出 `fib(10) = 55` |
| `boolean` 打印 | 描述符 `Z` → `true/false`（拼接与 println 都按 kind 而非 JS 类型） | `f[0]+" "+f[1]` → `false true` |
| `char` 打印 | 描述符 `C` → `String.fromCharCode` | `(char)('A'+1)` → `B` |
| 动态分派 | virtual/interface 从**接收者运行时类**起沿 super 链找方法；special/static 从 cp 声明类起 | `Shape s = new Sq(4)` → invokeinterface 落到 `Sq.area()` = 16 |
| `<clinit>` 首次主动使用时执行 | getstatic/putstatic/invokestatic/new 前触发，Set 防重入 | `counter` 5→7（两次 bump） |
| Java 库调用 | `JvmHost.callNative(class,name,desc,args,ctx)`：System.out/err println/print 全描述符族、Object.\<init\>、Math.max/min/abs | `Math.max(55,40)`=55；print 缓冲拼行 `abc` |
| 死循环/深递归防护 | 全局 opcode 计步上限（默认 2,000,000）+ 调用深度上限（默认 512） | `spin()` 5000 步即断、`depth(0)` 512 深即断 |
| 栈/数组越界/NPE | 守卫抛 `JvmExecutionError`（附方法+pc+opcode） | PoC3 全部命中 |

## 4. PoC 运行记录

### PoC1 — W27FibDemo（验收硬指标）

`/tmp/w27-ops/src/W27FibDemo.java`：fib 循环版+递归版、对象 Box（字段 get/put + new + virtual 调用）、int/long/ref 数组、`static int counter` 触发 clinit、全部六种 if_icmp、sign/isEven/nullCheck/same、Math.max、`new Object()`+pop、字符串拼接 println。编译：`/tmp/jdk/bin/javac -d /tmp/w27-ops/classes src/W27FibDemo.java`。

```
java -cp classes W27FibDemo           → 35 行
bun scripts/run-poc.ts (interpreter)  → 35 行，diff 为空
fib(10)=55 ✓ fib(20)=6765 ✓ fibRec(10)=55 ✓（callStatic 直查）
共执行 4781 opcodes；结构对照：scanner/javap 5 类全部 OK（64 项 OK，0 XX）
```

### PoC2 — W27SwitchDemo（补充覆盖）

tableswitch（连续 case 0..3）、lookupswitch（1000/100000/999999 稀疏）、byte/char/short/boolean 数组（bastore/castore/sastore + 对应 load 的符号扩展）、instanceof（Sq/Round/String）、long 移位（含 `-20L>>>3`）、`Math.abs/min`、`(char)` 打印。**17 行输出逐字节一致，397 opcodes。**

### PoC3 — W27HostDemo / W27GuardDemo（桥接与护栏）

- 自定义 `JvmHost`：`instantiate('game/Gadget')` 返回桥对象、`callNative('game/Gadget.go()I')` 返回 42 —— **B2 反射垫片的接入缝就是这三个钩子**（脚本里故意不加载 game/Gadget.class，Java 侧 `new game.Gadget().go()` 走 JS 桥，输出 42；真 JVM 输出 0 证明桥真的生效）
- `System.out.print` 缓冲拼行 → `abc` 与真 Java 一致
- **无桥时响亮报错**：`cannot invoke game/Gadget.<init>()V: no loaded bytecode and no JvmHost native`
- 步数预算 / 512 深度 / `fadd` 不支持指令 / `/0` / null 接收者 NPE —— 5 个守卫全部按预期抛 `JvmExecutionError`

### 覆盖率

- 实现 139 条（`OPCODE_NAMES`/`SUPPORTED_OPCODES` 导出，可枚举）
- 两个 main 实际执行到 **89 条不同指令**（`log-coverage.txt`）——未执行到的实现项（如 `goto_w`、`dup_x1/x2`、`swap`、`i2b/i2c/i2s` 组合等）已按 JVM 规范槽位语义实现，只是 javac 21 对本 PoC 源码没产出那些形状

## 5. 与既有代码的关系

- **class-scanner.ts（W23-G）零改动**。class-reader 是它的"执行前置"姊妹：两相复用——`classFileJavaVersion`（import）、modified-UTF-8 解码约定、魔数校验、两阶段常量池解析（javac 会前向引用 Utf8）。PoC1 §[1] 逐类对照了 thisClass/方法名，全部一致
- 解释器本身 `import { readClassFile } from './class-reader'` 之外**无任何依赖**：纯 TS、无 DOM、无游戏 import —— 满足"可独立 import 的纯模块"边界，B5 负责接入 mod 加载链

## 6. 下一步集成建议（给 B5 / B2）

1. **B5 接入链**（建议路径）：`Mods 加载 Java 桦.jar` → 对每个 `.class` 走现有 zip-reader 取 bytes → `readClassFile` 建类表（`loadClassFiles`/`JvmInterpreter.loadClass` 已备好）→ 解析出的 `analyzeJavaMod` 报告若 `lifecycleHooks ⊆ 支持子集`（先用 §2 清单对 Code 做静态扫描：逐字节解码遇到不支持的 opcode 即标记 degraded），可选执行 `init()/loadContent()` 之类钩子；**默认仍走 W23-G 的诚实降级报告，解释器执行是 opt-in 的实验路径**
2. **B2 反射垫片对接**：`JvmHost` 三钩子即契约——`instantiate`（宿主对象）、`getStaticField`（`mindustry.core.Vars` 类静态）、`callNative`（游戏 API 调用）。建议 B2 在其 Class 模拟上实现该接口；解释器侧 `makeJavaObject` 可直接当宿主对象容器
3. **护栏建议**：mod 代码步数预算应远小于默认值（mod 逻辑一次 tick 内建议 1e4~1e5 步量级），并保留 `JvmExecutionError` 上报到 Mods 对话框（沿用 W23-G 的 degradation 文案通道）
4. **已知坑（按出现概率排序）**：
   - Mindustry mod 常见 `strings`/`StringBuilder` 链在 -XDstringConcat=indy 下已被覆盖，但**老 class 文件（Java 8 编译）的 `StringBuilder.append` 需要 StringBuilder 系 native**（B2/B5 若遇到 Java 8 mod 优先补这个）
   - 异常表（`try/catch`、`athrow`）未实现——mod 里 `try { ... } catch` 会直接 JvmExecutionError；下一步若要支持需补读 Code 属性的 exception_table（class-reader 目前对 Code 内层属性是跳过的，只有方法级 Code 本体被解析）
   - `getstatic` 走 host 后被缓存在 statics Map——若 B2 提供可变静态（如 Vars 状态），应让宿主静态**不缓存**（改 callNative 路径或加 hostStatic 每次询问）
   - 接口默认方法（Java 8 default methods）目前沿 super 链找不到会掉 native——B5 若要支持需在 findMethod 里补 interfaces BFS
5. **性能量级参考**：4781 opcodes/35 行输出的 PoC 在 bun 下瞬时完成；解释器是 switch 派发 + 每帧新数组，无 JIT 意图——mod 粒度够用，做不了重计算循环

## 7. 复现命令

```bash
# 依赖：JDK21 in /tmp/jdk（Adoptium tarball）; classes 已编译在 /tmp/w27-ops/classes
cd /tmp/w27-ops
/tmp/jdk/bin/java -cp classes W27FibDemo          # 基准输出 → out-java.txt
bun scripts/run-poc.ts                            # 结构对照 + 解释器 diff + fib 验收
bun scripts/run-poc2.ts && bun scripts/run-poc3.ts && bun scripts/opcode-coverage.ts
cd /home/z/my-project && bunx tsc --noEmit -p tsconfig.check.json && bun run lint   # 双 0
```

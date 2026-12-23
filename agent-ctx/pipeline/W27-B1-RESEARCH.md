# W27-B1 技术调研报告 — Java 模组底层兼容：API 垫片 / @Remote 代理 / 字节码→JS

Task ID: W27-B1 · P1 · 纯调研（未改任何 src/ 文件） · 轮次消耗 ~37/60
日期: 2026-12-23

---

## 0. 摘要（5 句）

1. **D3 极简 JVM 解释器（Tier A ~35 指令起步，Tier B ~115 指令）可行性=高**：本轮已用 110 行 TS PoC 解释器在真实 javac 字节码上跑通（tick(3,2)=59 PASS），且官方 166 个 CallPacket 类仅用 17 个折叠指令、真实 mod BetaMindy 全库 667 类只用 115 个折叠指令——指令面完全收敛。
2. **D1 API 垫片与反射模拟可行性=高，但单独无价值**：mod 字节码 80% 体积是 invokevirtual/getfield/getstatic（对 arc/mindustry 类的调用），解释器每执行到这些指令都要问"JS 端垫片表"——D1 与 D3 是同一台机器的两个半边，必须捆绑评估。
3. **D2 @Remote 动态包注册可行性=中（依赖 D3 先行）**：@Remote 是编译期代码生成（非运行时反射），mod 通过自己类的 static 块调 `Net.registerPacket(X::new)` 追加包 id（NewHorizon NHRegister 实测 16 处）；JS 端插入点明确（net-client.ts 收包分发尾部 + 发包工厂注册表），但包体 read/write/handleClient 本身是 Java 字节码，没有 D3 就无 handler 可执行。
4. **TeaVM 路线可行性=低**：TeaVM 是 AOT 编译器，需把 mod + 整个 mindustry/arc classpath 一起翻译成 JS，产物自带运行时，与本 TS 移植的架构零兼容（等价于"再用 TeaVM 移植一遍游戏"），仅当离线 build 期预编译"纯计算无游戏 API"的工具类才有意义——弃选。
5. **选型建议：主攻 D3+D1 联合管线（"解释器 + 垫片桥"），D2 作 B4 的 stretch**；B2=解释器内核（class 解析 v2 + 指令机 + INDY 两特例），B3=java/arc/mindustry 三层垫片对象表，B4=loader 集成 + 降级矩阵 + 2 个真实 mod（BetaMindy/NewHorizon 已入库）验收。

---

## 1. 现有资产盘点（读毕）

| 资产 | 现状 | 对本轮的复用价值 |
|---|---|---|
| `src/game/mods/loader/java-shim/class-scanner.ts` (217 行) | 常量池结构级解析：magic/版本/UTF8/Class/String/method 名/字符串字面量/引用类；**跳过 field 明细与方法体**（skipMemberList/skipAttributes） | 解释器的 class 解析 v2 可以直接在它上面长：需新增 Methodref/Fieldref/NameAndType tag 解析、field_info 描述符、Code/BootstrapMethods 属性 |
| `java-shim/java-shim.ts` (227 行) | 主类解析/继承链/生命周期钩子/诚实降级报告 | "哪些钩子要跑"的判定逻辑原样可用；`JAVA_LOGIC_UNSUPPORTED_REASON` 降级口径改为分级（见 §6） |
| `java-shim/mod-meta-matrix.ts` | ModMeta 全字段 1:1 | 无需动 |
| `loader/index.ts` (288 行) | JS mod 脚本运行器已存在：`runModScripts` + `warnProxy`（Proxy 拦截未知 API 并 no-op）+ `eventsShim` | **B3 的垫片雏形已在生产代码里**（Events/Log/Time/Mathf 已桥）；Java 侧桥可复用同一思想，但对象模型不同（见 §4） |
| `loader/zip-reader.ts / mod-store.ts / content-parser.ts / manifest.ts` | 资源加载链完整（sprites/sounds/bundles/content JSON） | Java mod 的数据部分已"生效"，本轮只需让"逻辑部分"接上 |
| `agent-ctx/modtests/` (15 zip + 2 jar) | 15 个 zip 全是 **GitHub 源码树快照（无 .class！）**，其中只有 gloomistry 声明 `main: "Gloomistry.Tensarium"`、sapphirium 是 JS 脚本 mod | 纯 Java mod 真实样本此前缺失 → 本轮已下载两个真实编译 jar（§7） |
| `agent-ctx/modtests/java-fields-typed.json` | javap 提取的 133 类/29992 公共字段矩阵（W23-HR） | B3 垫片对象字段表可直接复用（注意脚本里 javap/jar 旧路径已迁移） |
| 工具链 | `/tmp/jdk-21.0.13.1+2/bin/{javac,javap}`（JDK 21 可用）+ `/home/z/server-release-v160.8.jar`（4845 类，含 Mod/Mods/ClassMap/rhino） | B2/B3/B4 造测试 mod 与反汇编验证的 classpath；javac `-source 8 -target 8 -cp server-release.jar` 已验证可编译 `extends Mod` |

## 2. Java 端权威事实（v160.8 源码，全部带行号）

**加载链（Mods.java loadMod）**：
- L1121-1122 主类名解析：`meta.main` 优先，否则 `<camelName>.<camelName>Mod` 惯例（JS 端 resolveMainClass 已 1:1）。
- L1175-1184 进入 Java 分支的条件：`(mainFile.exists() || meta.java) && enabled && Version.isAtLeast && 未黑名单`。
- L1189-1191 `platform.loadJar(sourceFile, mainLoader)`（Platform.java L20-52：**child-first URLClassLoader**，mod jar 类优先，找不到再问父）→ `Class.forName(mainClass, true, loader)`（**initialize=true：static 块在此刻执行**——这是 mod 注册 @Remote 包、造静态表的时机）。
- L1204 `mainMod = (Mod)main.getDeclaredConstructor().newInstance()`——无参构造反射实例化。
- 生命周期钩子调用点：`ClientLauncher.java:243` `mods.eachClass(Mod::init)`（客户端加载完成时）；`ContentLoader.createModContent → Mods.loadContent() L836-844`（`mod.main.loadContent()` 逐 mod）；`NetServer.java:343`（registerClientCommands）；`Mods.java:177` packSprites。JS 移植版对应时序：boot 'mods' 阶段（initMods）→ contentcreate 阶段，hook 触发点在 loader/index.ts 的 initMods 尾部 + ClientLoad 事件。
- ContentParser.java L1438-1448：content JSON 的 `type` 字段经 ClassMap（生成的简单名→类映射，`mindustry/mod/ClassMap.java` 512 行）→ `Class.forName` → `Class.forName(name, true, mods.mainLoader())`——**JSON mod 引用 mod 自定义 Java 类**（自定义 BulletType/Block 子类）的入口。JS 端 content-parser.ts 目前用内置 TYPE 表近似，未知 type 回退基类+警告。

**@Remote 全链（方向 2 的机制解）**：
- 注解定义 `annotations/.../Annotations.java L232-252`：targets/variants/called/forward/unreliable/priority。
- **编译期**：`remote/RemoteProcess.java`（收集全部 @Remote 方法→按名字典序排序→`lastMethodID++` 分配）+ `remote/CallGenerator.java`（生成 `mindustry.gen.<Name>CallPacket` 类：write/read/handled/handleClient/handleServer/allow，及 `Call` 门面类含 `registerPackets()`；生成物包名硬编码 `mindustry.gen`，见 BaseProcessor L25）。
- **运行期注册**：`net/Net.java L46-56` static 块：7 个框架包 + `Call.registerPackets()`；`registerPacket(Prov)` L60-67 **id = 注册顺序下标（packetProvs.size），byte 寻址（id & 0xff）→ 全局上限 256**。
- **mod 端**：mod 编译时同样生成包类（落 mod 自己包名下，如 `newhorizon.expand.net.packet.LongInfoMessageCallPacket`，实测 extends mindustry.net.Packet 有 write/read/handled/handleClient），由 mod 自己的注册类 static 块在 `Class.forName(initialize=true)` 时调 `Net.registerPacket(X::new)`（NewHorizon `newhorizon.NHRegister` static 块实测 16 次 invokestatic Net.registerPacket，参数是 INDY lambda Prov）。id 在 vanilla ~184 之后追加，**客户端/服务器 mod 集合与加载顺序必须一致才对得上 id**。
- 包体收发：write 用 TypeIO 序列化器逐参写；接收端 NetClient 分发到 `packet.handleClient()`。实测一个真实包类（AnnounceCallPacket）的 handleClient 仅 2 条指令（aload_0/getfield + invokestatic Menus.announce）——**Tier A 解释器即可执行**。

## 3. 方向 1：细粒度 API 垫片与反射模拟

**路径**：JS 端建 `java-shim/runtime/` 三层垫片表：
1. `jvm-object.ts`——JS 对象镜像（JavaClassMirror{name, statics, methods, fieldsLayout} + 实例 {}），`newInstance`/`getstatic`/`invokevirtual` 的统一入口；
2. `java-lang.ts`——java.lang.Object/String/StringBuilder/Math/System/Integer/Float 最小面（String 的 concat/length/valueOf/charAt/format、StringBuilder append/toString 是 Log/消息路径必备）；
3. `arc-mindustry-bridge.ts`——把**已有的** TS 模块（Events/Log/Time/Mathf/Sounds 的 JS 侧资产）按"Java 类名+方法描述符"挂进表；未覆盖类走"warnProxy 同款"降级（与 loader/index.ts 现有 JS mod 脚本垫层同一契约）。
反射模拟最小面：`Class.forName(name)` 返回镜像（对已知类）；`getDeclaredConstructor().newInstance()` → 解释器自身的 new 路径；`getMethod().invoke()` → 描述符查表调用。ContentParser 的反射路径在 JS 端由 content-parser.ts 的原生路径替代（已存在），真正的反射需求只剩 mod 自己写的 `Class.forName`（少见，Tier C）。

**工作量**：镜像内核 ~300 行 + java.lang ~250 行 + 桥表（覆盖 Tier A 用例的 arc/mindustry 面：Log/Events/Time/Sounds/Vars/ContentLoader 只读枚举/Seq-OrderedMap-迭代器 ~450 行）≈ **1000-1200 行，B3 一轮**。
**风险**：①字段语义漂移（用 java-fields-typed.json 校验字段名/类型）；②String/浮点格式（Mindustry 大量 float；JS number 双精度，需 `Math.fround` 收口处仅在序列化点，运算保持双精度差异可接受——与 JS 移植本体同一决策）；③返回 null vs undefined 传染。
**评级：高**（垫片是解释器的地基；无解释器则垫片只能喂 JS 脚本 mod，与现状无增量）。

## 4. 方向 3：字节码→JS —— 主攻候选

### 4.1 TeaVM（离线 AOT）
- 事实：TeaVM 是**构建期**编译器（Maven/Gradle 插件，maven 可达——本轮 curl repo1.maven.org 200 OK），把 JVM 字节码+**完整 classpath** 翻译成自带运行时的 JS。
- 用于 Mindustry mod 的问题：mod 引用 mindustry.*/arc.* 数千类 → TeaVM 必须连同游戏一起翻译，产物里的"游戏对象"与 TS 移植的游戏对象**是两套宇宙**，桥接 = 手写数千个类的适配器（比 W23-G 判定的"JVM-in-WASM+bridge"同量级）。浏览器运行期逐 mod 调 TeaVM 不可能（它本身是 Java 程序）。
- 唯一有意义的角落：构建期把**纯计算工具类**预编译为 JS 模块（build-assets.ts 管线可挂）——与"游戏 API 生效"目标无关。
- **评级：低（弃选，理由=架构性不兼容而非技术不可行）**。

### 4.2 极简 JVM 指令解释器（TS）
**指令面实测普查（本轮 javap 全量扫描）**：

| 语料 | 折叠后指令数 | 性质 |
|---|---|---|
| 官方 166 个 `*CallPacket` 类（网络层典型形态） | **17** | aload/getfield/getstatic/invokevirtual/invokestatic/putfield/iload/iconst/invokespecial/ireturn/return/ifne/goto/ifeq/ifnull/astore/checkcast |
| 本轮编译的测试 mod（init+Events.on+循环+浮点音效） | 27 | 上表 + new/dup/ldc/iadd/imul/iinc/if_icmpge/bipush/pop/fconst/getstatic + **invokedynamic** |
| BetaMindy 全库（667 类真实 mod） | **115** | 完整算术/数组/long/double/switch/异常 |
| Mindustry mod 包+CallPacket（190 类） | ~110 | 同上（含 monitorenter/lookupswitch/long 位运算） |

**invokedynamic 全普查（BetaMindy 1328 处）**：`LambdaMetafactory`(959：get/run/accept/applyAsDouble/compare/custom-SAM) + `StringConcatFactory.makeConcatWithConstants`(349)——**两种 bootstrap 覆盖 100% INDY 位点，无第三种**。两者都可从常量池 BootstrapMethods 静态合成（lambda→JS 闭包指向目标方法；concat→recipe 模板拼接），无需真的"运行时造类"。

**分级路线**：
- **Tier A（~35 指令，≈600-800 行）**：上表 17+27 指令 + 方法描述符解析 + Methodref 分发进垫片表 + INDY 两特例。能跑：`<init>`/`init()` 钩子、Log 输出、事件监听注册、算术回调、**网络包类全部方法**。**不能跑**：lambda 体（INDY 特例没实现时）、数组、switch、异常。
- **Tier B（+80 指令，累计 ~1800-2400 行）**：全 BetaMindy 指令面（数组 15/算术 30/转换 15/分支 15/装载存取 16/switch 2/异常表）。能跑：绝大多数真实 mod 的 init/loadContent/事件回调/自定义 BulletType 构造逻辑。**这是本轮 W27 的建议目标**。
- **Tier C（明确不做，诚实降级）**：monitorenter/exit（no-op 化可接受）、反射重用户、自定义 ClassLoader、线程、JNI、Kotlin 冷门 intrinsic（BetaMindy/NewHorizon 均为 javac 产物，无 Kotlin 检出）。

**PoC 已验证**：`agent-ctx/pipeline/W27-B1-poc-interpreter.ts`（110 行，含 class 解析）解析 ShimTestMod.class 的 tick Code 属性并执行 → `tick(3,2)=59`、`tick(10,5)=150` 双用例 PASS。解析途中踩过的坑已记录给 B2：①tag 15 MethodHandle 常量 3 字节；②istore_0..3 = 0x3b..0x3e（映射错位典型 bug）；③branch offset 是**相对指令起点**的有符号 s2（goto 回跳需符号扩展）。

**class 解析 v2 需求清单（对现有 class-scanner 的增量）**：Methodref(9/10/11)/NameAndType(12)/Integer(3)/Float(4)/Long(5)/Double(6) 常量解出 name+descriptor；field_info 全解析（getstatic/putfield 目标+实例字段表）；Code 属性（max_stack/max_locals/code/exception_table）；BootstrapMethods 属性（INDY 特例用）。估计 +250-350 行。

**风险**：①执行语义正确性（分支符号、浮点、运算溢出 |0）——靠"javap 反汇编对拍"单测固化（B2 造 10+ 方法对拍用例）；②垫片缺口即运行时炸弹——必须"缺类/缺方法→warn+跳过该钩子"（与 JS mod 脚本层同契约）；③667 类 mod 全解释的性能（Tier A 钩子只在 init 一次性跑，性能无关紧要；每帧回调需事后评估，W27 只验收 init/loadContent/事件一次）。
**评级：高（本轮已部分 PoC 化）**。

## 5. 方向 2：@Remote 网络包拦截与代理

**机制全解（§2 已给）**。JS 端插入点：
1. **收包**：`net-client.ts` 分发链尾部（L951-958 "unhandled bucket" 前）插一张可追加的 `Map<id, (data)=>void>` 动态注册表——由解释器执行 mod 包类的 `read/handled/handleClient` 生成 handler。
2. **发包**：仿 `sendChatMessage`（L1265）的工厂式发送函数 + 动态 id。
3. **id 语义**：JS 端 v160.8 固定表之后按 mod 注册顺序追加（与 Java 端 `packetProvs.size` 同语义）；跨端一致前提=服务器同装同序 mod（Java 端同样前提，非新增缺口）。
**前置依赖**：包类的 read/write/handled 是 Java 字节码 → **D3 Tier A 先行**（包类恰是 17 指令形态，是最好的第一个用例）。
**评级：中（价值面窄——普查显示社区 mod 用 @Remote 少：BetaMindy 0 处、NewHorizon 16 处、modtests 15 zip 0 处；但作为解释器的"网络通路"演示极具说服力，作 B4 stretch）**。

## 6. 选型建议与 B2/B3/B4 分工

**主攻：D3+D1 联合管线（"字节码解释器 + API 垫片桥"）**，D2 列为 B4 的 stretch 目标。
理由：①唯一能让"任意 Java mod 的 init/loadContent/事件回调"真实生效的路径；②指令面与 INDY 面已全部普查收敛、PoC 跑通；③全部资产（scanner/parser/字段矩阵/测试 mod/真实 mod/工具链）已备齐；④失败模式可控——逐钩子/逐指令降级，永不劣于 W23-G 的"整体不执行"现状。

| 代理 | 边界 | 交付物 |
|---|---|---|
| **B2 解释器内核** | class 解析 v2（scanner 增量）+ 指令机 Tier A→B + INDY 两特例 + 与垫片的调用协议（`resolveClass(name): ClassMirror` 回调注入）。**不碰 arc/mindustry 垫片内容**（注入桩即可测） | `java-shim/runtime/interpreter.ts`+`classfile.ts`（新文件，不改已有文件行为）；javap 对拍单测 ≥10 |
| **B3 垫片层** | java.lang 最小面 + arc/mindustry 桥表（Log/Events/Time/Sounds/Mathf/Strings/Seq/OrderedMap 迭代器/Vars/content 只读）+ 未覆盖类的 warnProxy 同款降级 | `java-shim/runtime/shims.ts`；字段表以 java-fields-typed.json 校验 |
| **B4 集成与验收** | loader/index.ts 接线（analyzeJavaMod 报告→解释器执行 init/loadContent，异常降级一句话）、ModsDialog 状态行、验收矩阵（ShimTestMod + BetaMindy init 的 Log 输出对拍 Java 端；@Remote 若有余力：动态注册表插入 net-client） | 端到端证据 + 更新 W23-G 矩阵为分级降级 |

**统一执行契约（给三个代理的公共规则）**：解释器永不抛出逃逸（每钩子 try/catch → 记入 degradations）；未实现指令/未覆盖类/未覆盖方法→计数并降级该钩子，资源加载路径绝不受影响；所有新代码落 `src/game/mods/loader/java-shim/runtime/`，不修改既有文件语义（index.ts 仅追加调用点）。

## 7. 目标用例（最简"Java 逻辑生效"样本）

**首要样本 A：ShimTestMod（本轮编译，`agent-ctx/pipeline/W27-B1-testmod/` + `/tmp/w27b1/testmod.zip`）**
- mod.json：`{"name":"ShimTest","main":"shimtest.ShimTestMod","minGameVersion":"135"}`，1 个类，Java 8 字节码。
- 主类 `shimtest.ShimTestMod extends mindustry.mod.Mod`，覆写 `init()`（Log.info + `Events.on(ClientLoadEvent, lambda 计数++)`）与 `loadContent()`。
- **最简生效用例**：①`init()` 执行 → 控制台出现 "ShimTest mod initialized"（经 arc.util.Log 垫片）；②`tick(3,2)=59`（纯算术，PoC 已过）；③"方块放置时播放音效"对应 `onPlace()`：`counter++ + Log.info + Sounds.click.play(1.0f)`（new/invokespecial/putfield/getstatic→垫片 Sound 播放）。
- 指令需求 27 个 + INDY 1 处 —— **Tier A 全覆盖**，是 B2 的 day-1 用例。

**首要样本 B：BetaMindy v2.01（真实社区 mod，`agent-ctx/modtests/betamindy.jar`，18MB/667 类/Java 17）**
- mod.json `main: "betamindy.BetaMindy"`；现有 java-shim 已识别：extendsMod=true，hooks=init+loadContent，0 损坏类。
- 其 `init()` 实测字节码：ScoreLib 静态初始化 + `Vars.content.items()` 迭代打分表 Log 输出（含 invokedynamic makeConcatWithConstants）。
- **最简生效用例**：`init()` 前半段执行 → 控制台出现 "Scores:" / "  - Items:"（Java 端行为一致）；迭代器 + OrderedMap 垫片到位后每个 item 打一行分值。验收=与 Java 桌面端 Log 输出对拍。
- @Remote：0 处（普查结论），故该 mod 不验证方向 2。

**方向 2 专用样本：NewHorizon 2.3.0（`agent-ctx/modtests/newhorizon.jar`，1676 类）**
- `newhorizon.NHRegister` static 块 16 次 `Net.registerPacket(X::new)`；`LongInfoMessageCallPacket` 有完整 write/read/handled/handleClient。
- 最简生效用例（stretch）：mod 加载 → NHRegister static 块执行 → JS 端动态包表 +16 项；收到包 id → 解释器执行 handleClient → 长消息 UI。

**诚实披露**：modtests 原有 15 个 zip 均**为源码树快照、无 .class**（gloomistry 声明 main 但未编译）；本轮从 GitHub releases 补齐两个真实编译 jar（下载命令已验证可用，dl.sh 同网络）。

## 8. API 垫片最小接口清单（B2 协议 / B3 实现底稿）

```ts
// 调用协议（B2 依赖注入，B3 实现）
interface ClassMirror {
  name: string;                       // "arc/util/Log"
  isShim: true;
  getStatic(field: string): unknown;
  setStatic(field: string, v: unknown): void;
  newInstance(args: unknown[]): JvmObject;          // <init> 经解释器
  invokeStatic(method: string, desc: string, args: unknown[]): unknown;
  lookupVirtual(obj: JvmObject, method: string, desc: string):
    ((args: unknown[]) => unknown) | null;         // 解释器 invokevirtual 反查
  isInstance(v: unknown): boolean;
}
type JvmObject = { __class: ClassMirror; f: Record<string, unknown> };  // 实例字段桶
resolveClass(internalName: string): ClassMirror | null;  // 未覆盖→null→降级计数
```

**Tier A 用例所需的类面（B3 第一批，全部走已有 TS 资产或薄封装）**：
- `java/lang/Object`（toString 默认；equals 引用等），
- `java/lang/String`（静态valueOf/concat；实例 length/charAt/toString/equals/hashCode——**JS string 直接映射**，mirror 识别 desc 里 Ljava/lang/String; 原样传 JS string），
- `java/lang/StringBuilder`（append/toString），
- `java/lang/Integer|Float|Boolean`（valueOf/toString/intValue/floatValue），`java/lang/Math`（abs/max/min/sqrt/pow/sin/cos/random），
- `java/lang/System`（out.println → console），
- `java/util/Iterator`（hasNext/next 垫在 Seq 上），
- `arc/util/Log`（info/warn/err/debug(Object) → 已有 Log 模块），`arc/util/Time`，`arc/util/Strings`（capitalize 等最小），
- `arc/Events`（on/run/fire → 已有 Events 模块；EventType 类名→事件类映射已有 eventShim 雏形），
- `arc/struct/Seq|OrderedMap|ObjectMap`（size/get/put/containsKey/iterator/each——薄包装 Array/Map），
- `arc/func/Prov|Cons|Cons2|Runnable`（INDY lambda 的 SAM 目标类型，直接 JS function），
- `arc/audio/Sound`（play(float) → JS 端 audio 模块），`mindustry/gen/Sounds`（静态字段名→Sound 垫片），
- `mindustry/Vars`（Proxy：content/player/state/net——只读枚举先满足，未知成员 warnProxy），
- `mindustry/core/ContentLoader`（items()/liquids()/blocks()/units() → TS Blocks/Items/Liquids 列表包装成 Seq），
- `mindustry/mod/Mod`（基类镜像：init/loadContent 空实现——mod 主类继承链顶端），
- `mindustry/game/EventType`（$ClientLoadEvent 等类常量 → eventShim）。
- 描述符语义表：`V/Z/C/B/S/I/J/F/D/L...;/[...` 的解析放 B2（invoke 参数按 desc 装配/拆箱）。

## 9. 证据与资产清单

| 文件 | 内容 |
|---|---|
| `agent-ctx/pipeline/W27-B1-RESEARCH.md` | 本报告 |
| `agent-ctx/pipeline/W27-B1-poc-interpreter.ts` | 110 行解释器 PoC（tick 双用例 PASS） |
| `agent-ctx/pipeline/W27-B1-testmod/shimtest/ShimTestMod.{java,class}` | 本轮 javac 编译的最小真实 mod（源码+字节码） |
| `agent-ctx/modtests/betamindy.jar` / `newhorizon.jar` | 真实编译 Java mod（新增样本；dl: GitHub releases v2.01 / v2.3.0） |
| `/tmp/w27b1/` | 工作区：jarclasses/（官方 190 类抽样）、bm-all/ nh-all/（全量反汇编语料）、testmod.zip、scan-{test,betamindy}.ts（现有 shim 驱动脚本） |
| 工具链 | javac/javap: `/tmp/jdk-21.0.13.1+2/bin/`；classpath: `/home/z/server-release-v160.8.jar`；网络可达 repo1.maven.org（TeaVM 可拉但不采用） |

## 10. 风险与边界（诚实条款）

1. 解释器不是 JVM：不宣称运行"任意"Java mod；验收口径是**指定钩子在垫片覆盖面内逐条生效**。
2. 垫片覆盖面 = Tier A 类清单（§8）；列表外引用→钩子降级（计 degradations，UI 可见），资源加载永不受影响。
3. monitorenter/exit、线程、反射重用户、custom ClassLoader、Kotlin intrinsic = Tier C 明示不做。
4. @Remote 动态包 id 跨端一致依赖服务器同 mod 集合（Java 端同此约束）；JS 端 vanilla 服务器场景下 mod 包不启用。
5. 本轮未改任何 src/ 文件（javac/zip 产物均在 agent-ctx 与 /tmp）。

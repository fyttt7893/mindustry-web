# W27-B2 PROGRESS — Java 反射垫片（java.lang.Class / java.lang.reflect）

Task ID: W27-B2 · P1 · 流水线第 2 站（细粒度 API 垫片与反射模拟）· 预算 ≤100 轮

## 心跳

- **15:05 开工**：读现有资产（java-shim.ts / class-scanner.ts / mod-meta-matrix.ts / loader/index.ts / content-parser.ts / core/content.ts / world/block.ts / type/types.ts）+ Java 参考（Mods.java L1189-1204、Mod.java、ContentLoader.java、ClientLauncher.java L243、Content.java L20-23、MappableContent.java L10-13、Block.java/Item.java/Liquid.java 字段行号）。W27-B1-RESEARCH.md 当时未就绪 → 以任务书为准。
- **15:28 reflect.ts 落地**（~1170 行）：JavaClassRegistry + JavaClass/JavaConstructor/JavaMethod/JavaField + JDK 异常族 + 构造链模型（cons.super(...) 单后备对象）+ 静态区/clinit + isAssignableFrom/isInstance + setMethodBody/setConstructorBody/setBodyProvider（B4 缝）。
- **15:35 mod-bridge.ts 落地**（~430 行）：10 个 Mindustry 内建类（Object/Content/MappableContent/UnlockableContent/ContentList/Block/Item/Liquid/Mod/Plugin，字段带 Java 行号）+ 原生 ctor 桥（content.handle(new Block(transformName)) 复现 Content ctor 自注册）+ instantiateModMain（L1189-1204 等价）+ invokeHook 三态合同 + __javaReflect 探针。loader/index.ts 最小接线（import + re-export）。
- **15:37 PoC 首跑 24/26**：两处修复——① super() 进 abstract 超类应合法（Java 语义，只有叶子 new 抽象类才禁）；② 实例字段默认值在 <init> 后补种（`private int x = 42` 语义）。
- **15:40 PoC 26/26 PASS**：`shim-test-regen-wall` 反射注册进真 ContentLoader（id 447），含真字节码骨架（v160.8 server jar 的 Call.class）→ JavaMethodBodyPendingError 诚实桥。modtests 15 zip 全无 .class（B1 报告证实）→ 改用 w18a5 jarx 真 class 文件。
- **15:45 自查**：`bunx tsc --noEmit -p tsconfig.check.json` = 0 错（B4 并行的 class-reader/jvm-interpreter 中间态错误随后自行修复，最终全树 0）；`bun run lint` = 0 错。
- **15:50 交叉验证**：发现 B5 六级套件（Level D/E/F）已直接消费本站 reflect.ts + mod-bridge.ts 并全绿（L3 15/15、L3.5 8/8，真实 javac-21 PoC mod）；B1 研究报告已出（forName initialize=true 语义与本站 clinit 模型一致）。
- **15:55 文档**：agent-ctx/pipeline/W27-B2-API-SHIM.md（API 清单 + Java 语义对照 + 浏览器探针步骤，§7 序列已 bun 镜像验证：probe-x id 447 / toString 'probe-x' / count 448）。

## 关键决策记录

1. 反射 API 面按任务书最小面 + JDK 对齐；异常用 JDK 同名类（InvocationTargetException 保留 cause）。
2. 构造模型：一次分配 + cons.super(...) 链 = Java 单实例语义；内建根构造器 = 原生桥（真 port Block/Item/Liquid + content.handle）。
3. `loadPostRegisterContent` 在 v160.8 不存在 → 实钩子面 init/loadContent（+可选 packSprites/命令注册），invokeHook 通用名入口。
4. 与 B4 解耦：JvmClassLike 纯结构类型（不 import class-reader，in-flight 文件不会传染本站 tsc）+ setBodyProvider 挂入点 + importJvmClass 全量签名导入。
5. 未动 B3/B4/B5 任何文件；loader/index.ts 仅 +12 行接线。

## 状态：完成（PoC 26/26、tsc/lint 双 0、文档三件套就位）

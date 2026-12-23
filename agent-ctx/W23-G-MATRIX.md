# W23-G — Java Mod 兼容性矩阵报告

垫片实现: src/game/mods/loader/java-shim/ (java-shim.ts 227 行 + class-scanner.ts 217 行 + mod-meta-matrix.ts 262 行)
加载集成: src/game/mods/loader/index.ts L219-227 (Java 逻辑 mod 的 analyzeJavaMod + 明确降级 Log.warn)

## 兼容性矩阵

| Mod 类型 | 检测方法 | 资源加载 | Java 逻辑 | 处理行为 |
|---|---|---|---|---|
| 纯资源 JSON mod | mod.json 无 main/java 字段 | ✅ sprites/bundles/sounds/content 全量 | 无逻辑 | 正常加载 |
| Java 逻辑 mod | mod.json main 字段 + .class 文件(CAFEBABE) | ✅ 全量加载(跨平台数据) | ❌ 不可执行 | **明确降级报告**(绝不静默失败) |
| 混合型 | main + content JSON 并存 | ✅ | ❌ | 资源生效 + 逻辑降级提示 |
| 版本不兼容 | minGameVersion > port base | ❌ 拒绝 | — | 明确报错 "requires game version X+" |

## Java 逻辑降级报告内容(class-scanner 实测)

对每个 Java mod 的 .class 字节码:
1. CAFEBABE 魔数验证 + class 文件版本解析(Java 8/17/21 编译目标)
2. 常量池扫描: 主类名、超类、引用的 arc/mindustry API 包清单
3. 报告三条降级说明(实测输出, AutoRun mod):
   - "Main class autorun.AutoRunMod (built with Java 21) extends mindustry.mod.Mod, overrides: init — its JVM bytecode will NOT run on the web port."
   - "Referenced game API packages (not available in JS): arc/Application, arc/Core, arc/Events, arc/Settings, arc/files, arc/struct, arc/util, mindustry/Vars, …"
   - "Resources (sprites / bundles / sounds / content JSON) ARE loaded normally; only JVM logic is skipped."

## 为什么 Java 字节码无法在浏览器执行(平台事实)

- 浏览器无 JVM;Java 反射/类加载模型与 JS 模块系统不兼容
- 社区 mod 大量使用反射注册 content、Java 集合/线程
- 完整方案需嵌入 JVM 模拟层(如 CheerpJ/Doppio 级别工程),当前选择诚实降级

## 实测记录

- 测试 mod: /home/z/mindustry-ref/xvfb/AutoRun-mod-v1608.jar(真实 javac 编译的 Mod 子类,含 init 逻辑)
- 加载路径: globalThis.__modsDebug.importZipBytes → initMods → getLoadStates
- 实测输出: javaShim.classCount=1, degradations=3(见上), 版本 gate: minGameVersion 160 > port base 159.7 → 正确拒绝
- 降版本重打(minGameVersion 135)后: 同样 classCount=1 + 3 条降级说明

## mod.json 字段矩阵(ModMeta.java 全字段对照)

META_FIELD_MATRIX(mod-meta-matrix.ts): name/displayName/author/description/version/minGameVersion/main/java/hidden/repo/dependencies 等全部字段——对照 /home/z/mindustry-ref/mindustry/core/src/mindustry/mod/ModMeta.java 逐字段解析

# W27-B2 — Java 反射垫片（java.lang.Class / java.lang.reflect）API 清单与验收

Task ID: W27-B2 · P1 · 流水线第 2 站：细粒度 API 垫片与反射模拟实现
日期: 2026-12-23 · 状态: **完成**（PoC 26/26 PASS；tsc/lint 双 0；B5 六级套件 L3/L3.5 已交叉验证）

---

## 0. 摘要（5 句）

1. 新增 `src/game/mods/loader/java-shim/reflect.ts`（~1170 行）：`JavaClassRegistry`（模拟 JVM 元空间：字段/方法签名/构造器/注解/静态区）+ `JavaClass/JavaConstructor/JavaMethod/JavaField` 四个 java.lang.reflect 镜像 + JDK 异常族 1:1（ClassNotFoundException/NoSuchMethodException/NoSuchFieldException/InstantiationException/IllegalAccessException/InvocationTargetException）。
2. 新增 `java-shim/mod-bridge.ts`（~430 行）：Mindustry 内建类表（java.lang.Object → mindustry.ctype.Content/MappableContent/UnlockableContent → mindustry.world.Block/mindustry.type.Item/Liquid → mindustry.mod.Mod/Plugin）带**原生构造器桥**——`new Block(n)` + `content.handle(...)` 复现 Java 自注册链（Content.java L20-23 + MappableContent.java L10-13）；以及 `instantiateModMain()`（Mods.java L1189-1204 的 JS 等价路径）。
3. 对接点：`invokeHook('loadContent'|'init')` 按照真实时序（Mods.java L839-844 的 currentMod 前缀包裹、ClientLauncher.java L243 的 init 时机）；钩子体三态合同 `JavaHookOutcome{invoked,pending,returned,error}`——**pending=true 是 B4 解释器未接线时的诚实降级**，绝不静默 no-op。
4. B4/B5 集成缝已备齐并已被消费：`registry.setBodyProvider(...)`（B4 解释器挂入点）、`registry.importJvmClass(JvmClassLike)`（结构化接收 B4 class-reader 的全量解析产物——真描述符签名/构造器/字段类型/静态常量）、`setMethodBody/setConstructorBody`（显式 JS 声明驱动）。B5 的 Level D/E/F 已用真实 javac-21 字节码跑通本 API（15/15 + 8/8）。
5. PoC：`/tmp/w27-ops/scripts/poc-reflect.ts`（bun 可跑）——反射"注册"自定义 Block `shim-test-regen-wall`（id=447，紧接 447 个原版方块），size/category/health 经 `Field.set` 写入，`content.getByName` 命中，**26/26 检查 PASS**。

---

## 1. 文件与角色

| 文件 | 行数 | 角色 |
|---|---|---|
| `src/game/mods/loader/java-shim/reflect.ts` | ~1170 | 反射内核（纯：只依赖 class-scanner 的类型，零游戏依赖） |
| `src/game/mods/loader/java-shim/mod-bridge.ts` | ~430 | Mindustry 类表 + 原生构造器桥 + mod 主类生命周期 |
| `src/game/mods/loader/index.ts` | +12 | 接线：import mod-bridge（挂 `__javaReflect` 探针）+ 公共 API re-export |

并存文件（并行站产物，互不改动）：`class-reader.ts`/`jvm-interpreter.ts`（B4）、`class-scanner.ts`/`java-shim.ts`/`mod-meta-matrix.ts`（W23-G 原有）。

---

## 2. API 清单（对齐 JDK 语义 + Java 参考行号）

### 2.1 reflect.ts — `JavaClassRegistry`（模拟 JVM）

```ts
const registry = new JavaClassRegistry();
registry.define(input: JavaClassMetaInput): JavaClassMeta      // 声明一个类（define 覆盖 skeleton）
registry.defineAll(inputs)                                     // 批量（ContentList 风格）
registry.has(name) / meta(name) / lookup(name)                 // 查表
registry.forName(name, initialize=true): JavaClass             // Class.forName，未知名抛 ClassNotFoundException
registry.classChain(name): string[]                           // 叶→根超类链
registry.interfaceClosure(name): string[]                       // 传递闭包接口集
registry.setCurrentMod({name, internalName}) / getCurrentMod()  // ContentLoader.currentMod（L180-182）
registry.transformName(name)                                   // ContentLoader.transformName（L184-185）→ '<internal>-<name>'
registry.newInstance(name, args): object                        // 完整 <init> 链构造 + 盖章
registry.importScan(scan: ClassScan): boolean                  // W23-G scanner 骨架导入（方法名级，不覆盖 define）
registry.importScans(scans): number
registry.importJvmClass(jvm: JvmClassLike): boolean             // B4 class-reader 全量导入（真签名/构造器/字段）
registry.importJvmClasses(jvms): number
registry.setMethodBody(cls, name, paramTypes, body)            // 显式 JS 声明驱动（方法体）
registry.setConstructorBody(cls, paramTypes, body)              // 显式 JS 声明驱动（<init> 体）
registry.setBodyProvider(provider)                              // ★B4 挂入点：body 缺失时回调取体
registry.getStaticValue/setStaticValue                          // 静态区读写
registry.ensureInitialized(name)                               // clinit：静态字段 initializer + staticInit 钩子，一次
registry.instanceClassName(obj) / instanceOf(obj, name)        // 盖章查询（isInstance 后端）
```

### 2.2 reflect.ts — java.lang.Class / reflect 三剑客

| JS API | JDK 对应 | 语义要点 |
|---|---|---|
| `JavaClass.forName(name, init=true, loader=null, registry)` | `Class.forName(name, initialize, loader)`（Mods.java L1191 用法） | initialize=true 触发 clinit（静态 initializer 依声明序求值 + staticInit 钩子，只跑一次） |
| `cls.getName()/getSimpleName()/toString()` | 同名 | toString = `class foo.Bar` / `interface foo.Bar` |
| `cls.getSuperclass()/getInterfaces()/isInterface()/isAbstract()` | 同名 | abstract ⇒ newInstance 抛 InstantiationException |
| `cls.isAssignableFrom(other)` / `cls.isInstance(obj)` | 同名 | 超类链 + 接口闭包 |
| `cls.getDeclaredFields()/getDeclaredField(n)` | 同名 | 仅本类，任意可见性 |
| `cls.getFields()/getField(n)` | 同名 | public 含继承（沿链）；非 public 命中抛 IllegalAccessException |
| `cls.getDeclaredMethods()/getDeclaredMethod(n, ...pt)` | 同名 | 仅本类 |
| `cls.getMethods()/getMethod(n, ...pt)` | 同名 | public 含继承+接口，叶子覆盖遮蔽超类同名 |
| `cls.getConstructor(...pt)/getDeclaredConstructor(...pt)` | 同名 | ctor 不继承：只查本类；getConstructor 限 public（Mods.java L1204 用的 getDeclaredConstructor） |
| `ctor.newInstance(...args)` | Constructor.newInstance | 完整 <init> 链：叶子体 `cons.super(...)` 递归跑超类构造于**同一**后备对象 |
| `cls.newInstance()` | Class#newInstance | public 无参 ctor 便捷式 |
| `method.invoke(obj, ...args)` | Method.invoke | 静态法忽略 obj；null 接收者抛 NPE 型错误；体缺 → `JavaMethodBodyPendingError`；体内异常包 `InvocationTargetException`（.cause 保留）；private 需 setAccessible(true) |
| `field.get(obj)/field.set(obj, v)` | Field.get/set | 静态字段忽略 obj（读写 registry 静态区）；final 写需 setAccessible(true)；private 读写需 setAccessible(true)；实例字段直读写后备对象属性 |
| `field/ctor/method.setAccessible(flag)` | 同名 | 返回 this 可链式 |

类型参数接受 FQCN（`'java.lang.String'`）与 java.lang 简名别名（`'String'`→`'java.lang.String'`），基元用 `'int'/'float'/'boolean'/'char'…`。

### 2.3 构造模型（Java 一次分配语义）

- 每个 `newInstance` 只有一次后备对象分配：根原生构造器**返回**分配物（如 `mindustry.world.Block.<init>` 返回 `content.handle(new Block(prefixedName))`），子类体 `const self = cons.super(args)` 后挂字段再返回 self；双重分配抛错（Java 不可能）。
- 隐式构造器（JLS 8.8.9）：无 `<init>` 声明的类自动获得 public 无参 `super()` 体。
- 实例字段默认值：`<init>` 后按声明补种（`private int secret = 42;` 语义），body 已写的值不覆盖。

### 2.4 mod-bridge.ts — Mindustry 生命周期桥

```ts
defineBuiltinClasses(registry): string[]   // 10 个内建类（见 §3），幂等可重复调用
instantiateModMain(
  source: { name, main, internalName? },   // mod.hjson 的 name + main
  opts: { registry?, classScans?: ClassScan[] }
): ModMainHandle                           // L1189-1204 等价路径
handle.invokeHook(hook): JavaHookOutcome    // { hook, invoked, pending, returned, error }
handle.{ source, internalName, mainClass, mainClassEntry, registry, cls, instance }
```

钩子时序（与 Java 一致）：
- `loadContent`：invokeHook 内先 `setCurrentMod`（ContentLoader.setCurrentMod + transformName 前缀）→ invoke → finally 复位（Mods.java L839-844 / L830-832）。
- `init`：不包 currentMod（ClientLauncher.java L243 `mods.eachClass(Mod::init)`，客户端加载完成时）。
- **任务书提到的 `loadPostRegisterContent` 钩子在 Mindustry v160.8 Mod.java 中不存在**（实际钩子面 = init/loadContent/packSprites/registerServerCommands/registerClientCommands，Mod.java L21-41）；`invokeHook(name)` 是通用名入口，B5/B4 约定的任何后续钩子名可直接驱动。

### 2.5 异常族（1:1 JDK 名）

`ClassNotFoundException` `NoSuchMethodException` `NoSuchFieldException` `InstantiationException` `IllegalAccessException` `InvocationTargetException(cause)` —— 全部继承 `JavaReflectError`；另有本站特有的 `JavaMethodBodyPendingError`（体缺失的诚实合同）。

---

## 3. 内建类表（mod-bridge defineBuiltinClasses）

| 类 | 超类 | 构造器（原生桥） | 字段元数据（Java 行号） |
|---|---|---|---|
| `java.lang.Object` | — | `() => ({})` | — |
| `mindustry.ctype.Content` | Object（abstract） | — | id(L14) removed(L18) |
| `mindustry.ctype.MappableContent` | Content（abstract） | — | name(final, L8) |
| `mindustry.ctype.UnlockableContent` | MappableContent（abstract） | — | localizedName(UnlockableContent.java L30) alwaysUnlocked |
| `mindustry.ctype.ContentList` | 接口 | — | load()（≤v7 兼容条目，v160.8 已移除） |
| `mindustry.world.Block` | UnlockableContent | `(String name)` → `content.handle(new Block(transformName(n)))` | health(L193) armor(L195) size(L218) sizeOffset(L222) squareSprite(L162) teamPassable(L118) requirements(L361) category(L363) buildVisibility(L367) deconstructThreshold(L371) |
| `mindustry.type.Item` | UnlockableContent | `(String)`/`(String, Color)`（Item.java L51/L56） | color(L19) explosiveness(L22) flammability(L24) radioactivity(L26) charge(L28) hardness(L30) cost(L35) buildable(L48) hidden(L49) |
| `mindustry.type.Liquid` | UnlockableContent | `(String, Color)`/`(String)`（Liquid.java L72/L78） | gas(L28) color(L30) temperature(L40) heatCapacity(L42) viscosity(L44) blockReactive(L48) |
| `mindustry.mod.Mod` | Object（abstract） | 无参 `() => ({})` | init(L21-23) loadContent(L26-28) packSprites(L31) registerServerCommands(L36) registerClientCommands(L41) 全部 no-op 体（Java 默认实现） |
| `mindustry.mod.Plugin` | Mod | 无参 | 隐式 ctor |

`defineBuiltinClasses(defaultJavaRegistry)` 在模块加载时执行一次（纯元数据+闭包，零构造副作用）。

---

## 4. 用法示例

### 4.1 反射注册一个 Block（Java mod 逻辑的 JS 镜像）

```ts
import { JavaClass, JavaClassRegistry } from '@/game/mods/loader/java-shim/reflect';
import { defineBuiltinClasses, instantiateModMain } from '@/game/mods/loader/java-shim/mod-bridge';

const registry = new JavaClassRegistry();
defineBuiltinClasses(registry);

// 模拟 mod 的 .class 声明（显式 JS 声明驱动；B4 接线后可换成字节码体）
registry.define({
  name: 'shimtest.ShimTestBlock',
  superClass: 'mindustry.world.Block',
  fields: [{ name: 'tier', type: 'int', defaultValue: 2 }],
  constructors: [{
    parameterTypes: ['java.lang.String'],
    body: (args, cons) => { const self = cons.super(String(args[0])); (self as any).tier = 2; return self; },
  }],
});
registry.define({
  name: 'shimtest.ShimTestMod', superClass: 'mindustry.mod.Mod',
  methods: [{
    name: 'loadContent', returnType: 'void',
    body: () => {
      const cls = JavaClass.forName('shimtest.ShimTestBlock', true, null, registry);
      const block = cls.getConstructor('java.lang.String').newInstance('regen-wall');
      cls.getField('size').set(block, 3);          // Block.java L218
      cls.getField('category').set(block, Category.defense); // L363
      cls.getField('health').set(block, 900);     // L193
    },
  }],
});

// mod.hjson main → forName → newInstance → 钩子（Mods.java L1189-1204）
const mod = instantiateModMain({ name: 'Shim Test', main: 'shimtest.ShimTestMod' }, { registry });
mod.invokeHook('loadContent');   // → Block 'shim-test-regen-wall' 自注册进 content
mod.invokeHook('init');
content.getByName(ContentType.block, 'shim-test-regen-wall'); // → 命中
```

### 4.2 B4 解释器接线（三行合同）

```ts
// B4 的 class-reader 全量解析 → 真签名骨架（ctor 可用、体 pending）
registry.importJvmClasses(parsedJvmClasses);
// B4 解释器供给体（对每个 pending 方法按 (类, 方法) 返回执行闭包）
registry.setBodyProvider((cls, method) => interpret(cls.name, method) /* or null → pending */);
// 之后 Method.invoke / invokeHook 自动走解释器；返回值直接桥出
```

### 4.3 扫描骨架（W23-G scanner → 观察 + 诚实 pending）

```ts
registry.importScan(tryScanClassFile(bytes, path));      // forName 可用、方法名可枚举
registry.forName('poc.ModMain').getDeclaredMethod('loadContent').invoke({}) // → JavaMethodBodyPendingError（诚实）
```

---

## 5. 与 Java 语义的对照表（差异点诚实标注）

| 语义点 | Java（行号） | 本垫片 | 差异 |
|---|---|---|---|
| 主类加载 | Mods.java L1189-1204（loadJar→forName→getDeclaredCtor().newInstance→(Mod)强转） | `instantiateModMain` 同链，(Mod) 强转 = 链含 mindustry.mod.Mod 否则抛错 | jar 内类由 scans/define/importJvmClasses 提供 |
| forName 初始化 | JDK forName(name,true,loader)；B1 报告强调 initialize=true 是 static 块执行时机（@Remote 注册等） | ensureInitialized：静态 initializer+staticInit 钩子一次 | 字节码 static 块体由 B4 clinit 执行（集成阶段） |
| 内容自注册 | Content ctor L20-23（id+handleContent）+ MappableContent L10-13（transformName+handleMappableContent） | Block/Item/Liquid 原生 <init>：`content.handle(new X(transformName(n)))` | port ContentLoader 等价（getByName/handle/ID 分配一致） |
| 名字前缀 | ContentLoader.transformName L184-185（currentMod.name+'-'+name；LoadedMod.name=内部名 L1250） | registry.transformName 同式（internalName 前缀） | 与 content-parser.ts 现行约定一致 |
| loadContent 时序 | Mods.java L839-844（setCurrentMod 包裹）+ L830-832 finally 复位 | invokeHook('loadContent') 同包裹 | — |
| init 时序 | ClientLauncher.java L243（client load 完成，eachClass(Mod::init)） | invokeHook('init')（调用方在对应时点调） | boot 自动接线 = B5 留的 L5 步骤 |
| ctor 继承 | 构造器不继承 | getConstructor/getDeclaredConstructor 只查本类 | — |
| private/final 访问 | IllegalAccessException（未 setAccessible） | 同名异常，同条件 | static final 写在 setAccessible 后允许（Java 记录类外通常可行；文档化宽松） |
| 体异常包装 | InvocationTargetException（cause 保留） | 同 | — |
| NPE | Method.invoke null 接收者 → NPE | JavaReflectError('java.lang.NullPointerException: …') | — |
| pending 体 | （Java 不存在此态） | JavaMethodBodyPendingError + invokeHook{pending:true} | 本站诚实合同（W23-G 口径） |

---

## 6. PoC 验收（代码级，bun）

```bash
cd /home/z/my-project && bun /tmp/w27-ops/scripts/poc-reflect.ts
```

26/26 检查点全绿（节选）：
- `[3] instantiateModMain: meta.main → forName → getDeclaredConstructor().newInstance()` ✓
- `loadContent/init invoked` ✓（钩子体真实执行）
- `content.getByName(block,'shim-test-regen-wall')` ✓ / `block.id = 447` ✓ / `count 447→448` ✓
- `Field.set 生效（size=3, category=defense, health=900）` ✓
- `private get → IllegalAccessException` ✓ / `setAccessible 后 = 42` ✓ / `static get/set(null)` ✓
- `Method.invoke 桥接返回值` ✓ / `isAssignableFrom/isInstance` ✓ / `ClassNotFoundException` ✓ / `InvocationTargetException(cause)` ✓
- `[7] 真字节码`（v160.8 server jar 的 mindustry/gen/Call.class）`forName ✓，invoke → JavaMethodBodyPendingError` ✓（诚实 pending 桥）

交叉验证（B5 六级套件，真实 javac-21 mod）：
- Level D（reflect 显式 JS 体全链）：15/15 PASS
- Level F（mod-bridge 官方 API + pending 合同）：8/8 PASS

---

## 7. 主控浏览器验收步骤（游戏内 console 探针）

前置：dev :3000 已带新代码（Fast Refresh 已生效或刷新页面一次）。`__javaReflect` 由 `loader/index.ts` import `java-shim/mod-bridge` 时挂上（与 `__modsDebug`/`__mindustryBundle` 同模式）。

```js
// 1. 垫片存活 + 内建类表
__javaReflect.forName('mindustry.world.Block').getName()      // "mindustry.world.Block"
__javaReflect.forName('mindustry.mod.Mod').isAbstract()        // true
__javaReflect.defaultRegistry.debugSummary().classes.length   // ≥10

// 2. forName + newInstance + ContentLoader 接受（自定义类需先 define；
//    浏览器现场声明示例——等价于加载一个"显式 JS 声明"的 mod）
const R = __javaReflect.defaultRegistry;
R.define({ name: 'probe.TestBlock', superClass: 'mindustry.world.Block',
  constructors: [{ parameterTypes: ['java.lang.String'],
    body: (a, c) => c.super(String(a[0])) }] });
R.setCurrentMod({ name: 'probe', internalName: 'probe' });
const cls = __javaReflect.forName('probe.TestBlock');
const b = cls.getConstructor('java.lang.String').newInstance('x');  // content.handle 自注册
R.setCurrentMod(null);
__game.content.getByName(1, 'probe-x')                     // → Block 实例（ContentType.block=1）
b.size = 2; b.health = 300;
__game.content.count(1)                                    // 方块总数 +1（448）

// 3. 反射读回
cls.getField('size').get(b)          // 2
cls.getMethod('toString').invoke(b) // 'probe-x'（MappableContent.toString）

// 4. 诚实 pending（真 mod 类未接线时的行为）
__javaReflect.defaultRegistry.debugSummary()   // initialized 列表可观
```

验收判据：步骤 1-3 全部返回预期值；console 无新错误。（§7 步骤已用 bun 镜像验证：probe1/1b/1c = `mindustry.world.Block`/`true`/`10`，probe2 = `true, id 447`，probe3 = `2 / 'probe-x'`，probe4 = `448`。）完整 Java mod（字节码体）跑通 = B5 报告的 L5 合体接线（initMods 内 instantiateModMain + setBodyProvider→B4），不在本站范围。

---

## 8. 已知边界（诚实清单）

1. **字段元数据是诊断子集**（Block ~11 个 Java 字段带行号，非全 .java 面）；Field.get/set 只覆盖已声明字段。
2. 静态 final 的写放宽（setAccessible 后允许）——JDK 严格度未完全复刻。
3. 数组类型（`[Ljava/lang/String;`）在 descriptorTypeName 保留原样字符串，不做数组语义。
4. importScan 骨架看不到 ctor 签名 → 构造不可用（须 importJvmClass/define）；这是 scanner 的事实边界。
5. float/long 精度 = JS number（与移植本体同决策，B1 §3 已背书）。
6. `getConstructor` 的参数匹配 exact 优先、arity 兜底宽松（Java 会抛 NoSuchMethod 的类型不匹配场景不致命——诊断风格取舍）。

## 9. 下游集成清单（给 B3/B4/B5/主控）

- B4：`registry.setBodyProvider` + `importJvmClasses(JvmClassLike[])`（结构化接口已就位，无需 import 本站模块——JvmClassLike 是纯结构形状）；建议 B4 给 class-reader 补类级 access_flags 以激活 isInterface/abstract 判定。
- B5：L5 合体桥 = initMods 中 `instantiateModMain(fullMeta, {classScans})` + `registry.setBodyProvider(B4)`；Level E 的 JvmHost 绑定即参考实现。
- 主控：浏览器验收见 §7；完整链验收步骤在 W27-B5-POC-MOD.md §4。

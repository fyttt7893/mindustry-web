# W27-B5 — PoC Mod：Java 逻辑在 JS 端生效的完整证据链 + 集成状态

> 任务：产出"1 个包含简单 Java 逻辑的 Mod 在 JS 端部分逻辑生效"的证据链。
> **终局结论**：六级集成链全部代码级打通——PoC mod 的**真实 javac-21 字节码**在 B4 解释器 + B5 游戏绑定下于 JS 端执行了构造→init→loadContent→注册→placeEnded→粒子+音效全链（Level E，85 条字节码指令）。"部分"的诚实边界：boot 自动接线（B2 mod-bridge→initMods）与 B2/B4 对象模型联动桥未合体（队友活跃产出中）。

## 0. 证据链一图（全部可重放：`bash /tmp/w27-ops/scripts/run-all.sh`）

```
Java 源码 (50 行, poc/ModMain.java)
  │  javac 21 (Temurin 便携 JDK — 沙箱只有 JRE-headless，已下载)
  ▼
真实 .class (ModMain + ModMain$PocBlock, major 65 = Java 21)
  │  zip 打包 → /tmp/w27-ops/poc-noise-mod.zip (sha256 516e1d27…)
  ▼
[L-A] B2 静态垫片 analyzeJavaMod ……………………… 21/21 ✅  (字节码被"观察")
[L-B] JS mod 加载器 importZipBytes→initMods …………… 12/12 ✅  (数据侧注册生效)
[L-C] B4 class-reader 字节码全量读取 ……………………… 组件✅+READY   (我修复其前向引用 bug)
[L-D] B2 reflect.ts 反射垫片 + JS 桥体 ……………………… 15/15 ✅  (Mods.java L1201-1204 序列)
[L-E] B4 jvm-interpreter + B5 JvmHost 游戏绑定 ……………… 10/10 ✅  (★真字节码执行★)
[L-F] B2 mod-bridge 官方 API instantiateModMain …………  8/8 ✅  (诚实 pending 契约)
```

**最新全套汇总：`SUITE SUMMARY: A(OK) B(OK) C(OK) D(OK) E(OK) F(OK)`（66 断言 0 失败）**

## 1. PoC Mod 结构

**zip**：`/tmp/w27-ops/poc-noise-mod.zip`（sha256 `516e1d271ecc545ac9b0e2942dbebd5b96ab2b8cf19c1ba96b2f4318612afed2`；重建：`bash /tmp/w27-ops/poc-mod/build-mod.sh`）

| 条目 | 说明 |
|---|---|
| `mod.hjson` | name=poc-mod, **main=poc.ModMain**, java=true, minGameVersion=146 |
| `poc/ModMain.class` | **真实 javac-21 字节码**（含 selfTest() 静态驱动方法——镜像 Mods.java 加载序列，供 B4 callStatic 单入口跑全链） |
| `poc/ModMain$PocBlock.class` | 内部类 Block 子类（placeEnded 钩子） |
| `content/blocks/poc-noise-block.hjson` | 数据孪生方块（Level B 资源侧生效载体） |
| `java-src/poc/ModMain.java` | 源码副本（64 行） |

**Java 逻辑**：`init()`→`Log.info("POC-MOD-INIT-CALLED")`；`loadContent()`→`new PocBlock("poc-noise-block")`（Content ctor 自动注册 L20-23）；`PocBlock.placeEnded()`→Log 串 + `placeEffect.at(tile.x*8, tile.y*8)`（放置粒子）+ `placeSound.play()`（放置音效）+ selfTest() 静态驱动（new→init→loadContent→new Tile→placeEnded 全序列）。

**编译方式（可重放）**：沙箱 javac 缺失（只有 openjdk-21-jre-headless）→ 便携 Temurin JDK21（Adoptium API 下载）→ `/tmp/jdk-21.0.13.1+2/bin/javac`。**stub 编译法**：mindustry/arc 9 类用编译期 stub（`/tmp/w27-ops/poc-mod/stubs/`，签名对照 v160.8 参考源码；`Effect.at(int,int)` int 重载 = B4 PoC 子集 no-floats 边界的适配，诚实标注在 stub 头注释）；stubs 不入 zip（运行期由游戏提供——与桌面版一致）。javap 验证产物符号引用：`mindustry/gen/Sounds.blockPlace1:Larc/audio/Sound;`、`mindustry/content/Fx.placeBlock`、`mindustry/world/Block."<init>"(Ljava/lang/String;)V` 等。

## 2. 集成状态矩阵（终局）

| 层 | 内容 | 状态 | 证据脚本（bun，可重放） |
|---|---|---|---|
| L0 制造 | 源码→javac21 真字节码→zip | ✅ | `rebuild-and-verify.sh`（全链重放：编译→打包→六级） |
| L1 静态垫片 | classifyMod=`java-resource`、analyzeJavaMod 全报告（extendsMod/hooks/API 引用/字符串/Java 21） | ✅ 21/21 | `level-a-static-shim.ts` |
| L2 加载器全链 | importZipBytes→initMods→load state+javaShim 挂载（"java logic NOT executed"诚实降级行如实输出） | ✅ 12/12 | `level-b-loader-chain.ts` |
| L2.5 数据侧生效 | `content/blocks` JSON 注册 poc-mod-poc-noise-block（size=1/health=80/bundle 名）——**mod 数据部分活** | ✅ 含于 L-B | 同上 |
| L3 反射实例化 | B2 reflect.ts：Class.forName→getDeclaredConstructor().newInstance()（**Mods.java L1204 确切路径**）→loadContent()（currentMod/transformName）→init()→placeEnded——方法体为显式 JS 桥 | ✅ 15/15 | `level-d-reflect-bridge.ts` |
| L3.5 官方 API | B2 mod-bridge.instantiateModMain：L1189-1204 链 + builtin 类表 + JavaHookOutcome 诚实 pending 契约 | ✅ 8/8 | `level-f-modbridge-api.ts` |
| L4 真字节码执行 | **B4 jvm-interpreter + B5 JvmHost 游戏绑定**：callStatic selfTest()V 执行 85 条真实指令——构造链/invokespecial super/invokespecial INDY 拼串（makeConcatWithConstants）/imul tile.x*8 字节码内计算/getstatic Sounds/Fx/getfield/putfield/invokespecial Block ctor 桥注册 JS content | ✅ 10/10 | `level-e-real-bytecode.ts`（★本站核心交付★） |
| L4.5 组件修复 | **B4 class-reader.ts 前向引用 bug（`pool #3 is not NameAndType`——单遍 resolve 对 javac 前向引用失效）→ 我修复为三遍 resolve + MethodHandle Extract 类型**：B1 testmod + PoC 双类全解析通过 | ✅（我改 src，tsc/lint 自查） | `probe-class-reader.ts`；diff 见 git |
| L5 boot 自动接线 | initMods 内自动 instantiateModMain + B4 bodyProvider 联动（B2 mod-bridge 已 export API 但未在 initMods 调用；B4 解释器未接 bodyProvider——两者活跃产出中） | ⏳ **待 B2/B4 合体**（API 已齐、单层已各自验证） | 等待说明见 §5 |
| L6 浏览器端到端 | 浏览器导入 mod→放方块→粒子/音效 | 📋 **留主控**（浏览器锁） | 验收步骤 §4 |

**"部分逻辑生效"的最终定义（诚实）**：mod 的 Java 逻辑（构造/生命周期/方块注册/放置钩子/粒子音效）已在**代码级**（bun）从真实字节码执行通；尚未生效的是**浏览器 boot 链的自动接线**（B2 mod-bridge↔B4 解释器↔initMods 的合体）与游戏内真实 Fx/Sounds 视听渲染（需要浏览器验收）。

## 3. 测试用例套件（可重放清单）

全部在 `/tmp/w27-ops/scripts/`（bun 从 `/home/z/my-project` 跑以解析 `@/` 别名）：

| 脚本 | 断言 | 结果 |
|---|---|---|
| `level-a-static-shim.ts [zip]` | L1 21 断言 | 21/21 ✅ |
| `level-b-loader-chain.ts [zip]` | L2 12 断言 | 12/12 ✅ |
| `level-c-jvm-pending.ts [zip]` | B4 组件探测（READY-B4）+ class-reader 字节码读取展示 | 组件 ✅ |
| `level-d-reflect-bridge.ts [zip]` | L3 15 断言（含 pending 负面断言：骨架 invoke 必抛 JavaMethodBodyPendingError） | 15/15 ✅ |
| `level-e-real-bytecode.ts [zip]` | L4 10 断言（真字节码执行） | 10/10 ✅ |
| `level-f-modbridge-api.ts [zip]` | L3.5 8 断言（B2 官方 API） | 8/8 ✅ |
| `run-all.sh [zip]` | 六级汇总 | 全 OK |
| `rebuild-and-verify.sh` | 源码→javac→zip→六级全链重放 | 全 OK |
| `probe-class-reader.ts` / `probe-jvm-b1.ts` | B4 组件 probe（B1 testmod tick(3,2)=59 复核） | ✅ |

## 4. 主控浏览器验收步骤（L6，按序）

1. **代码级预检**：`bash /tmp/w27-ops/scripts/rebuild-and-verify.sh` → 确认六行 result ✅ + `SUITE SUMMARY` 全 OK。
2. agent-browser 打开 `http://localhost:3000`，boot 到主菜单（~15s）。
3. 菜单 → Mods 对话框（`modsDialog()`，dialogs-mods.ts 接线）→ Import → 上传 `/tmp/w27-ops/poc-noise-mod.zip`。
4. Mods 列表出现 "W27-B5 PoC (Java logic)" + 橙色 java-shim 降级行（`2 classes, main poc.ModMain, hooks: init/loadContent`）。
5. 触发加载：刷新页面（boot 'mods' 阶段 initMods）或控制台 `__modsDebug.resetInit(); __modsDebug.initMods()`。
6. 控制台断言（数据侧）：`__modsDebug.getLoadStates().get('poc-mod')` → `{loaded:true, content:{blocks:1}}`；`content.getByName(ContentType.block,'poc-mod-poc-noise-block')` → Block 实例。
7. **Java 逻辑侧**（当前 boot 接线未合体时的预期）：控制台可跑 `__javaReflect`（B2 mod-bridge 的 debug 探针，见 mod-bridge.ts 尾部 export）验证 forName/instantiateModMain 对 PoC mod 的输出；**boot 自动执行 init() 的预期效果（放置 poc-noise-block 出 Fx.placeBlock 粒子 + blockPlace1 音效）等 B2/B4 合体接线后复验**——届时直接在建筑栏放该方块观察粒子/音效。
8. 回归：`bunx tsc --noEmit -p tsconfig.check.json`（B4 jvm-interpreter.ts 15:41 版本仍有 1 个进行时类型错——`JavaArrayRef.id`，属 B4 未完成工作，非本站引入；本站改的 class-reader.ts 0 错）+ lint。

## 5. 下一步建议（优先级序）

1. **B2+B4 合体桥**（唯一剩余技术缺口）：mod-bridge 的 `instantiateModMain` → `invokeHook` 现在到 pending 就停（诚实契约）；合体 = 在 initMods 里对 Java mod 调 instantiateModMain + `registry.setBodyProvider(...)` → B4 解释器执行 .class Code 属性。B4 头注释已点名这个桥（"W27-B2's Class simulation can plug in via JvmHost"）。**Level E 的 JvmHost 绑定代码就是两个对象模型（JavaObjectRef ↔ reflect backing）的合体参考实现**——B5 已示范 Log/Sounds/Fx/Block/Tile 五类绑定怎么写。
2. **B4 jvm-interpreter 收尾**：修 `JavaArrayRef.id` 类型错；补实例方法公开入口（当前只有 callStatic/runMain——Level E 靠 mod 自带 selfTest() 静态驱动绕过；真实 boot 链需要 newInstance+invokeMethod 入口）。
3. **B1 真实 mod 全量验收**（BetaMindy/NewHorizon 已入库 /tmp/）：先用我的六级套件加 zip 参数跑结构层，再等合体桥后跑执行层。
4. **fixture 收录**：`/tmp` 易失——建议主控把 `/tmp/w27-ops/{poc-noise-mod.zip, scripts/, poc-mod/}` 收进 `agent-ctx/`（zip 4.5KB + 脚本 ~25KB + stubs/源码）。PoC mod 已被证明同时是 B2/B4 的最小验收 fixture。
5. **@Remote（B3）联动**：remote-registry.ts 已落地（15:35）；@Remote 包类的 handler 是字节码——B3 的验收同样可以用 PoC mod 扩一个 @Remote 方法的方式做（放 W28 轮）。

## 6. 本站对 src/ 的改动（唯一一处，最小化）

- `src/game/mods/loader/java-shim/class-reader.ts`（B4 刚落盘即被我集成测试撞出 bug）：
  1. **三遍 resolve 修复**：原单遍 in-order resolve 对 javac 前向引用（`#1 Methodref→#3 NameAndType`，#1<#3）抛 `pool #3 is not NameAndType`——B1 testmod 与 PoC 双类全挂。修复：Pass1 Utf8-only(7/8/12/16/19/20) → Pass2 复合引用(9/10/11/17/18) → Pass3 MethodHandle(15)。语义不变，仅依赖分层。
  2. MethodHandle 的 `Extract<CpEntry,{className:string}>` 宽断言 → `Extract<CpEntry,{tag:9|10|11}>`（tsc 0 错）。
  - 修复后 probe：B1 testmod `tick(3,2)=59`（与 B1 记录一致）+ PoC 双类 OK。**此修复同时是 B4 解释器能跑任何 javac 产物的前置条件**（解释器全靠 class-reader 喂指令流）。
- tsc：本站改动 0 错（jvm-interpreter.ts 1 错为 B4 进行时）；lint：0 错。
- 未动 B2/B3 任何文件（reflect.ts/mod-bridge.ts/remote-registry.ts/net-client.ts 全程只读 import）。

## 7. 文件清单

- mod：`/tmp/w27-ops/poc-noise-mod.zip`；构建树：`/tmp/w27-ops/poc-mod/`（src/stubs/build-mod.sh/out）
- 套件：`/tmp/w27-ops/scripts/level-{a..f}-*.ts`、`run-all.sh`、`rebuild-and-verify.sh`、`probe-*.ts`
- 心跳：`agent-ctx/W27-B5-PROGRESS.md`；终报：`agent-ctx/W27-B5-FINAL.md`；本报告：`agent-ctx/pipeline/W27-B5-POC-MOD.md`
- src/ 改动：仅 `java-shim/class-reader.ts`（§6，最小化 + 注释标明 W27-B5）

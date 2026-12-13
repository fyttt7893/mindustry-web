# W22-J2 进度 — Java mod API 垫片（实验性）

**任务**: Issue 7（部分）—— Java mod API 垫片，使简单 Java mod 能加载不崩溃。
**状态**: ✅ 完成（lint ✓ / typecheck ✓ / bun 冒烟 ✓ / J1 冒烟 65 断言 ✓）

## Java 查证（v146 ref，类/方法/行号）

| 项 | 查证结果 |
|---|---|
| `mindustry/mod/Mod.java` | L8 `public abstract class Mod`；钩子：L11-13 `getConfigFolder()`、L16-18 `getConfig()`、L21-23 `init()`、L26-28 `loadContent()`（"Called on clientside mods"）、L31-33 `packSprites(MultiPacker)`、L36-38/L41-43 `registerServer/ClientCommands`。**勘误**：任务描述里的 "init/lastSec/module 钩子" —— Mod.java **没有** lastSec/module 钩子（那是 mindustry.core.Module 体系，与 Mod 无关） |
| `mindustry/mod/Plugin.java` | L3 `public abstract class Plugin extends Mod`（always hidden） |
| `Mods.java` loadMod | L1163-1164 android 用 `classes.dex`；**L1165** main 类 zip 路径 `mainClass.replace('.', '/') + ".class"`；L1173-1181 main 类仅当 `(mainFile.exists() \|\| meta.java) && enabled && Version.isAtLeast(...)` 才初始化；L1183-1185 iOS 直接抛 "Java class mods are not supported on iOS"（web port 同属无 JVM 桶，但资源仍加载） |
| `Mods.java` L836-843 | `loadContent()`：class mod 的 `main.loadContent()` 先于 JSON content 文件夹（`content.setCurrentMod(mod)` L840-841） |
| `LoadedMod.isJava()` | **L1280-1282**：`meta.java \|\| main != null \|\| meta.main != null` |
| `ModMeta`（Mods.java L1390-1417） | `main`/`java` 等字段（`java`="technically optional, but highly recommended"） |
| `world/Block.java` | L43 `public class Block extends UnlockableContent implements Senseable`；L447 `public Block(String name)` |
| `type/Item.java` | L18 同 header；L51 `Item(String name, Color color)`、L56 `Item(String)` |
| `ctype/UnlockableContent.java` | L87 `public UnlockableContent(String name)` |
| `mindustry.ctype.ContentList` | **v146 ref 树中不存在**（mindustry/ctype 仅 Content/ContentType/MappableContent/UnlockableContent）。v146 class mod 经 `content.setCurrentMod` + 构造器注册（Mods.java L840-842）。标记 TODO(j2)：接 class 转译前需对 v7 ref 再查证 |

## JS 端修改

| 文件 | 内容 |
|---|---|
| `src/game/mods/loader/java-shim.ts`（新增，~430 行） | ① **常量池扫描器** `scanClassFile`（JVMS §4.4：魔数校验、tag 1 Utf8 / 3,4 / 5,6 双槽 / 7 Class→Utf8 解析 / 8,16,19,20 / 9-12,17,18 / 15；任意结构偏差 → null 优雅跳过）+ `scanJavaClasses`（聚合：this/super 类名、打印字面量、contentHints `^[a-z][a-z0-9_-]{1,62}$`）。字面量过滤：descriptor `();/[]'`、JVM 属性名 noise、不可打印；上限 512/256/128。② **API 垫片面**：`JavaModStub`（Mod.java L8-44 全钩子 no-op + once-log）、`ShimItem`（Item L51/L56 ctor 记录不注册）、`ShimBlock`（Block L447 同理）、`CommandHandlerStub`/`MultiPackerStub`/`FiStub`、`javaShimRegistry`（reset）。③ `JAVA_SHIM_NOTE` + `javaShimNotes()` 降级报告 |
| `src/game/mods/loader/index.ts` | doInitMods：删除旧的 "Java class mods are not supported" 跳过分支 → 版本门先于 java 判定（Java L1177 对 class init 同样要求 Version.isAtLeast）→ `detectJavaMod(archive, verified)`（**复用 J1 接口**）→ 资源阶段照常（content/bundles/sprites/sounds）→ java 时：`scanJavaClasses` + `javaShimNotes` → `recordLoadState({loaded:true, error:null, notes})` + 日志行；脚本对 class mod 不执行（Java 的 Scripts/ClassLoader 二分）。java-shim 符号从 index 再导出 |
| `src/game/mods/loader/mod-store.ts` | `ModLoadState` 增加 `notes?: string[]`（非致命降级说明，区别于 scarlet error） |
| `src/game/mods/loader/mods-dialog.ts` | ModRow 增加 `notes`；列表行 + showMod 详情以 `[orange]`（非 scarlet）逐条展示垫片说明 |
| `agent-ctx/w22-j2-smoke.ts` | bun 冒烟：手写 zip writer（STORED+CRC32）+ 手写 .class（合法常量池：this=`com/test/TestMod`、super=`mindustry/mod/Mod`、字面量 test-ore/Test Ore Display/()V/Code/Lcom/foo/Bar;） |

## Java mod 降级矩阵

| 情形 | 行为 |
|---|---|
| manifest `java:true` 或 `main` 有值 | 检测为 java mod（含 J1 的 .class 宽松扫描 / classes.dex 无关——desktop 路径不查 dex） |
| jar 只带资源（content/ JSON、sprites、bundles、sounds）+ .class | **资源全量经 J1 loader 载入**（item/block/liquid/bullet 注册 + 贴图 + bundle 覆盖 + 音效清单）；class 常量池静态扫描出元数据（主类/父类/内容名 hints）→ mod 列表展示；**逻辑 0 执行**，notes/日志注明 "Java code mod: resources loaded, logic skipped (experimental)" |
| jar 只有 .class（无 content/） | 资源阶段空载；扫描元数据照常展示；不崩溃 |
| .class 损坏/无法解析 | 计入 unreadable，跳过该文件，不影响 mod 其余部分 |
| minGameVersion > 端口基线 | 与 JS mod 同样拒绝（requires game version X+）；<146 时 J1 的 legacy 警告进 notes（不拒绝） |
| scripts/*.js + java mod | 脚本不执行（Java 语义：class mod 走 ClassLoader 不走 Scripts） |
| 未来 .class→TS 转译 | 垫片已提供 `JavaModStub`/`ShimItem`/`ShimBlock`/`CommandHandlerStub`/`MultiPackerStub` 空实现面（签名全部带 Java 行号），转译层可替换 no-op 为真实现 |

## API 垫片清单（java-shim.ts，供转译层使用）

- `JavaModStub`: init/loadContent/packSprites/registerServerCommands/registerClientCommands/getConfigFolder/getConfig（Mod.java L11-43）
- `ShimItem(name, color?)` → registry.items（Item.java L51/L56）
- `ShimBlock(name)` → registry.blocks（Block.java L447）
- `CommandHandlerStub.register(name, params, runner)`；`MultiPackerStub.has/get(page, name)`；`FiStub { path, exists:false }`
- `javaShimRegistry` { mods, items, blocks, configPaths, reset() } — 记录型，永不触真实 ContentLoader

## 验收证据

- `bun run lint` ✓（EXIT 0）、`bun run typecheck` ✓（EXIT 0）
- `bun run agent-ctx/w22-j2-smoke.ts` → **SMOKE PASS**：检测/扫描器/过滤器（descriptor+JVM noise 排除）/坏 .class→null/registry no-op/端到端（state.loaded=true、error=null、notes 含规定日志行、1 item 资源注册、0 errors）
- `bun run agent-ctx/tmp-w22j1/jar-smoke.ts`（J1 的 65 断言对共享树跑通，证明 J1/J2 接口合流无回归）

## 协作记录（J1↔J2 同波次并发）

- J1 在 content-parser.ts 落了 `detectJavaMod(archive, manifest)` + `JavaModInfo` + sounds/manifest 扩展；J2 撤销了自己的同名检测器，**改为复用 J1 接口**（java-shim.ts 只保留扫描器/垫片/notes）。
- mod-store 的 `manifestFromStored`（J1）被 J2 的 index.ts/mods-dialog.ts 复用（修复 ModManifest 新增字段的构造）。
- index.ts 由两代理交错编辑后合流（J1 补 registerModSounds/legacyVersionWarning 于 J2 的 java 分支周围）——以双冒烟通过为准。

## 待办 / 未完成

- [ ] ContentList：需对 v7 ref 查证后再决定垫片是否补 `ShimContentList`（v146 无此类）
- [ ] classes.dex 不在 web 检测路径（desktop 语义；J1 的 detectJavaMod 亦不含）——移动端打包的 mod 若 zip 内仅 dex 无 .class 将被当资源 mod 处理（可接受的实验性偏差，已记录）
- [ ] 常量池扫描器不解析 MUTF-8 的 0xC0 0x80 特例（按 UTF-8 宽容解码，展示用途足够）
- [ ] 未来：class→TS 转译器（Issue 7 后续）接 javaShimRegistry

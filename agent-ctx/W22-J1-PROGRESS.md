# W22-J1 进度 — Issue 7（部分）：Java .jar mod 的读取与资源提取（实验性）

状态：**完成**（jar 读取 + ModMeta 对齐 + 资源提取 + .class 检测 + UI 显示 + bun 冒烟 65 断言全绿 + lint/tsc 全绿）

## 1. Java 源码查证（/home/z/mindustry-ref/mindustry，实测 v160.8 checkout）

### 1.1 jar 加载流程 — `core/src/mindustry/mod/Mods.java`
- `metaFiles` L36: `{"mod.json", "mod.hjson", "plugin.json", "plugin.hjson"}`（内容 mod 用 mod.*；plugin.* 是插件）。
- `loadMod(Fi sourceFile, overwrite, initialize)` **L1107-1239**：
  - L1112 `new ZipFi(sourceFile)` — **jar 与 zip 走完全同一条 ZipFi 路径**（jar 就是 zip 容器）；`resolveRoot` 处理 GitHub zipball 外层目录。
  - L1114 `findMeta(zip)` → L1116-1119 无 meta ⇒ `ModLoadException("Invalid file: No mod.json found.")`。
  - L1121-1123：`camelized = name.replace(" ","")`；**默认主类** `mainClass = meta.main == null ? camelized.toLowerCase() + "." + camelized + "Mod" : meta.main`；`baseName = name.toLowerCase().replace(" ","-")`（= internalName）。
  - L1165-1171：主类文件路径 `(mainClass.replace('.','/') + ".class")`（Android 用 `classes.dex`）。
  - L1175-1183：Java 代码初始化门槛 `(mainFile.exists() || meta.java) && enabled && Version.isAtLeast(meta.minGameVersion) && getMinMajor() >= minJavaModGameVersion && !blacklisted && !skipModCode && initialize`。
  - L1189 `platform.loadJar(...)` + L1191 `Class.forName` — **网页端口不执行**（等价于 iOS 分支 L1185-1187 抛异常，但我们加载其余资源）。
  - L1215-1220：version 截断到第一行。
- `LoadedMod.isJava()` **L1280-1282**：`meta.java || main != null || meta.main != null`。
- `isSupported()` L1313-1321：`isOutdated() || isBlacklisted()` → false，否则 `Version.isAtLeast(minGameVersion)`；`isOutdated()` L1329-1331：`getMinMajor() < (isJava() ? minJavaModGameVersion : minModGameVersion) && !legacyCompatible`。
- **Vars.java** L53 `minModGameVersion = 136`、L55 `minJavaModGameVersion = 154`。

### 1.2 ModMeta 字段表 — `Mods.java` `public static class ModMeta` **L1411-1483**
| Java 字段（行号） | 默认 | JS 移植（manifest.ts） |
|---|---|---|
| name L1413 | —（必填） | `name`（stripColors） |
| internalName L1415 | cleanup() 派生 | `internalName` = lowercase + 空格→'-' |
| minGameVersion L1417 | `"0"` | `minGameVersion` |
| displayName/author/description/subtitle/version/main/repo L1418 | null | 同名可空字段 |
| dependencies L1419 | 空 Seq | `dependencies` |
| softDependencies L1420 | 空 Seq | `softDependencies`（**本轮补齐**） |
| hidden L1422 | false | `hidden` |
| java L1424 | false | `java` |
| iosCompatible L1426 | false | （未移植——网页端口无 iOS 语义） |
| texturescale L1428 | 1.0f | `texturescale`（**本轮补齐**，advisory） |
| pregenerated L1430 | false | `pregenerated`（**本轮补齐**） |
| contentOrder L1432 | null | （未移植——内容排序超范围） |
| legacyCompatible L1434 | false | `legacyCompatible`（**本轮补齐**） |
- `cleanup()` **L1446-1455**：stripColors name/displayName/author/description/subtitle、displayName 缺省=name、version 缺省="0"、subtitle 去换行、internalName 小写。
- `getMinMajor()` L1457-1461。`isBlacklisted()` L1437-1439。

### 1.3 资源加载（sprites / bundles / sounds）
- **sprites**：`repack()` L168-181 扫 `mod.root.child("sprites")` 与 `sprites-override` 的 `.png`；`packSprites()` **L384-426**：region 命名 L388-412 —— baseName（去扩展名、首个 '.' 截断），`fullName = mod.name + "-" + baseName`（除非 category 前缀已含 mod 名）；`getPage()` L446-453 按 path 分页。→ 端口已有 `registerModSprites`（atlas regionmap 注入，W21-A9），jar 复用同一函数。
- **bundles**：`buildFiles()` **L638-664**：`bundles/` 下 `bundle*` + `.properties`，按 locale 名分组，`PropertiesUtils.load` 进 bundle 链（可覆盖 vanilla 键）。→ 端口已有 `applyModBundles`，jar 复用。
- **sounds**：`specialFolders` L48 **不含** "sounds" ⇒ buildFiles L630-635 把 sounds/ 文件加入 FileTree；`FileTree.loadSound` **L56-71** 按无扩展名懒加载，`getAudioPath` L94-101 **.ogg 优先于 .mp3**；v160.8 另有 `mod/data/DataAssetType.java` L12 `sound("sounds", Seq.with("mp3","ogg"))`。→ 本轮新增 `registerModSounds`（清单 + 最佳努力 WebAudio 解码；播放 stub）。

## 2. JS 修改清单（src/game/mods/loader/）

- **manifest.ts**：`ModManifest` 补齐 ModMeta 字段（repo/softDependencies/texturescale/pregenerated/legacyCompatible）；新增 `minMajorOf()`、`LEGACY_VERSION_WARN = 146`、`legacyVersionWarning()`（minGameVersion < 146 ⇒ 警告不拒绝——对应任务规格；Java 的 136/154 “outdated” 分级见上文，列表仍显示）。
- **content-parser.ts**：`ContentParseResult.sounds: string[]` 清单字段；`soundEntriesByName()`（ogg>mp3 同名去重）；`registerModSounds()`（浏览器经 `arc/audio` `decodeSoundBytes` 解码入 `getModSounds()` 注册表，bun 只清单）；`detectJavaMod(archive, manifest)` + `JavaModInfo`（Java loadMod L1121-1123/L1165/L1175-1176 + isJava L1280-1282 + W22-J1 宽松 .class 扫描）；parseModContent 增加 sounds 清单。
- **arc/audio/audio.ts**：导出 `decodeSoundBytes(bytes)`（decodeAudio 的公开字节版，供 zip 内 ogg/mp3 解码）。
- **mod-store.ts**：`importZipBytes` 用 `detectJavaMod` ⇒ `StoredMod.java = manifest.java || .class/.dex 检出`；新增 `manifestFromStored()`；`ModLoadState`（含 J2 并行加入的 `notes?`）承载 shim/legacy 注记。
- **index.ts**：initMods 载入流加入 `await registerModSounds(...)`；`legacyVersionWarning(verified)` 注入 notes（java 分支 unshift / 普通分支 notes）；log 行加 sounds 数 + 警告；manifest 字面量替换为 `manifestFromStored`。
- **mods-dialog.ts**：行内 `[orange](Java)[]` 徽标（stored.java）；contentCounts 追加 `Nsnd`；showMod 增加 “Java mod (experimental) — resources loaded, class code not executed” 行。**.jar 显示无需结构改动**（与 .zip 同容器、`mod.fileName` 展示 .jar；文件选择器 accept 早已是 `.zip,.jar` L90，对应 Java FileChooser.open("zip","jar") ModsDialog.java L157）。

### 与 W22-J2（并行代理）的协同
J2 在本任务进行期间创建了 `java-shim.ts`（常量池扫描/shim stub 类/JAVA_SHIM_NOTE）并接入 index.ts/mods-dialog（notes 橙色显示）；J1 的 `detectJavaMod`/`manifestFromStored` 被 J2 复用为公共入口（java-shim.ts L7 注释引用 J1）。工作树最终合流：`detectJavaMod`（content-parser.ts）为唯一实现，`tsc`/`bun` 冒烟在合流后全绿。`.class` 字节码不执行（Java iOS 分支同款平台限制，但资源照载）。

## 3. 验收自证

- **测试 jar**：`agent-ctx/tmp-w22j1/test-java-mod.jar`（zip -r 打包）：`mod.json`（name "Test Java Mod"、minGameVersion "136"、repo/softDependencies/texturescale 2.0、无 java/main 字段）+ `sprites/test.png`（真实 8×8 PNG）+ `icon.png` + `bundles/bundle.properties`（2 键；Java 仅装载 `bundle*.properties`，故用 bundle.properties 而非 test.properties）+ `sounds/test.ogg`（OggS magic）+ `content/items/testore.json` + `testjavamod/TestJavaModMod.class`（CAFEBABE 魔数，命名=Java 默认派生 `<camelized-lower>.<Camelized>Mod`，注意 **Mod 后缀叠加是 Java 本义**）+ `META-INF/MANIFEST.MF` + `META-INF/_aux.class`。
- **冒烟脚本**：`agent-ctx/tmp-w22j1/jar-smoke.ts`（bun，boot-order import 序铁律同 W21-A9）。结果：**65/65 断言通过**：
  - jar==zip 容器（9 文件条目、无 zipball 外层）；ModMeta 16 字段断言（含 repo/softDependencies/texturescale/pregenerated/legacyCompatible）；
  - `detectJavaMod`：java=true、mainClass=`testjavamod.TestJavaModMod`、mainClassFile 命中、classFiles=2；控制 zip（无 .class）java=false；
  - 资源：items=1（`content.getByName('test-java-mod-testore')` 命中、color ff00ff）、sprites=1（headless 计数）、sounds 清单 `['test']`、bundle 键 2 个且 `bundle.get('mod.testjava.greeting')` 可查；
  - `importZipBytes`：`StoredMod.java=true`、fileName='test-java-mod.jar'；
  - `initMods()`：loaded=true、error=null、notes 含 JAVA_SHIM_NOTE + legacy 警告、（“Java 是拒绝”的旧行为已移除）；
  - `legacyVersionWarning`："targets game version 136 (< 146)…"，`isSupported` 仍 true（警告不拒绝）；146 档无警告。
- **加载日志样例**：`loaded 'Test Java Mod' 1.4: targets game version 136 (< 146) — may be incompatible with this build; Java code mod: resources loaded, logic skipped (experimental); 2 class files scanned, main: testjavamod.TestJavaModMod`。
- **lint**：`bun run lint` ✅ 零输出；`bunx tsc --noEmit -p tsconfig.check.json` ✅ 零错误（合流 J2 改动后复跑）。
- **mod 列表 UI**：无需结构性改动即可显示 .jar（同 zip 容器路径）；本轮补 `(Java)` 橙色徽标 + `Nsnd` 计数 + 详情页 “Java mod (experimental)” 行；notes（shim/legacy 警告）以橙色行显示（J2 的 notes 机制）。

## 4. 未完成 / 待办

- sounds 播放 stub（解码后的 AudioBuffer 注册表 `getModSounds()` 已就绪，播放接入留给后续波/J2 桥）。
- sprites-override 文件夹（Java L170/L395-397 警告覆盖不存在 region）未实现（W21 范围即如此，jar 同样适用）。
- `texturescale`/`pregenerated`/`contentOrder`/`iosCompatible` 为 advisory 字段，未参与行为。
- 浏览器端（真实 GL）下的 jar 精灵注入未做像素级验证（headless 冒烟只验证计数路径）；建议后续浏览器验收波用本测试 jar 走一次 UI 导入。

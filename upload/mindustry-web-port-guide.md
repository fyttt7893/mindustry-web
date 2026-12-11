# Mindustry Web 移植完整指南

- 目标：把 Mindustry 159.7（tag v159.7, commit c9686eb5）移植到浏览器 Web。
- 约束：**不使用 CheerpJ / TeaVM**（即不用 JVM-in-WASM、不用 bytecode→JS 转译）；**不改造网络层**（联机功能可省略）。
- 结论先行：**游戏本体（`mindustry.core`）不需要迁移**，一行都不用改；真正的工程量在"为 Arc 补一个 Web 平台后端"。
- 依据：本地完整源码（Mindustry core 807 文件 / 约 18 万行；Arc arc-core 384 文件 / 8.5 万行）。

---

## 0. 为什么本体不用迁移（架构证据）

Arc 是 Mindustry 依赖的引擎库，负责所有平台相关能力；Mindustry 通过 `Platform` 接口与 `ClientLauncher` 基类把平台差异全部隔离，core 与具体后端零耦合：

- `mindustry.core` 对 `arc.backend`（具体平台实现）引用数 **0**；对 `mindustry.desktop/ios/android`、`arc.discord`、`steamworks` 引用数 **0**。
  Source: `源码和示例/Mindustry/core/src`（`grep -rln "arc.backend"` = 0）
- 平台差异收敛在两个地方：
  - `Platform` 接口，约 25 个 `default` 方法（`getNet`/`getUUID`/`createScripts`/`shareFile`/`showFileChooser`/`inviteFriends`/`updateRPC` 等），多数有默认实现。
    Source: `源码和示例/Mindustry/core/src/mindustry/core/Platform.java:20-119`
  - `ClientLauncher`：`abstract class ClientLauncher extends ApplicationCore implements Platform`。
    Source: `源码和示例/Mindustry/core/src/mindustry/ClientLauncher.java:31`
- 桌面端 `DesktopLauncher` 只有 526 行，职责仅是 **解析启动参数 + `new SdlApplication(...)`**；服务端同理只 `new HeadlessApplication(...)`。
  Source: `源码和示例/Mindustry/desktop/src/mindustry/desktop/DesktopLauncher.java:53`；`server/src/mindustry/server/ServerLauncher.java:35`
- Arc 的 `Application` 接口早已预留 `isWeb()` 与 `ApplicationType.web`。
  Source: `源码和示例/Arc/arc-core/src/arc/Application.java:58`

**含义**：写一个新 `WebLauncher extends ClientLauncher` + 一个 Arc Web 后端，把 `Core.app / Core.files / Core.graphics / Core.input / Core.audio / Core.gl` 挂到 Web 实现即可。SDL 后端正是这样一次性接线，Web 后端照抄这套结构。

---

## 1. 必须实现的 Arc 后端模块（Web）

参照桌面 `backend-sdl` 的接线方式（`SdlApplication` 构造器逐个赋值 `Core.*`）：

Source: `源码和示例/Arc/backends/backend-sdl/src/arc/backend/sdl/SdlApplication.java:33-56`

```
Core.app      = this;               // WebApplication
Core.files    = new WebFiles();     // IndexedDB 实现 Fi
Core.graphics = new WebGraphics();  // WebGL 封装
Core.input    = new WebInput();     // 键盘/鼠标/触摸/IME
Core.settings = new Settings();     // 可复用(底层走 files)
Core.audio    = new Audio(...);     // 换成 Web Audio 后端
```

### 1.1 渲染后端（最大块）— WebGL 2

- 桌面 GL 是 JNI 原生 OpenGL：`SdlGL20` / `SdlGL30`（GL20 约 464 方法、GL30 追加约 389 方法）。
  Source: `源码和示例/Arc/arc-core/src/arc/graphics/GL20.java`、`GL30.java`；`backends/backend-sdl/src/arc/backend/sdl/SdlGraphics.java:42,58`
- **必须 WebGL2**，因为：
  - g3d 行星渲染判 `Core.gl30 != null`，并用 `GL_INT_2_10_10_10_REV`（GL30 专属）。
    Source: `源码和示例/Mindustry/core/src/mindustry/graphics/g3d/MeshBuilder.java:11,205`
  - 需要 VAO / instanced draw / framebuffer。
- 需要实现：
  - `GL20`/`GL30` 接口 → 包装 WebGL2RenderingContext；
  - `Graphics` 抽象类（`getWidth/getHeight/getGLVersion/getDeltaTime/getFramesPerSecond/getBufferFormat/supportsExtension/...`）。
    Source: `源码和示例/Arc/arc-core/src/arc/Graphics.java:52-318`
  - 文本输入（SDL 用 `SDL_StartTextInput` 管理 IME；Web 用输入事件 + IME composition）。
    Source: `源码和示例/Arc/backends/backend-sdl/src/arc/backend/sdl/SdlApplication.java:75-110`
- Shader 适配：41 个 shader 是桌面 GLSL ES 风格（`attribute/varying/gl_FragColor/texture2D`），与 WebGL 兼容，但需逐个过编译。注意 `#define` 宏展开错误（本项目已有教训：GLSL 宏必须加括号）。
  Source: `源码和示例/Mindustry/core/assets/shaders/default.vert/.frag`
- 图集：`sprites.aatls` 由 `tools` 的 gradle 任务在构建期用 `TexturePacker` 生成（不是运行时）。
  Source: `源码和示例/Mindustry/tools/build.gradle:100,111`；`Mindustry/core/src/mindustry/ClientLauncher.java:161`
  资源总量约 61 MB（`core/assets`）——浏览器端需考虑分包/懒加载或压缩。

### 1.2 音频后端 — Web Audio API

- 桌面音频是 SoLoud **C++ JNI**（`static native`），依赖 `.so` 动态库。
  Source: `源码和示例/Arc/arc-core/src/arc/audio/Soloud.java:35,41`
- 浏览器无原生库可加载。两条路：
  - 用 Emscripten 把 SoLoud 编成 WASM（保留语义）；
  - 用 **Web Audio API** 重写（推荐，去依赖）：需重实现 `AudioBus`、声音优先级/循环、播放与资源管理。
- `Audio` 是对 Soloud 的高层封装（`soundBus`/`musicBus`）。
  Source: `源码和示例/Arc/arc-core/src/arc/audio/Audio.java:21-31`

### 1.3 字体后端 — FreeType 替换

- 字体走 `new SharedLibraryLoader().load("arc-freetype")`（动态加载原生库）。
  Source: `源码和示例/Arc/extensions/freetype/src/arc/freetype/FreeType.java:107`
- core 用 `arc.freetype` 于 `Fonts` 与 `JoinDialog`。
  Source: `源码和示例/Mindustry/core/src/mindustry/ui/Fonts.java`
- 方案：用 WASM 版 stb_truetype/FreeType，或 JS 光栅化生成 `Pixmap` 再上传纹理。

### 1.4 文件系统 — IndexedDB

- 桌面 `SdlFiles` 基于 `java.io.File` 本地路径。
  Source: `源码和示例/Arc/backends/backend-sdl/src/arc/backend/sdl/SdlFiles.java:10-11`
- `Files` 是接口（`get(path, type)` + `internal/external/absolute/local` 便捷方法）。
  Source: `源码和示例/Arc/arc-core/src/arc/Files.java:12-38`
- `Fi` 是**具体类**（非抽象），直接包 `java.io.File`，提供 read/write/map/sha256/readString 等大量方法。
  Source: `源码和示例/Arc/arc-core/src/arc/files/Fi.java:28-470`
- **实现思路**：`Files` 返回一个 Fi 子类/变体，把读写落到 IndexedDB；`internal` 读打包资源，`local/external` 写 IndexedDB。存档/设置/截图/模组/地图全走这里。

### 1.5 HTTP 层 — fetch

- `arc.util.Http` 底层是 `HttpURLConnection`。
  Source: `源码和示例/Arc/arc-core/src/arc/util/Http.java:262`
- 浏览器没有它 → 换 `fetch`/`XMLHttpRequest`。
- 被用于模组浏览器、版本检查、地图提交、更新检查（大量 `Http.get`）。
  Source: `源码和示例/Mindustry/core/src/mindustry/ui/dialogs/ModBrowserDialog.java:92,275`、`ModsDialog.java:528`、`JoinDialog.java:683`

### 1.6 压缩与哈希（"不用转译器"新增的成本点）

- 存档/设置用 `java.util.zip` 的 `Inflater/Deflater`；`Fi.java` 直接用 `DeflaterOutputStream`/`InflaterInputStream`，还有 `MessageDigest`（SHA-256）。
  Source: `源码和示例/Arc/arc-core/src/arc/files/Fi.java:15-16,402,406`；`util/io/Streams.java:150`
- 无 JVM 就没有 `java.util.zip` → 需接入 **zlib WASM** 或浏览器原生 `deflateRaw`/`DecompressionStream`。
- **可复用**：`arc.util.io` 的 `FastDeflaterOutputStream`、`LittleEndianInputStream`、`CRC`、`Reads/Writes` 都是自研纯 Java。
  Source: `源码和示例/Arc/arc-core/src/arc/util/io/`（FastDeflaterOutputStream.java 等）
- 注意：`Fi` 在无 native 时已走纯 Java fallback（`loadJava` 用自研 `PngReader`），Pixmap 也有纯 Java 路径（`ByteBuffer.allocateDirect`）。
  Source: `源码和示例/Arc/arc-core/src/arc/graphics/Pixmap.java:762,780-795`

### 1.7 多线程 — Web Worker

core 用了不少线程（非网络）：

- `Pathfinder`：后台寻路线程。
  Source: `源码和示例/Mindustry/core/src/mindustry/ai/Pathfinder.java:287`
- `FogControl`：`staticFogThread`/`dynamicFogThread`。
  Source: `源码和示例/Mindustry/core/src/mindustry/game/FogControl.java:34`
- `SoundControl`：`ambientThread`。
  Source: `源码和示例/Mindustry/core/src/mindustry/audio/SoundControl.java:41`
- `AsyncCore`：线程池（`Executors.newFixedThreadPool`）。
  Source: `源码和示例/Mindustry/core/src/mindustry/async/AsyncCore.java:51`
- `DataImagePacker`：`Threads.awaitAll` 并行。
  Source: `源码和示例/Mindustry/core/src/mindustry/mod/DataImagePacker.java:61`

**方案**：主线程渲染 + Web Worker 计算。Arc 主循环已用 `ApplicationCore`/`Core.app.post` 抽象，比想象中好改；但 `new Thread` 需替换为 Worker 消息调度，`Threads.awaitAll` 需改异步合并。

### 1.8 平台能力 — `Platform` 的 Web 实现

`ClientLauncher implements Platform`，Web 需覆盖/处理这些（多数可直接用默认实现）：

- `shareFile`/`showFileChooser`：Web 用 `<input type=file>` + 下载链接。
  Source: `源码和示例/Mindustry/core/src/mindustry/ui/FileChooser.java:32,91`
- `inviteFriends`/`publish`/`viewListing`/`updateRPC`（Steam/Discord）：Web 直接空实现。
- `getUUID`：已有默认实现（随机 + Base64 存 settings），无需改。
  Source: `源码和示例/Mindustry/core/src/mindustry/core/Platform.java:89-101`
- `loadJar`：默认用 `URLClassLoader` 加载 mod jar——**无 JVM 环境下不可用**，需换成 Web 版 class 加载或暂不支持 Java mod。
  Source: `源码和示例/Mindustry/core/src/mindustry/core/Platform.java:20-44`
- JS 模组引擎用 Rhino（Java 反射）——无 JVM 后需换本地 JS 绑定，可延后。
  Source: `源码和示例/Mindustry/core/src/mindustry/mod/Scripts.java`、`mod/Mods.java:800-823`

---

## 2. 需要"照抄/精简"的启动器

- 新建 `WebLauncher extends ClientLauncher`，复刻 `DesktopLauncher` 的启动参数解析（`-width/-height/-gl/-debug/-antialias` 等）。
  Source: `源码和示例/Mindustry/desktop/src/mindustry/desktop/DesktopLauncher.java:73-150`
- 去掉桌面专属：`initSteam`、`checkJavaVersion`、`check32Bit`、Discord RPC。
- `ClientLauncher` 里仅少量平台分支需留意：
  - `System.getProperty("mindustry.data.dir", OS.env("MINDUSTRY_DATA_DIR"))` —— Web 用默认 IndexedDB。
    Source: `源码和示例/Mindustry/core/src/mindustry/ClientLauncher.java:42`
  - `if(OS.isIos || OS.isAndroid) return;`（`fileDropped`）—— Web 需实现拖放导入。
    Source: `源码和示例/Mindustry/core/src/mindustry/ClientLauncher.java:316-318`

---

## 3. Java 标准库依赖清单（转译器能白拿、这里要自补）

| JDK 依赖 | 用途 | Web 方案 |
|---|---|---|
| `java.io.*` | IO 流 | 部分由 `arc.util.io` 自研替代；剩余接 IndexedDB |
| `java.util.zip.Inflater/Deflater` | 存档/设置压缩 | zlib WASM / 浏览器原生 deflate |
| `java.security.MessageDigest`（SHA-256） | 文件校验 | WebCrypto `subtle.digest` |
| `java.net.URL/HttpURLConnection` | HTTP | fetch |
| `java.lang.reflect` | mod 解析/Block 反射 | 仅 Java mod 需要；可延后 |
| `java.util.concurrent.atomic` | 原子计数 | 单线程/Worker 内可用 |
| `java.nio`（ByteBuffer） | 网络/TypeIO | 保留（无 JVM 需自实现 ByteBuffer 或仅内存） |

> 好消息：core 对 JDK 的直接依赖很轻（多数 `java.io` 集中在 `mindustry.io`、`net`、`mod`、`ui` 包），且大量 IO 已由 arc 自研流取代（`arc.util.io` 被 core 引用 108 处）。

---

## 4. 构建与打包

- 参考现有 gradle 结构：`core`（纯 Java）编译一次，`desktop` 提供 `SdlApplication` 入口，`tools` 在构建期生成图集。
- Web 端建议：
  1. `core` 编译为普通 JAR（Java→JS 由你的前端工具链处理，非转译器路线则需把 Java 源码/字节码手工翻译或保留 Java 侧经 WASM 运行——本方案指"原生重写平台层 + 用 WASM 承载剩余 Java 逻辑"，若连 JVM 都不想要则 core 的 Java 代码本身也需迁移，工程量将大幅上升。本文按"平台层原生、逻辑层复用 Java"给出）。
  2. 图集 `sprites.aatls` 用 `tools` 预生成，作为 Web 静态资源。
  3. 音频/字体/压缩 native 用 Emscripten 编 WASM，或改 JS 实现。
- 参考：Mindustry 官方历史上曾用 GWT/Web 构建思路（`ApplicationType.web` 预留），但当前版本无 web backend，需自建。

---

## 5. 工作量与分阶段路线

| 模块 | 类型 | 工期（人·月） |
|---|---|---|
| WebGL2 渲染后端 + shader 适配 | 新写 | 2–3 |
| Web Audio 音频后端 | 新写 | 1–2 |
| 字体（FreeType→WASM/JS） | 替换 | 0.5–1 |
| IndexedDB 文件系统（Fi） | 新写 | 0.5–1 |
| HTTP(fetch) 层 | 替换 | 0.5 |
| zlib/哈希 接入 | 新写 | 0.5 |
| 多线程→Worker | 改造 | 1 |
| JS 模组引擎（可选） | 替换 | 1–2 |
| Web Launcher + 集成/打磨/打包 | 新写 | 1–2 |

**合计：约 8–13 人·月**（3–4 名熟悉 WebGL + Java 引擎的人 2.5–4 个月）。

推荐落地顺序：
1. **Phase 1**（~2 月）：WebGL2 渲染 + 基础 Files + Web Launcher → 能启动、能进主菜单、能渲染单机地图。
2. **Phase 2**（~2 月）：文件系统完善（存档/设置/截图）+ Web Audio + 字体 → 单机可玩。
3. **Phase 3**（~2 月）：多线程 Worker、HTTP、压缩/哈希、模组引擎（可选）→ 功能对齐。

---

## 6. 三个关键判断（避免踩坑）

1. **本体不用迁移**：Mindustry 通过 `Platform`/`ClientLauncher`/`ApplicationCore` 把平台彻底解耦，`arc.backend` 引用为 0。瓶颈全在 Arc 平台层，且这层本来就要为新后端重写。
2. **"不用转译器"真正新增的成本**：Java 标准库（`java.util.zip`、`HttpURLConnection`、`MessageDigest`、`java.io`、`reflect`）原可被 CheerpJ/TeaVM 白拿，现在都要在平台层补 Web 等价实现；音频、字体两处原生 JNI 则无论如何都要重写。
3. **若连"Java 逻辑层"也要转成可运行于 Web 的原生 JS/WASM，而非仅重写平台层**，则 `mindustry.core` 本身约 18 万行 Java 也需迁移，工程将量级上升。本文结论建立在"平台层原生重写、核心 Java 逻辑复用"的前提下。

---

*证据基于本地源码 `/root/cow/源码和示例/{Mindustry,Arc}` v159.7。未经运行时原型验证，实际工期随团队经验与 WASM 取舍浮动。*

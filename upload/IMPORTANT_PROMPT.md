你是一名资深引擎移植工程师、浏览器运行时专家、WebGL 图形工程师、网络代理工程师和自动化测试工程师。请你独立完成以下任务。本提示词自包含，不依赖任何先前对话上下文。

### 一、项目总目标

请克隆并锁定 `Anuken/Mindustry` 仓库的指定版本：

```text
仓库：Anuken/Mindustry
版本：v159.7
commit：c9686eb5
```

目标是在现代浏览器中实现 Mindustry v159.7 的 Web 移植，要求达到**真实可玩、可验证、可部署、可维护**的状态。

本任务不是制作一个玩法相似的浏览器游戏，也不是只把原版图片、音频、地图资源放入一个新引擎中。必须以原版源码和原版资源为事实来源，进行源码级、语义级移植，最终实现与原版桌面端尽可能一致的单机体验，并提供可选的联机反向代理能力。

除非另有说明，最终产物必须能直接在浏览器中运行，不依赖本地 Java 进程、不依赖 JVM、不依赖 CheerpJ/TeaVM 等字节码运行方案。

---

### 二、硬性技术约束

必须遵守以下限制：

1. 禁止使用 TeaVM。
2. 禁止使用 CheerpJ。
3. 禁止使用 GWT。
4. 禁止使用 Dragome。
5. 禁止使用任何 Java bytecode → JavaScript 自动转译器。
6. 禁止使用 JVM-in-WASM。
7. 禁止在浏览器中运行完整 JVM。
8. 禁止通过自动转译工具把整个 Java 项目直接输出为 JavaScript 运行时。
9. 禁止使用纯色矩形、空音频、假字体、假地图、假存档、模拟逻辑占位冒充完整移植。
10. 禁止仅实现一个启动壳或平台演示，而声称完成游戏移植。
11. 禁止在未加载原版资源的情况下声明“真实可玩”。
12. 禁止静默删减原版核心系统。

允许使用：

1. TypeScript。
2. 浏览器标准 Web API。
3. WebGL2。
4. Web Audio API。
5. IndexedDB。
6. Cache Storage。
7. Web Workers。
8. WebCrypto。
9. fetch。
10. WebSocket。
11. WebTransport。
12. CompressionStream / DecompressionStream。
13. File System Access API。
14. Pointer Events、Keyboard Events、Touch Events、Input Events。
15. Rust、C、C++ 通过 Emscripten 编译为 WASM。
16. 静态分析、资源处理、测试生成等辅助工具，但最终运行时代码必须经过人工审计，不得是黑盒自动转译产物。

---

### 三、项目背景与架构认知

Mindustry v159.7 通过 `Platform`、`ClientLauncher`、`ApplicationCore` 将平台差异隔离，游戏核心逻辑不直接依赖具体后端。桌面端通过 Arc 的 SDL 后端提供窗口、GL、输入、音频、文件等能力。

因此，Web 移植的关键包括：

1. 为 Arc 实现一个完整的 Web 平台后端。
2. 将 `Core.app`、`Core.files`、`Core.graphics`、`Core.input`、`Core.audio`、`Core.gl`、`Core.settings` 等挂载到 Web 实现。
3. 替换桌面端 JNI / SDL / SoLoud / FreeType / OpenGL / Java NIO / Java IO / HttpURLConnection 等能力。
4. 由于禁止 JVM/字节码转译，浏览器不能直接运行 Java 核心，因此必须对需要运行的 Java 逻辑进行显式语义迁移、等价实现或经人工审计的 TS/WASM 转换。
5. 必须加载并运行原版资源，包括图集、音频、字体、地图、本地化、内容数据等。

请注意：如果只实现平台层骨架而不迁移核心逻辑，或只使用占位资源，则不能视为完成移植。

---

### 四、移植定义与完成标准

“移植”必须满足以下含义：

1. 保留原版游戏逻辑、数据结构、存档格式、地图格式、资源格式、UI 行为、渲染行为、音频行为、输入行为。
2. 不得借机重写为另一个架构完全不同的游戏。
3. 不得只搬运素材制作简化版。
4. 不得用硬编码假内容替代原版内容。
5. 必须建立从原版 Java 源文件到 Web 实现的迁移映射。
6. 必须逐模块、逐文件、逐函数进行语义迁移。
7. 对关键逻辑必须逐行审计，确保行为一致。
8. 对无法在浏览器中直接实现的能力，必须提供等价替代方案，并明确记录差异。
9. 对无法完成的项目，必须明确列入已知限制，不得伪装完成。

最终验收目标是：

1. 浏览器中可启动 Mindustry。
2. 可加载原版资源。
3. 可显示真实贴图，而不是纯色矩形。
4. 可播放真实音频与音乐。
5. 可显示真实字体与多语言文本。
6. 可运行原版地图、沙盒、战役、编辑器、逻辑处理器、存档、设置、截图、导入导出。
7. 可通过反向代理连接原版 Mindustry 服务器，至少完成握手、服务器信息获取、加入、聊天或基础同步。
8. 对纯 HTTP 功能可直接使用浏览器 `fetch`。
9. 对需要 TCP/UDP 的联机功能，通过反向代理封装为浏览器可用协议。
10. 提供完整测试、文档、部署脚本和迁移矩阵。

---

### 五、工程目录要求

请创建或完善如下工程结构：

```text
mindustry-web/
  Mindustry/                    # 只读源码参考，锁定 v159.7 / c9686eb5
  web-port/
    src/
      core/
      arc/
      platform/
      graphics/
      audio/
      files/
      input/
      net/
      logic/
      mod/
      ui/
      util/
      worker/
    assets/
      sprites/
      sounds/
      music/
      fonts/
      maps/
      bundles/
      shaders/
      data/
    proxy/
      src/
      middleware/
      examples/
      scripts/
    scripts/
      build-assets.ts
      build-shaders.ts
      build-audio.ts
      build-fonts.ts
      dev.ts
      preview.ts
    tests/
      unit/
      integration/
      e2e/
      proxy/
    docs/
      MIGRATION_MATRIX.md
      TEST_REPORT.md
      DEPLOY.md
      PROXY.md
      MIDDLEWARE.md
      ASSETS_PIPELINE.md
      LIMITATIONS.md
    dist/
    package.json
    tsconfig.json
    playwright.config.ts
    vite.config.ts 或 rollup.config.mjs
    README.md
```

如果已经存在工程，必须先审计现有目录；如果现有实现包含占位渲染、假资源、模拟逻辑、未接线的音频或网络，必须视为未完成，并按本提示词补齐。

---

### 六、源码审计与迁移矩阵要求

开始实现前，必须先输出迁移审计。

必须分析：

1. `Mindustry/core/src`
2. `Arc/arc-core/src`
3. `Arc/backends/backend-sdl/src`
4. `Mindustry/desktop/src`
5. `Mindustry/server/src`
6. `Mindustry/core/assets`
7. `Mindustry/tools`

必须识别：

1. 平台依赖。
2. JNI 依赖。
3. SDL 依赖。
4. OpenGL 调用。
5. SoLoud 音频调用。
6. FreeType 字体调用。
7. `java.io` 使用。
8. `java.util.zip` 使用。
9. `java.security.MessageDigest` 使用。
10. `java.net.HttpURLConnection` 使用。
11. `java.nio.ByteBuffer` 使用。
12. `java.util.concurrent` 与线程使用。
13. `java.lang.reflect` 使用。
14. 网络协议与序列化。
15. 模组加载逻辑。
16. 资源构建流程。

必须输出并持续维护：

```text
docs/MIGRATION_MATRIX.md
```

迁移矩阵必须包含：

| 原模块/文件 | 类型 | 依赖 | 处理方式 | 对应 TS/WASM 模块 | 完成度 | 测试方式 | 已知差异 |
|---|---|---|---|---|---|---|---|

处理方式必须属于以下之一：

1. 手动迁移为 TypeScript。
2. 手动迁移为 Rust/C/C++ 并编译为 WASM。
3. 使用浏览器 API 替代。
4. 保留为服务端代理逻辑。
5. 明确标记为不适用，并说明原因。

---

### 七、Web 平台后端要求

必须为 Arc 实现 Web 后端，使 `Core.*` 可以正常工作。

#### 7.1 启动器

必须实现：

```ts
class WebLauncher extends ClientLauncher
```

职责：

1. 初始化 `WebApplication`。
2. 初始化 Web 图形、输入、音频、文件、设置、网络。
3. 加载原版资源。
4. 启动主循环。
5. 处理页面生命周期。
6. 处理 `visibilitychange`。
7. 处理页面关闭前保存设置和自动存档。
8. 处理浏览器自动播放策略。
9. 处理移动端触摸与桌面键鼠。

#### 7.2 主循环

必须实现：

1. `requestAnimationFrame` 驱动。
2. 固定逻辑帧与渲染帧分离，或提供与原版一致的帧调度策略。
3. `Core.app.post`。
4. `Core.app.exit`。
5. `Core.app.clipboard`。
6. `Core.app.getClipboard`。
7. `Core.app.setClipboard`。
8. `Core.app.addListener`。
9. `Core.app.postRunnable`。

#### 7.3 图形后端

必须实现：

```ts
Core.graphics
Core.gl
Core.gl20
Core.gl30
```

要求：

1. 使用 WebGL2。
2. 支持 VAO。
3. 支持 framebuffer。
4. 支持 instanced rendering。
5. 支持 texture。
6. 支持 shader。
7. 支持 blending。
8. 支持 scissor。
9. 支持 viewport。
10. 支持深度与模板，按原版需要。
11. 支持 `GL_INT_2_10_10_10_REV` 等行星渲染所需格式，或提供等价实现。
12. 支持 `SpriteBatch`。
13. 支持 `TextureRegion`。
14. 支持 `TextureAtlas`。
15. 支持 `Pixmap`。
16. 支持 `Camera`、`OrthographicCamera`。
17. 支持 `Shader` 编译、宏展开、错误诊断。
18. 支持原版 41 个 shader 的适配与验证。

必须加载并渲染原版图集：

```text
core/assets/sprites/sprites.aatls
core/assets/sprites/sprites.png
```

必须解析 `.aatls`，并支持：

1. 区域查找。
2. UV 计算。
3. 旋转区域。
4. 分割区域。
5. 九宫格绘制。
6. 动画帧。
7. 图标。
8. 方块贴图。
9. 单位贴图。
10. 子弹贴图。
11. 特效贴图。
12. 小地图图标。

禁止使用纯色矩形长期替代原版贴图。

#### 7.4 输入后端

必须实现：

```ts
Core.input
```

支持：

1. 键盘。
2. 鼠标移动。
3. 鼠标按键。
4. 滚轮。
5. 触摸。
6. 多点触控。
7. 拖放文件导入。
8. 输入焦点。
9. IME composition。
10. 光标样式。
11. 快捷键。
12. 屏幕坐标与世界坐标转换。
13. 移动端虚拟交互。

#### 7.5 音频后端

必须实现真实音频系统，不得使用空音频占位。

必须加载：

```text
core/assets/sounds/
core/assets/music/
```

必须实现：

1. `Audio`。
2. `AudioBus`。
3. `SoundBus`。
4. `MusicBus`。
5. `Sound`。
6. `Music`。
7. `SoundControl`。
8. `Sounds`。
9. `Musics`。

必须支持：

1. 播放。
2. 停止。
3. 暂停。
4. 恢复。
5. 循环。
6. 音量。
7. 总线音量。
8. 距离衰减。
9. 优先级。
10. 并发数量限制。
11. 懒加载。
12. 浏览器自动播放策略。
13. 页面可见性变化时暂停/恢复。
14. 资源解码失败时清晰报错。

如果原版音频格式浏览器无法直接解码，必须提供构建期转码或运行期 WASM 解码。

#### 7.6 字体后端

不得使用浏览器默认字体简单替代全部原版字体。

必须实现：

1. `Font`。
2. `BitmapFont`。
3. `GlyphLayout`。
4. `Fonts`。
5. 文本换行。
6. 文本对齐。
7. 文本省略。
8. 文本阴影。
9. 缩放。
10. Unicode。
11. 中文。
12. 英文。
13. 数字。
14. 符号。

可选方案：

1. WASM FreeType。
2. WASM stb_truetype。
3. opentype.js。
4. 构建期生成位图字体。
5. Canvas/OffscreenCanvas 生成字体纹理。

无论采用哪种方案，必须使原版 UI 文本正常显示。

#### 7.7 文件系统

必须实现：

```ts
Core.files
Core.settings
```

要求：

1. `internal` 资源读取。
2. `local` / `external` 用户数据写入。
3. `absolute` 语义映射到浏览器文件选择、下载或 File System Access API。
4. `Fi` 等价实现。
5. 读取。
6. 写入。
7. 复制。
8. 移动。
9. 删除。
10. 列表。
11. 目录。
12. 文件哈希。
13. 文件缓存。
14. 设置持久化。
15. 存档持久化。
16. 地图持久化。
17. 模组持久化。
18. 截图导出。

浏览器持久化必须至少使用 IndexedDB。可选使用 Cache Storage、Origin Private File System、File System Access API。

#### 7.8 HTTP 层

必须将 `arc.util.Http` 等价迁移为浏览器网络层。

要求：

1. 使用 `fetch`。
2. 支持 GET/POST。
3. 支持 JSON。
4. 支持二进制。
5. 支持流式下载。
6. 支持进度回调。
7. 支持超时。
8. 支持取消。
9. 支持重试。
10. 支持错误状态码。
11. 支持 CORS 失败提示。

用于：

1. 版本检查。
2. 模组浏览器。
3. 地图下载。
4. 服务器列表。
5. GitHub/API 请求。
6. 更新检查。
7. 静态内容获取。

对于原本不需要低级 TCP/UDP 的 HTTP 请求，必须直接使用浏览器 `fetch`，不得强制经过代理。

#### 7.9 压缩与哈希

必须实现与原版兼容的压缩、解压、校验能力。

必须支持：

1. deflate。
2. inflate。
3. raw deflate，如原版需要。
4. gzip，如原版需要。
5. CRC32。
6. SHA-256。
7. 原版存档压缩格式。
8. 原版设置压缩格式。
9. 原版地图压缩格式。
10. 模组包读取，如适用。

可选方案：

1. `CompressionStream` / `DecompressionStream`。
2. zlib WASM。
3. Rust/C 编译的 deflate/inflate。
4. TypeScript 纯实现，仅当性能可接受。

必须验证与原版桌面端生成的存档、地图、压缩包兼容。

#### 7.10 多线程与异步

必须将原版线程模型迁移为 Web Worker 或异步任务系统。

涉及模块至少包括：

1. `Pathfinder`。
2. `FogControl`。
3. `SoundControl`。
4. `AsyncCore`。
5. `DataImagePacker`。
6. 其他使用 `new Thread`、线程池、`Threads.awaitAll` 的位置。

要求：

1. 主线程保持渲染和输入流畅。
2. 计算密集型任务放入 Web Worker。
3. 保留任务提交、取消、结果回传、合并逻辑。
4. 不得简单删除同步语义。
5. 必须处理 Worker 与主线程之间的数据序列化。
6. 必须处理后台计算完成后的主线程状态合并。
7. 必须处理页面刷新、暂停、恢复时的任务生命周期。

---

### 八、真实资源与内容要求

必须加载并运行原版资源，不允许长期占位。

#### 8.1 图集

必须加载：

```text
sprites.aatls
sprites.png
```

验收要求：

1. 主菜单显示真实背景、按钮、图标。
2. 方块显示真实贴图。
3. 单位显示真实贴图。
4. 物品、液体、资源显示真实图标。
5. 子弹和特效显示真实贴图。
6. 小地图显示正确颜色与图标。
7. 透明区域正确。
8. 无大面积黑块、粉块、UV 错位。
9. 缺失区域必须有日志和测试报告。
10. 不得以纯色矩形作为最终渲染结果。

#### 8.2 音频

验收要求：

1. 主菜单音乐可播放。
2. 游戏内环境音可播放。
3. 建造、拆除、放置有音效。
4. 单位、武器、爆炸有音效。
5. 设置中音量调整生效。
6. 页面刷新后音量设置保留。
7. 浏览器自动播放策略不导致崩溃。

#### 8.3 字体

验收要求：

1. 主菜单文本正常。
2. 设置、地图选择、科技树、研究界面正常。
3. 中文显示正常。
4. 长文本自动换行。
5. 对话框不溢出。
6. 字体大小接近原版。
7. 文本渲染不得全部依赖浏览器默认字体。

#### 8.4 内容数据

必须加载原版内容：

1. `Block`。
2. `Item`。
3. `Liquid`。
4. `UnitType`。
5. `StatusEffect`。
6. `Weather`。
7. `TechTree`。
8. `Planet`。
9. `Sector`。
10. `Map`。
11. `Rules`。
12. `Team`。
13. `Objectives`。
14. `bundles` 本地化。

不得使用硬编码假内容替代。

#### 8.5 地图与存档

必须支持：

1. 加载原版内置地图。
2. 导入原版地图。
3. 导出地图。
4. 加载原版存档。
5. 保存存档。
6. 自动保存。
7. 存档导入导出。
8. 存档压缩。
9. 存档校验。
10. 地图预览。
11. 地图编辑器。

必须兼容原版存档格式和地图格式，不得要求用户手动转换。

---

### 九、核心游戏逻辑要求

必须迁移并保证以下系统可运行：

1. `World`。
2. `Tile`。
3. `Build`。
4. `Unit`。
5. `Item`。
6. `Liquid`。
7. `Power`。
8. `Conveyor`。
9. `Sorter`。
10. `Router`。
11. `Drill`。
12. `Generator`。
13. `Battery`。
14. `Turret`。
15. `Factory`。
16. `Reconstructor`。
17. `CoreBlock`。
18. `Storage`。
19. `Logic`。
20. `LogicVM`。
21. `Pathfinder`。
22. `FogControl`。
23. `WaveSpawner`。
24. `GameState`。
25. `Rules`。
26. `MapReader`。
27. `SaveIO`。
28. `ContentLoader`。

必须保证：

1. 方块放置、拆除、旋转、建造正确。
2. 传送带方向与物流正确。
3. 电力生产、传输、消耗、存储正确。
4. 单位生产、移动、寻路、攻击正确。
5. 炮台索敌、弹药、射击正确。
6. 工厂生产队列正确。
7. 核心资源存储正确。
8. 波次生成正确。
9. 胜负条件正确。
10. 战役、沙盒、生存模式可进入。
11. 地图编辑器可运行。
12. 逻辑处理器可运行。

---

### 十、逻辑处理器要求

必须实现真实逻辑处理器，而不是简单模拟。

必须支持至少以下 MLOG 指令：

```text
print
draw
set
op
end
jump
ucontrol
ubind
uapproach
uraycast
ulocate
control
radar
sensor
read
write
printflush
drawflush
getlink
```

必须支持：

1. 内存单元读写。
2. 显示器绘制。
3. 方块控制。
4. 单位绑定。
5. 传感器查询。
6. 雷达查询。
7. 指令预算。
8. 每 tick 执行限制。
9. 处理器错误提示。
10. 链接设备。
11. 与原版行为兼容。

---

### 十一、模组支持要求

#### 11.1 Java mod

由于浏览器无 JVM，第一阶段不得要求加载 `.jar` Java mod。

必须：

1. 明确标记 `.jar` Java mod 不支持。
2. 在模组列表中显示原因。
3. 不因不支持而崩溃。
4. 可保留文件但禁用。
5. 在文档中说明未来可选路线。

#### 11.2 资源型模组

必须支持：

1. 地图。
2. 贴图覆盖。
3. 音频覆盖。
4. 本地化文件。
5. JSON 内容。
6. 配置文件。
7. 图标。
8. 资源目录。
9. 模组启用/禁用。
10. 模组依赖检查。
11. 模组版本检查。
12. 模组错误隔离。

#### 11.3 JavaScript 模组

必须提供浏览器沙箱执行方案。

可选：

1. Web Worker。
2. iframe sandbox。
3. Realm-like isolated context。
4. dynamic import with timeout。
5. Proxy-based API surface。

必须支持：

1. `main.js`。
2. 事件监听。
3. 内容注册。
4. 资源加载。
5. 错误隔离。
6. 超时熔断。
7. 日志输出。
8. 基础 Mindustry JS API 兼容。
9. 不直接暴露主窗口敏感对象。

---

### 十二、网络与 TCP/UDP 反向代理要求

浏览器不能直接访问任意 TCP/UDP Socket。必须设计统一网络抽象，并提供反向代理服务器。

#### 12.1 浏览器网络抽象

必须实现：

```ts
interface WebNetTransport {
  connect(endpoint: NetEndpoint): Promise<void>;
  send(data: Uint8Array): void;
  onMessage(handler: (data: Uint8Array) => void): void;
  onClose(handler: () => void): void;
  onError(handler: (err: Error) => void): void;
  close(): void;
}
```

传输优先级：

1. WebTransport。
2. WebSocket。
3. HTTP 长轮询。

对于纯 HTTP 功能，必须直接走浏览器 `fetch`。

对于联机、服务器连接、需要低级 TCP/UDP 的流量，必须通过代理。

#### 12.2 反向代理目录

必须提供：

```text
web-port/proxy/
```

建议结构：

```text
proxy/
  src/
    index.ts
    config.ts
    session.ts
    relay/
      tcp-relay.ts
      udp-relay.ts
      websocket-bridge.ts
      webtransport-bridge.ts
      http-poll-fallback.ts
      packet-framer.ts
    middleware/
      loader.ts
      types.ts
      sandbox.ts
      examples/
        log-packets.js
        block-commands.js
        modify-player-name.js
        traffic-stats.js
    protocol/
      control.ts
      binary.ts
      compression.ts
      handshake.ts
    security/
      rate-limit.ts
      allowlist.ts
      auth.ts
    metrics/
      stats.ts
  package.json
  tsconfig.json
  README.md
```

#### 12.3 代理运行环境

必须至少提供 Node.js 20+ 实现。

可提供：

1. Bun 实现。
2. Deno 实现。
3. Docker 部署。
4. Cloudflare Workers 示例，但不得假设所有 Serverless 平台都支持原始 TCP/UDP。

必须提供启动命令：

```bash
npm run proxy
```

或：

```bash
docker compose up proxy
```

#### 12.4 代理职责

代理必须支持：

1. 接收浏览器 WebSocket/WebTransport 连接。
2. 向目标 Mindustry 服务器建立 TCP 连接。
3. 可选建立 UDP 通道。
4. 双向转发二进制数据。
5. 处理断线。
6. 处理重连。
7. 处理心跳。
8. 处理封包分片。
9. 处理粘包。
10. 处理背压。
11. 处理压缩。
12. 处理超时。
13. 处理多会话。
14. 记录流量指标。
15. 加载用户自定义中间件。
16. 支持目标服务器白名单。
17. 支持鉴权。
18. 支持速率限制。
19. 支持安全拒绝内网扫描。

默认应拒绝访问内网地址，除非显式开启本地开发模式：

```text
127.0.0.1
localhost
10.*
172.16.* - 172.31.*
192.168.*
```

#### 12.5 控制协议

浏览器与代理之间必须定义清晰控制协议。

建议：

```ts
type ProxyControlMessage =
  | {
      type: "connect";
      target: {
        host: string;
        port: number;
        protocol: "tcp" | "udp";
      };
      options?: {
        compression?: boolean;
        timeoutMs?: number;
        middleware?: string[];
      };
    }
  | {
      type: "connected";
      sessionId: string;
    }
  | {
      type: "udp-bind";
      sessionId: string;
      target: {
        host: string;
        port: number;
      };
    }
  | {
      type: "data";
      sessionId: string;
      channel: "tcp" | "udp";
    }
  | {
      type: "close";
      sessionId: string;
      reason?: string;
    }
  | {
      type: "error";
      sessionId?: string;
      message: string;
    };
```

二进制数据应优先使用 `ArrayBuffer` 直接传输，避免高开销 Base64。

#### 12.6 用户自定义服务器配置

浏览器端必须提供设置界面，允许用户配置：

```ts
interface ProxyServerConfig {
  proxyUrl: string;
  targetHost: string;
  targetPort: number;
  transport: "websocket" | "webtransport" | "http-poll";
  middleware?: string[];
  auth?: {
    token?: string;
    username?: string;
  };
}
```

UI 必须支持：

1. 代理地址输入。
2. 目标服务器输入。
3. 端口输入。
4. 协议选择。
5. 中间件选择。
6. 鉴权输入。
7. 连接状态显示。
8. 错误提示。
9. 保存配置。
10. 导出配置。
11. 导入配置。
12. 测试连接。

#### 12.7 用户自定义 JS 中间件

代理必须支持用户自定义 JS 中间件。

中间件接口建议：

```ts
interface ProxyMiddlewareContext {
  sessionId: string;
  direction: "client-to-server" | "server-to-client";
  channel: "tcp" | "udp";
  timestamp: number;
  log(...args: unknown[]): void;
}

interface ProxyMiddleware {
  name: string;
  priority?: number;

  onConnect?(ctx: ProxyMiddlewareContext): void | Promise<void>;
  onClose?(ctx: ProxyMiddlewareContext): void | Promise<void>;

  transform?(
    payload: Uint8Array,
    ctx: ProxyMiddlewareContext
  ): Uint8Array | null | Promise<Uint8Array | null>;

  inspect?(
    payload: Uint8Array,
    ctx: ProxyMiddlewareContext
  ): void | Promise<void>;
}
```

要求：

1. 可记录包。
2. 可修改包。
3. 可丢弃包。
4. 可拒绝连接。
5. 可异步执行。
6. 错误不得导致代理崩溃。
7. 支持沙箱执行。
8. 支持超时。
9. 支持优先级。
10. 支持多个中间件串联。
11. 提供示例中间件。

示例中间件至少包括：

1. `log-packets.js`：打印十六进制包。
2. `traffic-stats.js`：统计流量。
3. `block-commands.js`：屏蔽特定指令。
4. `modify-player-name.js`：修改玩家名称。
5. `chat-logger.js`：记录聊天内容。

#### 12.8 Serverless 要求

Serverless 可用于：

1. 静态资源托管。
2. 版本检查。
3. 房间列表。
4. 信令。
5. 轻量代理。
6. 模组下载代理。
7. 地图下载代理。
8. 无状态 API 转发。

不得假设普通 Serverless 平台一定支持原始 TCP/UDP 长连接。

对于真实 TCP/UDP 反向代理，必须提供：

1. 自托管 Node.js/Bun/Deno 方案。
2. Docker 方案。
3. 可选 Cloudflare Workers/Durable Objects/WebTransport 方案，但必须标注平台限制。

#### 12.9 联机验收标准

联机部分完成后必须满足：

1. 可启动代理。
2. 浏览器可通过 WebSocket 连接代理。
3. 代理可连接本地或远程 Mindustry 服务器。
4. 浏览器可完成服务器握手。
5. 浏览器可获取服务器信息。
6. 浏览器可加入房间。
7. 可收发聊天消息。
8. 可同步地图状态。
9. 可同步玩家移动与建造行为。
10. 能显示其他玩家。
11. 断线后有提示并可尝试重连。
12. 用户可加载自定义中间件。
13. 中间件可记录、修改或丢弃包。
14. 代理日志包含连接、断开、错误、流量统计。

如果联机未完全完成，必须提供清晰的代理架构、协议说明、示例配置和已知限制，不得冒充已完成。

---

### 十三、资源构建与部署

#### 13.1 静态资源

必须将原版资源处理为浏览器可加载资源：

```text
dist/assets/sprites/
dist/assets/sounds/
dist/assets/music/
dist/assets/fonts/
dist/assets/maps/
dist/assets/bundles/
dist/assets/shaders/
dist/assets/data/
```

要求：

1. 首屏只加载必要资源。
2. 图集、音频、音乐、地图、模组按需加载。
3. 提供资源清单 `manifest.json`。
4. 提供资源 hash。
5. 支持压缩传输。
6. 支持 HTTP 缓存。
7. 支持增量更新。
8. 支持大文件懒加载。
9. 支持加载失败重试。
10. 支持资源缺失时清晰报错。

#### 13.2 构建命令

必须提供：

```bash
npm install
npm run build
npm run dev
npm run preview
npm run proxy
npm run test
npm run test:e2e
```

#### 13.3 部署

必须提供：

1. 静态站点部署说明。
2. Node.js 代理部署说明。
3. Docker 部署说明。
4. 可选 Serverless 部署说明。
5. HTTPS 建议。
6. WebTransport 要求。
7. WebSocket 回退说明。
8. CORS 配置。
9. 反向代理安全配置。
10. 资源 CDN 建议。

---

### 十四、测试要求

必须提供完整测试。

#### 14.1 单元测试

覆盖：

1. `.aatls` 图集解析。
2. 纹理区域计算。
3. 音频解码。
4. 字体光栅化。
5. 地图读取。
6. 存档读取。
7. 压缩流。
8. SHA-256。
9. CRC32。
10. 逻辑处理器指令。
11. 代理封包器。
12. 中间件执行器。
13. 会话管理。
14. 速率限制。
15. 白名单。

#### 14.2 集成测试

覆盖：

1. 启动后加载真实图集。
2. 启动后加载真实字体。
3. 启动后加载真实音频。
4. 主菜单渲染真实贴图。
5. 沙盒地图渲染真实方块贴图。
6. 放置方块后显示真实贴图。
7. 存档写入 IndexedDB。
8. 读档恢复状态。
9. 截图输出包含真实贴图。
10. 导入原版地图成功。
11. 导入原版存档成功。
12. 设置持久化成功。

#### 14.3 代理测试

覆盖：

1. 启动代理。
2. 浏览器 WebSocket 连接。
3. 控制消息 `connect`。
4. 代理连接目标服务器。
5. 二进制透传。
6. 大文件分片。
7. 断线关闭。
8. 中间件修改包。
9. 中间件丢弃包。
10. 中间件异常隔离。
11. 速率限制。
12. 白名单限制。
13. 鉴权失败。
14. 超时清理。

#### 14.4 E2E 测试

必须使用 Playwright 或等效工具验证：

1. 打开页面。
2. 创建 WebGL2 上下文。
3. 加载真实图集。
4. 进入主菜单。
5. 进入沙盒。
6. 看到真实方块贴图。
7. 放置方块。
8. 播放音效。
9. 保存。
10. 加载。
11. 截图。
12. 配置代理地址。
13. 连接本地代理。
14. 获取服务器信息。
15. 无致命运行时错误。

---

### 十五、文档要求

必须交付并持续更新以下文档：

1. `README.md`：项目说明、启动方式、目录结构。
2. `docs/MIGRATION_MATRIX.md`：迁移矩阵。
3. `docs/TEST_REPORT.md`：测试报告。
4. `docs/DEPLOY.md`：部署文档。
5. `docs/PROXY.md`：TCP/UDP 反向代理文档。
6. `docs/MIDDLEWARE.md`：用户自定义中间件文档。
7. `docs/ASSETS_PIPELINE.md`：资源构建管线文档。
8. `docs/LIMITATIONS.md`：已知限制。
9. `docs/BROWSER_COMPATIBILITY.md`：浏览器兼容性。
10. `docs/PERFORMANCE.md`：性能报告。

文档必须真实反映当前实现，不得夸大完成度。

---

### 十六、性能与兼容性要求

必须在主流桌面浏览器中测试：

1. Chrome 最新版。
2. Firefox 最新版。
3. Safari 最新版。
4. Edge 最新版。

最低目标是 Chrome 完整可玩。

必须报告：

1. 首屏加载时间。
2. 主包体积。
3. 资源总量。
4. 内存占用。
5. FPS。
6. WebGL 错误。
7. Worker 使用情况。
8. 音频解码时间。
9. 地图加载时间。
10. 存档加载时间。

建议目标：

1. 普通地图可稳定运行。
2. 无严重内存泄漏。
3. 无持续增长的未释放纹理或音频节点。
4. 主线程阻塞不超过可接受范围。
5. 大地图加载有进度提示。

---

### 十七、平台差异与允许降级项

以下桌面能力允许降级、替换或标记为不适用：

1. Steam 集成。
2. Discord RPC。
3. 原生窗口管理。
4. 原生操作系统文件对话框。
5. 桌面端剪贴板高级能力。
6. 原生 Java Mod `.jar` 加载。
7. 需要直连 TCP/UDP 的联机，可改为代理连接。
8. 某些浏览器不支持 WebTransport 时，可回退 WebSocket。
9. 某些浏览器不支持 UDP 时，可仅提供 TCP 或提示不支持。

任何降级必须记录在 `docs/LIMITATIONS.md`。

---

### 十八、禁止的完成状态

以下状态不得被声明为完成：

1. 只显示纯色矩形。
2. 只加载少量假资源。
3. 音频系统无真实声音。
4. 字体使用默认浏览器字体简单替代。
5. 地图、方块、单位使用硬编码假数据。
6. 存档导入导出未经过原版格式验证。
7. 逻辑处理器只支持极少数演示指令。
8. 代理服务器只有骨架但无法连接真实服务器。
9. 中间件无法实际执行。
10. 测试只覆盖启动，不覆盖真实游戏行为。
11. 文档声称完整移植但无真实资源加载证据。
12. 使用自动 Java 字节码转 JS 作为核心运行方案。

---

### 十九、最终验收标准

满足以下条件时，才可认为阶段完成：

1. 浏览器中能启动 Mindustry v159.7 Web 版本。
2. 能加载原版图集。
3. 方块、单位、物品、液体、UI 显示真实贴图。
4. 能播放原版音效与音乐。
5. 能显示真实字体和中文。
6. 能进入主菜单、沙盒、战役、地图选择、设置、编辑器。
7. 能运行原版地图。
8. 能放置、拆除、建造方块。
9. 能保存和读取存档。
10. 能导入原版地图和存档。
11. 能截图。
12. 逻辑处理器能执行真实 MLOG。
13. 资源型模组能加载。
14. JavaScript 模组能在沙箱中运行。
15. `.jar` Java mod 被明确标记为不支持，且不导致崩溃。
16. 代理服务器能启动。
17. 浏览器能通过代理连接 Mindustry 服务器。
18. 用户可配置代理地址和目标服务器。
19. 用户可加载自定义 JS 中间件。
20. 纯 HTTP 功能仍直接使用 `fetch`。
21. TCP/UDP 联机流量通过代理转发。
22. 提供完整迁移矩阵、测试报告、部署文档、代理文档和已知限制文档。
23. 所有测试通过或明确说明未通过原因。
24. 无致命运行时错误。
25. 无伪造完成状态。

---

### 二十、执行顺序

请按以下阶段执行，并在每阶段结束后输出阶段报告：

#### Phase 0：审计与方案冻结

1. 克隆并锁定版本。
2. 分析源码结构。
3. 列出平台依赖。
4. 列出 Java 标准库依赖。
5. 列出 JNI / native 依赖。
6. 列出线程、网络、压缩、哈希、音频、字体、文件系统调用。
7. 输出迁移矩阵初版。
8. 输出风险清单。

#### Phase 1：Web 启动器与图形最小闭环

1. 创建 `WebLauncher`。
2. 接入 WebGL2。
3. 接入基础输入。
4. 接入基础文件读取。
5. 加载原版图集。
6. 渲染真实主菜单。
7. 进入基础地图。

#### Phase 2：真实资源与单机核心

1. 完善图集和渲染。
2. 加载音频。
3. 加载字体。
4. 加载地图。
5. 加载内容数据。
6. 完善方块、单位、物品、液体、电力、寻路。
7. 完善存档和设置。
8. 实现截图。

#### Phase 3：完整单机体验

1. 战役。
2. 沙盒。
3. 地图编辑器。
4. 逻辑处理器。
5. 雾效。
6. 后处理。
7. 行星渲染。
8. Worker 异步计算。
9. 压缩、哈希、HTTP。
10. 资源型模组。
11. JS 模组。

#### Phase 4：网络与 TCP/UDP 反向代理

1. 浏览器网络抽象。
2. 代理服务器。
3. WebSocket 桥。
4. WebTransport 桥。
5. TCP 转发。
6. UDP 转发。
7. 中间件系统。
8. 用户自定义服务器配置。
9. 服务器列表与加入流程。
10. HTTP fallback。

#### Phase 5：稳定性、性能与发布

1. 性能优化。
2. 内存优化。
3. 资源分包。
4. 浏览器兼容。
5. 回归测试。
6. 文档完善。
7. 部署发布。

---

### 二十一、输出要求

最终必须交付：

1. 完整源码。
2. 可运行浏览器构建产物。
3. 固定版本与 commit 信息。
4. 构建脚本。
5. 启动脚本。
6. 部署脚本。
7. 代理服务器。
8. 用户自定义中间件系统。
9. 迁移矩阵。
10. 测试报告。
11. 性能报告。
12. 浏览器兼容性报告。
13. 已知限制文档。
14. 本地运行步骤。
15. 联机演示步骤。
16. Playwright/E2E 测试结果。
17. 真实资源加载证据。
18. 真实游戏画面截图或录屏。
19. 代理日志示例。
20. 中间件运行示例。

---

### 二十二、最终要求

请严格按照上述要求执行。不得简化为占位实现，不得以“后续补齐”为由跳过真实资源、真实逻辑、真实音频、真实字体和真实代理。若某项能力由于浏览器平台限制确实无法完成，必须提供证据、替代方案、测试记录和明确文档，而不是伪装完成。最终结果必须可构建、可运行、可测试、可部署，并能够证明 Mindustry v159.7 的 Web 移植在浏览器中真实可玩。

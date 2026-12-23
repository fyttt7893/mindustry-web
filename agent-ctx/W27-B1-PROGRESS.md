# W27-B1 心跳 — Java 模组底层兼容技术调研

Task: W27-B1 (P1) 纯调研轮，禁止改 src/。目标：Java mod 部分逻辑在 JS 端生效的技术选型。

## 进度
- [x] 现有资产盘点：java-shim 三件套（class-scanner 结构级解析+跳过方法体）、loader/index.ts（JS mod 脚本运行器已有 P1 API 垫片雏形 warnProxy）、W23-G-MATRIX 历史契约
- [x] Mindustry Java 参考链：Mods.loadMod L1189-1204（loadJar→Class.forName→newInstance）、Mod.java 生命周期钩子、ClientLauncher L243 eachClass(Mod::init)、NetServer L343 registerClientCommands、ContentParser L1438-1448 ClassMap→Class.forName 反射实例化
- [x] @Remote 机制全文核实：Annotations.java L232-252 注解定义；RemoteProcess/CallGenerator 编译期生成 *CallPacket + Call.registerPackets()；Net.registerPacket 按**注册顺序**分配 id（byte 上限 256）；mod 端用 static 块调用 Net.registerPacket(X::new)（NewHorizon NHRegister 实测 16 处）
- [x] PoC A：javac 编译真实测试 mod（ShimTestMod extends Mod, init/loadContent/Events.on/Sounds）→ 现有 class-scanner 全字段识别（extendsMod/lifecycleHooks/stringHints 全对）
- [x] PoC B：110 行 TS 最小解释器执行 tick(3,2)=59 / tick(10,5)=150 **PASS**（agent-ctx/pipeline/W27-B1-poc-interpreter.ts）
- [x] PoC C：真实编译 mod 获取——GitHub 下载 BetaMindy v2.01（667 类）+ NewHorizon 2.3.0（1676 类）→ 存 modtests/*.jar
- [x] 指令普查：166 个官方 CallPacket 类=**17 个折叠指令**；BetaMindy 全库=**115 个折叠指令**；测试 mod=27 个
- [x] INDY 普查：BetaMindy 1328 处 invokedynamic = LambdaMetafactory(959) + StringConcat(349) **两种 bootstrap 100% 覆盖**
- [x] 最终报告落盘：agent-ctx/pipeline/W27-B1-RESEARCH.md（三方向评级/选型/B2-B3-B4 分工/用例/API 垫片清单/证据表）

## 最终状态：✅ 完成（~38/60 轮）
- D1 垫片=高、D2 @Remote=中（依赖 D3）、D3 解释器=高（PoC PASS）
- 选型：主攻 D3+D1 联合管线；B2=解释器内核、B3=垫片层、B4=集成验收（@Remote 为 stretch）
- 新资产：2 个真实编译 mod 已入 modtests/、测试 mod+PoC 脚本入 pipeline/、JDK21+javac 工具链路径已核
- src/ 零改动（纯调研铁律遵守）；无 commit/push；未启浏览器

## 关键结论预览
- 主攻 = D3 字节码解释器 + D1 API 垫片（同一台机器的两个半边）；D2 @Remote 作 stretch
- 真实样本已备齐（javac 工具链 /tmp/jdk-21.0.13.1+2 + server-release-v160.8.jar classpath + 2 个真实编译 mod）

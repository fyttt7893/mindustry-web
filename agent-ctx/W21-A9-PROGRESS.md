# W21-A9b PROGRESS — JS/JSON 模组加载器（收窄版：JSON 内容包优先）

> 前任 W21-A9 死亡教训：零记录零产出。本文件随做随写。
> 启动时间：W21-A9b（2025 沙箱时间）
> **收尾：W21-A9c 于 2025-12-12 12:0x–12:2x 接手并完成全部收尾（见文末 A9c 段）。任务完结，最终报告 → agent-ctx/W21-A9.md。**

## 已完成
- [x] 读 W21-SHARED-BRIEF.md（规则：Java 引用带行号；浏览器禁用本波；lint+tsc+dev 200 收尾；mdtx 目录不动）
- [x] 创建本 PROGRESS 文件

## 进行中
- [ ] 编写 src/game/mods/loader/ 代码（结构勘察完成，见关键结论）

## 勘察结论（重要，供断点续接）
- **已有资产**：`ui/dialogs-mods.ts`（W8-I1a，973 行）已是 Java 1:1 的 ModsDialog UI，但 mod 仅存 stub（Core.settings 'mods-list'），**不加载内容**。本任务 = 把"真加载"补上；新 dialog 放 loader/ 目录，ui.ts 2 行换 import（移交注明）。
- **主菜单入口已存在**：mainmenu.ts L287-288(mobile)/L381(desktop) 的 Mods 按钮已指向 `UI.mods.show()`；ui.ts L389 `this.mods = modsDialog()`。换工厂即可，无需改主菜单。
- **zip 无需 fflate**：`arc/util/inflate.ts` 已有纯 TS RFC1951 inflateRaw；dialogs-mods.ts L218-269 已有 zip 中央目录解析样板（仅 meta）。写通用版即可，**不加依赖**。
- **bundle 可写**：core/bundles.ts L168 `bundle.properties: Map` 公开可变；mod bundle 覆盖=直接 set。
- **atlas 可注入**：region.ts TextureAtlas.regionmap 为 private，但 regions 只读数组可 push；用 cast 注入运行时 mod 贴图 region（不改 region.ts）。GL 实例取法：`Draw.batch?.gl`（dialogs.ts L126 先例）。Texture.fromImage(gl.raw, bmp) 先例：launcher.ts L74。
- **content 注册**：content.handle()（items/liquids/blocks 需手动，BulletType 构造器自注册 bullets.ts L664）；id 顺序敏感，mod 内容在 boot 'mods' 阶段（contentcreate 之后）追加 = Java 顺序。
- **block.init() 内容初始化**：apply.ts L845-847 对全部 block 跑 b.init()（health 推导/consumers/filters）。mod block 解析后需自己调 init()。行为挂接：`block.buildType = () => new GenericCrafterBuild()`（apply.ts L187 attach 模式，GenericCrafterBuild 来自 world/blocks/production）。
- **建造菜单自动出现**：hud.ts PlacementFragment L2194-2219 动态查 content.byType(block)，世界加载/PlayEvent 时 rebuild → mod block 自动进菜单（需 isVisible + placementUnlocked；sandbox 全解锁）。
- **boot 挂点**：launcher.ts L317-319 'mods' 阶段目前 no-op，正好放 initMods()（动态 import，W19-A10 模式）。
- **smoke 位置**：agent-ctx/tmp-w21a9/smoke.ts — tsconfig.check.json 只含 src/**，eslint ignores 有 agent-ctx/** → 不影响全绿。bun 需 tsconfig paths（根 tsconfig 有 @/* → src/*，bun 自动向上找）。

## Java 查证（v159.7，全部带行号）
- **Mods.java loadMod** L1078-1192：ZipFi 根 → findMeta（metaFiles = mod.json/mod.hjson/plugin.json/plugin.hjson, L34）→ 无 meta 抛 "No mod.json found."（L1089）→ 重名 overwrite 或抛错（L1096-1127）→ 版本检查 Version.isAtLeast(meta.minGameVersion)（L1150）。
- **ModMeta** L1376-1448：name/internalName/minGameVersion="0"/displayName/author/description/subtitle/version/main/repo/dependencies/hidden/java/texturescale=1/pregenerated/contentOrder。cleanup() L1411-1420：stripColors、displayName←name、version←"0"、internalName=name.lower().replace(" ","-")。
- **content 扫描** L865-925：content/<type>s/ 目录全部 .json/.hjson，按 mod 名排序、mod 内按文件名排序（LoadRun.compareTo L856-862）→ parser.parse(mod, 文件名去扩展, 文本, file, type)（L912）→ finishParsing（L925）。
- **ContentParser.java**：
  - block L578-616：`make(resolve(value.getString("type","Block")), mod+"-"+name)`（L592）；requirements 有且 buildVisibility==hidden → shown（L610-612）；size>maxBlockSize 抛错（L605-606）。
  - item L702：`parser(ContentType.item, Item::new)` → helper L923-937：vanilla 同名 patch（locate L1100-1103：先 vanilla 名再 mod+"-"+名），否则 `new Item(mod+"-"+name)`（L931）。
  - liquid L703-716：`resolve(value.getString("type",null), Liquid.class)`（L710），type 字段移除（L711）。
  - bullet L186-190：`resolve(data.getString("type",""), BasicBulletType.class)` 默认 BasicBulletType。
  - readBundle L939-961："name"/"description" JSON 字段 → bundle 键 `<type>.<mod>-<name>.name/.description`，然后从 value 移除。
  - readFields L1265-1330：未知字段 warn（L1281），"add" 追加 Seq/Set（L1292）。
  - finishParsing L1006-1014：延迟 read() 队列执行。
- **ModsDialog.java** L196-266：行 = grayt 按钮（点击 showMod）→ title1[BorderImage 图标 h-8 / 文字(accent displayName + lightgray shortDesc + mod.disabled)] + right[downOpen/upOpen 启停 50f / trash 删除 50f 确认]；L222-227 文字格式。
- **bundle 覆盖** Mods.java L635-660：mod 根 bundles/bundle[_locale].properties → PropertiesUtils.load 进 bundle properties（附加键）。
- **sprites** Mods.java L381-423 packSprites：region 名 = 去扩展名文件名；**前缀规则** L407-409：baseName 首个 '-' 后若以 `<modname>-` 开头则不加前缀，否则加 `<modname>-` 前缀。mod 根 icon.png/preview.png = mod 列表图标（L365-379）。
- **scripts** Mods.java L805-815：scripts/*.js；单个→它，多个→main.js。
- **enabled 持久化** Mods.java L944-953：Core.settings "mod-<name>-enabled"；orderedMods L607-617 依赖拓扑序（本波不做依赖 → 按 internalName 排序，注明偏差）。

## 已完成（新增）
- [x] 工作区勘察 + Java 查证（上行号）
- [x] 范围决策：不加 fflate（复用 inflate.ts）；smoke 放 agent-ctx/tmp-w21a9/（lint/tsc 均豁免）
- [x] **loader 代码全部写完**：src/game/mods/loader/{zip-reader,manifest,content-parser,mod-store,mods-dialog,index}.ts
  - zip-reader：全量中央目录解析 + ZipArchive（rootPrefix 处理 GitHub zipball 包裹层 = Java resolveRoot）
  - manifest：ModMeta cleanup 语义 + lenient JSON（注释/尾逗号/hjson 宽松）+ isSupported(159.7 基线)
  - content-parser：两遍解析（create→read，Java parse/finishParsing 语义）+ item/liquid/block/bullet 字段表 + vanilla patch（locate 语义）+ readBundle（name/description→bundle 键，已有键不覆盖=Java）+ consumes 对象 + requirements "copper/25" 字符串形式 + type→类映射（~30 block 类 / 4 bullet 类）+ 行为挂接（18 族 Build）+ sprites 注册（浏览器）+ bundle 覆盖 + properties 解析器
  - mod-store：IndexedDB 'mindustry-mods'（内存回退）+ importZipBytes/listMods/setEnabled/removeMod + settings 键镜像（Java "mod-<name>-enabled"）
  - index：initMods()（幂等）+ P1 脚本运行器（warnProxy no-op 垫片：Vars/Call/Sounds/Fx；真对象：Blocks/Items/Liquids/StatusEffects/Time/Events/Mathf/print/cons）
  - mods-dialog：Java 1:1 布局（行/启停/删除确认/showMod/导入 zip/重载提示）
- [x] launcher.ts 'mods' 阶段挂 initMods()（动态 import）
- [x] ui.ts modsDialog 工厂换 loader 版（W8-I1a stub 保留在磁盘，见移交）
- [x] bun headless 探针通过：22 items/447 blocks/11 liquids/113 bullets 基线 + 合成 mod 全链路（requirements/craft output/turret ammo/patched copper 均 OK）
- [x] **bunx tsc --noEmit -p tsconfig.check.json 全绿**（首次跑通 0 错误）
- 重要发现：bun 直接 import 游戏模块图会 TDZ 崩（历史 w13 graph-test 现在也崩）；**必须先 `import '@/game/boot/launcher'; import '@/game/mindustry/ui/ui';`**（浏览器真实入口序）再 import 内容模块 — smoke.ts 采用此序

## 已完成（A9c 接手后确认实际状态）
- [x] 下载 10 社区模组到 /tmp/mods-test/（A9b 死前实际已完成下载，PROGRESS 未及更新；A9c 复核 10 zip 全在 + python zipfile 盘点）
- [x] smoke.ts 骨架已由 A9b 写完（180 行），但 expect 数字是脑猜的 zip 清单，A9c 用 python 独立盘点校正为「新增+patch=文件数」的验证值

## 进行中
- （无 — 任务完结）

## 计划（P0 硬边界）
1. Java 查证：Mods.java loadMod + mod.json 字段；ContentParser item/liquid/block 字段；ModsDialog 列表行
2. 新建 src/game/mods/loader/：manifest.ts / content-parser.ts / mod-store.ts (IndexedDB) / mods-dialog.ts / index.ts(initMods)
3. boot/launcher.ts 挂初始化；导入入口（ModsDialog Import 按钮）
4. zip 依赖检查（fflate/jszip）
5. 10 社区模组下载到 /tmp/mods-test/ + smoke.ts 冒烟脚本（bun，无浏览器）
6. 验证：lint + tsc + dev 200
7. P1（时间允许）：JS 脚本生命周期子集 + 全局 API 垫片
8. 最终报告 agent-ctx/W21-A9.md

## 移交（V4 验证波）
- 浏览器内完整加载测试手册已写入最终报告 §6（agent-ctx/W21-A9.md）：ModsDialog 导入 zip → Reload required → 刷新 → 自定义游戏看新 block/建造菜单。必报与不必报（§5 已知不支持点）已列。

## 关键结论
- **bun import 序铁律**：必须 `import '@/game/boot/launcher'; import '@/game/mindustry/ui/ui';` 先于内容模块，否则 TDZ 崩（A9b 发现，A9c 复跑确认；smoke.ts 第 19-20 行）。
- **A9b 的 expect 数字错误、loader 无误**：python zipfile 独立盘点证明每个模组「新增+patch == content 文件数」，15 个断言失败全是 A9b 手填期望值错（如把 patch 文件计入新增）。修正后 180 passed / 0 failed。
- **Java 只扫复数目录**（Mods.java L874-876：`type.name().toLowerCase()+"s"`）——sapphirium 的 `content/status`（单数）Java 也不加载，port 行为一致。
- Mods.java 实际路径：`core/src/mindustry/mod/Mods.java`（非 core/ 包，报告行号以此为准）。

## —— A9c 收尾段（2025-12-12 12:0x–12:2x）——
1. **修 2 个 tsc 错**：content-parser.ts L777 `modInternalName`→`mod`（readBulletFields 形参名，A9b 从 readBlockFields 复制漏改）；index.ts import 补 `parseModJson`（manifest.ts L61 有 export）。→ tsc exit 0。
2. **lint 3 warning 清零**：content-parser.ts L872/L888 三元赋值→if/else；index.ts 删失效 eslint-disable。A8b 提过的 L322 require() 问题不存在（全文无 require，zip 用 arc/util/inflate.ts）。→ lint exit 0（0 错 0 警）。
3. **dev :3000 = 200**（未重启）。
4. **10 模组冒烟 ALL GREEN**：smoke.ts 修正期望值+补 patch/sprite/sprite-override/meta 断言后 `bun run agent-ctx/tmp-w21a9/smoke.ts` → **180 passed, 0 failed**。10/10 模组 0 硬错误，警告 280 条全为 Java 同级 warn。详见 W21-A9.md §3 表。
5. **Java 行号复核**：Mods.java（L34/L365-379/L381-423/L607-617/L635-660/L805-815/L865-928/L944-953/L1078-1192/L1376-1448）与 ContentParser.java（L186-190/L578-616/L702/L703-716/L923-937/L939-961/L1006/L1100-1103/L1265-1330）逐条 grep 确认，ModsDialog.java L196-266 确认。
6. **最终报告**：agent-ctx/W21-A9.md（Java 查证表/文件清单/10 模组表/脚本 API 面/不支持点/V4 测试手册）。
7. 新建文件 90 秒复核通过（W21-A9.md 存在，mtime 稳定）。

**最终状态：tsc 0 错 / lint 0 错 0 警 / dev 200 / 冒烟 180-0。任务完结。**

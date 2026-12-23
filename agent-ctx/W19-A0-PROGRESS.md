# W19-A0 Progress — Boot 验证 + TDZ 紧急修复

- ID: W19-A0
- 任务: merge c401a18（GitHub 镜像，12-09 09:08）后验证 boot，重建 W18 三个 TDZ 致命修复
  - (a) buildblock.ts onConstructTapped TDZ（W18-A5 修复）
  - (b) launchanim.ts queueMicrotask renderer TDZ（W18-A14 修复）
  - (c) GenerateFilter TDZ（W18-A14 尾部观察，D1 porter 中间态导致）
- 所有权文件: world/blocks/buildblock.ts、behavior-bridge.ts、launchanim.ts（=game/launchanim.ts）、gen/generators.ts（本任务独占可用）
- 开始时间: 2025-07-20 (W19)
- 验证目标: http://localhost:3000/ boot → 主菜单截图 W19-A0-boot.png

## Log

- [开始] 已读 W19-SHARED-BRIEF、W18-A5-PROGRESS（R8 节）、W18-A14-PROGRESS（R8 节）。
- grep 确认 buildblock.ts L801 = `let onConstructTapped: ConstructTapFn | null = null;`（TDZ 回归，需重建 W18-A5 修复）。
  inputhandler.ts L121/L5555 仍有 import + 模块作用域 setConstructTapHandler 调用 → (a) 确认需要修复。
  （merge 后 inputhandler.ts 已恢复 5708 行，含 L5555 模块作用域注册。）

## 静态检查结果（三 TDZ 点）

### (a) buildblock.ts onConstructTapped — 确认回归 → 已修复
- merge 后状态: L801 `let onConstructTapped: ConstructTapFn | null = null;`（W18-A5 修复丢失）
- 环确认: buildblock.ts L70 `import { BuildPlan } from input/inputhandler` ↔ inputhandler.ts L113-122
  import buildblock + **L5555 模块作用域**调用 setConstructTapHandler → 双向环 + let = TDZ 炸弹（与 W18-A5 R8 根因完全一致）
- 修复（buildblock.ts L801-813）: 改为 bare `var onConstructTapped: ConstructTapFn | null;`（无初始化器）
  + Java/progress 引用注释 + eslint-disable-next-line no-var（lint 实测 no-var 规则开启——W18-A5 progress 未记录此点，
  本次实测 eslint-config-next 的 typescript preset 开启了 no-var，需 disable 注释）

### (b) launchanim.ts queueMicrotask renderer 访问 — 确认回归 → 已修复（改用运行时惰性安装，不触 graphics/**）
- 文件实际路径: `src/game/mindustry/game/launchanim.ts`（非 world/blocks/；merge 后仍在，980 行）
- merge 后状态: L936-938 `queueMicrotask(() => { renderer.landedThrusterDraw = drawLandedThrusters; })`
  —— W15-F1 的中间方案（W18-A14 R8 实测其在 Turbopack chunk 间隙 drain 时炸 TDZ），W18-A14 的 bridge 修复丢失
- renderer.ts 现状: L161 `landedThrusterDraw` 字段 + L685-686 消费点仍在；L66 **已 import behavior-bridge**（registerRegionProvider）
- **方案偏离说明（重要，报告已注明）**: W18-A14 原方案 = bridge registry + renderer.ts draw() 拉取。但 graphics/**
  本波被 A1 独占冻结（任务硬约束"绝不动 graphics/**"），故改为等效的 launchanim.ts 单文件方案（所有权内零外部改动）：
  - 删除 queueMicrotask 注册块 → `installLandedThrusterHook()` 惰性安装函数（L937-942）
  - 两个运行时入口调用: Trigger.newGame listener 顶部（L705）+ beginLaunchSequence 顶部（L969）
  - 等效性论证: drawLandedThrusters 仅画 thrusterTime>0 的 core（CoreBlock.java L283-300）；thrusterTime=1 仅由
    CoreLaunchAnimator.endLaunch 设置（launchanim L236-238，cutscene 结束时）；cutscene 只能由这两个入口发起
    （grep 全仓库 renderer.showLanding/showLaunch 仅 launchanim L737/L976 两处调用）→ 入口处安装必然早于首次消费；
    renderer.landedThrusterDraw 无任何重置代码；运行时（newGame 事件/launch 对话框触发）时全模块图必然已求值完毕
  - 模块头部 Deviations 注释同步更新（L21-31）
- HMR 注: launchanim 热重载不会在模块作用域碰 renderer → 无 TDZ 复发面

### (c) GenerateFilter TDZ — 无需修复（merge 后代码自洽）
- gen/generators.ts (98KB, 2517 行): FILTER_REGISTRY IIFE（L2258-2278）仅引用**同文件更早声明**的 8 个类
  （OreFilter L1972 ... MirrorFilter L2183），无对 filters-extra 的 import → 无环、无跨模块模块作用域引用
- gen/filters-extra.ts (~490 LOC): **孤儿文件** — 全仓库 grep `filters-extra` 无任何 import（仅自身头注释、
  W18 progress、tmp 探针提及）→ 永不被求值 → 不可能 boot TDZ。W18 时它是 D1 porter 编辑中途态
- 遗留功能缺口（移交 C1，非本任务）: filters-extra 的 8 个 filter（Blend/Distort/Median/OreMedian/RandomItem/
  SpawnPath/Terrain/Logic）未接入 FILTER_REGISTRY 也未被任何模块 import——用这些 genfilters 标签的地图不会应用它们

## 修复落地
- buildblock.ts L801-813: bare var + Java 引用注释 + eslint-disable-next-line no-var
- game/launchanim.ts: 头注释 L21-31 更新；L701-705 listener 入口安装；L917-942 惰性安装函数替换 queueMicrotask；L964-969 beginLaunchSequence 入口安装
- lint: `bun run lint` 全绿（初次跑出 no-var 1 错，加 disable 注释后 0 错 0 警）
- git 基线干净（merge 已提交；工作树仅他代理未跟踪 tmp-tests/w19a1-atlas-gap2.ts）
- dev server :3000 健康检查 200 OK

## 浏览器验证
- 锁被 W19-A1 持有（epoch 1796828364，等锁中）；期间完成上述静态工作 + tsc 过滤检查
- [待办] 抢锁 → agent-browser --session W19-A0 → open :3000 → 等 15s → errors → __game 探测 → 截图 W19-A0-boot.png → close → 解锁

## 浏览器验证（完成）
- 锁等待: W19-A1 持锁 1262s（>1200s 协议阈值）→ 按 §2 协议强制接管（epoch 1796829626），事后已释放
- boot: `agent-browser open http://localhost:3000/ --session W19-A0` → 页面标题 "Mindustry v159.7 — Web Port"
- 等 15s + 再等 10s：`agent-browser errors` **零输出（无任何 console 错误/未捕获异常）**
- 探测: `window.__game` → `LOADED scene=3`（scene root 3 个子节点，主菜单正常挂载）
- 截图: `agent-ctx/W19-A0-boot.png`（1280×577, 253KB）
- VLM 确认（tmp/w19a0-vlm-boot.json）: "Mindustry (release build 159.7) 主菜单，Play/Database/Editor/Mods/Settings/Quit
  按钮可见，紫色瓦片地图背景" → **boot 验证通过，无 TDZ 错误**
- 会话已 close，锁已释放，内存释放（available 1540MB）

## 结论
- (a) 已修复 + 验证（boot 无 onConstructTapped TDZ）
- (b) 已修复（等效单文件方案）+ 验证（boot 无 renderer TDZ）
- (c) 无需修复（孤儿文件 + registry 自洽）+ 验证（boot 无 GenerateFilter TDZ）
- lint 全绿；tsc --noEmit 过滤检查：buildblock/launchanim/generators/filters-extra 无错误

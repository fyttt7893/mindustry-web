# W20-A5 进度日志

- **ID**: W20-A5
- **任务**: New Req 3 — 主仓库 CI（GitHub Actions：typecheck + lint + standalone & static build）
- **所有权文件**: .github/workflows/ci.yml（新建）、package.json（仅 scripts 段）、next.config.ts
- **开始时间**: 2026-12-10 15:29 UTC

## 勘察结论（初始）

1. `next.config.ts` L4 已有 `output: "standalone"` ✅ — build script 的 `cp -r .next/static .next/standalone/.next/` 语义成立，**无需改动 next.config.ts**。
2. `package.json` L7 build 已含 standalone 拷贝；L9 lint = `eslint .`；缺 typecheck script。
3. 约束遵守：未在本地跑 `bun run build`；无 git 写操作；未动 dev server。

## 依赖/构建可行性勘察

| 检查项 | 结果 |
|---|---|
| bun.lock 被 git 跟踪 | ✅（`git ls-files` 确认；另有 mini-services/proxy/bun.lock 与根 CI 无关） |
| 构建关键文件跟踪 | ✅ package.json / bun.lock / next.config.ts / tsconfig.json / tsconfig.check.json / eslint.config.mjs / postcss.config.mjs / prisma/schema.prisma / public(455 文件 67MB) 全部 tracked |
| bunfig.toml / .npmrc | 不存在 → CI 无隐藏本地配置差异 |
| src 中 @/lib/db、z-ai-web-dev-sdk、NEXT_PUBLIC_ 引用 | 0 处 → build 不需要 .env（本地 .env 仅 DATABASE_URL，且 db.ts 无人 import） |
| src 图片/css-module import | 0 处 → typecheck 不依赖 next-env.d.ts（其未被 tsconfig.check.json include，且无 src 文件引用它） |
| page.tsx 游戏代码加载方式 | L102 动态 `import('@/game/boot/launcher')`（'use client'）→ build 预渲染不执行游戏模块图 |
| api/route.ts | 纯静态 JSON，无 env 依赖 |
| 版本 | bun 1.3.14 / node v24.23.0（本地）/ next 16.1.3 / typescript 5.9.3 / eslint 9.39.2 |

## 完成步骤

### Step 1 — package.json 增加 typecheck script
- 文件：package.json L10 `"typecheck": "tsc --noEmit -p tsconfig.check.json"`
- 仅动 scripts 段，未触依赖（lockfile 校验不受影响）。

### Step 2 — 新建 .github/workflows/ci.yml
- 结构：单 job `ci`（ubuntu-latest，timeout 40min），10 步：
  checkout@v4 → setup-node@v4(node 22) → setup-bun@v2(1.3.14, cache:true) →
  `bun install --frozen-lockfile` → `bun run db:generate`（prisma client 类型）→
  `bun run typecheck` → `bun run lint` → `bun run build`(NODE_OPTIONS=--max-old-space-size=6144) →
  standalone 产物存在性验证（server.js / .next/static / public 三重 test）→
  upload-artifact@v4（standalone-build，7 天保留）
- 触发：push main + pull_request + workflow_dispatch；concurrency 取消同 ref 旧跑；permissions 最小化 contents:read。

### Step 3 — 本地验证（全部通过）
| 命令 | 结果 |
|---|---|
| `bun run typecheck`（**先移走 tsconfig.check.tsbuildinfo 强制全量非增量**） | exit 0，0 错误，14.4s |
| `bun run lint` | exit 0，27.4s |
| `bun install --frozen-lockfile` | exit 0 "no changes"（CI 命令原样验证，lockfile 与 package.json 一致） |
| `bun run db:generate` | exit 0（CI step 命令原样验证） |
| YAML 解析（python yaml.safe_load） | OK，1 job / 10 steps（actionlint 本机未装） |
| `git check-ignore .github/workflows/ci.yml` | 未被忽略 → auto-backup 可上云 |

### Step 4 — build 步骤配置审查（不本地执行 build，按协议以审查代替）
1. next.config.ts `output:"standalone"` + `typescript.ignoreBuildErrors:true`（TS 错误由独立 typecheck 步骤把关，build 更稳）。
2. build script 三段命令均为 POSIX（next build / cp -r ×2），ubuntu-latest 齐备；standalone 输出保证 `.next/standalone/.next/` 目录先于 cp 存在。
3. `public/` 67MB 全部 tracked；`.next/`、`next-env.d.ts`、`*.tsbuildinfo` 均 gitignored 且 CI 不需要（build 自产 / typecheck include 只有 src）。
4. 预渲染面（layout.tsx/page.tsx/api route）无 DB、无 env、无游戏模块副作用；游戏走动态 import。
5. ⚠️ 遗留风险（非本代理文件，只记录）：layout.tsx L2 `next/font/google`（Geist/Geist_Mono）会在 CI build 时联网下载字体——GitHub runner 可达 fonts.googleapis.com，一般成功，但属已知抖动源；若首跑失败报 "Failed to fetch Geist from google fonts"，需 layout.tsx 所有者（无主，可由主控处置）改自托管字体或接受重试。
6. ⚠️ 内存：NODE_OPTIONS 6144MB 已设；Next 16 Turbopack 为 Rust 进程不受该参数约束，公开仓库 runner 16GB 无虞，私有仓库 7GB 极端情况可能 OOM → 首跑后观察。

### Step 5 — 报告
- 最终报告：agent-ctx/W20-A5.md（中文）。

## 边界遵守自查
- [x] 未跑 `bun run build` / 未跑 next build
- [x] 无任何 git commit/push/checkout/reset
- [x] 未 kill/restart dev server（dev.log 尾部仍正常 GET / 200）
- [x] 未改他人所有权文件（next.config.ts 审查后确认无需修改，未动）
- [x] tsconfig.check.tsbuildinfo 旧文件备份至 /tmp 后新文件已由本次全量检查重建（等效）

## 收尾观察（15:36 UTC）
- 本代理文件已被 auto-backup 上云（commit 508053b 起，`.github/workflows/ci.yml` + `package.json` 已 tracked）。
- 15:33 dev server 曾被基础设施（watchdog v3，多代理并发内存压力）自动重启过一次；非本代理操作（本代理未发任何 kill/重启）。15:36 复核：next-server v16.1.3 存活，`GET /` 连续 3 次 HTTP 200，内存 available 1.7GB，状态健康。

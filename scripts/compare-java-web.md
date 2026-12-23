# compare-java-web.md — W24-8 Java(v160.8)↔Web 像素级对比使用手册

配套脚本：`/home/z/my-project/scripts/compare-java-web.sh`（本文件是其完整文档）。
工具本体：`/home/z/mindustry-ref/xvfb/compare.py` + `/home/z/mindustry-ref/xvfb/java-shot.sh`。
基线库：`/home/z/mindustry-ref/xvfb/baseline-v1608/`。

## 0. 一图流

```
Java 侧                                   Web 侧
xvfb :99 (1280x720)                       agent-browser viewport 900x700
java-shot.sh <name>                        compare-java-web.sh <state> web
   │ ffmpeg -f x11grab 全屏 1280x720        │ __game API / 真实 pointer 事件驱动到同一状态
   └── $XVFB_DIR/<name>.png                 └── $XVFB_DIR/run/<state>-web.png (900x700 全幅)
              │                                        │
              └──────────────┬─────────────────────────┘
                             ▼
        compare.py A B --region-a 190,10,900,700   ← Java 游戏窗裁剪（见 §3）
                   [--search] [--lumamatch] [--heatmap …] [--report …]
                             ▼
        diff rate / 8x6 grid / MSE / PSNR / 热力图 / JSON
```

## 1. compare.py（核心对比 CLI）

位置：`/home/z/mindustry-ref/xvfb/compare.py`（依赖 ffmpeg；numpy 加速，缺失时纯
python 兜底但不支持 --search/--lumamatch/heatmap）。

```
python3 compare.py A.png B.png \
  [--align dx,dy]        # 手动对齐（负数要写成 --align=-5,-7）
  [--search [RANGE]]     # ±RANGE(默认16)px 最佳对齐搜索，输出 best dx,dy + 对齐后差异率
  [--heatmap out.png]    # 差异像素红色叠加图（灰度暗化A + 红diff + 蓝色8x6网格线）
  [--report out.json]    # 全量 JSON 报告
  [--threshold 12]       # 任一通道 |Δ|>12 视为差异像素（默认12）
  [--grid 8x6]           # 分格差异率（默认 8列x6行）
  [--region-a x,y,w,h]   # 先裁 A（Java 屏裁游戏窗：190,10,900,700）
  [--region-b x,y,w,h]   # 先裁 B
  [--lumamatch]          # 把 B 的平均亮度缩放到 A（分离"整体亮度管线差异"与"结构差异"）
  [--fail-above RATE]    # diff rate > RATE 时 exit 1（验收门槛用，如 0.05）
```

指标含义：
- `diff_rate`：重叠区"任一通道差>阈值"像素占比 —— 主验收指标。
- `grid 8x6`：每格差异率 —— 定位差异集中在哪（水渲染黑块 triage 用）。
- `mse / psnr`：全通道均方误差 / 峰值信噪比（相同图 PSNR=∞ 显示 inf）。
- `search`：报告 best dx,dy（正= B 相对 A 右/下移）+ 对齐后 rate + 0,0 处 rate。
- `--align dx,dy` 语义同 search 结果可直接回填复现。

自检（W24-8 实测，全部通过）：
1. `compare.py java-boot.png java-boot.png副本` → **diff_rate 0.00% (0/921600)、MSE 0、PSNR inf、grid 全 0**。
2. `compare.py java-boot.png java-settings-open.png` → **diff_rate 67.92%、MSE 4990.57、PSNR 11.15dB**；
   grid 显示中央 6列x全行 ~99-100% 差异、最左/最右列 0%（1280 屏两侧黑边不变）→ 分格定位正确。
3. 对齐搜索：对 java-boot.png 做 `crop=1270:706:5:7` 位移图，`--search` → **精确找到 dx=+5 dy=+7，对齐后 0.00%（未对齐 38.98%）**。
4. `--fail-above`：低于门槛 exit 0，超门槛 exit 1 ✓；`--align=-5,-7` 手动对齐复现 0.00% ✓。

## 2. java-shot.sh（Java 客户端单发截图）

```
/home/z/mindustry-ref/xvfb/java-shot.sh <name> [wait_seconds]   # → $XVFB_DIR/<name>.png
/home/z/mindustry-ref/xvfb/java-shot.sh stop                    # 杀掉 Java 客户端(释放~1GB)
```

- 整个脚本体在 `flock /home/z/my-project/agent-ctx/W24-xvfb.lock` 内（同一时间只允许一个客户端）。
- 客户端已在跑 → 只 sleep(wait) + 截图（幂等）。
- 未在跑 → 先过内存闸门：`free -m` available 必须 > 1200MB，否则 exit 1 不启动；
  通过后 `cd $XVFB_DIR && DISPLAY=:99 nohup java -jar ../Mindustry.jar > java.log 2>&1 &` + 14s 启动等待。
- 截图命令即任务规格原样：`DISPLAY=:99 ffmpeg -f x11grab -video_size 1280x720 -i :99 -frames:v 1 <name>.png`。

## 3. 裁剪几何（为什么 --region-a 190,10,900,700）

Java 客户端在 1280x720 的 Xvfb 屏上，游戏窗口 900x700 居中：x 偏移 (1280-900)/2=190，
y 偏移 (720-700)/2=10。所以 Java 截图裁 `--region-a 190,10,900,700`；Web 侧 viewport
900x700 截图就是全幅（游戏 1px=浏览器 1px，已实测验证：web 菜单 Settings 按钮中心
(224,456) ≈ Java 游戏窗坐标 (223,455)，差 ≤1px）。两侧像素坐标天然对齐。

## 4. 三条对比流（compare-java-web.sh）

```
scripts/compare-java-web.sh menu     [java|web|compare|both(默认)]
scripts/compare-java-web.sh settings [java|web|compare|both]
scripts/compare-java-web.sh caldera  [java|web|compare|both]
scripts/compare-java-web.sh caldera15[java|web|compare|both]
```
产物：基线 `$XVFB_DIR/baseline-v1608/<state>-java.png`、Web 截图 `$XVFB_DIR/run/<state>-web.png`、
`$XVFB_DIR/run/<state>-heat.png` + `$RUN/<state>-report.json`。`side=compare` 只重跑对比。

- **menu**：Java 侧 java-shot 8s；Web 侧 `ab set viewport 900x700` → open → 轮询 `__game.state.isMenu` → 截图。
- **settings**：Java 点击 Settings (411,466)（xdo.py XTest 注入）；Web 用 `web_click_text Settings`
  （scene 树遍历 `getText()===\`Settings\`` 的可见元素 → `localToStageCoordinates` 取中心 → canvas 上
  dispatch 真实 PointerEvent down/up，走端口完整输入管线）。两侧拍完再 Esc 关闭对话框。
- **caldera / caldera15**：Java 走 Play→Custom Game→地图列表→Launch（见 §6）；Web 用
  `__game.startGame(maps.all.find(m=>m.fi.name()==='caldera.msav'), {})` 精确进图，初始（10s 稳定后）
  与 15s 两张。

浏览器纪律（W24 协议）：每条 agent-browser 命令都包
`flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock`（脚本内已封装为 `ab()`）；
禁止 `agent-browser close / record / --session`。

## 5. 哪些对比是"有效的"（重要！）

| 对比 | 有效性 | 原因 |
|---|---|---|
| caldera / caldera15 游戏内 | **有效（主要验收手段）** | 地图文件固定 → 地形/矿区/生成物确定；Issue 3.1 的 "<5% 差异率" 验收就用它 |
| menu 像素全帧 | **无效（高差异是设计使然）** | 主菜单背景地形是**随机种子过程生成**，两次启动都不一样；且 UI 半透明叠在随机地形上、字体抗锯齿栅格化不同 |
| menu 结构对比 | 有效（弱） | 用 grid 数字核对按钮列位置/布局，而非像素 |
| settings 打开态 | 有效（弱） | 对话框内 UI 结构；背景 dim 比例用平均亮度比值（Java dim/menu≈0.16，port≈0.15，见 W24 triage Issue 3.2） |
| 两图黑边（1280 屏左右各 190px 黑列） | 无效 | 永远 0% 差异，无信息 |

实测佐证（W24-8）：Java menu vs Web menu 全帧 **84.50%**（随机地形使然）；即使
`--search` 也找不到低差异对齐（因为根本不存在）；按钮列小区域 85-92%（同一原因：半透明
按钮叠随机地形）。**用 caldera 游戏内对比做像素级验收，menu 只做结构/布局验收。**

另外两条已知系统性差异（对比时要心里有数）：
- Web 端菜单整体偏亮（menu 全幅均值 web≈93 vs Java 裁窗后≈72；全屏含黑边口径为
  port 103 vs java 49.5，W24 triage 已记录）。`--lumamatch` 可把 B 亮度缩放到 A 再比，
  分离"亮度管线差异"与"结构差异"（对确定性地图最有用）。
- 抗锯齿/字体栅格化差异会让 UI 文本区域天然有非零 diff，阈值 12 已吸收大部分。

## 6. Java 侧 Custom Game 驾驶（xdo + 视觉定位）

注入原语：`DISPLAY=:99 python3 /tmp/xlibs/xdo.py click X Y`（XTest），坐标为 **1280x720 屏幕坐标**。
找按钮坐标的标准办法（脚本里 JAVA_CUSTOM_GAME/JAVA_MAP_CALDERA/JAVA_LAUNCH 变量就是这样来的）：
```bash
/home/z/mindustry-ref/xvfb/java-shot.sh probe-<step> 2   # 截当前对话框
z-ai vision -p "give pixel center of the CUSTOM GAME button" -i /home/z/mindustry-ref/xvfb/probe-<step>.png
```
Mindustry 流程：主菜单 Play → 对话框内 Custom Game → 内置地图列表（serpulo/wasteland/caldera…，
需要滚动则 `xdo.py click` 滚动条或对列表逐行探测）→ 选中后 Launch。每步 sleep 1-2s。
注意：坐标是 UI 版式相关常数，客户端更新后按上法重推。

## 7. 内存纪律

- Java 客户端启动前 `free -m` available > 1200MB（java-shot.sh 已强制）；不足时**等待**或让占用方收尾，
  禁止硬启动。
- 同一时间只允许一个 Java 客户端（W24-xvfb.lock）。
- 用完杀掉释放 ~1GB：`/home/z/mindustry-ref/xvfb/java-shot.sh stop`（即 pkill -f Mindustry.jar）。
- agent-browser 偶发 EAGAIN/page_wedged → 命令全部 flock 包裹（本脚本已做）、必要时 `free -m` 自查。

## 8. 已产基线（baseline-v1608/）

| 文件 | 状态 | 来源 |
|---|---|---|
| menu-java.png | 主菜单 | W24-8（详见 W24-8-PROGRESS.md 的来源标注） |
| settings-java.png | 设置对话框打开 | 同上 |
| caldera-java.png / caldera15-java.png | caldera 进图初始/15s | 见 W24-8-PROGRESS.md（若标注"受阻"则未产） |

复用建议：验收对比用 `side=web` 或 `side=compare` 直接拿现成基线，不要无谓地反复起 Java。

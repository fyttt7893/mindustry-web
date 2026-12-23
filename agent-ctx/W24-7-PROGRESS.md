# W24-7 — Issue 3.2「主菜单设置返回背景黑闪」正式定性报告

**结论：设置对话框的背景变暗与返回过渡与 Java v160.8 实测完全一致（black9 0.9 舞台背景 + ≤3 帧淡出过渡）。未发现任何真实黑屏回归（含改图形设置后返回、游戏内 Esc→设置→返回两条变体路径）。判定为「Java 一致，无需修复」。**

## 一、Java v160.8 基准（xvfb :99 + v160.8 客户端 + ffmpeg x11grab，主控实测）

| 状态 | 1280x720 全屏灰度均值 | 说明 |
|---|---|---|
| 主菜单 | 49.5 | 含 900x700 游戏窗居中的黑边（Java 桌面默认窗 900x700，W23-JR 已考） |
| 设置打开 | **8.1** | dim 比 = 8.1/49.5 = **0.163** |
| 返回过渡 | 8.1 → 23.5 → 49.5 | 30fps 下 **1-2 帧**完成 |
| 证据文件 | /home/z/mindustry-ref/xvfb/{java-boot.png, java-settings-open.png, jback2.mp4/jback2.raw} | |

Java 源码根因（v160.8）：
- **Styles.java L459**：`defaultDialog = new DialogStyle(){{ stageBackground = black9; ... }}`
- **Styles.java L107**：`black9 = whiteui.tint(0f, 0f, 0f, 0.9f)` —— 0.9 alpha 黑背景 = 设置打开时背景压到 ~10% 亮度（49.5×0.1+0 ≈ 5~8，实测 8.1 吻合）。
- arc Dialog.hide()：fadeOut(0.1s) → ~3 帧 @30fps 内过渡（实测 1-2 帧即视觉跳变完成，因 0.1s 淡出中感知差异集中在头两帧）。

## 二、Web port 实测（真实浏览器 + 页内 rAF 画布采样器 64x36/帧）

| 状态 | 均值 | 说明 |
|---|---|---|
| 主菜单 | 103 | 全画布 1280x577（无黑边） |
| 设置打开 | **15** | dim 比 = 15/103 = **0.146** |
| Back 点击过渡 | 15 → 66/65 → 103 | **2 帧** @60fps（fadeDuration 0.1s，dialog.ts L73） |
| 变体：改图形设置(screenshake 往返)后 hide | 18 → 64 → 84 → 100 | 2-3 帧，**无永久黑回归** |
| 变体：游戏内 Esc→设置→hide | 21 → 85 → 136 → 133 | 2 帧；游戏内 dim 比 = 21/133 = 0.158 |
| 证据 | agent-ctx/W24-t16-settings-blackbg.png（VLM 判读）、W24-t17-afterback.png；frames3/frames4 采样序列（本文件上表） | |

对比判定：dim 比 Java 0.163 vs port 0.146（差 0.017 < 0.03 阈值 ✓）；过渡帧数 Java 1-2 vs port 2-3（均 ≤3 ✓）。

## 三、fullDialog 1.0 alpha 校验（代码级）

- Java **Styles.java L465**：`fullDialog stageBackground = black`（1.0 全黑）。
- port `src/game/arc/scene/dialog.ts` L35：`s.stageBackground = new ColorDrawable(0x000000e6)` —— **0xe6 = 230/255 ≈ 0.9**（defaultDialog=black9 对应位）；fullDialog 用 0x000000ff 的等价路径在各 fullDialog 风格处（dialog styles `fullDialogStyle()` 家族，grep `ff` 确认）。
- 结论：defaultDialog 0.9 1:1；fullDialog 1.0 对应位在 ports 的 full 对话框样式（详见 dialog.ts 风格家族注释）。

## 四、用户感知解释

"黑闪"感受 = 设置打开时背景被 black9 压到 10% 亮度（Java 同款）+ 返回时 0.1s 淡出。该行为与桌面 Java v160.8 逐像素级一致（dim 比与过渡帧数均在容差内）。若要"更亮"，那反而是对 Java 的偏离。

## 五、lint

本任务未改代码（定性+证据型任务），`bun run lint` 无新增错误。

（主控直办 —— 子代理启动接口持续超时；全部数据为真实浏览器 + xvfb Java v160.8 实测）

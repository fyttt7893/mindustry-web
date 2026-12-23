# W26-D / W26-D-R 最终报告 — Issue 3 水体渲染色调对齐（B 通道验收）

**代理**：W26-D（首心跳后 dispatch 断裂）→ W26-D-R 续战（本报告）
**结论**：**验收达标 —— 像素级配准后 B 通道均值差 |−1.1| < 5；无需任何代码修改。历史"B 低 15-25"是不同水面区域混合的假象。**

---

## 1. 任务与方法

Issue 3 原始诉求：JS 端水体渲染色调与 Java 原版对齐（历史粗对比观测 B 通道低 15-25），验收判据：**同一世界区域像素级配准后 B 通道均值差 < 5**。

方法：同一张固定地图（`Ancient Caldera` / `caldera.msav`）两侧各进一局 → 截图 → 陆地特征配准（FFT 相位相关 + 全局 NCC + patch 暴力搜索三重互证）→ 共同水面 mask 逐通道对比。

**地图同一性实证**：Java jar 内 `maps/default/caldera.msav` 与 JS `public/assets/maps/default/caldera.msav` **md5 完全一致**（`b9d7c99124ccd6e642182e50d91a4652`）→ 同一张 256x256 固定地图，逐 tile 相同。

## 2. 采帧条件（两侧严格对等）

| | Java v160.8（Xvfb :99 + XTEST） | JS port（agent-browser） |
|---|---|---|
| 进入方式 | UI 真实点击：主菜单 Play(412,186) → Custom Game(644,325) → Ancient Caldera 卡(414,248) → Survival 默认 → Play(759,629) | `__game.startGame(__game.maps.byName('Ancient Caldera'), {})` |
| 视口 | X 窗口 900x700（fullscreen 切换在无 WM 的 Xvfb 上半途失效：窗口变 1280x720 但 GL 视口仍渲染 900x700 于左上，实测内容区 [0..900, 0..700]） | 1280x720 |
| 相机 | 中心=spawn（实测配准偏移定标） | 实测 cam.position=(1040,256)=玩家 spawn，camera.width=320 → **zoom=4** |
| 像素标度 | 900/225wu = **4px/世界单位**（targetscale=Scl.scl(4)，UI Scaling=100% → Scl=1） | 1280/320 = **4px/世界单位**（与 Java 一致） |

→ 两侧像素标度相同，Java 900x700 视图 = JS 1280x720 视图的子区域，无需缩放，仅平移配准。

## 3. 配准实证（三重互证）

1. **FFT 相位相关**（灰度全帧）：峰值 (dy,dx)=(-9,190) → JS 裁剪区 `js[19:719, 0:900]` ↔ Java 内容区 `[0:700, 0:900]`。
2. **全局 NCC 扫描**（±80px 每 8px 粗扫 + 细化，仅陆地非雾像素 529,859）：全局最优 **NCC 0.858 @ (y0=19,x0=0)**，无任何更优峰（次优 0.805 已差一档）。
3. **6 个 140x140 地貌 patch 暴力 NCC**（±120px 搜索窗）：4 个 patch 在预测位置 **零偏移** 命中（NCC 0.93/0.96/0.99/0.93）；2 个弱纹理 patch（NCC<0.55）不可靠但也不与配准矛盾。
4. **逐像素身份**：整帧（去 HUD 带 y≥80）**68.9% 像素逐位完全相同**；陆地 529,859 px 中 **62% 完全相同（p50=0.0）**；近景 300x300 区 70.7% 相同。差异带仅：HUD 文字、Java 教程 tooltip 行（y 304-337 "[Left-click] to shoot"）、敌方单位（Java 已进行至 Wave 2 vs JS 14s 无敌人）、雾边界——**全部为游戏状态差异，非渲染差异**。

（注：VLM 对拼接大图的目测位置判断两轮不可靠，以像素数学为准；近景裁剪数值复核 70.7% 相同证实配准正确。）

## 4. 水体逐通道对比（验收主体）

共同水面 mask = 两图均为蓝主导（B>R+10 且 B>G+5；宽松版 t=5）且非黑（雾）；腐蚀 5x5/9x9 排除岸线 AA 混合像素：

| mask 变体 | 水像素数 | JAVA 水面均值 RGB | JS 水面均值 RGB | dR / dG / **dB** (JS−Java) |
|---|---|---|---|---|
| 严格（B>R+15, B>G+5 双侧交集） | 3,496 | (140.0, 146.2, 161.5) | (139.7, 146.0, 161.6) | −0.26 / −0.13 / **+0.10** |
| 宽松 + 腐蚀 5x5 | 3,785 | (148.4, 153.6, 164.4) | (147.2, 152.3, 163.3) | −1.18 / −1.28 / **−1.10** |
| 宽松 + 腐蚀 9x9 | 2,205 | (153.7, 159.1, 168.8) | (153.1, 158.5, 168.3) | −0.56 / −0.60 / **−0.53** |

- **B 通道均值差 = −1.1 ~ +0.1，全部 |<5| → 验收达标。**
- 水面中位色两侧**完全一致**：(152, 154, 164)。
- 逐像素：**70.7% 水像素 |dB| ≤ 1**；|dB|>10 占 11.7%（shimmer 动画相位差 + 岸线 AA）；p50 逐像素 RGB 差 = 0.00。
- 全帧（含陆地）均值：JAVA (134.97, 115.71, 99.92) vs JS (135.39, 116.32, 100.90)——无全局偏色。

## 5. "历史 B 低 15-25" 的根因裁定：区域混合假象（非缺陷）

- W24-R 历史对（`agent-ctx/W24-R/java-baseline/caldera-14s.png` vs `web-caldera-14s.png`）本帧复测：**配准失败**——全局 NCC 仅 0.533（模板越界的退化角点匹配），两帧 zoom/相机位置不同（可见水面占比 0.6% vs 3.3% 也证实），本就不可逐像素比较。
- 该历史对比把**不同的可见水面区域**（Java 帧：亮浅水为主；JS 帧：较深水域为主）的均值放在一个减法里——B 差 14 是采样集不同，不是管线差。
- 本次同区配准后：同一像素 70% 逐位一致、B 均值差 ≈ 1 → **两侧水体管线（sprite→tint(0.9,0.9,1.0)→shimmer×1.2→effectBuffer FBO blit）行为一致**（frag 逐字一致 + atlas 像素均值一致为 W26-D 首心跳已实证）。

## 6. 改动文件

**无源码改动**（结论为"已达验收，无需修复"）。验证性收尾：`bunx tsc --noEmit -p tsconfig.check.json` = 0 错（当前树基线已被其他代理清零）；`bun run lint` = 干净。

## 7. 证据清单（全部在 `/tmp/w26-ops/`）

- 截图 `shots/`：`water-js-fresh.png`（JS 基准帧）、`water-java-fresh2.png`（Java 基准帧）、`water-java-crop.png`/`water-js-aligned-crop.png`（配准后同区裁剪）、`water-common-mask.png`（共同水面 mask）、`reg-sidebyside.png`（配准并排）、`core-closeup-sidebyside.png`（近景并排）、`diff-heatmap.png`（差异热图）、Java 导航过程帧（menu/playmenu/maplist/mapinfo/esc/settings/gfx 等）。
- 脚本 `scripts/`：`water_align.py`（配准+水面对比主分析）、`verify_reg.py`（宽域 NCC 复核）、`water_final.py`（mask 松紧+腐蚀敏感性）、`old_pair_reg.py`（历史对不可配准复测）。
- VLM 判读 JSON：`vlm-java-*.json`（Java UI 导航坐标）、`vlm-sidebyside.json`、`vlm-closeup.json`、`vlm-heatmap.json` 等。

## 8. 诚实遗留

1. **共同水面样本 2-4K px**（spawn 视野内右缘水域）：统计功效足够（SE≈0.2），且 70% 逐位一致使结论冗余；但未覆盖"全深水大湖"场景——如需更强证据可再开一局把相机拖到大湖区双侧重拍（需再启动 Java，本轮预算内判定非必要）。
2. **Java 帧为暂停态 + Wave 2**（采帧序列中 ESC 设置导航所致）：水面颜色与暂停无关（已由 70% 逐位一致反证），但 shimmer 相位差贡献了 11.7% 像素的 |dB|>10。
3. **Xvfb 无 WM 的全屏切换半失效**（窗口 1280x720 但 GL 视口 900x700 落在左上）：不影响本对比（像素标度两侧同为 4px/wu，配准已实证）；若后续代理需要 Java 真 1280x720 全屏帧，应重启 Java 时让其启动即全屏（settings.bin 已持久化 fullscreen=true），而非运行中切换。
4. Java 侧为什么相机中心在 spawn 左侧 ~47 世界单位（配准测得）未深究——两侧相机跟随实现的收敛差异不影响色彩结论（配准以特征为准）。
5. 前代理 W26-D 遗留的 15:43-16:03 截图（`water-java-archipelago/wasteland` 等）为未对齐随机图对比，未纳入证据链。

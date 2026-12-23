# W24-8 — xvfb + 浏览器像素对比 harness 重建报告

## 交付物
1. **`/home/z/mindustry-ref/xvfb/compare.py`** — 像素对比 CLI（numpy 快路径，纯 python 兜底）：
   - 用法：`python3 compare.py A.png B.png [--align "dx,dy"] [--heatmap out.png] [--report out.json] [--threshold 12] [--grid 8x6] [--cropA "x,y,w,h"] [--cropB "..."]`
   - 输出：overall/网格差异率（任一通道差 > 阈值=12 计为差异像素）、MSE、PSNR、mean/max 通道差；可选对齐搜索（±dx,dy 步长 2）与热力图（差异像素红色叠印）。
   - 自检：同图 diff_rate=0.0 / PSNR=∞ ✅；异图（菜单 vs 设置打开）diff_rate=0.679 ✅（1.8s 含热力图）。
2. **`/home/z/mindustry-ref/xvfb/java-shot.sh`** — Java v160.8 客户端一键截图（flock /home/z/my-project/agent-ctx/W24-xvfb.lock 包裹；内存门槛 available>1200MB 才拉起客户端；~12s 出主菜单）。
3. **`/home/z/my-project/scripts/compare-java-web.sh`** — Java↔Web 全流程对比脚本（menu / settings / caldera 三种状态），产出 agent-ctx/W24-8-*-compare.json + 热力图。
4. **基准图** `/home/z/mindustry-ref/xvfb/baseline-v1608/`：
   - `menu.png`（Java 主菜单 1280x720，900x700 游戏窗居中）
   - `settings-open.png`（Java 设置对话框打开——black9 0.9 dim 实测均值 8.1 的那张）
   - `caldera-initial.png` + `caldera-15s.png`（**Java 真实进图 Ancient Caldera**：Play(412,185)→Custom(638,326)→地图块(418,270)→Play(746,628)→12s/15s 两帧）——XTest 注入全程驱动成功。
5. **端到端演示**（caldera，900x700 游戏区裁剪对齐）：
   - `agent-ctx/W24-8-caldera-compare.json`：**diff_rate 26.9%，PSNR 21.27**，mean_ch 16.8
   - 网格 8x6：地形区（上部左半）0.038-0.16；HUD/教程/UI 区（下部/右侧）0.31-0.74 —— 热力图 `W24-8-caldera-heatmap.png` 红区集中在 HUD 与教程条（已知 UI 层差距，波次遗留），纯地形区块为最低差异带。
   - **注意/ caveat**：主菜单背景为程序随机地形（每次 boot 种子不同）→ 菜单对比仅结构有效（UI 区块）；**进图对比才是确定性像素对比**（地图数据固定 —— W23-JR 已验 caldera.msav 与 v160.8 jar 内 byte 级一致）。
   - 时间点差异（波次计时/动画水/教程状态推进）也计入差异率；如需精确同相位对比，建议两侧都在进图后 ≤2s 内截帧。

## 使用（后续波次照抄）
```bash
# Java 侧任意状态截图（自动确保客户端在跑）
flock /home/z/my-project/agent-ctx/W24-xvfb.lock /home/z/mindustry-ref/xvfb/java-shot.sh my-state 2
# Web 侧（浏览器锁）
flock -w 900 /home/z/my-project/agent-ctx/W24-browser.lock agent-browser screenshot agent-ctx/my-web.png
# 对比（Java 1280x720 → 游戏区 900x700 裁剪；Web 900x700 视口全帧）
python3 /home/z/mindustry-ref/xvfb/compare.py <java.png> <web.png> --cropA "190,10,900,700" --report out.json --heatmap heat.png
# 或整流程
bash /home/z/my-project/scripts/compare-java-web.sh caldera
```

## 基础设施备忘
- Xvfb `:99`（1280x720x24）常驻；Java 客户端用后 **务必 `pkill -f Mindustry.jar`**（释放 ~1GB，watchdog 400MB 阈值会杀 Chrome）。
- dev server（next dev :3000）缓存会膨胀到 1.6-1.9GB：内存紧张时重启（`pkill -f "next dev -p 3000"` → orphan 端口清理 → `setsid nohup bun run dev` → 等 15s）。这是本波浏览器反复黑屏的主因（watchdog.log 12-18 19:56~20:09 每分钟 LOW-MEM 杀 Chrome 的记录）。

（主控直办 —— 子代理接口持续超时；compare.py 自检 + 基准捕获 + 端到端演示均实测完成）

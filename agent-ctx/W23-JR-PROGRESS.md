# W23-JR — Ancient Caldera 渲染差异根因修复（地图数据对齐 v160.8）

## 计划（预算 75min）
1. [~10min] 地图数据核对：unzip v160.8 jar 中 .msav 与 JS 端 public/assets/maps 逐一比对（sha256）
2. [~20min] 相机/视口对齐：对照 Java v160.8（ClientLauncher/Renderer/Control/Scl 源码行号）与 JS 端 renderer.ts/control.ts；用 CDP 以 900x700 视口重截 JS 场景 → compare.py 差异率
3. [~10min] 渐晕对齐：定位 Java 端边缘变暗来源（源码），对齐 JS
4. [~10min] UI 差异仅记录（建筑菜单/教程条/N 按钮）
5. [~10min] lint + 结论/数据落盘

## 关键事实（已核实）
- JS 端 caldera.msav 与 v160.8 jar 内的 maps/default/caldera.msav **byte 级一致**
  - sha256: b532d24bb22601233867f0ded85ecddf084210092f09d902245e3e666f31eb36（两端相同）
  - md5: b9d7c99124ccd6e642182e50d91a4652
  - ⇒ "矿石分布错位 = 旧版地图数据" 假设**不成立**；差异来自视口/渲染路径
- Java 基准 1280x720 截图实测：左右各 190px、上下各 10px 黑边 ⇒ Java 游戏窗口实际 900x700
  （Mindustry 桌面默认窗口尺寸，居中于 1280x720 Xvfb 屏，露出黑色桌面背景）
  ⇒ JS 全屏 1280x720 无黑边 = **窗口尺寸差异**，非 zoom 公式差异
- Java 相机（v160.8 源码）：
  - Renderer.java:59 `targetscale = Scl.scl(4)`，桌面 Scl=1（Scl.java:29-30 isDesktop→product=1）⇒ 4
  - Renderer.java:198-199 `camera.width = graphics.getWidth()/camerascale; height 同`
  - 900x700 窗口 ⇒ 视野 225x175 世界单位 = 28.1 x 21.9 tiles（tile=8u）
  - Control.java:97-107 WorldLoadEvent → camera.position.set(core)
- JS 相机（对照实现）：graphics/renderer.ts:153-156 targetscale=Scl.sclx(4)、:344-345/:424-425 camera.width=pixelWidth()/camerascale；arc/util/math.ts Scl.scl=1
  ⇒ 逻辑与 Java 一致；1280x720 画布下视野 320x180 = 40 x 22.5 tiles —— 正是"视口差异"来源

## 进度
- [x] 地图数据核对（结论：数据一致，无需替换）
- [ ] 900x700 视口重截 + 差异率复测
- [ ] 渐晕定位
- [ ] UI 差异清单
- [ ] lint

## 结论
（待补）

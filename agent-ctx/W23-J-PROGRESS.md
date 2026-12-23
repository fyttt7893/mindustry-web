# W23-J Ancient Caldera 渲染对比

## 计划（预算 90min）
1. [0-25min] JS 端进 Ancient Caldera + 截图 1280x720 → W23-J-js-caldera.png
   - 查 JS maps 加载 API（grep caldera）+ Java AutoRun mod 的进图调用对照
2. [25-50min] compare.py 对 15s 基准 → 差异率 + 热点网格
3. [50-75min] 根因修复：autotile / 特殊区块 / z-order / 噪声地板（对照 Java v160.8 源码）
4. [75-90min] 复测 + 报告落盘 + lint

## 基建
- Java 基准: /home/z/mindustry-ref/xvfb/baseline-v1608/ancient-caldera-{initial,5s,15s}.png (1280x720)
- 对比: python3 /home/z/mindustry-ref/xvfb/compare.py A B [--align shift] [--heatmap x.png] [--report x.json]

## 进度
- [进行中] 环境探查

## 结论
（待补）

# W27-A2R FINAL — 带电钻头消失 Bug 修复（主控代收尾）

**Task ID**: W27-A2R（P0）· 状态：修复全部落盘 + 主控收尾验证完成
（原代理 dispatch 断裂，按"超时≠失败"铁律抢救：其 T1-T6 已全部实施，本文件为主控代完成的 T7 收尾）

## 修复内容（全部落盘，Java 行号对照见 W27-A1-FINAL.md）
1. **F1 (P0)**：buildblock.ts 工地 plan 失效分支移除 `this.tile.remove()`——对齐 Java ConstructBlock.java L240-246（只 remove() 实体组，从不动 tile）。**这是钻头消失的直接根因**：直放（setBlock 跳过工地）不消失、经工地施工的大钻头消失——与 W26-B "带电钻头 15 秒消失、无电钻头不受影响（小钻头 build1/2 即插即用无工期）"完全吻合。
2. **F2 (P0)**：regen-projector / payload-router read/write 字节失配修复（legacy-saves.ts 等）——战役图加载失败根治。
3. **F4 (P2)**：building.ts timeToSleep 60*1 → 60*60（Java 60 秒）。
4. **F5 (P2)**：game.ts startGame 失败 catch 加 world.clear() 防半载残片。

## 主控收尾验证（T7）
- **census（全地图加载扫描）**：`agent-ctx/W27-A2R-mapscan-all.ts` → **62/62 全 ok、0 失败**（含 origin/erekir 战役系全部恢复；W26 时代 3/3 必失败的 caldera/origin 类图全绿；最大图 hidden/247.msav 31586 建筑读取完整）
- **tsc**：0 错（payloadhint.ts L101 TS2532 由主控补 undefined 兜底修）
- **lint**：0 错
- 浏览器端验收：见主控 Phase 3 统一执行（W27-MASTER-PROGRESS.md）

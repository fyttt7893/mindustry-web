# W27 主控进度（Phase 1 → Phase 3 实时记录）

## Phase 1 — Infra & Triage（2026-12-23 15:00-15:45 完成）

### 沙箱再次重置恢复（主控直办）
| 设施 | 恢复动作 | 实测证据 |
|---|---|---|
| git 双 remote | main-repo + backup 重建（backup 名满足 auto-backup.sh 护栏） | git remote -v 双仓库 |
| 工作区同步 | 发现本地是旧快照（src 缺 67 文件/31920 行，added:0 纯子集）→ `git reset --hard main-repo/main`（6e98862） | unitfactory.ts 938 行回归；lint 0 错；tsc 0 错 |
| Java v160.8 源码树 | 重新下载 tag v160.8 zip 解压 | /home/z/mindustry-ref/Mindustry-160.8/ |
| MindustryX 参考 | 重新克隆 | /home/z/mindustryx-ref/ |
| v160.8 官方服务器 | 重新下载 server-release.jar（19.3MB sha256 faeaf247a8b6 与 W26 记录一致）→ FIFO 方式启动 → FIFO 发 `host` | :6567 LISTEN，"Opened a server on port 6567" |
| Xvfb :99 | 重启 + pip3 install python-xlib | XLIB-OK |
| 备份循环 | nohup auto-backup-loop.sh | /tmp/w24-ops/backup.heartbeat 15:10 |
| dev server | 僵死后重启（内存 4GB 紧张：浏览器+dev+java 同驻会 OOM，Chrome 用完必须 close） | GET / 200 |
| mdnet-bridge :3030 | 沙箱重置后幸存 | ss LISTEN |

### P0 复现（真实浏览器 agent-browser）
**Issue 2（ESC 双触发）— 已复现 ✅**
- 方法：进入 Wasteland 游戏后纯快速连按 ESC（250ms 间隔 ×10 次，无 eval 间隔干扰）
- 结果：10 次（偶数次应回到 closed）终态卡 **OPEN** —— 存在按键被吞/双触发
- 对照：600ms 间隔逐次按键完全正常（开/关交替）；250ms+eval（实际 ~550ms）也正常
- 与 W26 遗留描述吻合："ESC 关对话框同帧 pause menu 也会打开（JS hasDialog 瞬时读 false，Java Control.java L746-754 keyTap gate 挡住此路径）"

**Issue 1（带电钻头 15 秒消失）— 未能在主控路径复现 ⚠️（如实记录）**
- 尝试 A：Wasteland 图 `tile.setBlock` 直放 laser-drill + power-source + power-node，28 秒后钻头/节点均存活
- 尝试 B：`control.input.placeAt`（真实 BuildPlan 施工路径）+ 玩家 unit 传送就位：power-source 建成，laser-drill 计划 25 秒未施工（卡 plan）——但无"消失"发生
- W26-B 记录："放置 power node/source 后 15 秒内消失（三局稳定复现）；疑与 power node autolink 或**受损图状态**相关"。主控两次路径未触发，特定条件（矿上/受损存档/UI 施工完成态）待子代理深度排查
- 附加发现：Caldera 地图加载报 `Error reading region "map": Failed to read tile entity … DataView offset`（W26 遗留 readRegion 错位问题的实锤，Caldera 直接 load 失败）

### Phase 2 派发清单（高并发 16 子代理）
- P0：A1（钻头根因 Java 对照审计）、A2（钻头修复+复现场景攻坚）、A3（ESC keyTap gate 对齐修复）
- P1 Issue 3 流水线 5 代理：B1 调研 / B2 API 垫片 / B3 @Remote 网络 / B4 JVM 解释器 PoC / B5 测试+PoC Mod+文档
- P1 Issue 4：C1-C5 每人 4 个空转设置接线（共 20 个）
- P1 Issue 5：D1 UnitAssembler / D2 单位互推物理 / D3 Logic 高级指令
- P2 Issue 6：主控直办（仓库瘦身）

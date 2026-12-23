# W21-V3 PROGRESS — 浏览器验证收官（V2/V4 后继）

- 启动：2025-12-12（主控派发，轮次预算 ≤45）
- 使命：① 补拍 V1 i2（erekir 地形 + metal-tiles）② i4 指挥/附身 ③ i5 战役重进数值
  ④ i7 mdtx UI 十项 ⑤ i9 模组（4 全链 + 6 导入）⑥ 报告 W21-V2.md / W21-V4.md / 追加 W21-V1.md。
- 已读：SHARED-BRIEF、V2/V4 PROGRESS、tmp-w21v2/{lib,run-i4,run-i5}.sh、
  tmp-w21v4/{lib,run-i7,serve}.py(实为 .sh/.py 混)、tmp-w20r4/s3.sh L19-35、
  tmp-w20r2/enter.sh、tmp-w21v1/{libv1,v1}.sh、W21-A7.md（§5 十项）、W21-A9.md（§6 手册）。

## 环境基线（实测）
- serve.py :3009 运行中（404=可达）；dev :3000=200；锁空闲；watchdog pid=1666 运行中。
- chrome 0 进程；V1 无残留进程。maps：erekir 含 crossroads/karst（karst=600x600，V1 日志证实）。
- metal-tiles-1..13 均为 FloorBlock（blocks.ts L1439-1471）；metal-wall-1/2、colored-floor/wall 存在。
- V1 失败根因分析（v1-run.log）：
  1) karst 600x600 页面 jank ~100s+ → mapcenter/census eval 超时空 → far-shot SKIPPED；
  2) edgespot/findarea 返回 JSON 引号形式 `"x=…"`，`rg -q '^x='` 锚定匹配失败 →
     metal patch "no open area" + 全部 i2 close-up 跳过。修法：uq() 剥引号 + evr() 重试 + settle2()。
- 模组 internalName（zip mod.json 实测）：erekir-junction（无 s，块=文件名：erekir-junction-beryllium-router /
  duct-bridge-alt / duct-junction）、darkness、sapphirium、fenadi、nivea-melt、only-routers、
  cat-ears-mod、conveyor-utilities、bigger-turrets、ceruisaim。

## 导航修法（V24 确诊，照抄 s3.sh L19-35）
- walkrow()：cls|text|cx,cy 行（JSON 解码）→ 真鼠标 rclick。
- Sandbox：`^(TextButton|CheckBox)\|(Sandbox|沙盒)\|`；Play：`^TextButton\|(Play|开始游戏)\|` 锚定 + max-y。
- 轮询 state==PLAY ≤40s。落点：tmp-w21v2/lib.sh + run-i4.sh[2]、tmp-w21v4/lib.sh enter_game()。

## 执行清单（随做随勾）
- [ ] 0. tmp-w21v3/{w3.sh,run1-i2.sh} + 两处 lib 修补
- [ ] 1. i2 补拍（W21-V1-i2-5-erekir-{far,close} / W21-V1-i2-6-metal-{far,close,…}）+ VLM + W21-V1.md 追加
- [ ] 2. i4（W21-V2-i4-* + result.json）
- [ ] 3. i5（N0-N4 数值表 + result.json，断言 N2==N1 且 N3==N1）
- [ ] 4. i7（W21-V4-i7-* 十项）
- [ ] 5. i9（W21-V4-i9-<mod>-*，4 全链 + 6 导入）
- [ ] 6. 报告 + PROGRESS 补全
- [ ] 7. 收尾（kill -CONT 1666、锁释放、会话 close、chrome 退出确认、lint+tsc）

## 日志
- [r6] 环境与文档核对完毕；写 tmp-w21v3 三件 + lib 修补。

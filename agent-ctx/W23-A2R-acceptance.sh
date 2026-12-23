#!/usr/bin/env bash
# W23-A2R F/B 键浏览器验收脚本（boot 恢复后直接跑）
# 用法: bash agent-ctx/W23-A2R-acceptance.sh
# 前置: dev server :3000 运行中; agent-browser 可用
set -u
E() { agent-browser eval "$1" --timeout 25000; }
shot() { agent-browser screenshot "agent-ctx/$1" 2>&1 | tail -1; }

agent-browser open http://localhost:3000 >/dev/null 2>&1
sleep 40
E "JSON.stringify({game: typeof __game, menu: typeof __game!=='undefined' && __game.state.isMenu})"

# 1) 进世界（小图快速生成）
E "window.__t0 = Date.now(); __game.startGame(null,{width:96,height:96,seed:4242}).then(()=>{window.__t1=Date.now()}).catch(e=>{window.__err=String(e)})"
sleep 12
E "JSON.stringify({err: window.__err||null, ms: window.__t1-window.__t0})"

# 鼠标移到画布中心（≈核心/player 出生点）
agent-browser mouse move 640 360
sleep 1

# 2) F 键: keydown → schemX/schemY 武装 + 拖拽预览
E "window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyF',key:'f'}))"
sleep 1
E "const i=__game.control.input; JSON.stringify({schemX:i.schemX,schemY:i.schemY,mode:i.mode})"   # 期望: 非 -1 的 tile 坐标, mode=0
agent-browser mouse move 700 420
sleep 1
shot W23-A2R-01.png   # 期望画面: accent 双线框选预览(Java drawTop L140-141)

# 3) F 释放 → createSchematicFromWorld + useSchematic（捕获核心区域 → selectPlans 非空）
E "window.__spy=[]; const i=__game.control.input; const u=i.useSchematic.bind(i); i.useSchematic=(s,c)=>{window.__spy.push('useSchematic'); return u(s,c)}; window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyF',key:'f'}))"
sleep 1
E "const i=__game.control.input; JSON.stringify({spy:window.__spy, selectPlans:i.selectPlans.length, lastSchematic:!!i.lastSchematic, schemX:i.schemX})"
# 期望: spy=['useSchematic'], selectPlans>0（鼠标拖过的核心区域被捕获为蓝图 ghost）, schemX=-1（复位）

# 4) B 键: keydown → 同一 schemX 武装 + sap 色重建预览
agent-browser mouse move 640 360; sleep 0.3
E "window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyB',key:'b'}))"
sleep 1
E "const i=__game.control.input; JSON.stringify({schemX:i.schemX,schemY:i.schemY})"
agent-browser mouse move 720 460
sleep 1
shot W23-A2R-02.png   # 期望画面: sapBullet 色重建框选预览(Java drawTop L142-143)

# 5) B 释放 → rebuildArea（spy 证明 B release 路径调用了它）
E "window.__rb=null; const i=__game.control.input; const r=i.rebuildArea.bind(i); i.rebuildArea=(a,b,c,d)=>{window.__rb=[a,b,c,d]; return r(a,b,c,d)}; window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyB',key:'b'}))"
sleep 1
E "JSON.stringify({called: window.__rb!==null, rect: window.__rb, schemX:__game.control.input.schemX})"
# 期望: called=true, rect=[schemX,schemY,rawCursorX,rawCursorY]4个tile值, schemX=-1（复位）

echo "=== 验收完成，核对 W23-A2R-01/02.png 与上述 JSON 输出 ==="

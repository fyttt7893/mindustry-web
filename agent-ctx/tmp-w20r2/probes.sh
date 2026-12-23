# W20R-R2c sector-save probes (source after lib.sh: source lib.sh W20R-R2c; source probes.sh)
# player unit position + game state
GSTATE='(() => { const g=window.__game; if(!g) return JSON.stringify({err:"nogame"});
  const u=g.control&&g.control.playerUnit? g.control.playerUnit():null;
  const cam=g.renderer&&g.renderer.camera? g.renderer.camera.position:null;
  return JSON.stringify({ st: g.state.isPlaying?"PLAY":(g.state.isMenu?"MENU":String(g.state.st)),
    sector: g.state.rules.sector, wave: g.state.wave, wavetime: Math.round(g.state.wavetime),
    tick: Math.round(g.state.tick), gameOver: g.state.gameOver, campaign: g.state.isCampaign,
    unit: u? [Math.round(u.x),Math.round(u.y)] : null,
    cam: cam? [Math.round(cam.x),Math.round(cam.y)] : null }); })()'
# core position scan (A9 pattern)
COREPOS='(() => { const g=window.__game; const t=g.world.tiles;
  let core=null; for(let y=0;y<t.height&&!core;y++){for(let x=0;x<t.width&&!core;x++){const bl=t.get(x,y)&&t.get(x,y).build; if(bl&&bl.block&&/core/.test(bl.block.name)) core={x,y};}}
  return core? core.x+","+core.y : "none"; })()'
# core items snapshot (copper/lead counts)
COREITEMS='(() => { const g=window.__game; const t=g.world.tiles;
  let core=null; for(let y=0;y<t.height&&!core;y++){for(let x=0;x<t.width&&!core;x++){const bl=t.get(x,y)&&t.get(x,y).build; if(bl&&bl.block&&/core/.test(bl.block.name)) core=bl;}}
  if(!core||!core.items) return "no-core";
  const copper=g.content.getByName(0,"copper"), lead=g.content.getByName(0,"lead");
  return "copper="+core.items.get(copper)+" lead="+core.items.get(lead); })()'
# place block at core+offset (blockName dx dy) — A9 placeblk
placeblk() { pval "(() => { const g=window.__game; const t=g.world.tiles; const b=g.content.getByName(1,'$1');
  if(!b) return JSON.stringify({err:'no-block'});
  let core=null; for(let y=0;y<t.height&&!core;y++){for(let x=0;x<t.width&&!core;x++){const bl=t.get(x,y)&&t.get(x,y).build; if(bl&&bl.block&&/core/.test(bl.block.name)) core={x,y};}}
  if(!core) return JSON.stringify({err:'no-core'});
  const team=g.content.getByName(15,'sharded');
  const tile=t.get(core.x+$2, core.y+$3);
  if(!tile) return JSON.stringify({err:'no-tile'});
  tile.setBlock(b, team, 0);
  return JSON.stringify({placed:'$1', at:(core.x+$2)+','+(core.y+$3)}); })()"; }
# read block at core+offset (dx dy) — A9 readblk
readblk() { pval "(() => { const g=window.__game; const t=g.world.tiles;
  let core=null; for(let y=0;y<t.height&&!core;y++){for(let x=0;x<t.width&&!core;x++){const bl=t.get(x,y)&&t.get(x,y).build; if(bl&&bl.block&&/core/.test(bl.block.name)) core={x,y};}}
  if(!core) return 'no-core'; const tile=t.get(core.x+$1,core.y+$2); const b=tile&&tile.build&&tile.build.block;
  return b? b.name : (tile&&tile.floor? 'floor:'+tile.floor.name : 'empty'); })()"; }
# give core items (itemName amount)
givecore() { pval "(() => { const g=window.__game; const t=g.world.tiles; const it=g.content.getByName(0,'$1'); if(!it) return 'no-item';
  let core=null; for(let y=0;y<t.height&&!core;y++){for(let x=0;x<t.width&&!core;x++){const bl=t.get(x,y)&&t.get(x,y).build; if(bl&&bl.block&&/core/.test(bl.block.name)) core=bl;}}
  if(!core||!core.items) return 'no-core'; core.items.add(it,$2); return 'added $2 $1'; })()"; }
# teleport player unit to world coords (wx wy)
tpunit() { pval "(() => { const g=window.__game; const u=g.control.playerUnit(); if(!u) return 'no-unit';
  u.x=$1; u.y=$2; return 'tp '+Math.round(u.x)+','+Math.round(u.y); })()"; }
# start async IDB key dump into window.__idb (two-step; avoids Promise eval uncertainty)
# W20-R2c: real DB is "mindustry-web" (store "files") — NOT "mindustry-web/files";
# real GZ sector key is serpulo-170 (dialog grid id; Planets.java L153 startSector=170).
IDBSTART='(() => { window.__idb={err:"pending"}; const r=indexedDB.open("mindustry-web");
  r.onsuccess=()=>{ try{ const db=r.result; const tx=db.transaction("files","readonly");
    const st=tx.objectStore("files");
    const req=st.getAllKeys();
    req.onsuccess=()=>{ const keys=(req.result||[]).map(String);
      const want=keys.filter(k=>/sector-|saves\//.test(k)).slice(0,80);
      const out={}; let done=0;
      if(want.length===0){ window.__idb={keys:keys.slice(0,80), sector:{}}; return; }
      want.forEach(k=>{ const g=st.get(k); g.onsuccess=()=>{ out[k]=g.result?(g.result.byteLength||g.result.length||0):0; if(++done===want.length) window.__idb={keys:keys.slice(0,80), sector:out}; }; });
    };
    req.onerror=()=>{ window.__idb={err:"keys"}; };
  }catch(e){window.__idb={err:String(e)};} };
  r.onerror=()=>{ window.__idb={err:"idb-open"}; }; return "started"; })()'
IDBREAD='(() => JSON.stringify(window.__idb||{err:"never-started"}))()'
# sector bank snapshot (arc-settings JSON via game Settings; real GZ key = serpulo-170)
BANK='(() => { const g=window.__game; const s=g&&g.Core&&g.Core.settings; if(!s) return JSON.stringify({err:"nosettings"});
  const o={}; for(const k of ["sector-items-serpulo-170","sector-base-serpulo-170","sector-captured-serpulo-170"]) o[k]= (s.getJson? s.getJson(k,null): null); return JSON.stringify(o); })()'
bankclear() { pval '(() => { const g=window.__game; const s=g&&g.Core&&g.Core.settings; if(!s) return "nosettings";
  ["sector-items-serpulo-170","sector-base-serpulo-170","sector-captured-serpulo-170"].forEach(k=>s.remove(k)); return "bank-cleared"; })()'; }

# raw IDB put (key value-array) — for corrupting the save
idbput() { pval "(() => { const r=indexedDB.open("mindustry-web");
  r.onsuccess=()=>{ const db=r.result; const tx=db.transaction("files","readwrite");
    tx.objectStore("files").put(new Uint8Array($3), "$2"); }; return "put $2"; })()"; }
# raw IDB delete
idbdel() { pval "(() => { const r=indexedDB.open("mindustry-web");
  r.onsuccess=()=>{ const db=r.result; const tx=db.transaction("files","readwrite");
    tx.objectStore("files").delete("$2"); }; return "del $2"; })()"; }
# Esc key press (KeyboardEvent must carry code)
esc() { $A eval "(() => { const c=document.querySelector('canvas')||document.body;
  c.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));
  return 1; })()" >/dev/null 2>&1; sleep 0.8
  $A eval "(() => { const c=document.querySelector('canvas')||document.body;
  c.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));
  return 1; })()" >/dev/null 2>&1; sleep 0.5; }
# pause-menu button texts (visible)
pmprobe() { $A eval "(() => {const out=[];const walk=(el)=>{let vis=true,p=el;while(p){if(p.visible===false){vis=false;break;}p=p.parent;}if(vis&&/^(TextButton|ImageButton|Label)$/.test(el.constructor?.name||'')){const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});const t=String(el.getText?.()??el.text??'').trim();if(t)out.push(t+'\t'+Math.round(c.x)+','+Math.round(c.y));}(el.children||[]).forEach(walk);};walk(__game.scene.root);return out.join('\n')})()" 2>/dev/null | rg '.' | tail -40; }

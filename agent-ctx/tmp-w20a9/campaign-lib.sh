# W20-A9 campaign probes (source after lib.sh)
# ContentType numeric: item=0 block=1 liquid=4 unit=6 planet=13 team=15
# content access: g.content.getByName(15,'sharded'); g.content.byType(15)
LSKEYS='(() => { const out={};
  const keys=["sector-captured-serpulo-0","sector-base-serpulo-0","bestcore-serpulo-0","sector-wave-serpulo-0","sector-items-serpulo-0"];
  const ls=window.localStorage;
  for(const k of keys) out[k]=ls.getItem(k)===null? null : (k==="sector-items-serpulo-0"? ls.getItem(k).slice(0,60) : ls.getItem(k));
  return JSON.stringify(out); })()'
IDBKEYS='(() => new Promise(res => { const r=indexedDB.open("mindustry-web/files");
  r.onsuccess = () => { const db=r.result; const stores=[...db.objectStoreNames]; const out={stores};
    const s0=stores[0]; if(!s0){res(JSON.stringify(out));return;}
    const tx=db.transaction(s0,"readonly"); const st=tx.objectStore(s0);
    const req=st.getAllKeys();
    req.onsuccess=()=>{ out.msav=(req.result||[]).filter(k=>/sector|wip|\.msav/.test(String(k))).slice(0,24); res(JSON.stringify(out)); };
    req.onerror=()=>{ out.err="getkeys"; res(JSON.stringify(out)); }; };
  r.onerror=()=>res(JSON.stringify({err:"idb"})); }))'
INGAME='(() => { const g=window.__game; return JSON.stringify({playing:g.state.isPlaying, sector:g.state.rules.sector,
  wave:g.state.wave, winWave:g.state.rules.winWave, campaign:g.state.isCampaign}); })()'
CAM='(() => { const g=window.__game; const c=g.renderer&&g.renderer.camera; return c? JSON.stringify({x:Math.round(c.position.x),y:Math.round(c.position.y),zoom:Math.round(c.zoom*100)/100}) : "n/a"; })()'
UNITCAP='(() => { const g=window.__game; const st=g.state; const rules=st.rules;
  const team=g.content.getByName(15,"sharded");
  const data=team&&team.data?team.data():null; const cores=data?data.cores:null;
  return JSON.stringify({unitCap:rules.unitCap, unitCapVariable:rules.unitCapVariable,
    cores:cores?cores.length:"n/a", coreBlock:cores&&cores[0]?(cores[0].block?cores[0].block.name:"?"):"n/a",
    coreMod:cores&&cores[0]&&cores[0].block&&cores[0].block.unitCapModifier!=null?cores[0].block.unitCapModifier:"n/a",
    dataUnitCap:data&&data.unitCap!=null?data.unitCap:"n/a"}); })()'
# place block at core+offset via tile.setBlock (args: blockName dx dy)
placeblk() { pval "(() => { const g=window.__game; const t=g.world.tiles; const b=g.content.getByName(1,'$1');
  if(!b) return JSON.stringify({err:'no-block'});
  let core=null; for(let y=0;y<t.height&&!core;y++){for(let x=0;x<t.width&&!core;x++){const bl=t.get(x,y)&&t.get(x,y).build; if(bl&&bl.block&&/core/.test(bl.block.name)) core={x,y};}}
  if(!core) return JSON.stringify({err:'no-core'});
  const team=g.content.getByName(15,'sharded');
  const tile=t.get(core.x+$2, core.y+$3);
  if(!tile) return JSON.stringify({err:'no-tile'});
  tile.setBlock(b, team, 0);
  return JSON.stringify({placed:'$1', at:(core.x+$2)+','+(core.y+$3)}); })()"; }
# read block name at core+offset (args: dx dy)
readblk() { pval "(() => { const g=window.__game; const t=g.world.tiles;
  let core=null; for(let y=0;y<t.height&&!core;y++){for(let x=0;x<t.width&&!core;x++){const bl=t.get(x,y)&&t.get(x,y).build; if(bl&&bl.block&&/core/.test(bl.block.name)) core={x,y};}}
  if(!core) return 'no-core'; const tile=t.get(core.x+$1,core.y+$2); const b=tile&&tile.build&&tile.build.block;
  return b? b.name : (tile&&tile.floor? 'floor:'+tile.floor.name : 'empty'); })()"; }
# core coords
COREPOS='(() => { const g=window.__game; const t=g.world.tiles;
  let core=null; for(let y=0;y<t.height&&!core;y++){for(let x=0;x<t.width&&!core;x++){const bl=t.get(x,y)&&t.get(x,y).build; if(bl&&bl.block&&/core/.test(bl.block.name)) core={x,y};}}
  return core? core.x+","+core.y : "none"; })()'

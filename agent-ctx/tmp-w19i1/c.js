// W19-I1 eval C: FULL #6 chain in one async eval.
// launch GZ -> calibrated ore tap (mining) -> REAL-UI conveyor -> E-pause build
// -> press on VALID tile -> QUEUED plan while mining -> E-resume -> site ->
// conveyor built -> mining resumed. Returns the full transcript.
(async () => {
  const g = window.__game;
  if (!g) return JSON.stringify({ fatal: 'no-__game' });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const evt = (type, x, y) => {
    const c = document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0,
      buttons: type === 'pointerdown' ? 1 : 0, pointerId: 1, pointerType: 'mouse', isPrimary: true,
    }));
  };
  const key = (k) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: k, code: k, bubbles: true }));
  };
  const log = {};
  const u0 = () => g.control.playerUnit();
  const st = () => {
    const u = u0();
    return u ? {
      mineTile: u.mineTile ? [u.mineTile.x, u.mineTile.y] : null,
      mining: u.mining(), actively: u.activelyBuilding(),
    } : null;
  };

  // 1) launch GZ (planet API — no 3D planet render)
  if (!g.state.isPlaying) {
    const d = g.UI.campaign;
    const gz = (d.planet.sectors || []).find((s) => s.preset && s.preset.name === 'groundZero');
    if (!gz) return JSON.stringify({ fatal: 'NO-GZ' });
    d.selectSector(gz); d.playSelected();
    for (let i = 0; i < 60 && !g.state.isPlaying; i++) await sleep(500);
    if (!g.state.isPlaying) return JSON.stringify({ fatal: 'LAUNCH-FAIL' });
  }
  for (let i = 0; i < 60; i++) { const u = u0(); if (u && !g.control.input.locked()) break; await sleep(500); }
  log.playing = true;

  // 2) setup
  g.state.rules.infiniteResources = true;
  const conv = g.content.getByName(1, 'conveyor');
  try { g.research.unlockContent(conv); } catch (e) { /* unlocked */ }

  // 3) geometry (ROUND calib = World.toTile semantics)
  const w = g.world, s = g.scene, i = g.control.input;
  const u = u0();
  if (!u) return JSON.stringify({ fatal: 'NO-UNIT' });
  const c = document.querySelector('canvas');
  const rct = c.getBoundingClientRect();
  const scr = (tx, ty) => {
    const v = g.renderer.worldToScreen((tx + 0.5) * 8, (ty + 0.5) * 8);
    return [Math.round(v.x * rct.width / c.width), Math.round(v.y * rct.height / c.height)];
  };
  const tileAt = (px, py) => { const m = i.mouseWorldAt(px, py); return [Math.round(m.x / 8), Math.round(m.y / 8)]; };
  const calib = (tx, ty) => {
    const base = scr(tx, ty);
    for (const dx of [0, -6, 6, -12, 12, -18, 18, -24, 24, -30, 30]) {
      for (const dy of [0, -6, 6, -12, 12, -18, 18, -24, 24, -30, 30]) {
        const p = [base[0] + dx, base[1] + dy];
        if (p[0] < 5 || p[1] < 5 || p[0] > rct.width - 5 || p[1] > rct.height - 5) continue;
        const t = tileAt(p[0], p[1]);
        if (t[0] === tx && t[1] === ty) return p;
      }
    }
    return null;
  };
  const uiAt = (p) => { const el = s.hit(p[0], p[1], true); return el ? ((el.constructor && el.constructor.name) || '?') : null; };
  const ux = Math.round(u.x / 8), uy = Math.round(u.y / 8);
  const ores = [];
  for (let rad = 1; rad < 14 && ores.length < 4; rad++) {
    for (let dx = -rad; dx <= rad; dx++) for (let dy = -rad; dy <= rad; dy++) {
      const t = w.tile(ux + dx, uy + dy);
      if (t && t.overlay && t.overlay.itemDrop && u.validMine(t)) {
        const p = calib(ux + dx, uy + dy);
        if (p && uiAt(p) == null && !ores.some((o) => o.x === ux + dx && o.y === uy + dy)) ores.push({ x: ux + dx, y: uy + dy, pt: p });
        if (ores.length >= 4) break;
      }
    }
  }
  let spot = null, spotPt = null;
  for (let rad = 1; rad < 10 && !spot; rad++) {
    for (let dx = -rad; dx <= rad; dx++) for (let dy = -rad; dy <= rad; dy++) {
      const x = ux + dx, y = uy + dy;
      if (ores.some((o) => o.x === x && o.y === y)) continue;
      if (Math.abs(dx) + Math.abs(dy) < 2) continue;
      if (!i.validPlace(x, y, conv, 0, null, true)) continue;
      const p = calib(x, y); if (!p) continue;
      if (p[0] < 10 || p[0] > rct.width - 10 || p[1] < 10 || p[1] > rct.height - 10) continue;
      if (uiAt(p) != null) continue;
      const tt = w.tile(x, y);
      spot = { x, y, block: tt.block ? tt.block.name : null, floor: tt.floor ? tt.floor.name : null };
      spotPt = p; break;
    }
  }
  log.geo = { unit: [ux, uy], ores: ores.length, spot, spotPt };
  if (!ores.length || !spot) return JSON.stringify(Object.assign(log, { fatal: ores.length ? 'NO-SPOT' : 'NO-ORE' }));

  // 4) ore tap: frame-separated, retry across candidates
  let mined = false;
  for (const o of ores) {
    evt('pointermove', o.pt[0], o.pt[1]); await sleep(150);
    evt('pointerdown', o.pt[0], o.pt[1]); await sleep(120);
    evt('pointerup', o.pt[0], o.pt[1]); await sleep(700);
    const t = st();
    if (t && t.mineTile && t.mining) { mined = true; log.minedAt = [o.x, o.y]; break; }
  }
  log.afterTap = st();
  if (!mined) return JSON.stringify(Object.assign(log, { fatal: 'MINE-FAIL' }));

  // 5) REAL UI: category-distribution -> block-conveyor (still mining)
  const cat = s.find('category-distribution');
  if (cat) {
    const p = { x: cat.width / 2, y: cat.height / 2 }; cat.localToStageCoordinates(p);
    const cx = Math.round(p.x), cy = Math.round(p.y);
    evt('pointermove', cx, cy); await sleep(140);
    evt('pointerdown', cx, cy); await sleep(120);
    evt('pointerup', cx, cy); await sleep(500);
    const blk = s.find('block-conveyor');
    if (blk) {
      const q = { x: blk.width / 2, y: blk.height / 2 }; blk.localToStageCoordinates(q);
      const bx = Math.round(q.x), by = Math.round(q.y);
      evt('pointermove', bx, by); await sleep(140);
      evt('pointerdown', bx, by); await sleep(120);
      evt('pointerup', bx, by); await sleep(500);
    }
  }
  if (!g.control.isPlacing()) g.control.pickBlock(conv);
  log.afterMenu = {
    placing: g.control.isPlacing(),
    block: g.control.selectedBlock() ? g.control.selectedBlock().name : null,
    mine: st(),
  };

  // 6) E-pause build execution (queue-only window) then press the VALID spot
  key('KeyE'); await sleep(300);
  log.isBuildingPaused = !i.isBuilding;
  evt('pointermove', spotPt[0], spotPt[1]); await sleep(180);
  const m = i.mouseWorld();
  log.prePress = {
    cursorTile: [Math.round(m.x / 8), Math.round(m.y / 8)], spot: [spot.x, spot.y],
    uiHit: s.hit(spotPt[0], spotPt[1], true) ? true : false,
    mine: st(), placing: g.control.isPlacing(),
  };
  evt('pointerdown', spotPt[0], spotPt[1]); await sleep(400);
  log.duringHold = {
    mode: i.mode, select: [i.selectX, i.selectY], linePlans: i.linePlans.length,
    plan0: i.linePlans[0] ? [i.linePlans[0].x, i.linePlans[0].y] : null, mine: st(),
  };
  evt('pointerup', spotPt[0], spotPt[1]); await sleep(900);
  const i0 = i.plans[0];
  log.queuedWhileMining = {
    isBuilding: i.isBuilding, plans: i.plans.length,
    plan0: i0 ? [i0.x, i0.y] : null, mine: st(),
  };
  log.QUEUED_SHOT_MARKER = 1; // bash screenshots here (ghost visible, still mining)

  // 7) E-resume -> site -> completion -> mining resumed
  if (!i.isBuilding) { key('KeyE'); await sleep(300); }
  log.buildResumed = i.isBuilding;
  const timeline = [];
  for (let k = 0; k < 16; k++) {
    await sleep(1000);
    const i0b = i.plans[0];
    const site = i.activeSite;
    const tb = i0b ? w.tile(i0b.x, i0b.y).block : w.tile(spot.x, spot.y).block;
    const entry = {
      t: k + 1, plans: i.plans.length,
      tileBlock: tb ? tb.name : null,
      site: site ? [site.tile.x, site.tile.y, Number(site.progressv.toFixed(2))] : null,
      mine: st(),
    };
    timeline.push(entry);
    if (entry.tileBlock === 'conveyor') break;
  }
  log.timeline = timeline;
  log.finalTile = w.tile(spot.x, spot.y).block ? w.tile(spot.x, spot.y).block.name : null;
  log.finalMine = st();
  return JSON.stringify(log);
})()

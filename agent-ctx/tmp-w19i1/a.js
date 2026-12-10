// W19-I1 eval A: launch GZ -> mine ore (frame-separated calibrated tap)
// Returns a JSON transcript. Run via: agent-browser eval "$(cat a.js)"
(async () => {
  const g = window.__game;
  if (!g) return JSON.stringify({ fatal: 'no-__game', rs: document.readyState });
  const log = {};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const evt = (type, x, y, extra) => {
    const c = document.querySelector('canvas');
    if (!c) throw new Error('no-canvas');
    c.dispatchEvent(new PointerEvent(type, Object.assign({
      bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0,
      buttons: type === 'pointerdown' ? 1 : 0, pointerId: 1, pointerType: 'mouse', isPrimary: true,
    }, extra || {})));
  };
  const probe = () => {
    const u = g.control.playerUnit();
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
  for (let i = 0; i < 60; i++) {
    const u = g.control.playerUnit();
    if (u && !g.control.input.locked()) break;
    await sleep(500);
  }
  log.launched = true;

  // 2) setup: sandbox resources + unlock conveyor
  g.state.rules.infiniteResources = true;
  const conv = g.content.getByName(1, 'conveyor');
  try { g.research.unlockContent(conv); } catch (e) { /* already unlocked */ }

  // 3) geometry with ROUND-based calibration (World.toTile = round)
  const w = g.world, s = g.scene, i = g.control.input;
  const u = g.control.playerUnit();
  if (!u) return JSON.stringify({ fatal: 'NO-UNIT' });
  const c = document.querySelector('canvas');
  const rct = c.getBoundingClientRect();
  const scr = (tx, ty) => {
    const v = g.renderer.worldToScreen((tx + 0.5) * 8, (ty + 0.5) * 8);
    return [Math.round(v.x * rct.width / c.width), Math.round(v.y * rct.height / c.height)];
  };
  const tileAt = (px, py) => {
    const m = i.mouseWorldAt(px, py);
    return [Math.round(m.x / 8), Math.round(m.y / 8)]; // World.toTile semantics
  };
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
        if (p && uiAt(p) == null && !ores.some((o) => o.x === ux + dx && o.y === uy + dy)) {
          ores.push({ x: ux + dx, y: uy + dy, pt: p });
        }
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
  log.geo = { unit: [ux, uy], ores, spot, spotPt };
  if (!ores.length || !spot) return JSON.stringify(Object.assign(log, { fatal: ores.length ? 'NO-SPOT' : 'NO-ORE' }));

  // 4) ore tap: frame-separated move -> down -> up, up to 4 candidates
  let mined = false;
  for (const o of ores) {
    evt('pointermove', o.pt[0], o.pt[1]);
    await sleep(150);
    evt('pointerdown', o.pt[0], o.pt[1]);
    await sleep(120);
    evt('pointerup', o.pt[0], o.pt[1]);
    await sleep(600);
    const st = probe();
    if (st && st.mineTile && st.mining) { mined = true; log.minedAt = o; break; }
  }
  log.afterTap = probe();
  if (!mined) {
    // same-task fallback (h1d/h1e variant): move+down in one task
    for (const o of ores) {
      evt('pointermove', o.pt[0], o.pt[1]);
      evt('pointerdown', o.pt[0], o.pt[1]);
      await sleep(120);
      evt('pointerup', o.pt[0], o.pt[1]);
      await sleep(600);
      const st = probe();
      if (st && st.mineTile && st.mining) { mined = true; log.minedAt = o; log.minedVariant = 'same-task'; break; }
    }
    log.afterTapFallback = probe();
  }
  log.mining = mined;
  return JSON.stringify(log);
})()

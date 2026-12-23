// W19-I1 eval B: WHILE MINING — REAL-UI conveyor pick + frame-separated
// calibrated press on the VALID tile spot -> queue plan (the #6 core test).
(async () => {
  const g = window.__game;
  if (!g || !g.state.isPlaying) return JSON.stringify({ fatal: 'not-playing' });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const evt = (type, x, y) => {
    const c = document.querySelector('canvas');
    c.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0,
      buttons: type === 'pointerdown' ? 1 : 0, pointerId: 1, pointerType: 'mouse', isPrimary: true,
    }));
  };
  const log = {};
  const s = g.scene, i = g.control.input;
  const u = g.control.playerUnit();
  const st = () => {
    const uu = g.control.playerUnit();
    return uu ? {
      mineTile: uu.mineTile ? [uu.mineTile.x, uu.mineTile.y] : null,
      mining: uu.mining(), actively: uu.activelyBuilding(),
    } : null;
  };

  // spot from eval A (valid tile, round-calibrated)
  const SPOT = { x: 131, y: 53, pt: [474, 279] };
  log.preMine = st();
  if (!log.preMine || !log.preMine.mining) return JSON.stringify(Object.assign(log, { fatal: 'not-mining' }));

  // 1) REAL UI: category-distribution -> block-conveyor
  const cat = s.find('category-distribution');
  if (!cat) { g.control.pickBlock(g.content.getByName(1, 'conveyor')); log.menu = 'API-fallback'; }
  else {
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
    } else { g.control.pickBlock(g.content.getByName(1, 'conveyor')); log.menuBtn = 'block-fallback'; }
    log.menuClicks = [cx, cy, blk ? 1 : 0];
  }
  log.afterMenu = {
    placing: g.control.isPlacing(),
    block: g.control.selectedBlock() ? g.control.selectedBlock().name : null,
    mine: st(),
  };
  if (!log.afterMenu.placing) {
    g.control.pickBlock(g.content.getByName(1, 'conveyor'));
    log.afterMenuRetry = {
      placing: g.control.isPlacing(),
      block: g.control.selectedBlock() ? g.control.selectedBlock().name : null,
    };
  }

  // 2) pre-press: cursor must be on the spot tile + still mining
  evt('pointermove', SPOT.pt[0], SPOT.pt[1]);
  await sleep(180);
  const m = i.mouseWorld();
  log.prePress = {
    cursorTile: [Math.round(m.x / 8), Math.round(m.y / 8)],
    spot: [SPOT.x, SPOT.y],
    uiHit: s.hit(SPOT.pt[0], SPOT.pt[1], true) ? true : false,
    mine: st(),
    placing: g.control.isPlacing(),
  };

  // 3) press (frame-separated) -> during-hold probe -> release
  evt('pointerdown', SPOT.pt[0], SPOT.pt[1]);
  await sleep(400);
  log.duringHold = {
    mode: i.mode, selectX: i.selectX, selectY: i.selectY,
    linePlans: i.linePlans.length,
    plan0: i.linePlans[0] ? [i.linePlans[0].x, i.linePlans[0].y] : null,
    mine: st(),
  };
  evt('pointerup', SPOT.pt[0], SPOT.pt[1]);
  await sleep(900);

  // 4) after release: plan queued WHILE MINING?
  const i0 = i.plans[0];
  const tb = i0 ? g.world.tile(i0.x, i0.y).block : null;
  log.afterRelease = {
    plans: i.plans.length,
    plan0: i0 ? [i0.x, i0.y] : null,
    plan0Block: tb ? tb.name : null,
    mode: i.mode,
    site: i.activeSite ? [i.activeSite.tile.x, i.activeSite.tile.y] : null,
    mine: st(),
  };
  return JSON.stringify(log);
})()

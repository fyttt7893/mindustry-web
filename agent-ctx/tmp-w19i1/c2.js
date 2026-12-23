// W19-I1 eval C2: E-resume -> site -> conveyor done -> mining resumed
(async () => {
  const g = window.__game;
  if (!g || !g.state.isPlaying) return JSON.stringify({ fatal: 'not-playing' });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = (k) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: k, code: k, bubbles: true }));
  };
  const i = g.control.input, w = g.world;
  const SPOT = SPOT_PLACEHOLDER;
  const st = () => { const u = g.control.playerUnit(); return u ? {
    mineTile: u.mineTile ? [u.mineTile.x, u.mineTile.y] : null,
    mining: u.mining(), actively: u.activelyBuilding() } : null; };
  const log = { pre: { isBuilding: i.isBuilding, plans: i.plans.length, mine: st() } };
  if (!i.isBuilding) { key('KeyE'); await sleep(400); }
  log.buildResumed = i.isBuilding;
  const timeline = [];
  for (let k = 0; k < 16; k++) {
    await sleep(1000);
    const i0b = i.plans[0];
    const site = i.activeSite;
    const tb = i0b ? w.tile(i0b.x, i0b.y).block : w.tile(SPOT.x, SPOT.y).block;
    const entry = { t: k + 1, plans: i.plans.length, tileBlock: tb ? tb.name : null,
      site: site ? [site.tile.x, site.tile.y, Number(site.progressv.toFixed(2))] : null, mine: st() };
    timeline.push(entry);
    if (entry.tileBlock === 'conveyor') break;
  }
  log.timeline = timeline;
  log.finalTile = w.tile(SPOT.x, SPOT.y).block ? w.tile(SPOT.x, SPOT.y).block.name : null;
  log.finalMine = st();
  return JSON.stringify(log);
})()

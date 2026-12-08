(g => {
  // Map recon near the player core (276,107): vents, ore walls, free space, enemy proximity.
  const CORE = [276, 107];
  const W = g.world;
  const vents = [], oreW = [], tungW = [], free = [];
  for (let x = 226; x <= 343; x++) {
    for (let y = 67; y <= 211; y++) {
      const t = W.tile(x, y);
      if (!t) continue;
      const fn = t.floor && t.floor.name ? t.floor.name : '';
      const bn = t.block && t.block.name ? t.block.name : '';
      const on = t.overlay && t.overlay.name ? t.overlay.name : '';
      if (fn.indexOf('vent') >= 0) vents.push([x, y, fn]);
      if (on === 'ore-wall-beryllium' || bn === 'beryllic-stone-wall' || bn === 'beryllium-wall' || bn === 'beryllium-wall-large') oreW.push([x, y, on || bn]);
      if (on === 'ore-tungsten' || bn === 'tungsten-wall') tungW.push([x, y, on || bn]);
    }
  }
  // free 1x1 spots + 2x2 + 3x3 near core (search ring)
  const freeN = (x, y, s) => {
    for (let dx = 0; dx < s; dx++) for (let dy = 0; dy < s; dy++) {
      const t = W.tile(x + dx, y + dy);
      if (!t || (t.block && t.block.name !== 'air') || (t.floor && t.floor.name === 'molten-slag')) return false;
    }
    return true;
  };
  for (let ring = 2; ring <= 26 && free.length < 400; ring++) {
    for (let dx = -ring; dx <= ring; dx++) for (let dy = -ring; dy <= ring; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
      const x = CORE[0] + dx, y = CORE[1] + dy;
      if (x < 226 || x > 342 || y < 68 || y > 210) continue;
      if (freeN(x, y, 1)) free.push([x, y]);
    }
  }
  const dst = (p) => Math.max(Math.abs(p[0] - CORE[0]), Math.abs(p[1] - CORE[1]));
  vents.sort((a, b) => dst(a) - dst(b)); oreW.sort((a, b) => dst(a) - dst(b)); tungW.sort((a, b) => dst(a) - dst(b));
  const buildings = [];
  for (let x = 260; x <= 320; x++) for (let y = 95; y <= 215; y++) {
    const b = W.build(x, y);
    if (b && b.block && b.block.name !== 'air' && buildings.length < 80) {
      const e = { n: b.block.name, x: x, y: y, team: b.team && b.team.id != null ? b.team.id : '?' };
      if (!buildings.some(o => o.n === e.n && o.x === e.x && o.y === e.y)) buildings.push(e);
    }
  }
  return JSON.stringify({
    vents: vents.slice(0, 14), oreWalls: oreW.slice(0, 12), tungWalls: tungW.slice(0, 12),
    oreCount: oreW.length, tungCount: tungW.length, ventCount: vents.length,
    free1: free.slice(0, 8), buildings: buildings
  });
})(window.__game)

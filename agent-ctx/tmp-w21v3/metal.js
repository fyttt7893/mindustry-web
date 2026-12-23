(() => {
  const g = window.__game, w = g.world, c = g.content, team = g.state.rules.defaultTeam;
  const setF = (n, tx, ty) => { const b = c.getByName(1, n); const t = w.tile(tx,ty); if(!b||!t) return 0; t.setFloor(b); return 1; };
  const setW = (n, tx, ty) => { const b = c.getByName(1, n); const t = w.tile(tx,ty); if(!b||!t) return 0; t.setBlock(b, team, 0); return 1; };
  const X = 120, Y = 32; let nf = 0, nw = 0;
  for (let dx=0; dx<4; dx++) for (let dy=0; dy<4; dy++) nf += setF('metal-tiles-7', X+dx, Y+dy);
  for (let dx=0; dx<4; dx++) for (let dy=0; dy<4; dy++) nf += setF('metal-tiles-11', X+5+dx, Y+dy);
  for (let dx=0; dx<4; dx++) for (let dy=0; dy<4; dy++) nf += setF('metal-tiles-12', X+10+dx, Y+dy);
  for (let dx=0; dx<4; dx++) for (let dy=0; dy<4; dy++) nf += setF('metal-tiles-1', X+dx, Y+5+dy);
  for (let dx=0; dx<4; dx++) for (let dy=0; dy<4; dy++) nf += setF('colored-floor', X+5+dx, Y+5+dy);
  for (let dx=0; dx<4; dx++) { nw += setW('metal-wall-1', X+dx, Y+10); nw += setW('metal-wall-1', X+dx, Y+11); }
  for (let dx=0; dx<4; dx++) { nw += setW('metal-wall-2', X+5+dx, Y+10); nw += setW('metal-wall-2', X+5+dx, Y+11); }
  for (let dx=0; dx<4; dx++) { nw += setW('colored-wall', X+10+dx, Y+10); nw += setW('colored-wall', X+10+dx, Y+11); }
  return 'floors='+nf+' walls='+nw;
})()

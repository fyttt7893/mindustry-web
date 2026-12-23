(() => {
  const g = window.__game, w = g.world, c = g.content;
  const team = g.state.rules.defaultTeam;
  const copper = c.getByName(0,'copper');
  const place = (n, tx, ty, rot) => {
    const b = c.getByName(1, n); const t = w.tile(tx, ty);
    if (!b || !t) return 'no:'+n;
    t.setBlock(b, team, rot||0);
    if (t.build && t.build.placed) { try { t.build.placed(); } catch (e) {} }
    return t.build ? 'ok' : 'fail:'+n;
  };
  const fillBelt = (tx, ty, edge) => {
    const b = w.tile(tx,ty) ? w.tile(tx,ty).build : null;
    if (!b || !b.handleStack) return 'no';
    b.handleStack(copper, 3, null);
    if (edge) { b.ys[0]=0.15; b.ys[1]=0.55; b.ys[2]=0.97; }
    return 'full:'+b.len;
  };
  const ductItem = (tx, ty, p, rd) => {
    const b = w.tile(tx,ty) ? w.tile(tx,ty).build : null;
    if (!b) return 'no';
    b.items.add(copper,1); b.current=copper; b.progressv=p; b.recDir=rd;
    return 'item';
  };
  const X = 188, Y = 40;
  const out = [];
  // t1: 8-tile full belt chain (eastward) ending in router; leading item at 0.97 crossing tile edge
  const p1 = [];
  for (let k=0;k<8;k++) p1.push(place('conveyor', X+k, Y, 0));
  p1.push(place('router', X+8, Y, 0));
  let f1 = [];
  for (let k=0;k<7;k++) f1.push(fillBelt(X+k, Y, false));
  f1.push(fillBelt(X+7, Y, true));
  out.push('t1='+p1.join('/')+' fill='+f1.join('/'));
  // t2: L-turn belt (east 3 + corner facing north + 2 north)
  const Y2 = Y+3;
  const p2 = [];
  p2.push(place('conveyor', X, Y2, 0)); p2.push(place('conveyor', X+1, Y2, 0)); p2.push(place('conveyor', X+2, Y2, 0));
  p2.push(place('conveyor', X+3, Y2, 1));
  p2.push(place('conveyor', X+3, Y2+1, 1)); p2.push(place('conveyor', X+3, Y2+2, 1));
  const f2 = [];
  for (const pt of [[X,Y2],[X+1,Y2],[X+2,Y2],[X+3,Y2],[X+3,Y2+1],[X+3,Y2+2]]) f2.push(fillBelt(pt[0], pt[1], false));
  out.push('t2='+p2.join('/')+' fill='+f2.join('/'));
  // t3: belt -> router (item sinks under router rim at handoff)
  const Y3 = Y+7;
  const p3 = [];
  p3.push(place('conveyor', X, Y3, 0)); p3.push(place('conveyor', X+1, Y3, 0)); p3.push(place('conveyor', X+2, Y3, 0));
  p3.push(place('router', X+3, Y3, 0));
  const f3 = [];
  f3.push(fillBelt(X, Y3, false)); f3.push(fillBelt(X+1, Y3, false));
  f3.push(fillBelt(X+2, Y3, true));
  out.push('t3='+p3.join('/')+' fill='+f3.join('/'));
  // t4: duct chain + turn + duct-router; items at spread progress
  const Y4 = Y+10;
  const p4 = [];
  for (let k=0;k<5;k++) p4.push(place('duct', X+k, Y4, 0));
  p4.push(place('duct', X+4, Y4+1, 1)); p4.push(place('duct', X+4, Y4+2, 1));
  p4.push(place('duct-router', X+4, Y4+3, 0));
  const d4 = [];
  d4.push(ductItem(X, Y4, -0.5, 2)); d4.push(ductItem(X+1, Y4, -0.1, 2)); d4.push(ductItem(X+2, Y4, 0.4, 2));
  d4.push(ductItem(X+3, Y4, 0.7, 2)); d4.push(ductItem(X+4, Y4, 0.2, 2));
  d4.push(ductItem(X+4, Y4+1, -0.1, 3)); d4.push(ductItem(X+4, Y4+2, 0.55, 3));
  out.push('t4='+p4.join('/')+' items='+d4.join('/'));
  return out.join(' | ');
})()

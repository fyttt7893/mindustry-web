(() => {
  const g = window.__game;
  const rd = g.UI.research;
  const v = rd.view;
  // node stage positions at current zoom
  const pos = {};
  const nodesStage = [];
  for (const b of (v.children || [])) {
    const uo = b.userObject;
    if (uo && uo.content) {
      const p = { x: b.width / 2, y: b.height / 2 };
      b.localToStageCoordinates(p);
      pos[uo.content] = { x: Math.round(p.x), y: Math.round(p.y) };
      if (typeof b.isVisible === 'function' ? b.isVisible() : true) {
        nodesStage.push({ c: uo.content, x: Math.round(p.x), y: Math.round(p.y) });
      }
    }
  }
  // find an empty drag spot (grid scan, >90px from every visible node, middle band of the view)
  let empty = null;
  outer:
  for (let gy = 0.25; gy <= 0.75; gy += 0.05) {
    for (let gx = 0.25; gx <= 0.75; gx += 0.05) {
      const p = { x: v.width * gx, y: v.height * gy };
      v.localToStageCoordinates(p);
      let ok = true;
      for (const n of nodesStage) {
        if (Math.hypot(n.x - p.x, n.y - p.y) < 90) { ok = false; break; }
      }
      if (ok) { empty = { x: Math.round(p.x), y: Math.round(p.y) }; break outer; }
    }
  }
  return JSON.stringify({
    scale: v.scaleX, pan: { x: Math.round(v.panX), y: Math.round(v.panY) },
    plasma: pos['plasma-bore'], root: pos['core-bastion'], empty, nVisible: nodesStage.length,
  });
})()

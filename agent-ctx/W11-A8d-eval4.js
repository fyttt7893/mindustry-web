(() => {
  const g = window.__game;
  const rd = g.UI.research;
  const v = rd.view;
  const state = { scale: v.scaleX, pan: { x: Math.round(v.panX), y: Math.round(v.panY) }, moved: v.moved };
  // fresh plasma-bore stage pos at current zoom/pan
  let plasma = null;
  for (const b of (v.children || [])) {
    const uo = b.userObject;
    if (uo && uo.content === 'plasma-bore') {
      const p = { x: b.width / 2, y: b.height / 2 };
      b.localToStageCoordinates(p);
      plasma = { x: Math.round(p.x), y: Math.round(p.y) };
    }
  }
  // inject the cheats-equivalent unlimited pool (campaign pool is null from menu)
  rd.pool = g.research.unlimitedItemPool;
  return JSON.stringify({ state, plasma, poolInjected: rd.pool === g.research.unlimitedItemPool });
})()

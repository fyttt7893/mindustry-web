(() => {
  const g = window.__game;
  const rd = g.UI.research;
  if (!rd || !rd.treeNodes) return 'NO-RESEARCH';
  const view = rd.view;
  const res = g.research;
  const vis = rd.treeNodes.filter(n => n.visible).map(n => ({ c: n.node.content, x: Math.round(n.x), y: Math.round(n.y), sel: n.selectable, lock: res.lockedNode(n.node) }));
  const pos = {};
  for (const b of (view.children || [])) {
    const uo = b.userObject;
    if (uo && uo.content) {
      const p = { x: b.width / 2, y: b.height / 2 };
      b.localToStageCoordinates(p);
      pos[uo.content] = { x: Math.round(p.x), y: Math.round(p.y), w: Math.round(b.width), h: Math.round(b.height) };
    }
  }
  return JSON.stringify({
    root: rd.root.node.content, n: rd.treeNodes.length, vis,
    pan: { x: Math.round(view.panX), y: Math.round(view.panY) }, scale: view.scaleX,
    view: { w: Math.round(view.width), h: Math.round(view.height) },
    pool: rd.pool === null ? 'null' : 'set', pos,
  });
})()

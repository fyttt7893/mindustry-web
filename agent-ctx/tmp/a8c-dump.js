(() => {
  const g = globalThis.__game;
  const d = g.UI.research;
  const v = d.view;
  let px = 0, py = 0, p = v.parent;
  while (p) { px += p.x || 0; py += p.y || 0; p = p.parent; }
  const sx = v.scaleX, sy = v.scaleY;
  const w = v.width, h = v.height;
  const ox = px + w / 2, oy = py + h / 2;
  const nodes = d.treeNodes.map((n) => ({
    name: n.node.content.name,
    vis: n.visible, sel: n.selectable,
    locked: !g.research.contentUnlocked(n.node.content),
    x: Math.round(n.x), y: Math.round(n.y),
    scr: [Math.round(ox + (n.x + v.panX) * sx), Math.round(oy + (n.y + v.panY) * sy)],
  }));
  const sf = g.scene.getScrollFocus();
  return JSON.stringify({
    shown: d.isShown(),
    root: d.root.node.content.name,
    pan: [Math.round(v.panX), Math.round(v.panY)],
    scale: [sx, sy],
    viewAbs: [Math.round(px), Math.round(py)],
    viewSize: [Math.round(w), Math.round(h)],
    pool: d.pool === null ? null : 'non-null',
    scrollFocus: sf ? (sf.constructor && sf.constructor.name) : 'none',
    nodes,
  });
})()

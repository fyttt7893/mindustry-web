(() => {
  const g = globalThis.__game;
  const d = g.UI.research;
  const v = d.view;
  // compute current screen position of a node button (same math as the dump)
  let px = 0, py = 0, p = v.parent;
  while (p) { px += p.x || 0; py += p.y || 0; p = p.parent; }
  const sx = v.scaleX, sy = v.scaleY;
  const ox = px + v.width / 2, oy = py + v.height / 2;
  const find = (name) => d.treeNodes.find((n) => n.node.content.name === name);
  const pb = find('plasma-bore');
  const rt = find(d.root.node.content.name);
  d.pool = g.research.unlimitedItemPool; // Java cheats/debug pool (canSpend path is real)
  const pbScr = pb ? [Math.round(ox + (pb.x + v.panX) * sx), Math.round(oy + (pb.y + v.panY) * sy)] : null;
  const rtScr = rt ? [Math.round(ox + (rt.x + v.panX) * sx), Math.round(oy + (rt.y + v.panY) * sy)] : null;
  return JSON.stringify({
    pan: [Math.round(v.panX), Math.round(v.panY)],
    scale: [sx, sy],
    plasmaBoreScr: pbScr,
    rootScr: rtScr,
    poolSet: d.pool === g.research.unlimitedItemPool,
    canSpendPB: pb ? g.research.canSpend(pb.node, d.pool) : null,
    lockedPB: pb ? g.research.lockedNode(pb.node) : null,
  });
})()

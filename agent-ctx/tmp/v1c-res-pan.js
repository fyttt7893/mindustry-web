(g => {
  const d = g.UI.research, R = g.research, v = d.view;
  const names = ['beam-node', 'beam-tower', 'plasma-bore', 'turbine-condenser'];
  const st = {};
  let target = null;
  for (const nm of names) {
    const n = d.treeNodes ? d.treeNodes.find(t => t.node.content.name === nm) : null;
    if (n) { st[nm] = { unlocked: R.contentUnlocked(n.node.content), x: n.x, y: n.y }; if (nm === 'beam-node') target = n; }
    else st[nm] = 'NOT-IN-TREE';
  }
  if (target) { v.panX = -target.x; v.panY = -target.y; }
  return JSON.stringify({ st, pan: [Math.round(v.panX), Math.round(v.panY)], shown: d.isShown() });
})(window.__game)

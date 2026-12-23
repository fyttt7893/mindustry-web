(() => {
  const g = window.__game;
  const rd = g.UI.research;
  const res = g.research;
  const node = rd.treeNodes.find(n => n.node.content === 'plasma-bore');
  let stored = null;
  try {
    const raw = localStorage.getItem('arc-settings');
    if (raw) {
      const vals = JSON.parse(raw);
      stored = {
        unlocked: vals['plasma-bore-unlocked'] === true,
        fin0: vals['plasma-bore-req0'], fin1: vals['plasma-bore-req1'],
      };
    }
  } catch (e) { stored = 'ls-err:' + e.message; }
  return JSON.stringify({
    unlocked: res.contentUnlocked('plasma-bore'),
    inResearched: res.researchedContentNames().includes('plasma-bore'),
    finished: node ? node.node.finishedRequirements : null,
    reqs: node ? node.node.requirements.map(r => (r.item && r.item.name ? r.item.name : r.item) + ':' + r.amount) : null,
    lockedNode: node ? res.lockedNode(node.node) : null,
    nodeVisible: node ? node.visible : null,
    stored,
    poolSet: rd.pool !== null,
  });
})()

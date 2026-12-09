(() => {
  const g = globalThis.__game;
  const d = g.UI.research;
  const v = d.view;
  const find = (name) => d.treeNodes.find((n) => n.node.content.name === name);
  const pb = find('plasma-bore');
  return JSON.stringify({
    unlockedPB: pb ? g.research.contentUnlocked(pb.node.content) : null,
    persisted: g.Core.settings.getBool('plasma-bore-unlocked', false),
    visibleCount: d.treeNodes.filter((n) => n.visible).length,
    visibleNames: d.treeNodes.filter((n) => n.visible).map((n) => n.node.content.name),
    pan: [Math.round(v.panX), Math.round(v.panY)],
    scale: v.scaleX,
    hoverNode: v.hoverNode ? (v.hoverNode.userObject && v.hoverNode.userObject.content ? v.hoverNode.userObject.content.name : '?') : null,
  });
})()

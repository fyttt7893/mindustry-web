(g => {
  const d = g.UI.research;
  d.show();
  return JSON.stringify({ shown: d.isShown(), root: d.root ? d.root.node.content.name : null, nodes: d.treeNodes ? d.treeNodes.length : null });
})(window.__game)

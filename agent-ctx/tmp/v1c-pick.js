(g => {
  const b = g.content.getByName(1, 'BLOCKNAME');
  if (!b) return 'NO-BLOCK BLOCKNAME';
  const inp = g.control.input;
  inp.pickBlock(b);
  return JSON.stringify({ placing: inp.isPlacing(), block: inp.block ? inp.block.name : null, rot: inp.rotation });
})(window.__game)

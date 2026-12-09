(g => {
  // Convert tile coords (center of the block footprint) to screen coords.
  // args embedded by sed: TILE_X TILE_Y
  const x = TILE_X, y = TILE_Y;
  const wx = x * 8 + 4, wy = y * 8 + 4;
  const p = g.renderer.worldToScreen(wx, wy);
  return JSON.stringify({ tile: [x, y], world: [wx, wy], screen: [Math.round(p.x), Math.round(p.y)] });
})(window.__game)

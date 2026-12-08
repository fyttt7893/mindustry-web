(g => {
  // Cursor-state probe + placement state.
  const cv = document.querySelector('canvas');
  const css = cv ? (cv.style.cursor || getComputedStyle(cv).cursor) : 'NO-CANVAS';
  let cursorKind = 'unknown';
  const m = css.match(/data:image\/png;base64,([A-Za-z0-9+/=]{8})/);
  if (css.indexOf('url') < 0) cursorKind = 'system:' + css;
  else if (m) cursorKind = 'dataurl:' + m[1] + ':len' + css.length;
  const inp = g.control.input;
  const pu = inp.playerUnit();
  const tile = inp.tileAt ? null : null;
  // probe canMine at a known ore wall tile via input.mouseWorld? use cursor tile APIs
  let canMineHere = null, cursorTile = null;
  try {
    const mw = inp.mouseWorld();
    const tx = Math.floor(mw.x / 8), ty = Math.floor(mw.y / 8);
    cursorTile = [tx, ty];
    const t = g.world.tile(tx, ty);
    canMineHere = t ? inp.canMine(t) : null;
  } catch (e) { canMineHere = 'ERR:' + e.message; }
  return JSON.stringify({
    cursorKind: cursorKind, cssLen: css.length, cssHead: css.slice(0, 60),
    placing: inp.isPlacing(), selBlock: inp.block ? inp.block.name : null,
    canMineHere: canMineHere, cursorTile: cursorTile,
    playerType: pu && pu.type ? pu.type.name : null,
    mouseWorld: (function () { try { const w = inp.mouseWorld(); return [Math.round(w.x), Math.round(w.y)]; } catch (e) { return null; } })()
  });
})(window.__game)

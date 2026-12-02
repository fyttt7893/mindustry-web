(() => {
  // find UI element(s) by name prefix or text, return clickable centers
  const want = arguments_target;
  const out = [];
  const walk = (el) => {
    const nm = typeof el.name === 'string' ? el.name : '';
    const txt = String(el.getText?.() ?? el.text ?? '');
    if ((nm && nm.indexOf(want) >= 0) || (txt && txt.indexOf(want) >= 0)) {
      let p = el.parent, px = 0, py = 0;
      while (p) { px += p.x || 0; py += p.y || 0; p = p.parent; }
      if (el.width > 0 && el.height > 0) out.push({ n: nm, t: txt.slice(0, 30), x: Math.round(px + el.x + el.width / 2), y: Math.round(py + el.y + el.height / 2), w: Math.round(el.width), h: Math.round(el.height) });
    }
    el.children?.forEach(walk);
  };
  walk(__game.scene.root);
  return JSON.stringify(out.slice(0, 30));
})()

(() => {
  const out = [];
  const walk = (el) => {
    const cn = el.constructor?.name || '';
    if (/^(TextButton|ImageButton|Label|CheckBox|Slider|Button|TextField)$/.test(cn)) {
      let p = el.parent, px = 0, py = 0;
      while (p) { px += p.x || 0; py += p.y || 0; p = p.parent; }
      out.push({ c: cn, t: String(el.getText?.() ?? el.text ?? '').slice(0, 28), x: Math.round(px + el.x + el.width / 2), y: Math.round(py + el.y + el.height / 2), w: Math.round(el.width), h: Math.round(el.height) });
    }
    el.children?.forEach(walk);
  };
  walk(__game.scene.root);
  return JSON.stringify(out.filter(o => o.w > 0 && o.h > 0 && o.x > 0 && o.y > 0));
})()

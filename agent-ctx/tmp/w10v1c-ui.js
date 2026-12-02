(() => {
  const out = [];
  const walk = (el) => {
    const cn = el.constructor?.name || '';
    const nm = typeof el.name === 'string' ? el.name : '';
    if (/^(TextButton|ImageButton|Button|Label|CheckBox|Slider|TextField)$/.test(cn) || nm) {
      let p = el.parent, px = 0, py = 0;
      while (p) { px += p.x || 0; py += p.y || 0; p = p.parent; }
      const x = Math.round(px + el.x), y = Math.round(py + el.y);
      const w = Math.round(el.width), h = Math.round(el.height);
      if (w > 0 && h > 0 && x >= 0 && y >= 0 && x < 1300 && y < 760) {
        out.push({
          c: cn.slice(0, 12), n: nm.slice(0, 28),
          t: String(el.getText?.() ?? el.text ?? '').slice(0, 30),
          x: Math.round(x + w / 2), y: Math.round(y + h / 2), w, h,
        });
      }
    }
    el.children?.forEach(walk);
  };
  walk(__game.scene.root);
  return JSON.stringify(out);
})()

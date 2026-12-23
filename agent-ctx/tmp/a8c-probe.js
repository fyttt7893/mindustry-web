(() => {
  const out = [];
  const walk = (el) => {
    const cn = (el.constructor && el.constructor.name) || '';
    if (cn === 'TextButton' || cn === 'ImageButton') {
      let p = el.parent, px = 0, py = 0;
      while (p) { px += p.x || 0; py += p.y || 0; p = p.parent; }
      out.push({ c: cn, t: String(el.getText ? el.getText() : (el.text || '')).slice(0, 24), x: Math.round(px + el.x + el.width / 2), y: Math.round(py + el.y + el.height / 2) });
    }
    if (el.children) el.children.forEach(walk);
  };
  walk(__game.scene.root);
  return JSON.stringify(out);
})()

// W19-A6 browser flow: menu -> custom game -> pick map -> play
// run via: agent-browser eval --session W19-A6 "$(cat this.js)" style
(() => {
  const g = window.__game;
  const collect = () => {
    const btns = [];
    const walk = (e) => {
      if (e.constructor && e.constructor.name === "TextButton") {
        const label = (e.children || []).find(c => c.constructor && c.constructor.name === "Label");
        btns.push({ t: label ? String(label.textStr) : "?", ref: e });
      }
      (e.children || []).forEach(walk);
    };
    walk(g.scene.root);
    return btns;
  };
  const clickNamed = (name) => {
    const b = collect().find(x => x.t === name);
    if (!b) return "MISSING " + name + " (have: " + collect().map(x => x.t).join(",") + ")";
    b.ref.fireClick();
    return "clicked " + name;
  };
  return clickNamed("Play");
})()

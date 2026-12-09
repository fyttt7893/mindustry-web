(() => {
  const g = globalThis.__game;
  const p = {};
  const t = (fn) => { const a = performance.now(); try { fn(); } catch (e) { return 'ERR:' + e.message; } return Math.round((performance.now() - a) * 100) / 100; };
  p.drawMs = t(() => g.renderer.draw());
  p.uiUpdateMs = t(() => { if (g.UI && g.UI.update) g.UI.update(g.scene); });
  p.controlMs = t(() => { if (g.control && g.control.update) g.control.update(); });
  p.sceneActMs = t(() => { if (g.scene && g.scene.act) g.scene.act(); });
  p.groups = (() => { try { const out = {}; for (const k of Object.keys(g)) { const v = g[k]; if (v && v.constructor && /Groups/.test(String(v.constructor.name))) out[k] = true; } return Object.keys(out); } catch (e) { return 'ERR'; } })();
  p.camShape = (() => { try { const c = g.renderer.camera; return Object.keys(c).slice(0, 12).join(',') + ' pos=' + JSON.stringify(c.position && { x: c.position.x, y: c.position.y }); } catch (e) { return 'ERR:' + e.message; } })();
  return JSON.stringify(p);
})()

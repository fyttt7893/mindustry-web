(() => {
  const g = globalThis.__game;
  const p = {};
  const safe = (k, f) => { try { p[k] = f(); } catch (e) { p[k] = 'ERR:' + (e && e.message ? e.message : String(e)); } };
  safe('world', () => g.world.width() + 'x' + g.world.height());
  safe('builds', () => g.world.builds().length);
  safe('stateEnum', () => String(g.state.getState ? g.state.getState() : (g.state.isGame ? 'game' : 'menu')));
  safe('paused', () => g.state.isPaused);
  safe('tick', () => Math.round(g.state.tick));
  safe('wave', () => g.state.wave);
  safe('rules', () => JSON.stringify({ fog: g.state.rules.fog, staticFog: g.state.rules.staticFog, waves: g.state.rules.waves, waveTimer: g.state.rules.waveTimer, canGameOver: g.state.rules.canGameOver, attack: g.state.rules.attackMode, pvp: g.state.rules.pvp }));
  safe('cam', () => g.renderer.camera.position.x.toFixed(0) + ',' + g.renderer.camera.position.y.toFixed(0) + ' zoom ' + g.renderer.camera.zoom.toFixed(2));
  safe('logicMs', () => { const a = performance.now(); g.logic.update(); return Math.round((performance.now() - a) * 100) / 100; });
  safe('units', () => { const G = g.entities ? g.entities.Groups : (globalThis.Groups); return G ? G.unit.all.length : -1; });
  safe('bullets', () => { const G = g.entities ? g.entities.Groups : (globalThis.Groups); return G ? G.bullet.all.length : -1; });
  return JSON.stringify(p);
})()

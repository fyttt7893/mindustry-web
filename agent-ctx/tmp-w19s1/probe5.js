(() => {
  if (window.__p5) return 'already5';
  window.__p5 = true;
  const log = (m) => { try { console.log('[P5] ' + m); } catch (e) {} };
  log('watcher armed');
  window.__p5last = -1;
  setInterval(() => {
    try {
      const g = window.__game;
      if (!g || !g.scene || !g.scene.root) return;
      let sm = null;
      const find = (e, d) => { if (!e || d > 9 || sm) return; if (e.name === 'submenu') sm = e; (e.children || []).forEach((x) => find(x, d + 1)); };
      find(g.scene.root, 0);
      const n = sm ? sm.children.length : -1;
      if (n !== window.__p5last) {
        window.__p5last = n;
        log('submenuKids=' + n + ' t=' + (Date.now() % 100000) + ' state=' + (g.state.isMenu ? 'menu' : g.state.isPlaying ? 'play' : 'other'));
      }
    } catch (e) { /* page teardown */ }
  }, 400);
  return 'armed5';
})()

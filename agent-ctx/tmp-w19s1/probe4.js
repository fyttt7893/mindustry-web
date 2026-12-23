(() => {
  if (window.__p4) return 'already4';
  window.__p4 = true;
  const log = (m) => { try { console.log('[P4] ' + m); } catch (e) {} };
  log('armed');
  const waitFor = (cb, tries) => {
    if (window.__game && window.__game.state.isMenu) { cb(); return; }
    if (tries > 150) { log('TIMEOUT'); return; }
    setTimeout(() => waitFor(cb, tries + 1), 500);
  };
  const dumpBtns = (s) => {
    const out = [];
    const w = (e, d) => { if (!e || d > 9 || out.length > 40) return; const t = (typeof e.getText === 'function' && e.getText()) ? String(e.getText()).slice(0, 14) : ''; if (t && e.constructor.name === 'TextButton') out.push(t); (e.children || []).forEach((x) => w(x, d + 1)); };
    w(s.root, 0);
    return out.join('|');
  };
  waitFor(() => {
    try {
      const g = window.__game, s = g.scene;
      log('PRE btns=' + dumpBtns(s));
      let submenu = null;
      const find = (e, d) => { if (!e || d > 9 || submenu) return; if (e.name === 'submenu') submenu = e; (e.children || []).forEach((x) => find(x, d + 1)); };
      find(s.root, 0);
      log('submenu found=' + !!submenu + ' kids=' + (submenu ? submenu.children.length : '-'));
      const handled = s.touchDown(243, 114, 0, 'mouseLeft');
      log('touchDown handled=' + handled);
      setTimeout(() => {
        s.touchUp(243, 114, 0, 'mouseLeft');
        setTimeout(() => {
          log('POST btns=' + dumpBtns(s));
          const find2 = (e, d) => { if (!e || d > 9 || submenu) return; if (e.name === 'submenu') submenu = e; (e.children || []).forEach((x) => find2(x, d + 1)); };
          submenu = null; find2(s.root, 0);
          log('submenu kids after=' + (submenu ? submenu.children.length : '-') + ' alpha=' + (submenu ? submenu.color.a.toFixed(2) : '-'));
          const hitCamp = s.hit(243, 184, true);
          log('hit(243,184 campaignPos)=' + (hitCamp ? hitCamp.constructor.name : 'NULL'));
        }, 300);
      }, 120);
    } catch (e) { log('EXC ' + (e && e.message)); }
  }, 0);
  return 'armed4';
})()

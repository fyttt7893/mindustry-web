(() => {
  if (window.__p3) return 'already3';
  window.__p3 = true;
  const log = (m) => { try { console.log('[P3] ' + m); } catch (e) {} };
  log('armed');
  const waitFor = (cb, tries) => {
    if (window.__game && window.__game.state.isMenu) { cb(); return; }
    if (tries > 150) { log('TIMEOUT'); return; }
    setTimeout(() => waitFor(cb, tries + 1), 500);
  };
  waitFor(() => {
    try {
      const g = window.__game, s = g.scene;
      log('margins=' + s.marginLeft + ',' + s.marginTop + ',' + s.marginRight + ',' + s.marginBottom);
      log('root x,y=' + s.root.x + ',' + s.root.y + ' size=' + Math.round(s.root.width) + 'x' + Math.round(s.root.height));
      const hitEl = s.hit(243, 114, true);
      log('hit(243,114)=' + (hitEl ? hitEl.constructor.name + ' touchable=' + hitEl.touchable + ' parent=' + (hitEl.parent ? hitEl.parent.constructor.name : 'null') : 'NULL'));
      let btn = null;
      const walk = (e, d) => {
        if (!e || d > 9 || btn) return;
        const t = (typeof e.getText === 'function' && e.getText()) ? String(e.getText()) : '';
        if (t === 'Play' && e.constructor.name === 'TextButton') btn = e;
        (e.children || []).forEach((x) => walk(x, d + 1));
      };
      walk(s.root, 0);
      if (btn) {
        const chain = [];
        let p = btn;
        while (p) { chain.push(p.constructor.name + '@' + Math.round(p.x) + ',' + Math.round(p.y) + ' ' + Math.round(p.width) + 'x' + Math.round(p.height) + ' vis=' + p.visible + ' touch=' + p.touchable + ' alpha=' + (p.color ? p.color.a.toFixed(2) : '?')); p = p.parent; }
        log('btnchain=' + chain.join(' <- '));
        const pp = { x: btn.width / 2, y: btn.height / 2 }; btn.localToStageCoordinates(pp);
        log('btn stage=' + Math.round(pp.x) + ',' + Math.round(pp.y));
        const r2 = s.hit(pp.x, pp.y, true);
        log('hit(btnStage)=' + (r2 ? r2.constructor.name : 'NULL'));
        const r3 = s.hit(pp.x, pp.y, false);
        log('hit(btnStage,noTouchFilter)=' + (r3 ? r3.constructor.name : 'NULL'));
      } else { log('NOBTN'); }
      const KL = (window.__game.UI && window.__game.UI.loadScene) ? 'hasUI' : 'ui?';
      const handled = s.touchDown(243, 114, 0, (g.Core.input.keyDown ? 'mouseLeft' : 'mouseLeft'));
      log('direct touchDown handled=' + handled + ' touchF=' + s.touchFocuses.length);
      setTimeout(() => {
        const handled2 = s.touchUp(243, 114, 0, 'mouseLeft');
        log('direct touchUp handled=' + handled2 + ' touchF=' + s.touchFocuses.length);
        let playMenu = false;
        const w2 = (e, d) => { if (!e || d > 6) return; const t = (typeof e.getText === 'function' && e.getText()) ? String(e.getText()) : ''; if (/custom game|new game/i.test(t)) playMenu = true; (e.children || []).forEach((x) => w2(x, d + 1)); };
        w2(s.root, 0);
        log('AFTERDIRECT rootKids=' + s.root.children.length + ' playMenu=' + playMenu + ' isMenu=' + g.state.isMenu);
      }, 150);
    } catch (e) { log('EXC ' + (e && e.message) + ' ' + (e && e.stack ? String(e.stack).slice(0, 200) : '')); }
  }, 0);
  return 'armed3';
})()

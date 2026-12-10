(() => {
  if (window.__autoProbeStarted) return 'already';
  window.__autoProbeStarted = true;
  const log = (m) => { try { console.log('[PROBE] ' + m); } catch (e) {} };
  log('probe armed @ ' + location.href);
  const waitFor = (cb, tries) => {
    if (window.__game && window.__game.state.isMenu) { cb(); return; }
    if (tries > 150) { log('TIMEOUT waiting MENU'); return; }
    setTimeout(() => waitFor(cb, tries + 1), 500);
  };
  waitFor(() => {
    try {
      const g = window.__game;
      log('MENU reached, scene=' + g.scene.width + 'x' + g.scene.height + ' gfx=' + g.Core.graphics.width + 'x' + g.Core.graphics.height);
      const c = document.querySelector('canvas');
      if (!c) { log('NO CANVAS in DOM'); return; }
      const r = c.getBoundingClientRect();
      log('canvas rect=' + Math.round(r.width) + 'x' + Math.round(r.height) + '@' + Math.round(r.left) + ',' + Math.round(r.top) + ' backing=' + c.width + 'x' + c.height);
      let btn = null;
      const walk = (e, d) => {
        if (!e || d > 8 || btn) return;
        const t = (typeof e.getText === 'function' && e.getText()) ? String(e.getText()) : '';
        if (t === 'Play' && e.isVisible()) btn = e;
        (e.children || []).forEach((x) => walk(x, d + 1));
      };
      walk(g.scene.root, 0);
      if (!btn) { log('no Play button'); return; }
      const p = { x: btn.width / 2, y: btn.height / 2 }; btn.localToStageCoordinates(p);
      const cx = Math.round(r.left + p.x), cy = Math.round(r.top + p.y);
      log('Play stage=' + Math.round(p.x) + ',' + Math.round(p.y) + ' client=' + cx + ',' + cy);
      const preCount = g.scene.root.children.length;
      const preTitles = g.scene.root.children.map((k) => k.constructor.name).join(',');
      log('root pre=' + preCount + ' [' + preTitles + ']');
      const opts = { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: cx, clientY: cy, button: 0, buttons: 1, view: window };
      try {
        c.dispatchEvent(new PointerEvent('pointerdown', opts));
        log('pointerdown dispatched');
      } catch (e) { log('dispatch err: ' + e.message); }
      setTimeout(() => {
        c.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, opts, { buttons: 0 })));
        log('pointerup dispatched');
        setTimeout(() => {
          const postCount = g.scene.root.children.length;
          const postTitles = g.scene.root.children.map((k) => k.constructor.name).join(',');
          log('AFTER root=' + postCount + ' [' + postTitles + '] isMenu=' + g.state.isMenu);
          log('scene.mouse=' + Math.round(g.scene.mouseScreenX) + ',' + Math.round(g.scene.mouseScreenY) + ' input.mouse=' + Math.round(g.Core.input.mouseX) + ',' + Math.round(g.Core.input.mouseY));
          log('touchFocuses=' + g.scene.touchFocuses.length);
        }, 400);
      }, 120);
    } catch (e) { log('EXCEPTION ' + (e && e.message)); }
  }, 0);
  return 'armed';
})()

(() => {
  if (window.__autoProbe2) return 'already2';
  window.__autoProbe2 = true;
  const log = (m) => { try { console.log('[P2] ' + m); } catch (e) {} };
  log('armed');
  const waitFor = (cb, tries) => {
    if (window.__game && window.__game.state.isMenu) { cb(); return; }
    if (tries > 150) { log('TIMEOUT'); return; }
    setTimeout(() => waitFor(cb, tries + 1), 500);
  };
  waitFor(() => {
    try {
      const g = window.__game;
      const scene = g.scene;
      log('scene=' + scene.getWidth() + 'x' + scene.getHeight() + ' rootKids=' + scene.root.children.length);
      const c = document.querySelector('canvas');
      const r = c.getBoundingClientRect();
      let btn = null;
      const walk = (e, d) => {
        if (!e || d > 9 || btn) return;
        const t = (typeof e.getText === 'function' && e.getText()) ? String(e.getText()) : '';
        if (t === 'Play' && e.constructor.name === 'TextButton' && e.visible) btn = e;
        (e.children || []).forEach((x) => walk(x, d + 1));
      };
      walk(scene.root, 0);
      if (!btn) { log('NOBUTTON'); return; }
      const p = { x: btn.width / 2, y: btn.height / 2 }; btn.localToStageCoordinates(p);
      const cx = Math.round(r.left + p.x), cy = Math.round(r.top + p.y);
      log('playBtn stage=' + Math.round(p.x) + ',' + Math.round(p.y) + ' client=' + cx + ',' + cy);
      const preRoot = scene.root.children.length;
      const preMenu = g.state.isMenu;
      const o = { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: cx, clientY: cy, button: 0, buttons: 1, view: window };
      c.dispatchEvent(new PointerEvent('pointermove', Object.assign({}, o, { buttons: 0 })));
      c.dispatchEvent(new PointerEvent('pointerdown', o));
      log('down sent');
      setTimeout(() => {
        c.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 })));
        log('up sent; scene.mouse=' + Math.round(scene.mouseScreenX) + ',' + Math.round(scene.mouseScreenY));
        setTimeout(() => {
          const postRoot = scene.root.children.length;
          const titles = scene.root.children.map((k) => k.constructor.name).join(',');
          let playMenuFound = false;
          const walk2 = (e, d) => {
            if (!e || d > 6) return;
            const t = (typeof e.getText === 'function' && e.getText()) ? String(e.getText()) : '';
            if (/custom game|load game|campaign|new game/i.test(t)) playMenuFound = true;
            (e.children || []).forEach((x) => walk2(x, d + 1));
          };
          walk2(scene.root, 0);
          log('RESULT root=' + preRoot + '->' + postRoot + ' [' + titles + '] playMenu=' + playMenuFound + ' touchF=' + scene.touchFocuses.length + ' inputMouse=' + Math.round(g.Core.input.mouseX) + ',' + Math.round(g.Core.input.mouseY));
        }, 500);
      }, 120);
    } catch (e) { log('EXC ' + (e && e.message)); }
  }, 0);
  return 'armed2';
})()

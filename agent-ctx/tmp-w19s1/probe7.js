(() => {
  if (window.__p7) return 'already7';
  window.__p7 = true;
  const log = (m) => { try { console.log('[P7] ' + m); } catch (e) {} };
  const g = () => window.__game;
  const click = (x, y) => {
    const c = document.querySelector('canvas');
    if (!c) { log('NO CANVAS'); return; }
    const o = { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1, view: window };
    c.dispatchEvent(new PointerEvent('pointerdown', o));
    setTimeout(() => c.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 }))), 90);
  };
  const findBtn = (re) => {
    const s = g().scene;
    let found = null;
    const w = (e, d) => {
      if (!e || d > 10) return;
      const t = (typeof e.getText === 'function' && e.getText()) ? String(e.getText()) : '';
      if (!found && t && re.test(t) && e.visible !== false && e.width > 10 && e.height > 8) {
        const p = { x: e.width / 2, y: e.height / 2 }; e.localToStageCoordinates(p);
        if (p.x > 0 && p.y > 0 && p.x < s.getWidth() && p.y < s.getHeight()) found = { el: e, x: Math.round(p.x), y: Math.round(p.y), t: t.slice(0, 24) };
      }
      (e.children || []).forEach((x) => w(x, d + 1));
    };
    w(s.root, 0);
    return found;
  };
  const dumpAll = () => {
    const out = [];
    const w = (e, d) => { if (!e || d > 10 || out.length > 60) return; const t = (typeof e.getText === 'function' && e.getText()) ? String(e.getText()).slice(0, 18) : ''; if (t && e.visible !== false && e.width > 10) { const p = { x: e.width / 2, y: e.height / 2 }; e.localToStageCoordinates(p); out.push(t + '@' + Math.round(p.x) + ',' + Math.round(p.y)); } (e.children || []).forEach((x) => w(x, d + 1)); };
    w(g().scene.root, 0);
    return out.join(' | ');
  };
  const map = findBtn(/Ancient Caldera|迎风/);
  if (!map) { log('nomap: ' + dumpAll().slice(0, 400)); return 'nomap'; }
  log('click map ' + map.t + '@' + map.x + ',' + map.y);
  click(map.x, map.y);
  setTimeout(() => {
    log('afterMap: ' + dumpAll().slice(0, 1100));
    const play = findBtn(/^(Play|开始|发射|Launch)$/);
    if (play) {
      log('gameplay btn=' + play.t + '@' + play.x + ',' + play.y);
      setTimeout(() => {
        click(play.x, play.y);
        log('play clicked, waiting world...');
        const poll = (n) => {
          if (!g()) { log('GAME GONE'); return; }
          if (g().state.isPlaying) { log('IN-GAME! player=' + JSON.stringify({ x: Math.round(g().Core.camera.position.x), y: Math.round(g().Core.camera.position.y) }) + ' unit=' + (g().state.rules ? 'rules-ok' : '?')); return; }
          if (n > 120) { log('TIMEOUT ingame; state dump: ' + dumpAll().slice(0, 400)); return; }
          setTimeout(() => poll(n + 1), 500);
        };
        poll(0);
      }, 400);
    } else { log('no play btn after map'); }
  }, 800);
  return 'armed7';
})()

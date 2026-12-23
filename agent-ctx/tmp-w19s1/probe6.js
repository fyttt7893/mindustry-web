(() => {
  if (window.__p6) return 'already6';
  window.__p6 = true;
  const log = (m) => { try { console.log('[P6] ' + m); } catch (e) {} };
  log('nav armed');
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
      if (!e || d > 10 || found) return;
      const t = (typeof e.getText === 'function' && e.getText()) ? String(e.getText()) : '';
      if (!found && t && re.test(t) && e.visible !== false && e.width > 10 && e.height > 8) {
        const p = { x: e.width / 2, y: e.height / 2 }; e.localToStageCoordinates(p);
        if (p.x > 0 && p.y > 0 && p.x < s.getWidth() && p.y < s.getHeight()) found = { el: e, x: Math.round(p.x), y: Math.round(p.y), t: t.slice(0, 20) };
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
  const waitFor = (cond, cb, tries, label) => {
    if (cond()) { cb(); return; }
    if (tries > 120) { log('TIMEOUT ' + label + ' last=' + dumpAll().slice(0, 700)); return; }
    setTimeout(() => waitFor(cond, cb, tries + 1, label), 500);
  };
  const start = () => {
    log('MENU ok; clicking Play');
    const play = findBtn(/^(Play|开始游戏|播放)$/);
    if (!play) { log('no Play: ' + dumpAll().slice(0, 500)); return; }
    click(play.x, play.y);
    waitFor(() => findBtn(/自定义游戏|custom game/i) != null, () => {
      const cg = findBtn(/自定义游戏|custom game/i);
      log('customgame=' + cg.t + '@' + cg.x + ',' + cg.y);
      click(cg.x, cg.y);
      setTimeout(() => { log('afterCG: ' + dumpAll().slice(0, 900)); }, 700);
    }, 0, 'customgame');
  };
  const bootWait = (tries) => {
    if (g() && g().state.isMenu) { start(); return; }
    if (tries > 200) { log('TIMEOUT boot'); return; }
    setTimeout(() => bootWait(tries + 1), 500);
  };
  bootWait(0);
  return 'armed6';
})()

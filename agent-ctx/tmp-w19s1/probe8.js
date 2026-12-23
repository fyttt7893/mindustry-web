(() => {
  if (window.__p8) return 'already8';
  window.__p8 = true;
  const log = (m) => { try { console.log('[P8] ' + m); } catch (e) {} };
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

  // ---- stage 1: navigate to Custom Game -> map -> Play ----
  const bootWait = (n) => {
    if (!g() || !g().state.isMenu) {
      if (n > 300) { log('TIMEOUT boot'); return; }
      setTimeout(() => bootWait(n + 1), 500);
      return;
    }
    nav();
  };
  const nav = () => {
  const play = findBtn(/^(Play|开始游戏)$/);
  if (!play) { log('S1 no main Play'); return; }
  log('S1 Play@' + play.x + ',' + play.y);
  click(play.x, play.y);
  const t2 = () => {
    const cg = findBtn(/自定义游戏|custom game/i);
    if (!cg) { log('S1 no customgame'); return; }
    log('S1 CustomGame@' + cg.x + ',' + cg.y);
    click(cg.x, cg.y);
    setTimeout(() => {
      const map = findBtn(/Ancient Caldera|Archipelago|迎风/);
      if (!map) { log('S1 no map'); return; }
      log('S1 map=' + map.t + '@' + map.x + ',' + map.y);
      click(map.x, map.y);
      setTimeout(() => {
        const gp = findBtn(/^(Play|开始|发射|Launch)$/);
        if (!gp) { log('S1 no gamePlay btn'); return; }
        log('S1 gameplay=' + gp.t + '@' + gp.x + ',' + gp.y);
        click(gp.x, gp.y);
        log('S1 play clicked');
        waitGame(0);
      }, 900);
    }, 900);
  };
  setTimeout(t2, 900);
  };

  const waitGame = (n) => {
    if (!g()) { log('GAME GONE while loading'); return; }
    if (g().state.isPlaying) { log('S2 IN-GAME'); stage3(); return; }
    if (n > 100) { log('S2 TIMEOUT ingame'); return; }
    setTimeout(() => waitGame(n + 1), 500);
  };

  // ---- stage 3: in-game experiments ----
  const stage3 = () => {
    try {
      const G = g(), ctl = G.control;
      const unit = ctl.playerUnit();
      log('S3 unit=' + (unit ? unit.type.name + '@' + Math.round(unit.x) + ',' + Math.round(unit.y) + ' canBuild=' + unit.canBuild() : 'NULL'));
      if (!unit) return;

      // find an ore tile near the unit (copper)
      const w = G.world;
      let ore = null;
      const ux = Math.floor(unit.x / 8), uy = Math.floor(unit.y / 8);
      for (let r = 0; r < 30 && !ore; r++) {
        for (let dx = -r; dx <= r && !ore; dx++) {
          for (let dy = -r; dy <= r && !ore; dy++) {
            const t = w.tile(ux + dx, uy + dy);
            if (t && t.block && t.block.name === 'air' && typeof t.drop === 'function' && t.drop() != null) { ore = t; }
          }
        }
      }
      log('S3 ore=' + (ore ? ore.x + ',' + ore.y + ' drop=' + (ore.drop ? ore.drop.name : '?') + ' dst=' + Math.round(Math.hypot(ore.worldx() - unit.x, ore.worldy() - unit.y)) : 'NONE'));

      // --- EXP #6a: mine state first, then place ---
      if (ore) {
        unit.mineTile = ore;
        log('E6a mineTile set; mining()=' + unit.mining() + ' activelyBuilding()=' + unit.activelyBuilding());
      }
      const content = G.content;
      const conveyor = content.getByName ? content.getByName(1, 'conveyor') : null;
      log('E6 conveyor=' + (conveyor ? conveyor.name : 'NULL') + ' (type check ' + (conveyor ? conveyor.constructor.name : '-') + ')');
      if (conveyor) {
        const px = ux + 3, py = uy;
        ctl.pickBlock(conveyor);
        log('E6 picked; isPlacing=' + ctl.isPlacing());
        ctl.placeAt(px, py);
        log('E6 placeAt(' + px + ',' + py + ') done; plans=' + ctl.input.plans.length + ' linePlans=' + ctl.input.linePlans.length + ' mineTile=' + (unit.mineTile ? 'set' : 'null') + ' mining()=' + unit.mining());
        // wait a few frames: does a construct site appear?
        setTimeout(() => {
          const t = w.tile(px, py);
          log('E6 after 1.2s: tile(' + px + ',' + py + ').build=' + (t && t.build ? t.build.block.name + ' progress=' + (t.build.progress != null ? t.build.progress.toFixed(2) : '?') : 'none') + ' plans=' + ctl.input.plans.length + ' activeSite=' + (ctl.input.activeSite ? 'YES' : 'null') + ' mining()=' + unit.mining());
          exp8();
        }, 1200);
      } else { exp8(); }

      // --- EXP #8: wheel zoom + scrollFocus states ---
      function exp8() {
        try {
          const cam = G.Core.camera, scene = G.scene;
          const s0 = cam.width;
          const c = document.querySelector('canvas');
          const wheel = (dy) => {
            c.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 640, clientY: 288, deltaY: dy, deltaMode: 0 }));
          };
          log('E8 camW0=' + s0.toFixed(1) + ' scrollFocus=' + (scene.getScrollFocus() ? scene.getScrollFocus().constructor.name : 'null') + ' hasMouse=' + scene.hasMouse());
          wheel(300); wheel(300); wheel(300);
          setTimeout(() => {
            const s1 = cam.width;
            log('E8 after 3x wheel+300: camW=' + s1.toFixed(1) + ' (zoom ' + (s1 > s0 ? 'OUT' : s1 < s0 ? 'IN' : 'NO-CHANGE') + ') scrollFocus=' + (scene.getScrollFocus() ? scene.getScrollFocus().constructor.name : 'null'));
            wheel(-300); wheel(-300); wheel(-300);
            setTimeout(() => {
              log('E8 after 3x wheel-300: camW=' + cam.width.toFixed(1) + ' scrollFocus=' + (scene.getScrollFocus() ? scene.getScrollFocus().constructor.name : 'null'));
              log('E8 DONE');
            }, 600);
          }, 600);
        } catch (e) { log('E8 EXC ' + e.message); }
      }
    } catch (e) { log('S3 EXC ' + (e && e.message) + ' | ' + String(e && e.stack).slice(0, 150)); }
  };
  bootWait(0);
  return 'armed8';
})()

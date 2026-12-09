// W18-A12 wheel-zoom stress test — run inside the game page via agent-browser eval.
// Installs window.__t and kicks off the scenario battery; poll with a 2nd eval.
(() => {
  const g = globalThis.__game;
  const t = globalThis.__t = { R: [], log: [], done: false, error: null };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const canvas = document.querySelector('canvas');
  const rect = () => canvas.getBoundingClientRect();
  const sfInfo = () => {
    const sf = g.scene.getScrollFocus();
    if (!sf) return null;
    const chain = [];
    let e = sf;
    while (e && chain.length < 7) { chain.push((e.constructor && e.constructor.name) + (e.name ? ':' + e.name : '')); e = e.parent; }
    return { cls: sf.constructor && sf.constructor.name, name: sf.name || '', visible: sf.visible, inScene: sf.getScene() != null, chain: chain.join('>') };
  };
  const gate = () => {
    const inp = g.control.input;
    return {
      sf: sfInfo(), hasScroll: g.scene.hasScroll(), hasDialog: g.scene.hasDialog(),
      chat: !!(g.ui && g.ui.chatfrag && g.ui.chatfrag.shown && g.ui.chatfrag.shown()),
      mode: String(inp.mode), block: inp.block ? inp.block.name : null, rotate: inp.block ? !!inp.block.rotate : null,
      placing: inp.isPlacing(), selectPlans: inp.selectPlans.length,
      rHeld: g.Core.input ? g.Core.input.keyDown(114 /* r code placeholder fixed below */) : undefined,
    };
  };
  const wheel = (x, y, dy) => {
    const r = rect();
    canvas.dispatchEvent(new WheelEvent('wheel', { cancelable: true, clientX: r.left + x, clientY: r.top + y, deltaY: dy, deltaMode: 0 }));
  };
  const move = (x, y) => {
    const r = rect();
    canvas.dispatchEvent(new PointerEvent('pointermove', { cancelable: true, clientX: r.left + x, clientY: r.top + y, pointerId: 1, pointerType: 'mouse', buttons: 0, isPrimary: true }));
  };
  const pdown = (x, y, btn) => {
    const r = rect();
    canvas.dispatchEvent(new PointerEvent('pointerdown', { cancelable: true, clientX: r.left + x, clientY: r.top + y, pointerId: 1, pointerType: 'mouse', button: btn || 0, buttons: 1, isPrimary: true }));
  };
  const pup = (x, y, btn) => {
    const r = rect();
    canvas.dispatchEvent(new PointerEvent('pointerup', { cancelable: true, clientX: r.left + x, clientY: r.top + y, pointerId: 1, pointerType: 'mouse', button: btn || 0, buttons: 0, isPrimary: true }));
  };
  const click = (x, y) => { pdown(x, y); pup(x, y); };
  const key = (code, k) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { cancelable: true, code, key: k }));
    window.dispatchEvent(new KeyboardEvent('keyup', { cancelable: true, code, key: k }));
  };
  const zoomProbe = async (label, x = 480, y = 270) => {
    await sleep(80);
    const before = g.renderer.getScale();
    wheel(x, y, -120);
    const after = g.renderer.getScale();
    t.R.push({ step: label, at: [x, y], changed: after !== before, before, after, gate: gate() });
    return after !== before;
  };
  const snap = (label) => { t.R.push({ step: label, gate: gate() }); };
  const findEl = (pred) => {
    const out = [];
    const walk = (el) => { if (pred(el)) out.push(el); (el.children || []).forEach(walk); };
    walk(g.scene.root);
    return out;
  };
  const centerOf = (el) => {
    let p = el.parent, px = 0, py = 0;
    while (p) { px += p.x || 0; py += p.y || 0; p = p.parent; }
    return [Math.round(px + el.x + el.width / 2), Math.round(py + el.y + el.height / 2)];
  };

  const run = async () => {
    // S0 baseline over map center
    await zoomProbe('S0-baseline-center');

    // S1 hover the block pane (bottom-left), wheel there, leave, wheel center
    move(120, 505); await sleep(150); snap('S1-hover-blockpane');
    await zoomProbe('S1-wheel-over-pane(expect-NO-zoom)', 120, 505);
    move(480, 270); await sleep(200);
    await zoomProbe('S1-after-leave(expect-zoom)');

    // S1b hover a HUD button (pause, top-left) — not scrollable
    const pauseBtns = findEl((el) => (el.constructor && el.constructor.name === 'ImageButton'));
    snap('S1b-found-imagebuttons=' + pauseBtns.length);
    move(20, 20); await sleep(150); snap('S1b-hover-topleft');
    await zoomProbe('S1b-hover-hud-button(expect-zoom)', 480, 270);

    // S2 pause menu open/close
    key('Escape', 'Escape'); await sleep(300); snap('S2-pause-open');
    await zoomProbe('S2-pause-open(expect-NO-zoom)');
    key('Escape', 'Escape'); await sleep(300); snap('S2-pause-closed');
    await zoomProbe('S2-pause-closed(expect-zoom)');

    // S3 chat open/close
    key('Enter', 'Enter'); await sleep(250); snap('S3-chat-open');
    await zoomProbe('S3-chat-open(expect-NO-zoom)');
    key('Enter', 'Enter'); await sleep(250); snap('S3-chat-closed');
    await zoomProbe('S3-chat-closed(expect-zoom)');

    // S4 fullscreen minimap via HUD minimap click
    const minis = findEl((el) => el.constructor && /Minimap/i.test(el.constructor.name) && el.getWidth() > 30);
    if (minis.length) {
      const [mx, my] = centerOf(minis[minis.length - 1]);
      snap('S4-minimap-el@' + mx + ',' + my);
      click(mx, my); await sleep(300); snap('S4-fullmap-open');
      await zoomProbe('S4-fullmap-open(expect-NO-camera-zoom)');
      key('Escape', 'Escape'); await sleep(300); snap('S4-fullmap-closed');
      await zoomProbe('S4-fullmap-closed(expect-zoom)');
    } else { snap('S4-minimap-el-NOT-FOUND'); }

    // S5 rotatable block selected (conveyor) — scroll rotates, zoom blocked
    // find a conveyor button in the block pane by tooltip/name scan
    const blocks = findEl((el) => el.tooltipText === 'Conveyor' || el.name === 'Conveyor');
    if (blocks.length) {
      const [bx, by] = centerOf(blocks[0]);
      click(bx, by); await sleep(250); snap('S5-conveyor-selected');
      await zoomProbe('S5-conveyor-selected(expect-NO-zoom)');
      key('Escape', 'Escape'); await sleep(250); snap('S5-cancelled');
      await zoomProbe('S5-cancelled(expect-zoom)');
    } else { snap('S5-conveyor-btn-NOT-FOUND'); }

    // S6 select the Source block (sandbox) — non-rotatable: zoom must STILL work
    const src = findEl((el) => el.tooltipText === 'Source' || el.name === 'Source');
    if (src.length) {
      const [sx, sy] = centerOf(src[0]);
      click(sx, sy); await sleep(250); snap('S6-source-selected');
      await zoomProbe('S6-source-selected(expect-zoom,non-rotatable)');
      // place it near map center then click it -> config popup w/ ItemSelection pane
      click(480, 270); await sleep(300); snap('S6-source-placed');
      click(480, 270); await sleep(300); snap('S6-source-tapped-config');
      await zoomProbe('S6-config-open(expect-NO-zoom)');
      click(600, 200); await sleep(250); snap('S6-config-closed-click-away');
      await zoomProbe('S6-config-closed(expect-zoom)');
    } else { snap('S6-source-btn-NOT-FOUND'); }

    // S7 pause > database dialog
    key('Escape', 'Escape'); await sleep(300);
    const dbs = findEl((el) => (el.constructor && el.constructor.name === 'TextButton') && String(el.getText && el.getText()).includes('Database'));
    if (dbs.length) {
      const [dx, dy] = centerOf(dbs[0]);
      click(dx, dy); await sleep(400); snap('S7-database-open');
      await zoomProbe('S7-database-open(expect-NO-zoom)');
      key('Escape', 'Escape'); await sleep(400); snap('S7-database-closed');
      key('Escape', 'Escape'); await sleep(400); snap('S7-pause-closed');
      await zoomProbe('S7-all-closed(expect-zoom)');
    } else { snap('S7-database-btn-NOT-FOUND'); key('Escape', 'Escape'); }

    // S8 drag-select own buildings (core area) -> selectPlans -> wheel blocked
    pdown(460, 250); move(470, 260); await sleep(60); move(520, 300); await sleep(60); move(540, 320); await sleep(80); pup(540, 320);
    await sleep(300); snap('S8-drag-select-done');
    await zoomProbe('S8-selectPlans(expect-NO-zoom-if-selected)');
    key('Escape', 'Escape'); await sleep(300); snap('S8-esc-flush');
    await zoomProbe('S8-after-esc(expect-zoom)');

    // S9 final clean check
    move(480, 270); await sleep(200);
    await zoomProbe('S9-final(expect-zoom)');
    await zoomProbe('S9-final-2(expect-zoom)');
    t.done = true;
  };

  run().catch((e) => { t.error = String(e && e.stack || e); t.done = true; });
  return 'started';
})()

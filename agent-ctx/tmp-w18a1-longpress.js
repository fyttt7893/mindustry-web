// W18-A1 regression test: long-press (300ms) line placement stays engaged while
// held and flushes on release (W16-A1 R9-1 rawProcessor leg).
// Prereq: in game, mobile, a rotatable block selected (placing mode) OR breaking.
(async () => {
  const impl = __game.control.input;
  const mi = impl.mobileInput;
  const canvas = document.querySelector('canvas');
  const r = canvas.getBoundingClientRect();
  const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.5;
  const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch',
    isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
  }));
  fire('pointerdown', cx, cy);
  const during = [];
  for (let i = 0; i < 45; i++) {
    await new Promise(res => requestAnimationFrame(res));
    if (i % 10 === 0) during.push({ t: i, lineMode: mi.lineMode, selectPlans: impl.selectPlans.length });
  }
  fire('pointermove', cx + 60, cy + 60); // extend the line
  for (let i = 0; i < 10; i++) await new Promise(res => requestAnimationFrame(res));
  const midState = { lineMode: mi.lineMode, plans: impl.selectPlans.length };
  fire('pointerup', cx + 60, cy + 60);
  for (let i = 0; i < 5; i++) await new Promise(res => requestAnimationFrame(res));
  return JSON.stringify({ during, midState, after: { lineMode: mi.lineMode, selectPlans: impl.selectPlans.length }, mode: String(impl.mode), block: impl.block ? impl.block.name : null });
})()

// W18-A1 item-36 test: drag-shift direction of preview ghost.
// Prereq: in game, mobile mode, one selectPlan placed (run item-34 setup first).
// Drag canvas from (cx,cy) to (cx+90, cy+90) — finger moves DOWN-RIGHT.
// EXPECT (Java pan L959-975, port y-flip): plan.x/y INCREASE (ghost follows finger).
(async () => {
  const canvas = document.querySelector('canvas');
  const r = canvas.getBoundingClientRect();
  const cx = r.left + r.width * 0.55, cy = r.top + r.height * 0.45;
  const plans = __game.control.input.selectPlans;
  if (plans.length === 0) return 'NO PLANS — place a ghost first';
  const before = plans.map(p => ({ x: p.x, y: p.y }));
  const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch',
    isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
  }));
  fire('pointerdown', cx, cy);
  for (let i = 1; i <= 6; i++) {
    await new Promise(res => requestAnimationFrame(res));
    fire('pointermove', cx + 15 * i, cy + 15 * i);
  }
  await new Promise(res => requestAnimationFrame(res));
  fire('pointerup', cx + 90, cy + 90);
  await new Promise(res => requestAnimationFrame(res));
  const after = plans.map(p => ({ x: p.x, y: p.y }));
  return JSON.stringify({ before, after, dxdy: after.map((a, i) => ({ dx: a.x - before[i].x, dy: a.y - before[i].y })) });
})()

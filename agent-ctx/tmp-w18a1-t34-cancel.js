// W18-A1 item-34 test: tap-cancel shrink animation of a queued ghost.
// Prereq: in game, mobile, one selectPlan ghost placed and settled (animScale~1).
// Taps the ghost's screen center to cancel it, sampling removals animScale.
(async () => {
  const impl = __game.control.input;
  const mi = impl.mobileInput;
  const canvas = document.querySelector('canvas');
  const r = canvas.getBoundingClientRect();
  const cam = __game.renderer.camera;
  const plan = impl.selectPlans[0];
  if (!plan) return 'NO PLANS';
  for (let i = 0; i < 30; i++) await new Promise(res => requestAnimationFrame(res));
  const pre = { animScale: +plan.animScale.toFixed(3), n: impl.selectPlans.length };
  const wx = plan.x * 8 + 4, wy = plan.y * 8 + 4;
  const sx = (wx - (cam.position.x - cam.width / 2)) / cam.width * r.width + r.left;
  const sy = r.height - ((wy - (cam.position.y - cam.height / 2)) / cam.height * r.height) + r.top;
  const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 9, pointerType: 'touch',
    isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
  }));
  fire('pointerdown', sx, sy);
  fire('pointerup', sx, sy);
  const samples = [];
  for (let i = 0; i < 40; i++) {
    await new Promise(res => requestAnimationFrame(res));
    samples.push(mi.removals.map(p => +p.animScale.toFixed(3)).join(','));
  }
  return JSON.stringify({ pre, tapAt: [Math.round(sx), Math.round(sy)], samples: samples.filter((v, i, a) => i === 0 || v !== a[i - 1]).slice(0, 12), plansLeft: impl.selectPlans.length, removalsLeft: mi.removals.length });
})()

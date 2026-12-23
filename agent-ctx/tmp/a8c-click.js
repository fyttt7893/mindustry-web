(() => {
  // synthetic click at CANVAS coords (x,y in page/canvas space) through the
  // port's own pointer pipeline (input.ts onPointerDown/Up listeners)
  const click = (cx, cy) => {
    const canvas = document.querySelector('canvas');
    const r = canvas.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, composed: true, pointerId: 999, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1, clientX: r.left + cx, clientY: r.top + cy };
    canvas.dispatchEvent(new PointerEvent('pointerdown', opts));
    canvas.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 }));
  };
  const args = CLICK_ARGS;
  args.forEach((a) => click(a[0], a[1]));
  return JSON.stringify({ clicked: args });
})()

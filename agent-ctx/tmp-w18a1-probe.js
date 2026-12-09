// W18-A1 live probe helpers (run via agent-browser eval) — R5 refresh:
// removalAlpha map is GONE (t6: plans carry animScale directly).
// Usage: agent-browser --session W18-A1 eval "$(cat tmp-w18a1-probe.js)"
(() => {
  const mi = __game.control.input.mobileInput;
  const impl = __game.control.input;
  return JSON.stringify({
    mobile: __game.Vars.mobile,
    isGame: __game.state.isGame,
    mode: String(impl.mode),
    block: impl.block ? impl.block.name : null,
    rotation: impl.rotation,
    selectPlans: impl.selectPlans.map(p => ({
      x: p.x, y: p.y, br: p.breaking, blk: p.block ? p.block.name : null,
      animScale: +p.animScale.toFixed(3), rot: p.rotation,
    })),
    plans: impl.plans.length,
    removals: mi ? mi.removals.map(p => ({
      x: p.x, y: p.y, animScale: +p.animScale.toFixed(3),
    })) : null,
    selecting: mi ? mi.selecting : null,
    lineMode: mi ? mi.lineMode : null,
    isBuilding: impl.isBuilding,
  });
})()

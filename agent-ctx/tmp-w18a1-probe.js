// W18-A1 live probe helpers (run via agent-browser eval)
// 1) game + mode + mobileInput state:
const S = () => JSON.stringify({
  mobile: __game.Vars ? __game.Vars.mobile : (typeof Vars!=='undefined'?Vars.mobile:null),
  isGame: __game.state.isGame, mode: String(__game.control.input.mode),
  block: __game.control.input.block ? __game.control.input.block.name : null,
  selectPlans: __game.control.input.selectPlans.length,
  plans: __game.control.input.plans.length,
  mi: !!__game.control.input.mobileInput,
  removals: __game.control.input.mobileInput ? __game.control.input.mobileInput.removals.length : null,
  removalAlpha: __game.control.input.mobileInput ? __game.control.input.mobileInput.removals.map(p=>__game.control.input.mobileInput.removalAlpha.get(p)) : null,
  lineMode: __game.control.input.mobileInput ? __game.control.input.mobileInput.lineMode : null,
  selecting: __game.control.input.mobileInput ? __game.control.input.mobileInput.selecting : null,
});
S();

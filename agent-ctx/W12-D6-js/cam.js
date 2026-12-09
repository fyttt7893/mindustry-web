(g => {
  const cam = g.renderer.camera, pu = g.control.input.playerUnit();
  return 'cam=' + Math.round(cam.position.x) + ',' + Math.round(cam.position.y) +
    ' cs=' + g.renderer.camerascale.toFixed(2) +
    ' lock=' + g.control.input.locked() +
    ' wave=' + g.state.wave + ' enemies=' + g.state.enemies +
    ' wavetime=' + Math.round(g.state.wavetime) + ' timer=' + g.state.rules.waveTimer +
    ' player=' + (pu && !pu.dead ? Math.round(pu.x) + ',' + Math.round(pu.y) : 'DEAD');
})(window.__game)

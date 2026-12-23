(g => {
  const inp = g.control.input;
  inp.panning = true;
  g.renderer.camera.position.set(CAMX, CAMY);
  const cam = g.renderer.camera.position;
  return 'cam=' + Math.round(cam.x) + ',' + Math.round(cam.y) + ' pan=' + inp.panning + ' scale=' + g.renderer.getScale().toFixed(2);
})(window.__game)

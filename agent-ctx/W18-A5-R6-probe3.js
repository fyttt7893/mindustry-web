(() => {
  const out = {};
  const canvases = Array.from(document.querySelectorAll('canvas'));
  out.canvases = canvases.map((c) => ({
    w: c.width, h: c.height,
    rect: (r => Math.round(r.width) + 'x' + Math.round(r.height))(c.getBoundingClientRect()),
    css: (c.style.width || '(auto)') + '/' + (c.style.height || '(auto)'),
    cls: c.className || '(none)',
  }));
  out.dpr = window.devicePixelRatio;
  out.bodyChildren = document.body.children.length;
  out.sizes = Array.from(document.body.children).slice(0, 8).map((el) => el.tagName + '.' + (el.id || el.className || '') + ' ' + Math.round((el.getBoundingClientRect || function(){return {width:0}}).call(el).width) + 'x' + Math.round((el.getBoundingClientRect ? el.getBoundingClientRect().height : 0)));
  const ro = document.querySelectorAll('[style*="position"]').length;
  out.positionedEls = ro;
  out.docH = document.documentElement.scrollHeight;
  return JSON.stringify(out);
})()

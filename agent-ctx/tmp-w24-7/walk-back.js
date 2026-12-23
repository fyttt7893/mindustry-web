(function(){
  var d = window.__game.UI.settings;
  var found = [];
  function walk(el){
    if(!el) return;
    try{
      if (el.getText){
        var t = el.getText();
        if (t && String(t).indexOf('Back')>=0){
          var c = {x: el.width/2, y: el.height/2};
          el.localToStageCoordinates(c);
          found.push({text:String(t), cls:el.constructor.name, w:Math.round(el.width), h:Math.round(el.height), stageCx:Math.round(c.x), stageCy:Math.round(c.y)});
        }
      }
    }catch(e){}
    var ch = el.children;
    if (ch) for (var i=0;i<ch.length;i++) walk(ch[i]);
  }
  walk(d);
  var r = document.querySelector('canvas').getBoundingClientRect();
  return JSON.stringify({found:found, rect:[r.x,r.y,r.width,r.height]});
})()

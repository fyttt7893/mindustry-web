(function(){
  var S = window.__game.UI.settings;
  function texts(root, cls){
    var out=[];
    function walk(el){
      if(!el) return;
      try{
        if (el.getText && (!cls || (el.constructor && el.constructor.name===cls))){
          var t=el.getText();
          if(t && String(t).length) out.push(String(t));
        }
      }catch(e){}
      if (el.children) for (var i=0;i<el.children.length;i++) walk(el.children[i]);
    }
    walk(root);
    return out;
  }
  S.show();
  var main = texts(S, 'TextButton');
  // find Graphics button
  var btns=[];
  function findBtns(el){
    if(!el) return;
    try{ if (el.constructor && el.constructor.name==='TextButton' && el.getText){ var t=String(el.getText()); if(t.length) btns.push({el:el, t:t}); } }catch(e){}
    if (el.children) for (var i=0;i<el.children.length;i++) findBtns(el.children[i]);
  }
  findBtns(S);
  var graphicsBtn=null, soundBtn=null, controlsBtn=null, backBtn=null;
  btns.forEach(function(b){
    var t=b.t.toLowerCase();
    if(t.indexOf('graphic')>=0) graphicsBtn=b.el;
    if(t.indexOf('sound')>=0) soundBtn=b.el;
    if(t.indexOf('control')>=0) controlsBtn=b.el;
    if(t==='back') backBtn=b.el;
  });
  var res={mainTextButtons: main.slice(0,40)};
  if(graphicsBtn){ graphicsBtn.fireClick(); res.graphics={btns: texts(S,'TextButton').slice(0,30), checks: texts(S,'CheckBox').slice(0,40)}; if(backBtn){backBtn.fireClick();} }
  if(soundBtn){ soundBtn.fireClick(); res.sound={btns: texts(S,'TextButton').slice(0,30), checks: texts(S,'CheckBox').slice(0,40), sliders: (function(){var sl=[];function w2(el){if(!el)return;try{if(el.constructor&&el.constructor.name==='Slider')sl.push(el.getValue());}catch(e){}if(el.children)for(var i=0;i<el.children.length;i++)w2(el.children[i]);}w2(S);return sl;})()}; if(backBtn){backBtn.fireClick();} }
  if(controlsBtn){ controlsBtn.fireClick(); res.controls={btns: texts(S,'TextButton').slice(0,30), checks: texts(S,'CheckBox').slice(0,40)}; if(backBtn){backBtn.fireClick();} }
  S.hide();
  return JSON.stringify(res);
})()

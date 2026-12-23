(function(){
  window.__vh = {
    walkAll: function(root, cb){
      if(!root) return;
      try{ cb(root); }catch(e){}
      var ch = root.children;
      if(ch) for(var i=0;i<ch.length;i++) window.__vh.walkAll(ch[i], cb);
    },
    findBtn: function(root, txt){
      var res=null;
      window.__vh.walkAll(root, function(el){
        if(res) return;
        try{ if(el.constructor && el.constructor.name==='TextButton' && el.getText && String(el.getText())===txt) res=el; }catch(e){}
      });
      return res;
    },
    firstOf: function(root, clsName){
      var res=null;
      window.__vh.walkAll(root, function(el){
        if(res) return;
        try{ if(el.constructor && el.constructor.name===clsName) res=el; }catch(e){}
      });
      return res;
    },
    dialogs: function(){
      var root = window.__game.scene.root;
      var dlgs=[];
      window.__vh.walkAll(root, function(el){
        try{ if(el.constructor && /Dialog/.test(el.constructor.name) && el.hide) dlgs.push(el); }catch(e){}
      });
      return dlgs;
    },
    nudgeSlider: function(sl){
      var v=sl.getValue();
      sl.setValue(v+1);
      if(sl.getValue()===v){ sl.setValue(v-1); }
      return sl.getValue();
    }
  };
  return 'vh-ready';
})()

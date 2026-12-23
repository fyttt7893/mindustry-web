(function(){
  var cv = document.querySelector('canvas');
  var s = document.createElement('canvas'); s.width=64; s.height=36;
  var ctx = s.getContext('2d',{willReadFrequently:true});
  var out = {series:[], marks:[], running:true, plan:[]};
  function loop(){
    if(!out.running) return;
    try{
      ctx.clearRect(0,0,64,36);
      ctx.drawImage(cv,0,0,64,36);
      var d = ctx.getImageData(0,0,64,36).data;
      var sum=0; var n=d.length/4;
      for(var i=0;i<d.length;i+=4){ sum += (d[i]*0.299+d[i+1]*0.587+d[i+2]*0.114); }
      out.series.push(+( (sum/n).toFixed(2) ));
    }catch(e){ out.series.push(-1); }
    if(out.plan.length && out.series.length>=out.plan[0].at){
      var p=out.plan.shift();
      out.marks.push({at:out.series.length, ev:p.ev});
      try{ p.fn(); }catch(e){ out.marks.push({at:out.series.length, ev:'ERR:'+e}); }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  out.add=function(at,ev,fn){out.plan.push({at:at,ev:ev,fn:fn})};
  out.stop=function(){out.running=false};
  out.dump=function(){return JSON.stringify({n:out.series.length, marks:out.marks, m:out.series.map(function(x){return x.toFixed(1)}).join(' ')})};
  window.__sampler=out;
  return 'installed canvas='+cv.width+'x'+cv.height;
})()

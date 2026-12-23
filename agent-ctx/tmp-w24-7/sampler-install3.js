(function(){
  var cv = document.querySelector('canvas');
  var s = document.createElement('canvas'); s.width=64; s.height=36;
  var ctx = s.getContext('2d',{willReadFrequently:true});
  var out = {series:[], marks:[], running:true, plan:[], t0:performance.now()};
  function loop(){
    if(!out.running) return;
    var t = performance.now()-out.t0;
    try{
      ctx.clearRect(0,0,64,36);
      ctx.drawImage(cv,0,0,64,36);
      var d = ctx.getImageData(0,0,64,36).data;
      var sumL=0, sumA=0; var n=d.length/4;
      for(var i=0;i<d.length;i+=4){
        sumL += (d[i]*0.299+d[i+1]*0.587+d[i+2]*0.114);
        sumA += (d[i]+d[i+1]+d[i+2])/3;
      }
      out.series.push([out.series.length, Math.round(t), +( (sumL/n).toFixed(2) ), +( (sumA/n).toFixed(2) )]);
    }catch(e){ out.series.push([out.series.length, Math.round(t), -1, -1]); }
    if(out.plan.length && out.series.length>=out.plan[0].at){
      var p=out.plan.shift();
      out.marks.push({at:out.series.length, ev:p.ev, t:Math.round(performance.now()-out.t0)});
      try{ p.fn(); }catch(e){ out.marks.push({at:out.series.length, ev:'ERR:'+e, t:Math.round(performance.now()-out.t0)}); }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  out.add=function(at,ev,fn){out.plan.push({at:at,ev:ev,fn:fn})};
  out.stop=function(){out.running=false};
  out.dump=function(){
    var fr = out.series.map(function(x){return x[0]+':'+x[1]+':'+x[2].toFixed(1)+':'+x[3].toFixed(1)}).join(' ');
    return JSON.stringify({n:out.series.length, marks:out.marks, frames:fr});
  };
  window.__sampler=out;
  return 'installed3 canvas='+cv.width+'x'+cv.height;
})()

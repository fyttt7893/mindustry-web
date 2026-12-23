(() => {
  const g = window.__game, w = g.world, c = g.content;
  const team = g.state.rules.defaultTeam;
  const place = (n, tx, ty, rot) => {
    const b = c.getByName(1, n); const t = w.tile(tx, ty);
    if (!b || !t) return 'no:'+n;
    t.setBlock(b, team, rot||0);
    if (t.build && t.build.placed) { try { t.build.placed(); } catch (e) { return 'placed-throws:'+n; } }
    return t.build ? 'ok' : 'fail:'+n;
  };
  const X = 162, Y = 38;
  const A0=X, A1=X+6, A2=X+12, A3=X+18, A4=X+24;
  const B0=X, B1=X+6, B2=X+12, B3=X+18, B4=X+24;
  const R2 = Y+7;
  const out = [];
  // c01 conduit -> liquid-router (conduit rot1/N faces router above)
  out.push('c01='+place('conduit',A0,Y,1)+'/'+place('liquid-router',A0,Y+1,0));
  // c02 conduit chain through liquid-junction
  out.push('c02='+place('conduit',A1,Y,1)+'/'+place('liquid-junction',A1,Y+1,0)+'/'+place('conduit',A1,Y+2,1));
  // c03 plated-conduit against tungsten walls
  out.push('c03='+place('plated-conduit',A2,Y,1)+'/'+place('tungsten-wall',A2,Y+1,0)+'/'+place('tungsten-wall',A2+1,Y+1,0));
  // c04 conveyor facing router
  out.push('c04='+place('conveyor',A3,Y,1)+'/'+place('router',A3,Y+1,0));
  // c05 duct -> duct-router
  out.push('c05='+place('duct',A4,Y,1)+'/'+place('duct-router',A4,Y+1,0));
  // c06 bridge-conduit spanning over a router (bridge deck z=70 > router z=30)
  out.push('c06='+place('bridge-conduit',B0,R2,1)+'/'+place('router',B0,R2+2,0)+'/'+place('bridge-conduit',B0,R2+4,1));
  try { const a=w.tile(B0,R2).build, b=w.tile(B0,R2+4).build; if(a&&b) a.link=b.pos(); out.push('c06link=ok'); } catch(e){ out.push('c06link=err:'+e.message); }
  // c07 duct-bridge span + power-node laser crossing over it (laser z=70 > deck z=69)
  out.push('c07='+place('duct-bridge',B1,R2,1)+'/'+place('duct-bridge',B1,R2+4,1)+'/'+place('power-source',B1-4,R2,0)+'/'+place('power-node',B1-3,R2,0)+'/'+place('power-node',B1+1,R2,0));
  try {
    const n1=w.tile(B1-3,R2).build, n2=w.tile(B1+1,R2).build;
    if(n1&&n1.placed){n1.placed();} if(n2&&n2.placed){n2.placed();}
    out.push('c07links='+((n1&&n1.power?n1.power.links.length:-1))+'/'+((n2&&n2.power?n2.power.links.length:-1)));
  } catch(e){ out.push('c07links=err:'+e.message); }
  // c08 plated-conduit chain through liquid-junction (armored vs junction)
  out.push('c08='+place('plated-conduit',B2,R2,1)+'/'+place('liquid-junction',B2,R2+1,0)+'/'+place('plated-conduit',B2,R2+2,1));
  // c09 conduit L-corner run ending in liquid-router
  out.push('c09='+place('conduit',B3,R2,1)+'/'+place('conduit',B3,R2+1,0)+'/'+place('conduit',B3+1,R2+1,0)+'/'+place('liquid-router',B3+2,R2+1,0));
  // c10 unit standing on conduit
  out.push('c10='+place('conduit',B4,R2,1)+'/'+place('conduit',B4,R2+1,1));
  try { const u=c.getByName(6,'dagger'); if(u&&u.spawn) { u.spawn(team, B4*8+4, (R2+1)*8+4, 0); out.push('c10unit=ok'); } else out.push('c10unit=no-dagger'); } catch(e){ out.push('c10unit=err:'+e.message); }
  // evidence: blend bits actually computed (onProximityUpdate ran)
  try {
    const cb=w.tile(A0,Y).build, db=w.tile(A4,Y).build, cv=w.tile(A3,Y).build;
    out.push('blend conduit='+cb.blendbits+' duct='+db.blendbits+' conv='+cv.blendbits);
    out.push('pos router='+w.tile(A0,Y+1).build.x+','+w.tile(A0,Y+1).build.y);
  } catch(e){ out.push('blend=err:'+e.message); }
  return out.join(' | ');
})()

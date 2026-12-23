(g => { const b = g.world.build(TX, TY); return b ? (b.block.name + ' rot=' + b.rotation + ' team=' + (b.team ? b.team.id : '?')) : 'EMPTY'; })(window.__game)

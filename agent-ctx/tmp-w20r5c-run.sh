#!/bin/bash
# W20-R5c browser e2e driver — source AFTER tmp-w20r5c-nav.sh
# Phases: p0 boot, p1 enter campaign erekir-0, pA launch-pad, pB landing-pad,
#         pC accelerator, pD @stats
S=W20-R5c
CTX=/home/z/my-project/agent-ctx

clickbtn() { # $1 label, $2 = "sub" for substring
  local OUT=$(probe | jq -r '.result.result // .result // .' 2>/dev/null)
  [ -z "$OUT" -o "$OUT" = "null" ] && OUT=$(probe)
  local LN
  if [ "$2" = "sub" ]; then LN=$(echo "$OUT" | grep -i "$1" | head -1); else LN=$(echo "$OUT" | grep "\[$1\]\|\"$1\"" | head -1); fi
  local XY=$(echo "$LN" | grep -o '[0-9]*,[0-9]*$')
  echo "clickbtn '$1' -> ${LN:-NONE}"
  [ -n "$XY" ] || return 1
  tap "${XY%,*}" "${XY#*,}"
}

p0_boot() {
  agent-browser --session $S open http://localhost:3000/ >/dev/null 2>&1
  sleep 45   # silent boot window (no CDP commands)
  for i in $(seq 1 20); do
    R=$(agent-browser --session $S eval "typeof __game" 2>/dev/null | tail -1)
    [ "$R" = '"object"' ] && { echo "boot ok (${i})"; return 0; }
    sleep 8
  done
  echo "BOOT TIMEOUT: $R"; return 1
}

p1_enter() { # enter planet dialog (erekir), pick sector id $1 (default 0), launch
  clickbtn "Play" || return 1
  sleep 2
  clickbtn "Campaign" || return 1
  sleep 2
  clickbtn "Erekir" sub || echo "(no erekir button — maybe already on planet view)"
  sleep 2
  clickbtn "OK" || echo "(no OK button)"
  sleep 3
  ev "__game.UI.campaign.planet = __game.UI.campaign.planet; __game.UI.campaign.planet.name" | tail -1
  ev "__game.UI.campaign.selected = __game.UI.campaign.planet.sectors[${1:-0}]; 'sel=' + __game.UI.campaign.selected.id + ' ' + __game.UI.campaign.selected.name()" | tail -1
  sleep 1
  clickbtn "Launch" || ev "__game.UI.campaign.playSelected(); 'probe-launched'"
  for i in $(seq 1 30); do
    R=$(evr "__game.state.isGame")
    [ "$R" = "true" ] && { echo "IN GAME sector=$(evr '__game.state.rules.sector')"; return 0; }
    sleep 4
  done
  echo "GAME TIMEOUT"; return 1
}

# world->screen calibration + click helper for a world tile center
clickworld() { # $1 wx $2 wy
  ev "(() => {
    const c = __game.control;
    const a = c.mouseWorldAt(50, 50), b = c.mouseWorldAt(150, 130);
    // affine: screen = (world - a) * s + (50,50)
    const s = 100 / (b.x - a.x);
    const px = 50 + ($1 - a.x) * s, py = 50 + ($2 - a.y) * (100 / (b.y - a.y));
    return Math.round(px) + ',' + Math.round(py);
  })()" | tail -1 > /tmp/w20r5c-xy
  local XY=$(cat /tmp/w20r5c-xy | tr -d '"')
  echo "clickworld ($1,$2) -> screen [$XY]"
  tap "${XY%,*}" "${XY#*,}"
}

# free-area scan + block placement. args: spec list "name:x:y" (block centers)
placeEval='(spec) => (() => {
  const w = __game.world, st = __game.state, C = __game.content;
  const team = st.rules.defaultTeam;
  const cores = team.cores(); if (!cores.length) return "ERR no core";
  const cx = cores[0].tile.x, cy = cores[0].tile.y;
  const free = (x, y) => { try { const t = w.rawTile(x, y); return t && !t.build && !t.solid(); } catch (e) { return false; } };
  const W = 34, H = 26;
  const findAnchor = () => {
    for (let r = 6; r < 55; r++) for (const dy of [r, -r]) for (let x = cx - 40; x < cx + 40; x++) {
      let ok = true;
      for (let i = 0; i < W && ok; i++) for (let j = 0; j < H; j++) if (!free(x + i, cy + dy + j - (H >> 1))) { ok = false; break; }
      if (ok) return { x: x + 2, y: cy + dy };
    }
    return null;
  };
  const a = findAnchor(); if (!a) return "ERR no space";
  const out = { anchor: a, placed: [] };
  for (const s of spec) {
    const [name, dx, dy] = s;
    const x = a.x + dx, y = a.y + dy;
    const blk = C.getByName(1, name); if (!blk) return "ERR block " + name;
    const t = w.rawTile(x, y);
    t.setBlock(blk, team, 0);
    const b = t.build;
    out.placed.push(name + "@" + x + "," + y + ":" + (b ? "ok" : "NULL"));
  }
  return JSON.stringify(out);
})()'

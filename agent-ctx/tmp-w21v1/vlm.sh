#!/bin/bash
# W21-V1 — VLM judging loop (after screenshots exist). No browser needed.
R=/home/z/my-project/agent-ctx
CTX=$R/tmp-w21v1
mkdir -p $CTX/vlmraw

P_I1='This is a rendered scene from a Mindustry-style game showing liquid conduits, ducts or conveyors placed next to routers/junctions/walls/bridges. Judge ONLY rendering draw-order (z-layer) errors: (a) a pipe/duct/belt sprite or its diagonal blend slice covering ON TOP of a neighboring building (router/junction/wall) that must render above it; (b) a building wrongly covering a bridge deck. CORRECT behaviors (do NOT report as errors): pipe pieces and blend slices sliding UNDER routers/junctions/walls; bridge decks drawn ABOVE buildings; power lasers drawn ABOVE duct-bridge decks; units standing above pipes. Reply with strict JSON only: {"verdict":"PASS|FAIL","issues":"<describe error and where, or empty>"}'
P_I2='This is a rendered terrain view from a Mindustry-style game (floors like sand/grass/basalt, ore overlay specks, or metal-factory floor tiles). Judge ONLY floor rendering defects: (1) black seams/gaps/holes between tiles or inside uniform floor areas; (2) torn or misaligned floor-edge sprites (edge decals pointing the wrong way or partial sprite fragments); (3) missing floor chunks (background showing through); (4) horizontal/vertical crack lines across the terrain. IGNORE (do NOT report): a ~1px soft halo on tile edges (bilinear LINEAR filtering, vanilla desktop behavior); units/buildings/items drawn on top of floors; intentional ore speckle patterns; map borders at the screen edge. Reply with strict JSON only: {"verdict":"PASS|FAIL","issues":"<describe defect and where, or empty>"}'
P_I3='This is a rendered scene from a Mindustry-style game with conveyor belts / ducts carrying copper items. Judge ONLY the carried item sprites: (1) an item cut in half or clipped at a tile boundary (missing part of the item square); (2) an item completely missing/invisible where it should be visible on a belt or in a duct window. CORRECT behaviors (do NOT report): an item leading half sinking UNDER a router/junction rim at the handoff edge; items visible only through the slot/window on top of a duct (its dark frame may hide item edges); items disappearing inside routers/junctions/duct-routers (no in-transit display there); items drawn on top of belt graphics. Reply with strict JSON only: {"verdict":"PASS|FAIL","issues":"<describe defect and where, or empty>"}'

judge() { # $1=basename(without .png) $2=issuekey
  local PROMPT
  case "$2" in
    i1) PROMPT="$P_I1";;
    i2) PROMPT="$P_I2";;
    i3) PROMPT="$P_I3";;
    *) PROMPT="$P_I2";;
  esac
  local SRC="$R/$1.png"
  [ -f "$SRC" ] || { echo "  missing $SRC"; return 1; }
  z-ai vision -p "$PROMPT" -i "$SRC" -o "$CTX/vlmraw/$1.json" >/dev/null 2>&1
  python3 - "$R" "$1" "$2" "$CTX/vlmraw/$1.json" <<'PYEOF'
import json, sys, os, re
r, name, issue, rawpath = sys.argv[1:5]
out = {"file": name + '.png', "issue": issue, "verdict": "ERROR", "notes": "", "raw": None}
try:
    with open(rawpath) as f: raw = json.load(f)
    out["raw"] = raw
    content = None
    if isinstance(raw, dict):
        ch = raw.get("choices") or []
        if ch: content = ch[0].get("message", {}).get("content")
    if content is None and isinstance(raw, dict):
        content = raw.get("content") or raw.get("result")
    if content is None:
        content = json.dumps(raw)[:400]
    m = re.search(r'\{[\s\S]*\}', content)
    if m:
        try:
            v = json.loads(m.group(0))
            out["verdict"] = str(v.get("verdict", "ERROR")).upper()
            out["notes"] = str(v.get("issues", ""))[:600]
        except Exception:
            out["verdict"] = "UNPARSED"; out["notes"] = content[:400]
    else:
        out["verdict"] = "UNPARSED"; out["notes"] = content[:400]
except Exception as e:
    out["notes"] = "vlm-call-failed: " + str(e)
with open(os.path.join(r, "W21-V1-vlm-%s.json" % name), "w") as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print("  %s -> %s %s" % (name, out["verdict"], (out["notes"] or "")[:120]))
PYEOF
}

echo "=== VLM judging $(date -u +%H:%M) ==="
for n in $(ls $R | rg -o 'W21-V1-i1-.*-z' | rg -v vlm); do judge "$n" i1; done
for n in $(ls $R | rg -o 'W21-V1-i3-.*-z' | rg -v vlm); do judge "$n" i3; done
for n in $(ls $R | rg -o 'W21-V1-i2-.*(-z|-far)' | rg -v vlm); do judge "$n" i2; done
echo "=== summary ==="
python3 - <<'PYEOF'
import json, glob, os
rows = []
for f in sorted(glob.glob('/home/z/my-project/agent-ctx/W21-V1-vlm-*.json')):
    d = json.load(open(f))
    rows.append(d)
out = {"total": len(rows), "pass": sum(1 for d in rows if d["verdict"] == "PASS"),
       "fail": sum(1 for d in rows if d["verdict"] == "FAIL"),
       "other": sum(1 for d in rows if d["verdict"] not in ("PASS", "FAIL")),
       "rows": [{"file": d["file"], "verdict": d["verdict"], "notes": (d["notes"] or "")[:200]} for d in rows]}
with open('/home/z/my-project/agent-ctx/W21-V1-vlm-summary.json', 'w') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
for r in out["rows"]:
    print(r["verdict"].ljust(8), r["file"], "|", r["notes"][:90])
print("TOTAL", out["total"], "PASS", out["pass"], "FAIL", out["fail"], "OTHER", out["other"])
PYEOF

#!/bin/bash
# W20R-R2c scenario b: re-enter GZ, verify blocks/items/player/wave/tick restored vs s1 baseline.
cd /home/z/my-project/agent-ctx/tmp-w20r2
source ./lib.sh W20R-R2c
source ./probes.sh
source ./enter.sh
echo "===== S2: re-enter -> resume verification ====="
[ -f s1-state3.json ] || { echo "NO-S1-BASELINE"; exit 2; }
BASE=$(cat s1-state3.json); echo "baseline=$BASE"
enter_gz s2 || { echo "S2-ENTER-FAIL"; exit 3; }
sleep 2.5
shot s2-01-resumed
ST=$(pval "$GSTATE"); echo "state-resumed=$ST"
R1=$(readblk 4 0); R2=$(readblk 4 1); R3=$(readblk -5 -5)
echo "readblocks: $R1 / $R2 / $R3"
IT=$(pval "$COREITEMS"); echo "coreitems-resumed=$IT (baseline $(cat s1-items.txt))"
# compare via python
python3 - "$BASE" "$ST" <<'EOF'
import json,sys
def parse(s):
    for _ in range(3):
        try:
            d=json.loads(s)
            if isinstance(d,str): s=d; continue
            return d
        except Exception: return None
    return None
b=parse(sys.argv[1]); r=parse(sys.argv[2])
if b is None or r is None: print("PARSE-FAIL"); raise SystemExit
ok=True
for k in ["sector","wave"]:
    if b.get(k)!=r.get(k): print(f"MISMATCH {k}: {b.get(k)} -> {r.get(k)}"); ok=False
    else: print(f"OK {k}: {b.get(k)}")
# tick: must be >= baseline tick (resumed from saved tick, then advanced)
if r.get("tick",0) < b.get("tick",0): print(f"MISMATCH tick: {b.get('tick')} -> {r.get('tick')}"); ok=False
else: print(f"OK tick: {b.get('tick')} -> {r.get('tick')} (resumed+advanced)")
# unit position: within ~40 world units of baseline tp (respawn + possible physics settle)
bu=b.get("unit"); ru=r.get("unit")
if bu and ru:
    dist=((bu[0]-ru[0])**2+(bu[1]-ru[1])**2)**0.5
    if dist<=40: print(f"OK unit pos: {bu} -> {ru} (dist {dist:.0f})")
    else: print(f"MISMATCH unit pos: {bu} -> {ru} (dist {dist:.0f})"); ok=False
else: print(f"unit pos: baseline={bu} resumed={ru}"); ok=False
print("S2-RESUME-"+("PASS" if ok else "FAIL"))
EOF
# block comparison
BL=$(cat s1-blocks.txt); echo "baseline-blocks=$BL"
case "$R1$R2$R3" in *conveyor*conveyor*mechanical-drill*) echo "S2-BLOCKS-PASS";; *) echo "S2-BLOCKS-FAIL";; esac
echo "===== S2 DONE ====="

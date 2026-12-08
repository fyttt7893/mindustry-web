#!/bin/bash
# W13-D1b VLM job runner: z-ai vision -p prompt -i img1 -i img2 ... -o json; extract content to md.
# Usage: bash W13-D1b-vlm-run.sh <jobname> <promptfile> <img1> [img2 ...]
JOB="$1"; shift
PROMPT="$1"; shift
cd /home/z/my-project
OUT="agent-ctx/W13-D1b-vlm/$JOB"
ARGS=()
for img in "$@"; do ARGS+=(-i "$img"); done
z-ai vision -p "$(cat "$PROMPT")" "${ARGS[@]}" -o "$OUT.json" >/dev/null 2>&1
python3 - "$OUT.json" "$OUT.md" "$JOB" <<'PYEOF'
import json, sys
try:
    d = json.load(open(sys.argv[1]))
    content = d['choices'][0]['message']['content']
    open(sys.argv[2], 'w').write(f"# {sys.argv[3]}\n\n{content}\n")
    print(f"OK {sys.argv[3]}: {len(content)} chars")
except Exception as e:
    print(f"FAIL {sys.argv[3]}: {e}")
    try: print(open(sys.argv[1]).read()[:500])
    except Exception: pass
PYEOF

#!/bin/bash
# W19-C2 coverage matrix: Java class basename -> TS presence in src/game
JDIR=/tmp/mindustry-ref/core/src/mindustry
TDIR=/home/z/my-project/src/game
OUT=/home/z/my-project/agent-ctx/tmp/w19c2-matrix.tsv
cd "$JDIR" || exit 1
printf "javapath\tclass\twordhits\twordfiles\tclassdef\tdeffile\n" > "$OUT"
for jf in $(rg --files -g '*.java' | sort); do
  name=$(basename "$jf" .java)
  whits=$(rg -w --no-messages -c -F "$name" "$TDIR" 2>/dev/null | awk -F: '{s+=$NF} END {print s+0}')
  wfiles=$(rg -w --no-messages -l -F "$name" "$TDIR" 2>/dev/null | wc -l)
  defs=$(rg --no-messages -l -e "(class|interface)[[:space:]]+$name\b" -e "\b$name[[:space:]]*=[[:space:]]*class" -e "\bfunction[[:space:]]+$name\b" -e "export[[:space:]]+(const|let|var|function|class|type|enum)[[:space:]]+$name\b" "$TDIR" 2>/dev/null | head -1)
  printf "%s\t%s\t%s\t%s\t%s\t%s\n" "$jf" "$name" "$whits" "$wfiles" "$([ -n "$defs" ] && echo 1 || echo 0)" "${defs#*$TDIR/}" >> "$OUT"
done
wc -l "$OUT"

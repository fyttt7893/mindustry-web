#!/bin/bash
# W19-C2 coverage v2: alias-aware (X -> XBuild) classification
JDIR=/tmp/mindustry-ref/core/src/mindustry
TDIR=/home/z/my-project/src/game
OUT=/home/z/my-project/agent-ctx/tmp/w19c2-matrix2.tsv
cd "$JDIR" || exit 1
printf "javapath\tclass\tstatus\tdeffile\n" > "$OUT"
for jf in $(rg --files -g '*.java' | sort); do
  name=$(basename "$jf" .java)
  # 1) direct class/interface/function/const definition
  def=$(rg --no-messages -l -e "(class|interface)[[:space:]]+$name\b" -e "\b$name[[:space:]]*=[[:space:]]*class" -e "\bfunction[[:space:]]+$name\b" -e "export[[:space:]]+(const|let|var|function|class|type|enum)[[:space:]]+$name\b" "$TDIR" 2>/dev/null | head -1)
  status=""; df="${def#*$TDIR/}"
  if [ -n "$def" ]; then status="DEF"; 
  else
    # 2) Build-class alias (blocks): class NameBuild
    def2=$(rg --no-messages -l -e "(class|interface)[[:space:]]+${name}Build\b" "$TDIR" 2>/dev/null | head -1)
    if [ -n "$def2" ]; then status="DEFBUILD"; df="${def2#*$TDIR/}";
    else
      wh=$(rg -w --no-messages -l -F "$name" "$TDIR" 2>/dev/null | wc -l)
      if [ "$wh" -gt 0 ]; then status="REF"; else status="ZERO"; fi
    fi
  fi
  printf "%s\t%s\t%s\t%s\n" "$jf" "$name" "$status" "$df" >> "$OUT"
done
awk -F'\t' 'NR>1 {
  n=split($1, seg, "/"); pkg="";
  if (n==1) pkg="(root)"; else if (n==2) pkg=seg[1]; else if (n==3) pkg=seg[1]"/"seg[2]; else pkg=seg[1]"/"seg[2]"/"seg[3];
  T[pkg]++;
  if ($3=="ZERO") M[pkg]++; else if ($3=="REF") R[pkg]++; else P[pkg]++;
} END { for (p in T) printf "%s\t%d\t%d\t%d\t%d\n", p, T[p], P[p], R[p], M[p]; }' "$OUT" | sort -t$'\t' -k2 -rn

#!/usr/bin/env python3
"""W14-D2b bundle-key sweep: extract bundle-lookup literals from port src and
check them against vanilla v159.7 bundle.properties key set."""
import re, sys, pathlib, json

ROOT = pathlib.Path('/home/z/my-project')
SRC = ROOT / 'src' / 'game'
BUNDLE = ROOT / 'public' / 'assets' / 'bundles' / 'bundle.properties'
ZH = ROOT / 'public' / 'assets' / 'bundles' / 'bundle_zh_CN.properties'
VAN = pathlib.Path('/home/z/mindustry-ref/mindustry/core/assets/bundles')

def parse_keys(p):
    keys = set()
    for raw in p.read_text(encoding='utf-8', errors='replace').splitlines():
        line = raw.lstrip()
        if not line or line.startswith('#') or line.startswith('!'):
            continue
        m = re.match(r'([^:=\s]+)\s*[:=]', line)
        if m:
            keys.add(m.group(1))
    return keys

en = parse_keys(BUNDLE)
zh = parse_keys(ZH)
van_en = parse_keys(VAN / 'bundle.properties')
van_zh = parse_keys(VAN / 'bundle_zh_CN.properties')

print(f"EN keys ours={len(en)} vanilla={len(van_en)} identical={en==van_en}")
print(f"ZH keys ours={len(zh)} vanilla={len(van_zh)} identical={zh==van_zh}")
print(f"zh missing vs en (fallback covers): {len(en-zh)}; zh extra: {len(zh-en)}")

# ---- extract call sites ----
# patterns: bundleGet('k' | "k" | `k`, def?), bundle.get(...), bundle.format(...),
# bundle.has(...), bundle.getOr(...), getOrNull(...), bundleFormat(...), bundle.getNotNull
call_re = re.compile(
    r'\b(?:bundleGet|bundle\.get|bundle\.format|bundle\.has|bundle\.getOr|bundle\.getNotNull|'
    r'bundleFormat|getOrNull|b\.get|b\.has|coreBundle\.get)\s*\(\s*'
    r'([\'"`])((?:\\.|(?!\1).)*?)\1',
    re.S)

# also '@key' and '$key' label texts: .add('@k'), text('@k'), title('@k'), button('@k'...
at_re = re.compile(r'(?:\.\s*(?:add|button|label|text|title|check|row|labelWrap|addStyled|tooltip)\s*\(\s*|\btext\s*[:=]\s*)[\'"`]([@$][A-Za-z0-9_.\-]+)[\'"`]')

results = []   # (key, file, line, kind, has_default)
for f in sorted(SRC.rglob('*.ts')):
    if 'agent-ctx' in str(f):
        continue
    text = f.read_text(encoding='utf-8', errors='replace')
    rel = str(f.relative_to(ROOT))
    for m in call_re.finditer(text):
        key = m.group(2)
        # crude: detect a second argument (default)
        tail = text[m.end():m.end()+200]
        # skip to matching close paren start-ish: if next non-space char is , or ) we can look ahead
        nxt = re.match(r'\s*([,)])', tail)
        has_def = bool(nxt and nxt.group(1) == ',')
        results.append((key, rel, text[:m.start()].count('\n')+1, 'call', has_def))
    for m in at_re.finditer(text):
        raw = m.group(1)
        key = raw[1:]
        results.append((key, rel, text[:m.start()].count('\n')+1, 'at', False))

static_missing = []
static_ok = set()
for key, rel, line, kind, has_def in results:
    if key in en:
        static_ok.add(key)
        continue
    static_missing.append((key, rel, line, kind, has_def))

print(f"\n=== STATIC LITERAL LOOKUPS: {len(results)} sites, {len(static_ok)} distinct keys OK, "
      f"{len(set(k for k,*_ in static_missing))} distinct keys MISSING ===\n")

bykey = {}
for key, rel, line, kind, has_def in static_missing:
    bykey.setdefault(key, []).append((rel, line, kind, has_def))
for key in sorted(bykey):
    sites = bykey[key]
    leak = any(not hd for _,_,_,hd in sites)
    tag = 'RAW-LEAK' if leak else 'has-default'
    print(f"[{tag}] {key}")
    for rel, line, kind, has_def in sites[:6]:
        print(f"    {rel}:{line} ({kind}{', def' if has_def else ''})")

# ---- dynamic prefix patterns ----
print("\n=== DYNAMIC KEY PREFIXES (manual follow-up) ===")
dyn_re = re.compile(
    r'\b(?:bundleGet|bundle\.get|bundle\.format|bundle\.has|bundle\.getOr|bundleFormat)\s*\(\s*'
    r'([\'"`])((?:\\.|(?!\1).)*?)\$\{|([\'"`])((?:\\.|(?!\3).)*?)\s*\+')
seen = set()
for f in sorted(SRC.rglob('*.ts')):
    text = f.read_text(encoding='utf-8', errors='replace')
    rel = str(f.relative_to(ROOT))
    for m in re.finditer(
        r'(?:bundleGet|bundle\.get|bundle\.format|bundle\.has|bundle\.getOr|bundleFormat)\s*\(\s*(?:[\'"`])((?:[^\'"`)]*?)[\$\+`\'"])', text):
        pass
    for m in re.finditer(
        r"(?:bundleGet|bundle\.get|bundle\.format|bundle\.has|bundle\.getOr|bundleFormat)\s*\(\s*([`'\"])([^`'\"]*[$+`][^`'\"]*)\1", text):
        pat = m.group(2)
        line = text[:m.start()].count('\n')+1
        k = (pat, )
        if k in seen: continue
        seen.add(k)
        print(f"  {rel}:{line}  {pat!r}")

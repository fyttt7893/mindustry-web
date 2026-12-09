# W14-A2e PROGRESS — wrap/CJK retry (A2c/A2d both died; A2d landed run.x fix first)

## Task
Reroute wrapped UI text (widgets.ts wrapText word-splitter, L48-66) through the real
GlyphLayout port (font.ts layoutInto/wrap). Must replicate Arc Font.getWrapIndex
(Font.java L907-917) + GlyphLayout.java L192-196 EXACTLY: CJK break-anywhere,
markup colors survive wrapping. A2d's run.x fix is LIVE (build on it).

## Ownership
- src/game/arc/scene/widgets.ts (wrap path only)
- src/game/arc/graphics/font.ts LAYOUT sections (wrap/GlyphLayout/layoutInto)

## Milestones
- [t0] Task started; reading widgets.ts wrapText + font.ts GlyphLayout port + A2d harness.
- [t1] READ complete. Facts: widgets.ts wrapText L48-66 word-splitter; callers = Label.computePrefSize L215 + Label.layout L257 ONLY (Label.draw re-draws per line → wrapText must return MARKUP-PRESERVING self-contained lines). font.ts layoutInto L1053-1295 = 3-stage word-splitter (NOT arc); A2d's run.x fix lives in stage 3 (keep semantics). GlyphLayout .lines has NO external consumers; runs consumed by drawLayout/drawLayoutWorld/loadrenderer L908.
- Java ground truth: GlyphLayout.java L73-303 (setText: run split at \n/tags only, xAdvances walk, wrap loop L168-251, wrapIndex i-1 fallback L193-196, wrap() L360-416, adjustLastGlyph L419-425, align L278-299); Font.java getGlyphs L866-901 (escape [[ skip, final ink entry), getWrapIndex L907-917, isBreakChar L919-924 (breakChars NEVER set anywhere in vanilla → CJK break-anywhere = run.x==0 && wrapIndex==0 → i-1 fallback ONLY).
- PORT BUGS FOUND while reading: (a) font.ts parseAt L1093 hex shift `colorInt<<4|0xff` is WRONG for 1-6 digit #tags (Java shifts 8-digits times = <<(8-d)*4, port shifts once — GlyphLayout.java L437-441); (b) wrap threshold L1065 double-scales spaceXadvance (data value already scaled; Java L80 has no extra scaleX); (c) named colors fall back to lowercase (Java L463 exact match only — no uppercase tags in codebase, safe to drop).
- PLAN: Unit1 = rewrite layoutInto as verbatim Java port (runs+glyphs+xAdvances, getWrapIndex, wrapSplit, moved-run branch) + FontData.getWrapIndex/isBreakChar/breakChars + fix (a)(b)(c) + drop dead Word/runInk. Unit2 = wrapText delegates to font.getLayout and RE-EMITS markup per line ([#rrggbbaa] via Color.toString, '['→'[[', '[]' pop) so Label.draw keeps colors. Verify with A2d harness (no-wrap Δ=0 must survive) + new wrap trace harness (hand-computed arc cases A-D).

## Milestone 1 — font.ts layoutInto = arc GlyphLayout verbatim (LANDED)
- Replaced the whole 3-stage word-splitter with a line-for-line port of GlyphLayout.setText L73-303: run split ONLY at \n/markup tags (whitespace lives INSIDE runs), FontData.getGlyphs xAdvances walk (Font.java L866-901, [[escape skip, final ink entry), wrap loop L168-251 (fit check x+ink<=target, getWrapIndex, i-1 fallback L193-196, whole-run-move branch L198-224 w/ prev-run trailing-ws trim, wrapSplit L360-416 w/ ws trim both sides + firstEnd==0 pop), align L278-299 (per-line max(x+width) shifts), height L302 (lines/blankLines counters, blankLineScale).
- FontData: +breakChars (null — vanilla never sets), +isBreakChar (Font.java L919-924), +getWrapIndex (Font.java L907-917 verbatim).
- Bug fixes inside: (a) parseColorMarkup hex shift now Java-exact (L437-441: shift 9-(i-from) nibbles then |0xff — was single <<4, wrong for ALL 1-6-digit #tags); (b) wrap threshold = spaceXadvance*3 (no double ·scaleX); (c) named colors exact-match only (dropped lowercase fallback — no uppercase tags exist in codebase).
- Removed now-dead Word interface + Font.runInk (only old layoutInto used them).
- A2d no-wrap semantics PRESERVED: run.x move-back math L147-150 is in the new code (A2d's harness re-run: ALL 6 cases Δ=0, zero intra-string artifacts).
- tsc: font.ts 0 errors (112 total = pre-existing agent-ctx/* + committed fogcontrol.ts(6)/skills(1) — unchanged vs HEAD, not mine).

## Milestone 2 — wrapText rerouted + harness ALL PASS (LANDED)
- widgets.ts wrapText: now delegates to font.getLayout(text, wrapWidth) (the arc-exact engine) and RECONSTRUCTS per-line strings from layout.runs: markup runs re-emit `[#rrggbbaa]` (Color.toString), base runs emit `[]` pop, literal '[' re-escaped `[[` — every line is self-contained so Label.draw's per-line font.draw keeps colors across wraps (R1 C1 markup desync FIXED). Caller API unchanged (font, text, wrapWidth) → string[]; wrapWidth<=0 → text.split('\n') as before; '' → [''].
- Harness agent-ctx/tmp/w14a2e/trace-wrap.ts (bun, uniform metrics, HAND-COMPUTED arc expectations): Case A EN 'aa bb cc'@50 → aa/bb/cc w30 (ws breaks, vanilla trim); B zh '一二三四五六七八'@70 → 4+4 w62 (i-1 fallback = break between ANY two chars — round-7 item 6); C '[red]aaaa[blue]bbbb'@80 → red aaaa / blue bbbb w62 + wrapText re-emits tags + round-trip re-parse keeps colors; D 'aaaaaaaa'@70 → aaaa/aaaa (mid-WORD break, vanilla); E edges (empty [''], blank lines, \n handling, [[ escape round-trip, open-color spanning wrap); F hex-tag shift regression (6/3/8-digit #tags exact rgba8888). ALL PASS (my first C expectation had an off-by-one slip 63 vs 62 — glyph-edge math confirms 62 = correct).

## Milestone 3 — markup-flag off-by-one FIXED (caught by supplemental harness)
- trace-mixed.ts (real-pattern strings) exposed: run created at a tag boundary read colorStack.length AFTER parseColorMarkup had already pushed/popped for the ENDING tag → markup flag one boundary stale ('摧毁' before [accent] flagged markup=true; accent run '120' flagged false → drawLayout would REPLACE its color with base = accent lost).
- FIX: colorMarkup/nextColorMarkup booleans mirror color/nextColor assignments (set at tag parse = colorStack.length>1 AFTER push/pop; copied to color at each boundary end; run uses colorMarkup). 6-line comment in font.ts.
- ALL harnesses green after fix: trace-wrap ALL PASS (26 checks), trace-mixed ALL PASS (8), A2d harness-1x 34/34 Δ=0. tsc 0 errors in owned files. eslint clean (targeted, both files).
- Harnesses left for successors: agent-ctx/tmp/w14a2e/{trace-wrap.ts,trace-mixed.ts,debug-mixed.ts} (bun, no browser) + A2d's tmp/w14a2d/harness-1x.ts still passes.

## Remaining work / notes for successor
- DONE: full mission (reroute wrap through GlyphLayout port, getWrapIndex exact, CJK break-anywhere, markup colors across lines, typecheck, hand-traced cases).
- OUT-OF-SCOPE notes: (1) port Glyphs carry no kerning pairs — vanilla FreeTypeFontGenerator may kern (unverified gap, feed W14-A1/R1 follow-up); (2) TextField placeholder drift + palette (A2d's unfinished items) still open; (3) no browser verification (no browser allowed for this agent) — recommend D1-style menu capture with zh locale to eyeball CJK wrap; (4) out.lines[].text is now glyph text (dropped chars that have no glyph) — no external consumers, noted for future audits.

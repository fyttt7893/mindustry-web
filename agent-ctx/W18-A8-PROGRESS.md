# W18-A8 PROGRESS — TextField splash (Items 9, 19)

Task: Item 9 (pre-JS loading splash must match Java LoadRenderer 1:1) + Item 19
(TextField selection highlight missing — port arc TextField.java drawSelection).

## TODO
- [x] Read Java LoadRenderer.java fully (colors, geometry, animation) — it lives at
      mindustry/graphics/LoadRenderer.java (NOT core/core/.../mindustry/core/)
- [ ] Read arc TextField.java fully (selection, caret, blink)
- [x] Inspect W17 landed code: page.tsx SPLASH_STYLE + launcher.ts dismissPreJsSplash +
      full canvas port mindustry/core/loadrenderer.ts (1846 lines, incl. bloom fx,
      planet grid, panels)
- [ ] Verify splash live: rapid screenshots at t=0..2s, compare geometry/colors vs Java
- [ ] Verify selection live: focus TextField, select text, screenshot; check highlight rect
- [ ] Fix deviations; re-verify; lint; report

## Findings (static analysis, LoadRenderer.java L-numbers)
- Ground truth file: /home/z/mindustry-ref/core/core/src/mindustry/graphics/LoadRenderer.java
- color = Pal.accent(#ffd37f) lerp black .5 = #7f693f; colorRed = #d44b3d lerp black .3
- Lattice color = Pal.accent lerp black .9 = #19150c (25,21,12)
- Progress-0 frame (pre-"tech"-font): black clear + Fill.light(20 verts, max(w,h)*.6,
  #7f693f@a.15→clear) + diamond lattice (Lines.poly(x,y,4,space/2), space=60·s, stroke 5·s,
  #19150c) + two center diamonds (rad=min(m/3.1, m/2-110s), rad2=rad+110s, stroke 5s,
  #7f693f, in the aspect-1.94 Scaling.fit viewport; portrait=fullscreen) + black middle
  band 120·s tall with Lines.rect(...,10,0) edges. Chevrons+centerpiece alpha-clamped 0 at
  progress 0. All text gated on assets.isLoaded("tech").
- arc Lines.poly(sides=4) = annulus band quads (L359): outer vertices r+stroke/√2·... 
  VERIFIED: Java Lines.poly(x,y,4,r,stroke) ≡ CSS rotated-square div, side = r·√2+stroke,
  border=stroke (exact match incl. miter corners). W17 CSS uses exactly this. ✓
- arc Lines.rect(x,y,w,h,xspace=10,yspace=0) = Fill.crect strips drawn INSIDE the rect
  (not straddling): top/bottom strips inside band edges; verticals pushed off-screen by
  xspace=10. W17 CSS border-box border inside 120s height matches. ✓
- Canvas port (loadrenderer.ts) ports the full draw() incl. bloom FxProcessor, panels,
  planet grid, chevrons. Needs live verification.
- MOBILE --s mismatch (candidate bug): page.tsx uses @media (pointer:coarse),(max-width:600px)
  → --s:0.667, but the port's real Scl = max(round((dpr/1.5)/0.5)*0.5,1)/dpr (CSS-px space):
  dpr 3 → 0.667 ✓, dpr 2 → 0.75 ✗, dpr 2.625 → 0.762 ✗. Also desktop-with-touch would
  wrongly scale. Fix: use resolution media queries matching the real formula.

## Fixes landed
(none yet)

## Live verification round 1 (desktop 960x540)
- Static splash (re-shown post-boot, geometry+pixels): band borders rows 210-214/325-329 color
  EXACTLY (127,105,63)=#7f693f; band black 215-324; lattice #19150c=(25,21,12) 60px tiles, 5px
  strokes; light falloff (11,9,5)@dy230 ... EXACT vs Java math. rad=137.4, rad2=247.4 (div bboxes
  282/502 incl. rotate transform) ✓. => STATIC SPLASH = EXACT progress-0 frame on desktop.
- Canvas LoadRenderer: frame 1 (t8) borders (127,105,63)+light EXACT = seamless handoff; frames 2+
  bloom kicks in (borders (168,139,71), light (32,23,6)) — matches arc BloomFilter (threshold 0,
  combine src1*(1-src2)+src2; arc fx sources not in d4-ref mirror, constants per W17 port).
- Mid-boot canvas frame (t7): lattice 60px ✓, band borders 210-214/325-329 ✓, all 4 corner panels
  present + center text "[[ map ]] <release 159.7>" + outward chevrons ✓ (VLM W18-A8-vision-t7.json).
  Panels map: screen TL=bars, TR=frame-times, BL=asset text, BR=planet ✓ (Java y-flip).
- VLM "dark circle white N glyph bottom-left" = Next.js DEV devtools indicator (dev-only), not game.

## Live verification round 2 (iPhone 16 emulation, 393x852 dpr3 portrait)
- Static splash: --s .667 ✓ (=Scl formula dpr3), portrait viewport=fullscreen ✓, rad=123.1 ✓,
  rad2=196.5 ✓, band top 386 h 80 ✓, tile 40.02 ✓. => MOBILE STATIC EXACT (dpr3).
- Canvas boot: band top border 386-389.3 bright ✓, bottom ~462.7-466 ✓, lattice tile 40 CSS ✓.
- Late-boot mobile frame + whole tab went WHITE -> location reset to about:blank: sandbox OOM
  (Chrome renderer crash under 4GB/50-proc pressure) — INFRA, not a game bug. Console logs show
  normal boot progression before the crash.

## Item 9 remaining gaps
- [FIX] --s ladder: CSS hardcodes 0.667 for (pointer:coarse|max-width:600px); game Scl =
  max(round((dpr/1.5)/0.5)*0.5,1)/dpr → dpr2→0.75, dpr2.625→0.762, dpr2.5→0.6, dpr1.5→0.667.
  Replace with resolution media-query ladder mirroring the formula (mobile media only).

## Round 3 (re-dispatch) — session start
- Read PROGRESS + 25 artifacts + git diff state. NOTE: "Fixes landed (none yet)" is
  stale — the --s resolution-ladder (page.tsx SPLASH_STYLE) IS in the working tree
  (git diff hunk @media ladder). Item 9 static/canvas verified rounds 1-2 remain valid.
- Item 19 plan: Java ground truth extracted:
  - drawSelection L393-395: selection.draw(x+textOffset+selectionX+fontOffset,
    y-textHeight-descent, selectionWidth, textHeight) — ONLY when focused &&
    hasSelection && style.selection != null (draw() L339-341).
  - calculateOffsets L291-298: minX = max(gp[min]-gp[visStart], -textOffset); maxX =
    min(gp[max]-gp[visStart], visibleWidth-textOffset); selectionWidth = maxX-minX-cursorX.
  - blink L457-467: 0.32s toggle; caret drawn only when focused && cursorOn && !disabled.
  - Mindustry Styles.java L398-451: defaultField/nodeField/areaField/nodeArea ALL have
    selection = Tex.selection, cursor = Tex.cursor. Decoded aatls (sprites4.png):
    selection region = 1x1 px @ (839,1492) color rgb(152,154,164) a255 → highlight is a
    SOLID rect of #989AA4 at selectionWidth x textHeight. cursor region = 4x4 @ (1463,1002)
    color rgb(192,192,189) → caret width = getMinWidth() = 4 px (TextureRegionDrawable
    minWidth = region w).
- widgets.ts current state: drawSelection call exists L1889-1891; TextFieldClickListener
  L2192+ sets selection anchor on touchDown L2234-2238; keyDown shift+arrows L2298-2309.
  Static code looks complete → suspect live-path breakage (style instance without
  selection, keyboardFocus, or hidden-input path). LIVE TEST NEXT.

## Round 4 (re-dispatch #2) — LIVE TESTS
- State: previous rounds landed page.tsx --s ladder + widgets.ts inputmode (committed
  bce5da4). Splash static/canvas verified EXACT rounds 1-2 (desktop + iPhone16/dpr3).
  Remaining: (a) rapid 0-2s open screenshots desktop+mobile (item 9 fresh-page check),
  (b) --s ladder verification at dpr2 device, (c) item 19 LIVE selection test
  (focus via eval → select → screenshot → pixel-check #989AA4 highlight + caret).

## Round 5 (re-dispatch #3) — INFRA RECOVERY + LIVE TESTS
- Re-read all context (brief, progress, git state). Working tree CLEAN — rounds 1-4
  changes are already committed (bce5da4 + b15f4d7); `git diff` on owned files empty.
- Re-read owned sources fully: page.tsx SPLASH_STYLE (L40-91), launcher.ts
  (dismissPreJsSplash L122-125, startLoadingLoop L133-166), widgets.ts TextField
  (L1401-2444: style/draw/calculateOffsets/hidden-input/click-listener), Java
  LoadRenderer.java (all 524 lines), Java TextField.java L270-419 (drawSelection
  L393-395 = x+textOffset+selectionX+fontOffset, y-textHeight-descent, w=selectionWidth
  h=textHeight — port matches at widgets.ts L1889-1892 via y-down textTop).
- styles.ts verified: selection= tex('selection') L235, cursor= tex('cursor') L236;
  defaultField/nodeField/areaField/nodeArea all pass selection+cursor (L447-468).
  Item 19 static path COMPLETE → live test decides.
- INFRA BLOCKER (04:25-05:00+): dev server :3000 was DOWN (died ~04:11 with the
  round-4 session). Restart attempts crash: `next dev` outer spawn of
  start-server.js gets EAGAIN (errno -11) — sandbox cgroup pids ~738/≈750 cap;
  5 concurrent agents' chrome trees (~49 procs) + 10+ agent-browser daemons
  saturate task slots. pids.max reports "max" at container root; the real cap is
  above us (k8s pids controller). Documented per ground rule 8 as persistent infra
  failure; retrying launch in windows. 3 attempts so far: 1 crash (EAGAIN logged),
  2 silent 2-thread wedges.

# W9-A7 PROGRESS — Load animation 1:1 (LoadRenderer + map-load transition)

## Mission
User: map/boot loading animation differs from original. W8 built core/loadrenderer.ts
"1:1" but user disagrees. Re-verify vs Java LoadRenderer.java line-by-line; also port the
in-game map-load transition (UI.loadAnd/LoadingFragment) 1:1.

## Java sources read (complete)
- mindustry/graphics/LoadRenderer.java (whole file, every constant)
- mindustry/ui/fragments/LoadingFragment.java (whole file)
- mindustry/ui/WarningBar.java, mindustry/ui/Bar.java, Styles (black8, outlineLabel)
- mindustry/core/UI.java loadAnd (L296-306), Control.playMap (L396-431)
- mindustry/core/ClientLauncher.java (setup + update loop: loader.draw() + assets.update(1000/20))
- arc/fx/FxProcessor.java, fx/filters/BloomFilter.java, GaussianBlurFilter.java,
  Convolve2dFilter.java, threshold.frag, combine.frag, convolve-1d.frag
- arc Fill.java / Lines.java primitives (rect space semantics, poly r1/r2, polyline miter)
- arc/util/Time.java: runTask(7f) = Timer.schedule(r, 7/60 s) ≈ 117 ms, NOT 7 s

## Findings — boot splash (loadrenderer.ts vs Java)
1. **MISSING BLOOM (biggest visual gap).** Java wraps the whole load screen in
   FxProcessor(rgba8888) + BloomFilter: scene→FBO, threshold=IDENTITY (gamma=0 ⇒ pass-
   through), gaussian blur at 1/4 res (gaussian5x5, radius 2, sigma=amount=10 ⇒ 5-tap
   ~box weights [0.198,0.201,0.202,0.201,0.198]), 2 passes (each pass = hor+vert
   convolve), combine.frag: src1=orig(int1,sat1), src2=blur*(int2,sat2), out =
   src1*(1-src2)+src2. Current port has NO bloom (VLM: "minimal to none") ⇒ flat/dim
   look vs original's characteristic glow. FIX: implement bloom post-process in
   loadrenderer.ts with raw WebGL FBOs.
2. **BUG: planet marker triangles mirrored.** TS L1098 P.poly(...,3,20*s,-ang) vs Java
   L353 Fill.poly(...,3,20*s,ang). P.poly computes vertices in Java y-up coords then
   flips y, so rotation must be +ang. FIX.
3. Verified EQUAL (do not touch): color constants (accent lerp .5 = 127,105,63 sampled
   exactly), center text `[[ system ]]`/`<release 159.7>` (VLM read confirmed, markup
   [[ escape works), chevron band fills OUTSIDE-IN (pixel-sampled 6s/9s — matches Java
   fract formula), band rect (340-460px, Lines.rect(…,10,0) = xspace=10 sharp outline —
   arc "space" semantics confirmed), 4 trapezoid panels + positions, diamond matrix
   (Lines.poly r1/r2 cos(space/2)), asset-list pane + ::[]:: format, s_proc#/bars pane,
   frame-times pane (incl. Java's `maxx - minx / barspace` precedence bug, kept),
   planet grid (icosphere subdiv 2, cam (2,0,2) fov42), <<ready>> banner + black rect,
   side bars, tris mosaic, Scl=1, Version 159.7/release, tech font 18px down*1.5.

## Findings — in-game map-load transition (DIVERGENT)
Java Control.playMap → ui.loadAnd → loadfrag.show("@loading"):
- fill-parent Table over the scene: rect drawing Styles.black8 (0,0,0,0.8) FULL screen
- rows (content vertically centered): spacer 133f; WarningBar growX h24 (Pal.accent,
  barWidth 40, spacing 80, skew 40, 3px stroke lines top/bottom); Label "@loading"
  (bundle: `[accent]Loading...`, outlineLabel = Fonts.outline white, markup→accent,
  pad 10); WarningBar growX h24; Bar 500x40 + cancel button (both invisible for map
  loads — Java NEVER calls setProgress in playMap/loadSave).
- body runs after Time.runTask(7f) = 7 ticks ≈ 117ms (port: only 2 paints ≈ 33ms).
- hide(): fadeOut 0.5s. NO FadeInFragment on map entry (UI.java L254 builds it once at
  client load only — boot).
Current port: shows the FULL LoadRenderer screen + custom stage texts + FadeInElement
black fade — all divergent. FIX: port LoadingFragment with Table+WarningBar+Label;
remove FadeInElement + status texts from worldLoad.

## Status / next steps
- [x] Read all Java sources, diff TS side-by-side
- [x] Before screenshots: W9-A7-boot-{1,3,6,9}s.png (+crops), VLM verdicts captured
- [ ] Capture BEFORE map-load transition screenshots
- [ ] Implement bloom (FxProcessor+BloomFilter 1:1) in loadrenderer.ts
- [ ] Fix marker triangle rotation
- [ ] Rewrite worldLoad → LoadingFragment port
- [ ] After screenshots + VLM compare, lint, report

## A7c continuation (2026-12-01, session W9-A7c) — audit results
- Read Java LoadRenderer.java fully AGAIN + arc fx (BloomFilter/FxProcessor/Gaussian/
  Convolve/Threshold/Combine + .frag shaders) + WarningBar.java + LoadingFragment.java +
  ClientLauncher.java (loadingFPS=20, loader.draw loop) + Fonts.java (tech=18px, down*1.5).
- loadrenderer.ts line-by-line audit vs Java: bars/colors/panes/chevron math/planet/tris/
  bloom chain all MATCH (incl. Java's `maxx - minx/barspace` precedence bug + Fill.square
  = axis-aligned rect, NOT poly(4) — port correct). A7's earlier fixes (bloom chain, +ang
  marker rotation, LoadingFragment port) are in the working tree.
- REAL divergence found #1: WarningBar stripes MIRRORED. Java quad (y-down scene):
  (rx,y),(rx+skew,y+h),(rx+skew+bw,y+h),(rx+bw,y) → bottom edge shifted +skew → "\" lean.
  Port has top edge shifted → "/" lean. FIX.
- Suspected divergence #2 (from A7's vlm-after-load.json): in-game overlay shows ONE
  WarningBar and NO "Loading..." label — as if the Label.draw throws mid-table-draw
  (bar1 draws, then exception kills label + bar2). To reproduce.
- VLM "background too bright / bloom too strong" claims: code matches Java exactly
  (colorLerp(accent,black,0.9) matrix + bloom src2int/sat=2); will re-verify visually but
  suspect VLM overstatement. <<ready>> is ALWAYS drawn in Java (VLM claim wrong).
- Next: E2E boot splash captures (fresh session), console check, map-load overlay repro.

## A7d continuation (2026-12-01, session W9-A7d) — E2E verify + final fixes
- Re-audited A7c's two suspected divergences against Java BEFORE touching code:
  1. WarningBar "mirror": DISPROVEN. arc Scene is y-UP (Camera.update →
     Mat.setOrtho(0,0,w,h) y-up NDC; Viewport.apply centers cam; Table.layout
     flips actorY = height - elementY - actorHeight so row 0 lands at top).
     Java quad shifts the y+height edge (= TOP edge on screen in y-up) → "/"
     lean. Port (y-down scene) shifts this.y (= TOP edge on screen) → "/" too.
     Current port code is already visually correct — A7c's y-down assumption
     for Java was wrong. NO FIX.
  2. ONE WarningBar + no label: to reproduce in E2E (below).
  3. NEW real divergence found: Java LoadingFragment table also contains the
     INVISIBLE Bar row (.pad(3).padTop(6).size(500,40).visible(false)) and
     cancel-button row (.pad(20).size(250,70).visible(false)) — invisible
     cells still take layout space (arc Cell.prefHeight ignores visible), so
     the visible block (133 spacer + bar + label + bar ≈ 216px) is centered
     over a ~378px table → sits ~81px HIGHER than the port's 205px table.
     FIX: add the two invisible rows to LoadFragTable.
- Next: E2E boot captures + map-load overlay repro, then fixes + report.

## A7d final (2026-12-01) — E2E verification results + fix applied
- Boot splash E2E (W9-A7d-boot-{2,5,8,12}s.png + menu-after-boot): boots clean,
  console shows "[techtree] initialized", total load 20.7s this run, no errors.
- Center text verified by zoomed-crop OCR: `[[ map ]]` + `<release  159.7>` —
  exactly Java's strings (key="map" during the map-preview phase is correct
  Java behavior; the first part renders dark-red = Java's `red` markup).
- Bars pane: s_proc# red because sandbox has <4 hw cores — environment-driven,
  identical to Java on a <4-core machine. Square/fill/label geometry verified
  by pixel scans (hollow square, fill starts right of square, black label).
- Planet pane: VLM sees "filled glowing Voronoi sphere" — that IS Java's look:
  thin colorRed wireframe + identity-threshold bloom (src2int=2,sat=2) makes
  the tiny icosphere read as a glowing globe. 4 marker triangles, <<ready>>,
  side bars, tris mosaic all present. No fix needed.
- A7c divergence #1 (WarningBar mirror): DISPROVEN (see note above) — pixel
  scan of the live overlay shows stripe i=1 left edge x=31.7@5px-from-top /
  x=4-15@4px-from-bottom = "/" lean = Java's y-up quad. NO FIX (A7c's
  y-down-scene assumption was wrong).
- A7c divergence #2 (one bar / missing label): NOT reproducing — both
  WarningBars (y 422-448, 486-512) + accent "Loading..." label present,
  centered; no console errors. Was likely a pre-A7-fix artifact.
- REAL fix applied: LoadFragTable now includes Java's two INVISIBLE rows
  (Bar .pad(3).padTop(6).size(500,40); button .pad(20).size(250,70)) as empty
  cells — arc Cell.prefHeight ignores element visibility, so Java's visible
  block sits ~81px higher. Verified: bars moved 422→344 / 486→406, matching
  the Java-predicted 341.5-365.5 / 405.5-429.5 (W9-A7d-mapload-fixed-1s.png).
- Overlay lifecycle verified: appears on Play, covers load, fades 0.5s, game
  world + HUD render after, no remnants, no errors.
- lint (whole project) clean; dev.log clean. Browser session closed.

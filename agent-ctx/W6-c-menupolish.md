# W6-c — Menu final polish (work record)

Task ID: W6-c. Status: COMPLETE (1 spec-mandated layout lock + 1 Java-deviation
fix found during verification; 3 of the 4 compare items verified ALREADY
Java-exact + evidence-exact and locked by tests instead of changed).
Files owned/edited: `src/game/mindustry/ui/mainmenu.ts` (only this file; styles.ts
needed NO additions). Tests: `/tmp/w6c-test.ts` (+ pattern copy
`/tmp/agent-tests/w6c-test.ts`, canonical `/home/z/tmp-tests/w6c-test.ts`,
source copy `agent-ctx/tmp/w6c-test.ts` — never commit). **39/39 checks PASS.**

## 0. Ground-truth re-measurement of evidence-orig-menu.png (key discovery)

The original screenshot is a **900×700 game view letterboxed inside the
1280×800 png** (content bounds x 190..1089, y 50..749 — pure-black bars
outside). All VLM compare coordinates must be translated by −190,−50 to get
game coords. Measured pixel-exact, in game coords:

| element | original (measured) |
|---|---|
| panel | black alpha-0.6 strip, x **90..320** (= W/10 .. +230), **full height y 0..700**, sharp edges (transition ≤5px at x=90/320), **no gradient** (inside ≈ 0.40× outside everywhere: ~27 vs ~67 mean) |
| buttons | 6 rows of 70px, span **y 140..560** (140 gap top AND bottom = (700−6·70)/2, centered); icon cells x **101..131**, labels centered at **x 225.5** |
| Play quirk | Play's icon cell is only ~22px (narrow triangle glyph) → its label center is **221.5**, 4px left of the other five (225.5) — Java's per-glyph `imageSize()` behavior |
| logo | region 768×107, drawn centered (fx=450), top at y=6 (glyph pixels y 11..104 = sprite padding) |
| version text | **orange** `[#fc8140aa]` "custom build" (Version.build == −1 branch), outline font, centered x≈450, cap line y=115 (text pixels y 115..130), fully above the first button (140) |
| discord | 84×45 button **flush bottom-right corner** (x 816..900, y 655..700; banner glyph pixels 822..899/659..699 — the 89×50 `discord-banner` sprite's transparent padding inside the flush button) |

The old 35/100 compare's "planet-style background" is actually MenuRenderer
terrain with a dark purple biome (blended tiles + diagonal-striped walls +
orange-cored ores) — a biome-seed difference, not a different renderer.

## 1. The four compare items — findings & actions

1. **MENU COLUMN PANEL — no change needed; locked by tests.** Checked what
   Java actually renders: `buildDesktop()` L205 `container.table(Styles.black6,
   ...)` = a FLAT `whiteui.tint(0,0,0,0.6)` background — and the screenshot
   ground truth matches exactly (§0: flat 0.6, sharp edges, full height,
   x = W/10..+230; **no "gradient fade to the right" exists** — measured
   brightness is flat 24-29 across the strip; the perceived softness is the
   original's dark-purple biome + edge anti-aliasing). The port renders the
   identical quad (test A1: background = black6, bounds x=90/230/full-height,
   drawn quad alpha 0.6, exactly ONE strip at rest — the empty submenu is
   hidden by its `visible()` provider like Java). The "faint/patchy" verdict
   comes from the port's brighter gray-basalt biome showing through the same
   0.6 black — that is menubg biome RNG (W4-a's file), NOT a panel style bug.
   Do NOT "strengthen" the panel — 0.6 is Java-exact AND evidence-exact.
2. **MENU ALIGNMENT — locked uniform (the one spec-mandated code change).**
   Audit first: the port was *Java-exact* here — arc `Table.button` uses
   `icon.imageSize()`, and mindustry `Fonts.getGlyph` defines
   `imageSize() = max(glyph.width, glyph.height)` (Fonts.java L315-352; the
   port's GlyphDrawable is identical) → every menu icon reports 30 except the
   play triangle (~22), which is exactly the 4px-off Play label visible in
   the ORIGINAL screenshot too (§0). I.e. "ours varies slightly per button"
   was true of the original as well. The W6-c spec explicitly overrides this:
   lock icon+label columns uniform. Implemented `MENU_ICON_SIZE = 30` (the
   glyph box the other five icons report) in `menuButton()`; the glyph still
   draws centered at natural size (GlyphDrawable.draw), and `Cell.size()`
   applies Scl.scl exactly like arc. Result: all icon cells x=101..131,
   labels centered 225.5 — for all six rows incl. Play. Documented in the
   file header as a deliberate, single-icon deviation from Java.
3. **MENU VERTICAL SPACING — no change needed; locked by tests.** Java:
   buttonsTable cell `growY()` (700 tall) + arc Table default `align=center`
   (Table.java L39/L1219-1223 — extra space centers the logical table) → rows
   140..560 centered at 700px. Port already matched (probe + test A3: 70px
   gaps, span 420 = exactly 60% of 700, 140/140 gaps) AND at 1280×800
   re-centers to 190/190 (test B — the "viewport-height-dependent" behavior;
   matches the 11:15 web screenshot's measured 192..612). The "compressed
   toward top with a gap below Quit" verdict was an artifact of comparing the
   letterboxed original (buttons at 190..610 of the 800px png) against the
   full-bleed web render — same absolute positions, different frame.
4. **DISCORD + VERSION — verified, no change.** Discord: 84×45 flush
   bottom-right (816..900 × 655..700 at 900×700; 1196..1280 × 755..800 at
   1280×800 — matches the web screenshot's flush-corner banner), Java-fresh
   ImageButtonStyle (up=banner only), banner quad drawn over the bounds
   (test A5/B). Version text: outline font, centered at fx, cap line
   y = 6+logoh+2 = 115 (evidence text pixels 115..130), above the buttons
   (test A4/B). The content/color difference (white "release build 159.7
   (…)" vs the original's orange "custom build") is Version-data-driven —
   Java colors it `[#fc8140aa]` only when `Version.build == -1`; the port's
   Version reports official 159.7 → `[#ffffffba]`, which is 1:1 for its data.

**Bonus fix found while verifying:** `submenuAlphaTarget` started at 1, which
pre-faded the (invisible, empty) submenu to alpha 1 during the first frames —
so the FIRST submenu open appeared instantly instead of Java's 0.15s fade-in
(`fadeInMenu` = `Actions.alpha(1, 0.15s, Interp.fade)`; Java starts NO action).
Initial target is now 0 (test A6: alpha 0 pre-click → mid-fade one frame
after the click → 1 within 0.15s).

## 2. Changes made (mainmenu.ts only)

1. `menuButton()`: icon cell `.size(icon.imageSize() ?? …)` → `.size(MENU_ICON_SIZE)`
   (30) — uniform icon+label columns per the W6-c spec; header note records
   the Java per-glyph nuance and the deliberate deviation.
2. `submenuAlphaTarget` initial 1 → 0 — first submenu open now fades in
   (Java fadeInMenu semantics).
3. Documentation only: file-header W6-c block; field comment on the target.

styles.ts: no additions needed (black6/flatToggleMenut/etc. all present).

## 3. Verification (all green)

- `bunx tsc --noEmit` → **0 errors** in mainmenu.ts/styles.ts (only the
  pre-existing unrelated `examples/`+`skills/` template leftovers remain,
  documented since W2-a). `bunx eslint src/game/mindustry/ui/mainmenu.ts` →
  **clean**.
- `bun /tmp/w6c-test.ts` → **39/39 PASS**:
  - **A1** panel: black6 tint (0,0,0,0.6) on whiteui; bounds x=W/10, 230
    wide, full height; renders as exactly ONE full-height 230-wide quad at
    x=W/10 with alpha 0.6 (empty submenu hidden);
  - **A2** uniform columns: all 6 icon cells same x (variance < 1px) and
    width 30 — **with the play stub reporting imageSize 22** (regression
    guard against reverting to per-glyph sizing); all 6 label cells same x;
    icon x=101/label x=131/label text center 225.5 = evidence values;
  - **A3** spacing: gaps all 70px (variance < 2px), span 420 ≥ 60% of 700,
    centered 140/140 = evidence y 140..560;
  - **A4** logo quad centered fx=450, top y=6, 768×107 = min(region, W−20);
    version text drawn with the outline font, x=450 centered, cap line y=115,
    fully above the first button; logo bottom 113 < 140;
  - **A5** discord 84×45 flush corner (816..900 × 655..700), banner quad,
    Java-fresh style (up only);
  - **A6** submenu: alpha 0 pre-click, Play click → 4 buttons, fade-in
    (0 < a < 1 one frame in, 1 within 0.15s), spacer = Play.y (first
    submenu row aligns with Play), uniform icon cells (incl. campaign's play
    glyph), strip at x=320 w=230, 230×70 rows;
  - **B** 1280×800 via real `Events.fire(ResizeEvent())`: panel rebuilt
    full-height at x=128, rows re-centered 190/190 (viewport-height-dependent
    growY+center), uniform columns kept (icon 139/label 169 — the web
    screenshot's measured values), logo recentered fx=640 (width still capped
    768), version y=115, discord flush 1196..1280 × 755..800.
- Regression: `bun /tmp/w6c-w4a-recheck.ts` (w4a-test + import-order
  workaround, see §4) → **122/122 PASS** (incl. its section-H panel checks).
- Dev server (:3000, untouched): `GET /` → 200, `.next/dev` log
  `✓ Compiled in 592ms` after the edit, browser boot logs normal — hot
  reload clean.

## 4. Notes for other agents / follow-ups

- **Pre-existing test-harness breakage (NOT from W6-c):** `hud.ts`'s static
  `import { control as inputControl } from '.../input/inputhandler'` (added
  12:15 by another wave) closes the cycle game.ts → ui.ts → hud.ts →
  inputhandler.ts → game.ts. Under bun, any test that statically imports the
  ui graph (mainmenu/styles/hud) now crashes with
  `ReferenceError: Cannot access 'controlImpl' before initialization`
  (inputhandler.ts:1465 top-level `bindControl` runs while game.ts is
  mid-evaluation). The browser bundle is unaffected (webpack evaluation
  order differs; boot logs fine). Workaround used here: `await
  import('.../input/inputhandler')` BEFORE dynamically importing any ui
  module (see /tmp/w6c-test.ts header). `/tmp/w2a-test.ts` currently cannot
  run for this reason (its imports are static); its icon assertions stub
  every icon at 30, so W6-c's uniform lock is compatible with them. Whoever
  owns hud.ts should make that import dynamic (like game.ts L218 already
  does for logic).
- The **evidence screenshot's game viewport is 900×700** (letterboxed
  +190,+50 inside the 1280×800 png) — future pixel-compares/VLM prompts
  should translate coordinates accordingly (this alone explains several
  earlier verdicts: "icons at x 280-310" = 101+190; "panel x 280-510" =
  90..320+190).
- The panel/biome brightness gap ("faint/patchy" verdict) is menubg biome
  RNG: the original's seed produced a dark purple biome vs our gray basalt.
  If anyone wants a closer first impression, that belongs to menubg (W4-a's
  file — per-seed biome choice is intentionally random, Java picks a random
  seed per boot too).
- Do NOT add `overFontColor`/`downFontColor` to `flatToggleMenut` or change
  black6's 0.6 alpha (both Java-exact and evidence-exact; W2-a/W4-a notes
  still apply).
- The submenu fade timings (0.15s in / 0.2s out) and the toggle/fade-out
  jump-to-1 (`fadeOutMenu`'s `alpha(1)` then fade) are now test-locked
  (A6); keep them if refactoring.

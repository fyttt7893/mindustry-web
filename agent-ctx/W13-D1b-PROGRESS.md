# W13-D1b Progress — FINAL text-fidelity diff (successor of dead W13-D1)

Task: same brief as D1 (predecessor died after t0, no screenshots taken by them —
their W13-D1-*.png files are stale batch-4-era? NO: timestamps show W13-D1-01..09
were captured ~earlier; still, task demands FRESH post-A1d+A1e shots, and D1's
milestone log stops at t0 with no VLM jobs done → redo capture myself).
Judge: (1) text still 特别粗 (too bold) vs vanilla after A1e gamma calibration?
(2) ~2px #3f3f3f outline rings visible on outline-font text? (3) in-text icons
on-line/no overlap? Mark each VLM diff CONFIRMED / NEEDS-VERIFY /
LIKELY-FALSE-POSITIVE.

Deliverable: agent-ctx/W13-D1b.md — verdict + numbered remaining deltas
(severity + owner domain).

## Coordination
- Must run AFTER W13-V1b. At t0 (19:59): V1b's chrome session ACTIVE (started
  19:47, last screenshot 19:55:32, in-game build phase). → Doing all prep
  (ground truth, crop scripts, VLM harness, PIL pixel-measure tools) browserless
  now; will poll for their browser exit before my capture session.

## Ground truth loaded (t0)
- W12-SHARED-BRIEF W13 sections: D1b = same brief as D1, browser after V1b.
- W13-D1-PROGRESS.md (predecessor): plan + spec summary only, no execution.
- W12-D5-PROGRESS.md: ref triage — evidence-orig-menu.png has +50/+152px safe
  insets (pillarboxed ~900px viewport at 1280x720 inside 1280x800) → compare
  RELATIVE geometry only. W12-A7-ref1.jpg = best in-game HUD ref (snow map,
  wave pane, Frozen Forest objective banner). NO vanilla refs for
  settings/techtree → spec-verify vs W12-D3.md code ground truth.

## Plan
1. [in progress] t0 prep: read W12-D3.md spec + D5c VLM results + A1d/A1e
   reports; verify font.ts A1e LUT intact; write crop/pixel tools; wait for
   V1b browser exit.
2. Browser session `w13d1b` @1280x577 (SHORT): menu (+version crop), settings
   category rows + graphics sliders (+3x crops), fps=on eval, launch GZ, in-game
   HUD (+top-left 3x crop), tech tree + node. Console dump. QUIT.
3. VLM jobs (z-ai vision CLI): cmp-menu, cmp-hud, verify-settings, plus
   read-version / read-slider-outline / read-icon-inline / read-techtree.
4. Human-check claims via PIL pixel measurement + D3 spec.
5. Report W13-D1b.md.

## Milestones
- [t0 19:59] Brief + D1 progress + D5 triage read. V1b still in browser —
  prep phase started. Progress file created.
- [t1 20:16] Calibration work on predecessor's post-A1e shots (font.ts last
  modified 18:22 < capture 19:43, so they ARE post-A1d+A1e):
  - CRITICAL: predecessor's run2 shots are 1280x434 (not 577) and run2's
    settings clicks MISSED (hardcoded 720-height coords; uidump shows main menu
    on screen while script believed it was in settings) → their 02/03/04
    "settings" shots are NOT settings pages. 01 menu / 06-07 GZ in-game / 08
    tech tree are content-valid (at 434px).
  - Word-matched ink vs evidence-orig-menu.png (native-res vanilla): our def
    font stems = 2px core / 14px cap = IDENTICAL to vanilla; word widths and
    letter spacing identical (Editor 60vs61px, Mods 50vs50, Quit 40vs40);
    total ink ours/vanilla = 0.876-0.887 (ours ~12% LIGHTER — corner/AA pixels
    only: vanilla 'o' corners fully lit, ours AA-faded). NOT too bold. VLM
    "slightly-bolder" (pre-cmp-menu) = viewport-scale artifact (434 vs 800
    capture heights) → LIKELY-FALSE-POSITIVE.
  - A7-ref1.jpg is DOWNSCALED-from-higher-res + JPEG (its "Wave 10" cap ≈ 6-8px
    vs our 13px ⇒ ~2x downscale): text-weight comparisons vs it are biased
    (vanilla reads thinner). VLM pre-cmp-hud "slightly-bolder" = LIKELY-FALSE-
    POSITIVE (W9-D3 precedent). Crispness/outline/icon placement judgments from
    same job remain usable.
  - Version text (pre-read-version): ring visible, mostly uniform, ~1-1.7px
    (spec 2px — to re-measure on fresh shots); no ghosting/double-strike (A1d
    holding); stems "normal weight".
  - Inline copper icon in banner: measured ~18px tall in 13px-cap line =
    Java-exact (registerIcon: cell = def lineHeight, Scaling.fit, centered;
    port icons.ts L1426-1456 = Java-verbatim per R1 D1-D3). VLM "slightly
    oversized/low-hanging" (1.3-1.4x cap) = by-design → LIKELY-FALSE-POSITIVE
    (W11 objectives-label precedent). Gap icon→text ~23px to re-check on fresh
    4x crop.
  - Note: evidence-orig-ingame.png wave-pane text not locatable at expected
  insets (y150-300 empty of bright text; y300+ = dim ghost text) — not usable
  as HUD text-weight ref either.
- [t2 20:21] More code/pixel ground truth (all browserless):
  - Menu RELATIVE geometry = pixel-perfect vs vanilla: per-row icons ours/van
    Play 15x22/15x22, Database 7x29/8x31, Editor 30x30/30x30, Mods 27x30/27x31,
    Settings 30x30/30x30, Quit 30x29/30x29; icon offset from button-left 11px
    both; text-start offset from button-left +105px BOTH (Editor row). W6-c
    uniform MENU_ICON_SIZE=30 + natural-size glyph draw confirmed matching.
  - TextButton layout truth (arc TextButton ctor): label cell expand().fill() +
    Align.center → text CENTERED in remaining width next to icon — Java-verbatim.
    → D5c verify-settings defect #1 ("text centered not left-aligned" + ~100px
    gap) = FALSE POSITIVE (bad vanilla assumption). Port buttonOf pads
    (padRight 6 / padLeft -iconSize/2) are an adaptation but result matches
    vanilla geometry (verified on menu; settings rows re-check on fresh shot).
  - "Core Database" button label: Java bundle "database = Core Database" —
    D5c verify-techtree Fact-5 "MISMATCH" = FALSE POSITIVE; port bundleGet
    ('database') is Java-verbatim.
  - "N badge" bottom-left (menu+in-game, ours only per D5c cmp-menu #7 /
    cmp-gz-hud #6): NO compass/north code in either tree; it is the Next.js
    DEV-TOOLS overlay (dev server only, absent in prod) → FALSE POSITIVE
    (environment artifact). Will confirm via DOM probe in capture session.
  - D5c techtree defect #1 (root elbow vertical-first) contradicts W12-R5's
    verified fix → carried as NEEDS-VERIFY for fresh shot. D5c defect #3
    (menu/planet bleed-through behind tech tree) → NEEDS-VERIFY on fresh shot.
- [t2b] V1b stalled/idle since 20:06 (chrome 0.1% CPU, no new shots, progress
  last write 20:12 = placement plan). Shared brief allows 2 concurrent
  browsers; my session is short (~4 min) and isolated (own profile) → STARTING
  capture session w13d1b now (V1b long past boot-critical phase).

# W12-D5b Progress — VLM diff catalog (successor of W12-D5)

Task: run the VLM diff catalog NOW. Investigate track, NO browser — VLM skill
(z-ai-web-dev-sdk glm-4.6v) + EXISTING screenshots + pixel/code human-checks.
Deliverable: agent-ctx/W12-D5b.md — numbered per-surface visual diffs with
severity + owning domain (fonts/planets/techtree/GZ/power/HUD) + confidence
(CONFIRMED / NEEDS-VERIFY / LIKELY-FALSE-POSITIVE). W13 planning input.

## Inputs chosen (newest per surface, decided 17:45)
- W12-D1e-* and W12-A6e-* DO NOT EXIST yet (both agents running in parallel,
  D1e checklist all unchecked, A6e just started — checked their PROGRESS files).
  → Fallback per brief, upgraded to NEWEST ACTUAL CAPTURES = W12-D1d-* series
  (post-batch-4 fixes incl. A1d outline font; D1d header: "All patches in"),
  taken 17:04-17:36, newer than orch-verify-menu2 (17:01):
  - menu: W12-D1d-01-menu.png (+01b versiontext-2x, +orch-b5-boot 17:38 newest)
  - settings: W12-D1d-02-settings.png + 03 + 03b-rows-2x (post-A2c: Controls row)
  - techtree: W12-D1d-10/11 (POST-elbow-fix — D5's verify used PRE-fix D1-05b/06a!)
  - planets: W12-D1d-06/07/08 serpulo + 09 erekir (post-Mat3D, pre-A6e)
  - GZ in-game: W12-D1d-12..14 core/cam, 15/15b/16 HUD crops (3x/4x), 18 pause
- Vanilla refs (D5 triage): evidence-orig-menu.png (menu, pillarboxed 4:3-in-
  1280x800, +50/+152 uniform safe-inset offsets per A2c — RELATIVE geometry only),
  evidence-orig-ingame.png (HUD-only ref, sandy map), W12-A7-ref1.jpg (BEST GZ
  HUD+terrain ref, snow map wave 10), ref2=arcade junk, ref4=collage junk.
  NO vanilla refs for settings/techtree/planet → spec-verify vs W12-D3.md.
- Reusing D5's cached VLM results in W12-D5-vlm/*.md (31 jobs) where inputs
  unchanged; my new jobs write to W12-D5b-vlm/ (D5's cache left intact).

## Precedents applied when marking
- W9-D3: VLM "soft/blurry/ghosting" verdicts on tiny AA text over noisy bg
  (starfield/snow) are NOT defect signals by themselves — needs pixel proof.
- W11 objectives-label: VLM "icon overlaps first letter of Obtain" on zoomed
  objective label = possible false positive (icon IS inline by design via
  UI.formatIcons); check against icon-metrics spec instead.
- A2c: evidence-orig-menu.png has uniform +50/+152px offsets (capture-env safe
  insets) — never diff ABSOLUTE positions vs it, only relative geometry
  (letterbox/logo-size/row-start findings are automatically suspect).
- State mismatch: round-start GZ (objectives text, empty build menu, empty core
  resources) vs vanilla mid-game refs is NOT a diff — D3 S5 documents vanilla
  round-start HUD state. Only HUD chrome counts.

## Plan
1. [done] Inventory + read D5 cache + spec + precedents.
2. [in progress] Code/Java ground-truth checks for spec-verify prompts + marking:
   version.properties (v159.7 exact version string), SettingsMenuDialog title/
   divider/back placement, MinimapFragment (whole-map vs limitMapArea), HudFragment
   bottom-left build-bar buttons, our "N" badge origin, wave-pane hex color.
3. Write agent-ctx/W12-D5b-vlm.ts (adapted from W12-D5-vlm.ts pattern):
   cmp-menu-d1d, cmp-gz-hud-d1d, cmp-gz-terrain-d1d, cmp-ingame-hud-d1d,
   verify-settings-d1d, verify-techtree-d1d, verify-planets-d1d,
   read-firstrun-d1d (A1d ghosting check), read-d1d-topleft/minimap/version/
   topstrip/pausemenu.
4. Human-check every claim: W12-D5-pixels.ts probes on D1d PNGs + code reads.
5. Final catalog agent-ctx/W12-D5b.md.

## Milestones
- 17:45 Brief + D5 progress + 31 cached VLM results + W12-D3.md spec + A2c
  warning + W9-D3/W11 precedents all read. Input selection decided (above).

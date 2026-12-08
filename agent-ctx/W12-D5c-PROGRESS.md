# W12-D5c Progress — VLM diff catalog (3rd-attempt successor of D5/D5b)

Task: run the VLM diff catalog NOW. Investigate track, NO browser — VLM skill
(z-ai-web-dev-sdk glm-4.6v) + EXISTING screenshots (NEWEST per surface) +
pixel/code human-checks. Deliverable: agent-ctx/W12-D5c.md — numbered
per-surface visual diffs with severity + owning domain + confidence
(CONFIRMED / NEEDS-VERIFY / LIKELY-FALSE-POSITIVE). W13 planning input.

## Input triage (19:05)
- D5b died after caching 15 VLM jobs in W12-D5b-vlm/ but wrote NO final catalog
  (no W12-D5b.md / W12-D5.md exists). Its D1d-based results are PARTIALLY
  POISONED: identify-d1d proved several D1d shots were mislabeled (D1d-01 menu
  = boot LOAD frame; D1d-06/09 planets = load screens; D1d-14/15/16 = bg only;
  D1d-19 = white). D5b's cmp-menu-d1d failed outright ("NOT COMPARABLE").
- NEWEST per surface = W12-D1e-* (18:03-18:09, post batch-4+5 fixes incl. A6e
  planets attackSectors/percentStat/shouldPause + F5 patch-apply) and
  W12-A6e-09..12 (attack-sector shots, 18:07-18:08):
  - menu: W12-D1e-01-menu.png | settings: D1e-02 + 03/04/05 rows-3x + 06 fps-on
  - techtree: D1e-08 wide + 09 zoomed | planets: D1e-10 serpulo, 11/11b erekir
  - GZ in-game: D1e-12 initial-cam, 13 cutscene
  - attack-sector closeups: A6e-09 (sector 176), A6e-12 (dragged area)
- Vanilla refs (D5 triage, unchanged): evidence-orig-menu.png (menu,
  pillarboxed, +50/+152px safe-inset offsets per A2c — RELATIVE geometry only),
  W12-A7-ref1.jpg (BEST GZ HUD+terrain ref, snow map wave 10),
  evidence-orig-ingame.png (HUD chrome only, sandy map). NO vanilla refs for
  settings/techtree/planet → spec-verify vs W12-D3.md (S2/S3/S4/S6).
- NO W12 Onset/power-laser screenshots exist (D1e checklist items unfulfilled;
  newest Onset shots are W11/W9-era = stale pre-F1/F2/R10). Power-beam surface
  gets NO VLM job — code-review ground truth is W12-R6.md. Flagged as W13 gap.
- Reused D5b caches where input state is unchanged (GZ HUD/terrain/buildbar on
  D1d-13 + crops; version read attempt failed there).

## Precedents applied when marking (inherited from D5b)
- W9-D3: VLM "soft/blurry/ghosting" on tiny AA text over noisy bg ≠ defect
  without pixel proof. W11 objectives-label: VLM "icon overlaps letter" can be
  by-design (UI.formatIcons inline). A2c: evidence-orig-menu.png = relative
  geometry ONLY. Round-start GZ vs mid-game vanilla ref state mismatch ≠ diff.

## Plan
1. [in progress] Pixel sanity-probe D1e/A6e inputs (dims, brightness, key
   regions) so no VLM job is wasted on a mislabeled/mid-load capture.
2. Write agent-ctx/W12-D5c-vlm.ts (adapted from W12-D5b-vlm.ts), ≤12 jobs →
   agent-ctx/W12-D5c-vlm/<job>.md.
3. Human-check every claimed diff: W12-D5-pixels.ts probes + W12-D3.md +
   landed reports (A2c/A6e/R5/R6/R8/R10/D2/R7). Mark CONFIRMED /
   NEEDS-VERIFY / LIKELY-FALSE-POSITIVE.
4. Deliverable agent-ctx/W12-D5c.md (per-surface numbered diffs, severity,
   owning domain, confidence).

## Milestones
- 19:05 Brief + D5/D5b progress + all 15 D5b-vlm cached results + W12-D3.md
  spec + A2c warning + precedents read. Input triage done (above).

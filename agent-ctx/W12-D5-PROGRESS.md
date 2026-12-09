# W12-D5 Progress — VLM pixel-diff catalog (ours vs vanilla v159.7)

Task: definitive per-surface DIFF CATALOG. Investigate track, NO browser —
work from EXISTING screenshots via VLM skill (z-ai-web-dev-sdk, glm-4.6v).
Human-check every VLM claim (pixel analysis scripts + code ground truth from
W12-D3.md) — mark CONFIRMED / NEEDS-VERIFY / LIKELY-FALSE-POSITIVE.

## Evidence inventory (as of start; D1d runs in parallel — will re-check)
- Ours (newest per surface):
  - menu: W12-orch-verify-menu2.png (batch-4 post-boot-verify, newest), W12-D1c-01-menu.png
  - settings: W12-D1c-02-settings.png (+ D1c-01b/01c crops, D1b-02/03 pre-fix)
  - techtree: W12-D1-04a/04b/05/05b/06a (PRE-elbow-fix, batch-1; D1c/D1d have none yet)
  - planets: W12-D1c-07/08/09/09b/10 serpulo + D1c-11/12/13 erekir (post-Mat3D fix)
  - GZ in-game: W12-D1c-14..20c (post-fix), W12-D1b-06..20 (pre-fix terrain closeups)
- Vanilla refs: evidence-orig-menu.png (1280x800), evidence-orig-ingame.png (1280x800),
  orig-ref-2.jpg (1280x720), orig-ref-4.jpg (1600x1080), W12-A7-ref1/2/3.jpg
  (1280x720 / 1200x675 / 1280x720 — Ground Zero vanilla shots per brief).
- No vanilla ref yet identified for: settings, techtree, planet view (phase-1 VLM
  identification will confirm what orig-ref-2/4 actually show).

## Plan
1. [in progress] Phase 1: VLM-describe each vanilla ref → map refs to surfaces.
2. Phase 2: pairwise VLM comparisons per surface (menu, settings, techtree,
   planet view, GZ in-game) — harness agent-ctx/W12-D5-vlm.ts, results to
   agent-ctx/W12-D5-vlm/<job>.md.
3. Phase 3: human-check each claimed diff via pixel analysis (PNG decoder à la
   W12-A2-png-profile.ts) + W12-D3.md spec + landed-agent reports (A2c, A7c, R5,
   R6, R8...). Mark CONFIRMED / NEEDS-VERIFY / LIKELY-FALSE-POSITIVE.
4. Deliverable: agent-ctx/W12-D5.md — numbered diffs per surface with severity +
   owning agent domain (fonts/planets/techtree/GZ/power) + VLM confidence.

## Milestones

### Milestone 1 — Phase 1: vanilla ref identification (VLM describe, cached in W12-D5-vlm/)
- evidence-orig-menu.png = vanilla MAIN MENU (custom build, erekir-style bg, pillarboxed ~900px
  viewport at 1280x720 inside 1280x800 capture). GOOD menu ref.
- evidence-orig-ingame.png = vanilla IN-GAME (sandy/water map, NOT Ground Zero; wave pane
  "Wave 1"/"Wave in 4:38", resource bar 400/500/400/200, minimap, build menu open).
  GOOD HUD ref (different map than ours — HUD widgets only).
- orig-ref-2.jpg = NOT MINDUSTRY AT ALL (Taito arcade "Camel Try", Arcade Archives frame).
  UNUSABLE — flag to orchestrator (mislabeled reference).
- orig-ref-4.jpg = 3-panel collage w/ TRUEGAMER watermark; panel1 = Mindustry Erekir base
  with yellow power beams (usable only for power-beam look), panel2 = Satisfactory (NOT
  Mindustry), panel3 = Mindustry Serpulo base w/ logic lines. LOW-quality ref.
- W12-A7-ref1.jpg = vanilla GZ-STYLE SNOW MAP mid-game (wave 10, Frozen Forest objective
  banner, full HUD: wave pane, minimap, build menu). BEST in-game HUD+terrain ref.
- W12-A7-ref2.jpg = vanilla zoomed-out mid-game factory, no HUD (terrain only, different map state).
- W12-A7-ref3.jpg = vanilla battle scene, no HUD (units/FX only).
- NO vanilla ref exists for: settings, techtree, planet view. → For those surfaces use
  VLM "spec-verify" prompts against W12-D3.md code-derived ground truth + manual pixel checks.

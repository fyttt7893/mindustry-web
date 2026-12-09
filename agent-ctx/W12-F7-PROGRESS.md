# W12-F7 PROGRESS — carried defect list (fix track, no browser)

Task: apply R9b's carried findings C1-C9 + N1-N7 (the ones in owned files), verify against Java v159.7.

## Ownership
- src/game/mindustry/ui/ui.ts (formatAmount)
- src/game/mindustry/ui/dialogs-info.ts (formatAmount copy)
- arc/scene/dialog.ts or BaseDialog home (uiBack sound)
- src/game/mindustry/core/state.ts (campaign multiplier refresh)
- src/game/mindustry/input/inputhandler.ts (shouldShoot/commandMode lock lines ONLY)
- src/game/mindustry/world/blocks/production.ts (WallCrafter/SolidPump/BurstDrill sections)
- src/game/mindustry/entities/weather.ts (weather z=130)
- src/game/mindustry/graphics/blockrenderer.ts (getDarkness ring / darkness sections)

## Task list (from R9b W12-R9b.md)
1. C2 formatAmount >=1000 tier (ui.ts, dialogs-info.ts, techtree local copy -> unify)
2. C3 uiBack sound on BaseDialog hide
3. C1 campaign multiplier refresh on beginRun/resume
4. N1 shouldShoot !locked() + commandMode lock-gating (DesktopInput L298/L300-310)
5. N3 WallCrafter updateTile -> attribute-sum + boosters (WallCrafter.java L187-223)
6. N4 SolidPump attribute.env/lastPump/updateEffect
7. N5 BurstDrill shake default 2f
8. C5 getDarkness sector ring (check where it lives; world.ts not owned -> report unless blockrenderer)
9. C6 weather z=130 (weather.ts)
10. C8 drawCracks virtual (blockrenderer.ts — assess feasibility within ownership)
11. C9 toast slide (check where toasts live)
12. N2 stale comments (only the shouldShoot doc is in my section; rest -> report)
13. N6/N7 INFO — no action
14. C4 (blocks-def.ts), C7 (research.ts) — NOT owned -> report

## Milestones
- [t0] Brief + R9b read. Files located. Java refs read: UI.java L793-809 (formatAmount 5 tiers,
  suffixes bundle L1374-1376 "k"/"mil"/"b"; Strings.fixed L727-760 keeps ".0"), BaseDialog.java
  L27-39 (hidden → Sounds.uiBack.play()), DesktopInput L298/L300-310 (shouldShoot/commandMode
  locked gates) + L503-507 (cursor arrow on locked) + InputHandler L2122-2126/L963-969
  (panCamera !locked gate), WallCrafter.java L139-246, SolidPump.java L121-137 (fraction
  attribute.env() + lastPump + updateEffect) + oil-extractor row (pulverize@0.05),
  BurstDrill.java L18 (shake=2f), World.java L479-532 (getDarkness sector ring L504-519),
  Weather.java L328-343 (Draw.draw(Layer.weather=130)/Layer.debris), HudFragment.java
  L728-780 (toast slide spec), Difficulty.java (multipliers), CampaignRules.java.
- [t0a] PORT FACTS: 3 formatAmount copies confirmed (ui.ts missing >=1000 tier, dialogs-info
  missing >=1000 tier, techtree has it but strips ".0" + uppercase fallbacks); uiBack never
  played anywhere; campaign multipliers only set in dialogs-campaign applyCampaignRules
  (launch + CampaignRulesDialog-hidden-in-game); loadSave does NOT go through beginRun → stale
  cache confirmed; shouldShoot lacks !locked(); command toggle lacks locked gate; WallCrafter
  updateTile flat-rate confirmed (dominantItem binary model); SolidPump fraction lacks
  attribute.env() + lastPump + updateEffect; weather drawUnder+drawOver both in
  renderer.drawOverlays (no drawZ); layer.ts drawZ/flushZ + blockrenderer queueZDraw/flushStaticZ
  understood; suppressOuterCracks workaround in production.ts (C8 target).
- [t0b] C4 ALREADY FIXED IN-TREE (TallBlockDef.init L709-713 re-enables hasShadow; Block.init
  L1405-1407 does customShadow→false; apply.ts L699-701 runs b.init() for every block) —
  will report as verified-landed, no action.
- [t0c] Ownership notes: weather runtime lives at mindustry/type/weather.ts (not entities/);
  toast slide = hud.ts showToastIcon (NOT mine → report); N5 shake default = blocks-def.ts
  L1023 (NOT mine → report); C5 ring = world.ts getDarkness (NOT mine → report);
  C7 research.ts (NOT mine → report). N2 stale comments at inputhandler L875-876/L1409-1410/
  L3325/L4204 — comment-only, applying all 4 (zero-risk, N2 explicitly dispatched here).

- [UNIT 1 DONE — C2 formatAmount] NEW src/game/mindustry/ui/format.ts (canonical port:
  fixedStr + formatAmount, 5 Java tiers, bundle suffixes k/mil/b with vanilla fallbacks);
  ui.ts UIImpl.formatAmount delegates (local fixed1 removed, billions/millions/thousands
  fields kept for Java field parity); dialogs-info.ts local copy deleted → import;
  dialogs-techtree.ts local copy deleted → import (fixes the ".0"-strip + uppercase
  fallbacks). Sanity-tested 15 tier cases (999/1000/1500/2500/9999/10000/25000/999999/
  1e6/2.5e6/1e9/2.5e9/negatives) — ALL PASS. tsc: src/game CLEAN (only pre-existing
  agent-ctx + skills/image-edit harness errors).

- [UNIT 2 DONE — C3 uiBack] arc/scene/dialog.ts BaseDialog ctor now registers
  hidden(() => getSound('uiBack').play()) — Java BaseDialog.java L27-32 (L31 sound on
  EVERY hide; the pause branch stays per-dialog in the port). Import cycle checked:
  arc/audio is a leaf (util/core only). tsc CLEAN. Note: ALL game dialogs extend
  BaseDialog (rg count) so the sound covers settings/research/database/etc.
- [UNIT 3 DONE — C1 multiplier refresh] core/state.ts: DIFFICULTY_MULTIPLIERS table
  (Difficulty.java L6-10; canonical UI copy stays dialogs-campaign DIFFICULTIES —
  cross-referenced in both comments), GameState.refreshCampaignMultipliers() reading
  `<planet>-campaign-rules` from Core.settings (Planet.java L252-256 key, same source
  as loadCampaignRules), hooked into set(State.playing) — covers beginRun→play AND
  loadSave-resume (which bypasses beginRun); reset() zeroes both fields. Runtime-tested
  via bun script: non-campaign→1/1, stored hard→0.8/1.5, unstored erekir→1/1, invalid
  ordinal→1/1. tsc CLEAN.

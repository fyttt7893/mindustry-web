# W8 Wave — Orchestrator Summary (2026-11-29)

## Headline discovery
The reported "文本渲染乱码 + 按钮斜四边形 + 大量'你的设备不支持'" had ONE hidden root cause among several: **the boot loading splash (LoadRenderer) never exited** — 114 maps loaded via a sequential await loop that hung when Turbopack Fast Refresh remounted the page mid-boot. The "garbled tech-font text" users saw WAS the splash's by-design decorative font ("[ MAP ] <RELEASE 129.7>" + asset list rows + diamond grid), stuck forever over the menu. The font pipeline itself was verified healthy via GL texture pixel readback.

## Fixes applied (verified E2E)
| Fix | File(s) | By |
|---|---|---|
| Boot hang: singleton guard + teardown + 45s stage timeout | boot/launcher.ts | orchestrator |
| Map loading: 8-way bounded parallel + 20s per-file timeout | maps/maps.ts | orchestrator |
| Glyph pages rebuilt on GL context swap (Fast Refresh) | arc/graphics/font.ts, texture.ts | orchestrator |
| Capped-line colors passed as positions → giant quad hid ores (patch applied) | arc/graphics/batch.ts (W8-D2-batch-fix.patch) | W8-D2 + orchestrator |
| approachDelta 4-arg signature → NaN weapon recoil/turret heat game-wide | arc/util/math.ts | W8-U1 report + orchestrator |
| Doubled wave text / false core-attack banner / blurry numbers (outlineLabel misuse) | ui/hud.ts, arc/scene/widgets.ts | W8-H2 (+ prior interrupted agent) |
| Core sprite team-top (sharded) + weapon outlines + additive heat + NaN guards | graphics/unitrenderer.ts, blockrenderer.ts | W8-U1 |
| Minimap block mapColor table (block_colors.png) + ore dots + terrain | graphics/minimap.ts | W8-E2 |
| generators.ts `in` reserved-word syntax error (from interrupted agent) | gen/generators.ts | orchestrator |
| malign missing size=5 | content/blocks.ts | W8-R2 + orchestrator |
| Database/ContentInfo dialogs missing panel style | ui/dialogs-info.ts | W8-R4 + orchestrator |
| Styles.load ran before scene → empty style registry (frameless TextFields) | ui/ui.ts | W8-R4 + orchestrator |
| ALL 16 feature.unsupported eliminated: clipboard import/export (byte-exact .msch), file imports, live mod browser, campaign sector launch, editor imports | dialogs-schematics.ts, dialogs-mods.ts, dialogs-campaign.ts, dialogs-editor.ts | W8-I1a + W8-I1b |

## Verified-correct 1:1 (do NOT "fix" again)
- Menu button column vertical centering = arc Table.java L1219-1223 behavior (logo covering Play on narrow windows is faithful)
- Load splash design (tech font, chevrons, planet grid) = LoadRenderer.java
- Gray build-menu icons = Java unaffordability tint (PlacementFragment L313-322)
- junction/router copper-3 costs, copper-100 default loadout = Java v159.7 exact
- Map card previews (colored) working

## Final E2E scores (VLM, evidence W8-FINAL-*.png)
- Main menu: 8/10 (logo+version ✓, crisp rounded-font buttons ✓, terrain bg ✓; flyers subtle)
- In-game: 7.5/10 (single wave line ✓, no false alert ✓, sharded core + starting unit ✓, minimap ✓, build icons ✓; ore colors slightly dark)

## Open items (next waves — see W8-I3.md master table)
- CRITICAL-2 from W8-R2: World.loadMap invalid-map core checks (no-cored maps should show @map.nospawn)
- 64 runtime block-behavior gaps (payloads, Erekir heat, shields, stack conveyors…)
- Settings slider stack() overlay, JoinDialog '?' off-screen, contributors asset 404
- Core landing thrusters, unit spawn impulse, fog culling
- Menu flyers visibility, darkness overlay tuning

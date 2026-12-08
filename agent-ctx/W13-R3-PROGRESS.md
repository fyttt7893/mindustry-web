# W13-R3 Progress — fresh-eyes review of production.ts vs Java (REPORT ONLY)

Task: REVIEW track, NO source edits, NO browser. Fresh-eyes review of the FULL
`src/game/mindustry/world/blocks/production.ts` vs Java (Drill/BeamDrill/BurstDrill/
Pump/SolidPump/WallCrafter/AttributeCrafter + drawBlockPlace dispatcher + inputhandler call-sites).

## Milestones
- [x] Read W12-SHARED-BRIEF.md (W13 section + ground rules) + W12-SUMMARY.md
- [x] Read production.ts (full, 1692L) + Java Drill/BeamDrill/BurstDrill/Pump/SolidPump/WallCrafter/AttributeCrafter
- [x] Read BeamDrillBuild (apply.ts L843-1255 — the draw/updateTile half of item 2 lives there, not production.ts)
- [x] Verified Drawf.dashLine/dashCircle/liquid/spinSprite/additive/laser vs Java Drawf.java; arc Lines.dashLine, Blending.additive, Strings.fixed, Rand (xorshift128+), Mathf.lerpDelta/approachDelta/chanceDelta/absin/slope
- [x] Verified infrastructure: Layer constants byte-exact, Pal colors, iconSmall/tilesize/offset, nearbySide, Tile.drop/wallDrop/solid, percentSolid/sumAttribute, Building.offload/dump/dumpLiquid/timer, Attributes(envAttrs)
- [x] Verified drawPlaceText vs Block.java L531-565 (font/underline/width math)
- [x] Verified dispatcher instanceof order vs Java virtual dispatch + content class hierarchy (blocks-def.ts) + drawPowerBlockPlace gating (powerblocks.ts L890-944)
- [x] Verified inputhandler call-sites (ghost pass L3611-3644, drawPlan L3756-3774, line plans L3557-3575, splan L3522-3532) vs DesktopInput.drawBottom L148-222 + Block.drawPlan/drawDefaultPlanRegion
- [x] Checked content defs for all production blocks (blocks.ts L3281-3500) + Java Blocks.java counterparts (incl. updateEffect defaults, ventCondenser displayEfficiency=false)
- [x] Findings: 13 defects/notes (D1 spurious potential links for BeamDrill/WallCrafter = HIGH; D2 missing DrillBuild.drawSelect; D3 AttributeCrafter env() term; D4 missing canPlaceOn family; D5 wrong updateEffect default 'pulverize'; D6 separator dump; D7/D8/D9/D10 LOW; D11-D13 info) + large CONFIRMED-CORRECT list
- [x] Wrote agent-ctx/W13-R3.md

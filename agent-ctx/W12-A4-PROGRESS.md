# W12-A4 Progress — drill placement dashed lines (round-6 complaint #8)

## Task summary
Port BeamDrill.drawPlace + Drill.drawPlace + Drawf.dashLine + arc Lines.dashLine 1:1 so plasma/beam drills (and regular drills) show dashed lines + drill-speed/tier text when placing.

## Ownership
- `src/game/mindustry/world/blocks/production.ts` (drawPlace / Drill / BeamDrill sections ONLY)
- Shared Drawf usage: read A3's `graphics/drawf.ts`, coordinate via report (if their dashLine isn't ready, implement locally in production.ts + list merge patch)
- Cross-file fixes (inputhandler.ts drawPlace call sites, drawf.ts) → report patches only

## Milestones

### 2025-06-14 (1/5) Java references read + port inventory
- BeamDrill.drawPlace (BeamDrill.java L138-195) read in full: nearbySide scan, wallDrop tier/blocked check, len=min(j,range-1), Drawf.dashLine(Pal.remove|Pal.placing), then drill-speed text (`60f/getDrillTime(item)*count`, formatFloat 2 places) + item icon (s=iconSmall/4=6, darkGray shadow) when !multiple; else drilltierreq with **valid=false hardcoded** (L192).
- Drill.drawPlace (Drill.java L140-168): super.drawPlace, countOre, drill-speed text + icon + drawMineItem itemRegion tint at tile center, else first too-hard/blocked drop → drilltierreq (with `valid`).
- Drawf.dashLine (Drawf.java L223-234): segments default `(int)(max(|dx|,|dy|)/tilesize*2)`; body = stroke(3)+color(Pal.gray,color.a)+dashLine, stroke(1,color)+dashLine, Draw.reset(). Also dashLineDst (÷tilesize*1.6, dst-based) noted.
- arc Lines.dashLine (arc-core Lines.java L271-278): `for(i=0;i<divisions;i+=2) line(x1+(i/div)*dx, ..., x1+((i+1)/div)*dx, ...)` — VERIFIED our port already has this EXACT impl in src/game/arc/graphics/batch.ts L1372-1381 (no arc work needed).
- Block.drawPlaceText (Block.java L531-565): Fonts.outline, setUseIntegerPositions(false), data.setScale(1/4/Scl.scl(1)=0.25 on desktop), GlyphLayout, draw at (x*ts+offset, y*ts+offset+size*ts/2+3 + layout.height + 1, Align.center), underline 2 passes (darkGray stroke 2, color stroke 1, dx-w/2-2 → dx+w/2+1.5), restore scale/ints/color, return layout.width. renderer.pixelate guard = port has no pixelate mode (false).
- Bundle.formatFloat = format(get(key), Strings.fixed(value, places)); arc Strings.fixed algorithm read (arc-core Strings.java L727-760) — trunc(fround(d*10^p+0.0001f)) with decimal-insert math, trailing zeros kept.
- Block.nearbySide (Block.java L936-944) — port has EXACT copy at world/block.ts L1144-1152 ✓.
- Call site: Java DesktopInput.java L211 `block.drawPlace(cursorX, cursorY, rot, valid)` inside drawBottom isPlacing() branch; our inputhandler.ts drawOverlays "ghost under cursor" (L2920-2930) does NOT call any drawPlace → report patch (A5/A8 file).
- A3 status: graphics/drawf.ts does NOT exist yet (progress all pending) → implement drawfDashLine locally in production.ts + merge patch in report.
- Port state: production.ts DrillBuild (no drawPlace), apply.ts BeamDrillBuild (no drawPlace; block-level canPlaceOn exists). Tile.solid/wallDrop/worldx/worldy/getLinkedTilesAs all exist. Pal.placing=Pal.accent assigned at effects.ts L389. Content classes: GenericDrill (blocks-def.ts L956, incl. BurstDrillBlock subclass) + BeamDrillBlock (L992) carry tier/drillTime/range.
- Blocks: Drill family = mechanical/pneumatic/laser/blast + BurstDrill(impact/eruption, inherits Drill.drawPlace, no override); BeamDrill = plasma-bore (size2/range5) + large-plasma-bore (size3/range6). Atlas regions drill-item-2/3/4, impact/eruption-drill-item, plasma-bore-top confirmed in sprites.aatls.
- Design: drawPlace dispatch via `drawBlockPlace(block,x,y,rot,valid)` exported from production.ts (instanceof GenericDrill/BeamDrillBlock ≙ Java virtual dispatch) so NO apply.ts/block.ts edits are needed; DrillBuild.onProximityUpdate refactored to the Java countOre structure (module fn + returnItem/returnCount scratch).

### 2025-06-14 (2/5) core port landed in production.ts (tsc clean)
- New section "Drill + BeamDrill placement drawing" (~490 LOC): stringsFixed (arc Strings.fixed verbatim incl. fround), bundleFormatFloat, drawfDashLine + drawfDashLineSegments (Drawf.dashLine L223-234, local until A3's drawf.ts), drawPlaceText/drawPlaceTextColored (Block.java L531-565: outline font, 0.25 scale, Align.center, two-pass underline, state restore), drillTimeOf (Drill L170-172), drillCanMine (L231-236), countOre (L198-229), drillItemRegion ("@-item"→"drill-item-@size"), drillDrawPlace (L140-168), BeamDrillPlaceStats + beamDrillTimeOf (L216-218) + beamBlockedHas, beamDrillDrawPlace (L138-195 incl. valid=false for drilltierreq).
- Bonus same-family drawPlaces (also Java production/*): pumpDrawPlace (Pump.java L40-71, canPump=L106-108, bar.pumpspeed 0 places + liquid icon s*ratio), solidPumpDrawPlace (SolidPump.java L39-47, bar.efficiency Math.round, sumAttribute/size² + percentSolid*baseEfficiency), attributeCrafterDrawPlace (AttributeCrafter.java L24-33, (int) cast, displayEfficiency guard), wallCrafterGetEfficiency + wallCrafterDrawPlace (WallCrafter.java L131-181, bar.drillspeed 60/drillTime*eff).
- drillDrawPlanConfig exported (Drill.java L100-111 — ghost ore tint, for the optional inputhandler patch).
- drawBlockPlace dispatcher: BeamDrillBlock → beam; GenericDrill (incl. BurstDrill subclass) → drill; WallCrafterBlock; Fracker/SolidPumpBlock → solidPump (Fracker inherits, no Java override); AttributeCrafter; PumpBlock → pump.
- DrillBuild fixed: mine-item draw now uses drillItemRegion + item.color tint (Java L372-376) — previously findRegion(item.name) (atlas region does not exist → mine item NEVER drew on placed drills).
- DrillBuild.onProximityUpdate → countOre(block,tile) + return fields (Java structure); removed local updateDominant/canMine/oreCount/itemArray duplication. drillTimeOf shared by DrillBuild.getDrillTime.
- `bunx tsc --noEmit`: zero errors in src/ (only pre-existing agent-ctx noise).

### 2025-06-14 (3/5) polish + verification
- placeTextLayout module scratch (≙ Java Pools.obtain(GlyphLayout) reuse) instead of per-frame allocation.
- Re-verified bundle keys in public/assets/bundles/bundle.properties (bar.drillspeed/drilltierreq/pumpspeed/efficiency all present) and bundleFormat `{0}` index substitution for number args.
- Re-verified inputhandler.ts ghost section after A5/A8 concurrent edits (lines shifted 2921→3142; context identical — patch in final report uses anchor text).
- Final `bunx tsc --noEmit`: clean. `bun run lint` (2/2 used): clean, exit 0.
- Additional deviations FLAGGED (not fixed — outside drawPlace scope, in report for orchestrator):
  1) DrillBuild.draw rotator `timeDrilled * rotateSpeed * 100` vs Java `timeDrilled * rotateSpeed` (Drill.java L367) — 100× too fast; same pattern in PumpBuild.draw (`* 24` vs Pump.java `totalProgress * pumpRotateSpeed`) and SolidPumpBuild.draw (`* 100`).
  2) arc Color.darkGray = 0.25 vs Java 0x3f3f3f (0.2471) — arc/graphics/color.ts (A1's file).
  3) Base Block.drawPlace (drawPotentialLinks + drawOverlay, Block.java L491-494) unported — power-node placement link previews (overlaps A3's complaint-#4 work).
  4) drawPlan ghost has no drawPlanConfig for non-drill blocks (sorter item preview etc.) — A8's drawPlan path; optional drill part included in report patch.
- STATUS: COMPLETE. production.ts self-contained; inputhandler.ts call-site patch (1 mandatory + 1 optional hunk) in W12-A4.md for the orchestrator (A5/A8 own that file).

### 2025-06-14 (4/4) LIVE WIRING CONFIRMED
- Re-ran tsc after a transient error (A8 mid-edit): W12-A8 has ALREADY applied the mandatory call site — inputhandler.ts L133-135 imports drawBlockPlace from production.ts; ghost-under-cursor calls `drawBlockPlace(this.block, cx, cy, rot, valid)` with `rot = block.planRotation(rotation)` (DesktopInput.java L203-211, and they removed the old non-Java selection bracket). tsc clean.
- Complaint #8 fix is wired end-to-end in the working tree: ghost → drawBlockPlace → BeamDrill/Drill/Pump/WallCrafter/AttributeCrafter drawPlace → drawfDashLine (Drawf.dashLine) → arc Lines.dashLine (batch.ts, pre-existing exact).
- Final report written to agent-ctx/W12-A4.md (mandatory patch marked applied; optional drillDrawPlanConfig hunk + A3 drawf.ts merge patch + 4 flagged deviations for orchestrator).

# W10-D2 DrawPart system — progress log

## Task
Port DrawPart system batch 1 (RegionPart, FlarePart, HoverPart, WeaponPart) to fix the #1 visual
fidelity gap: ~40 units render as plain sprites. Parts must render 1:1 with Java
(mindustry v159.7 `mindustry/entities/part/*`, `mindustry/graphics/DrawPart.java`).

## Ownership
- NEW `src/game/mindustry/graphics/drawparts.ts`
- `src/game/mindustry/content/units.ts` (parts data only)
- `src/game/mindustry/graphics/unitrenderer.ts`
- NOT mine: entities/unit.ts (F4), entities/bullets.ts (C2)

## Milestones
- 2025-XX-XX M1 — Java sources read: DrawPart.java (PartParams/PartMove/PartProgress
  + CompatFix combinators), RegionPart.java (all fields, draw/load, mirror sign math,
  origin correction, outline/heat/children passes), FlarePart, HoverPart, ShapePart,
  Weapon.java draw() parts passes (L232-244 under / L271-281 over, params L233-234,
  setRecoil L238), UnitType.java draw() unit-parts pass (L1558-1576, Scaled life L1569).
  NO WeaponPart class exists in v159.7 — weapon barrels are DrawParts attached to
  Weapon.parts; unit parts on UnitType.parts (weaponIndex picks the mount).
- M1b — vanilla part inventory (UnitTypes.java, grep verified complete):
  conquer unit -glow (L3128), conquer-weapon 4 parts + 3x -blade (L2992-3046),
  cleroi 5x -spine (L3253), anthicus 3x -blade (L3366), anthicus-weapon 2x -blade
  (L3410/3420), anthicus-missile FlarePart (L3462), collaris-weapon 5x -blade
  (L3663), elude 2x HoverPart (L3802), obviate -blade + child -side (L3928),
  disrupt-weapon -blade (L4200), disrupt-missile ShapePart + -fin (L4236/4246).
- M1c — port inventory: units.ts has 10 "not ported" comment sites matching the
  above; UnitType/Weapon classes have NO parts field yet. Atlas check: all part
  regions exist in sprites.aatls except disrupt-weapon-blade-heat and
  cleroi-spine-heat (heat regions missing → skip, matches Java unfound region).
- M1d — infra verified: arc Draw (rect w/ origin, xscl/yscl, mixcol, z tracking),
  Drawf.tri/shadow, Lines.poly/stroke, Fill.poly/circle, Interp.pow2In/pow5In in
  effects.ts, blend funcs (arc additive = SRC_ALPHA,ONE,ONE,ONE_MINUS_SRC_ALPHA),
  no import cycle via units→drawparts→effects (checked effects.ts imports).
  KEY DESIGN: Java sorts the whole frame by z → RegionPart heat glows at z+1 draw
  AFTER all same-layer unit bodies; port is immediate-mode → drawparts queues heat
  glows (stable z sort) and unitrenderer flushes at end of each unit pass.
- M2 — CREATED `src/game/mindustry/graphics/drawparts.ts` (~780 LOC): PartParams
  (set/setRecoil 1:1), PartProgress named progresses + fluent `pp()` chain with
  ALL CompatFix combinators (inv/slope/clamp/add/delay/curve×2/sustain/shorten/
  compress/blend/mul×2/min/sin/absin/mod/loop/curveInterp), arcAbsin helper,
  PartMove, DrawPart base (+ web-port loadOnce lazy atlas resolve), RegionPart
  (full draw: mirror sign math bit-exact, origin correction, outline at
  prevZ-0.001, color/colorTo lerp, mixcol, additive blending, heat glow via
  deferred Drawf.additive queue, per-instance childParam like Java, load with
  -r/-l turretShading variant), FlarePart, HoverPart, ShapePart (incl. Java's
  odd `params.rotation - 90 * sign` precedence kept 1:1), heat-glow z-queue
  (flushHeatGlows) emulating Java's globally z-sorted batch.
- M3 — content/units.ts: added `parts: DrawPart[]` to Weapon + UnitType; filled
  ALL 10 Java part sites 1:1 (conquer unit -glow L3128; conquer-weapon 4+3
  parts L2992-3046; cleroi 5x -spine L3253; anthicus 3x -blade L3366;
  anthicus-weapon 2x -blade L3410/3420; anthicus-missile FlarePart L3462;
  collaris-weapon 5x -blade L3663; elude 2x HoverPart L3802; obviate -blade +
  child -side L3928; disrupt-weapon -blade L4200; disrupt-missile ShapePart +
  -fin L4236/4246). Also added Java UnitType.init L955 flyingLayer default
  (lowAltitude → flyingUnitLow) — needed so missile z-bands match Java.
- M4 — unitrenderer.ts: weapon under-parts pass (Weapon.java L232-244) before
  sprite, over-parts pass (L271-281) after heat, unit parts pass (UnitType.java
  L1558-1576, Scaled life for missiles) after shields, flushHeatGlows() at end
  of drawGround + drawFlying, arc-exact additive blend (SRC_ALPHA,ONE,ONE,
  ONE_MINUS_SRC_ALPHA) for the weapon heat region, Java L283 Draw.xscl=1.
- M5 — VERIFICATION (static, no browser): `bunx tsc --noEmit` → ZERO errors in
  my 3 files (other errors in repo are parallel agents' WIP: ai/, puddles.ts,
  env-binding.ts). Scoped eslint on my 3 files → clean. Bun smoke scripts
  (throwaway, /home/z/tmp-w10d2/): cleroi spine chain math = -1.1429 (exact
  hand-computed Java value); RegionPart mirror transform centers/rotations
  bit-exact vs hand-computed Java (side0 111.3137,200 rot -5 w +12; side1
  100,211.3137 rot -85 w -12); draw counts correct for all 4 part types incl.
  children; all 10 content sites wired with expected part counts (1/7/5/3/2/1/
  5/2/1/1/2). Import-order TDZ check: units.ts graph must evaluate BEFORE
  drawparts' effects edge — verified real boot order (units.ts imports
  entities/unit at L70, drawparts at L81; launcher imports units L42 before
  renderer L54) → no new cycle risk.
- M6 — FINAL: full `bun run lint` (run 1 of 2) → 0 errors / 1 warning, the
  warning is in type/weather.ts (C2's WIP file, not mine). Scoped eslint +
  tsc on my 3 files → clean. dev.log shows continuous successful compiles
  (GET / 200). Report written to agent-ctx/W10-D2.md.

## Remaining work
- LEGS/TENTACLES (later waves, out of batch-1 scope): UnitType.drawLegs
  (UnitType.java L1824+) + LegsComp leg simulation — affects merui/cleroi/
  anthicus/tecta/collaris/latum/renale (spiders) and mech/crawl units; the
  port currently draws body+cell+parts only for legged units.
- Drawf.light (RegionPart.heatLight / FlarePart glow lights): no-op until a
  light renderer exists (port-wide; heatLight is unused by batch-1 data).
- BLOCK drawers (D3) can reuse drawparts.ts: set part.turretShading = true in
  DrawTurret-equivalent load (enables -r/-l mirrored regions + turretHeatLayer
  + the under z-shift), and call flushHeatGlows() after the block pass so
  additive heat glows z-sort correctly.
- BulletType.parts (BulletType.java L671 drawParts) — no vanilla bullets use
  parts (modded-only); C2 owns bullets.ts if ever needed.
- The `-sinks-heat` region draws as an additive REGION (not via the heat
  mechanism) — verified atlas has conquer-weapon-sinks-heat ✓.
- Visual browser verification pending (dedicated verification pass; static
  math verified bit-exact instead — see M5).

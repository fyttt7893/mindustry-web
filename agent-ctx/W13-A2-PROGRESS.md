# W13-A2 — R11 turret leftovers (turrets.ts + effects.ts) — PROGRESS

Task: fix track, NO browser. Ownership: src/game/mindustry/world/blocks/turrets.ts,
src/game/mindustry/entities/effects.ts.

Items (from W12-R11 + W13 brief):
1. T11 coolant fuelburn puffs — verify F6's partial wiring + complete visual puffs
   (ReloadTurret.java L35-37, LaserTurret.java L100-102).
2. T10 type-level shootSound gaps — audit all type/ammo sound fields unread
   (Turret.java L794-806).
3. T13 -liquid/-top regions — verify F6's landed liquid fill for liquid turrets
   (DrawTurret.java).
4. T12 DrawParts wiring — assess scope; simple dispatch → wire for turret families;
   large → top-3 drawer classes + document rest.
5. Fresh re-verify F6's DrawTurret rewrite (base fallbacks, recoil offset, heat
   region, shadows) vs DrawTurret.java — fix anything off.

Ground rules: tsc after each unit, lint max 2×, Java citations, progress after
every unit, final report agent-ctx/W13-A2.md.

## Milestones
- [BOOT] Read W12-SHARED-BRIEF (W13 section + ground rules), W12-SUMMARY,
  W12-R11 (T10-T14 detail), W12-F6 (what landed). Progress file created.
- [AUDIT] Static audit done vs Java (ReloadTurret/LaserTurret/Turret/DrawTurret/
  LiquidTurret/LaserTurret-shouldActiveSound/Blocks.java drawers L3290-6260 +
  arc Sound.calcPan/calcFalloff + SoundLoop.java + HaloPart.java +
  RegionPart.java). Atlas verified via parseAatls script:
  * T10 leftovers found: `shootSoundVolume` UNREAD (bullet() hardcodes 1;
    parallax sets 0.9), `loopSound`/`loopSoundVolume` UNREAD by anyone
    (meltdown beamMeltdown/2, sublimate shootSublimate/1, lustre beamLustre/1,
    smite loopGlow/0.8, malign loopMalign/1.3 — data all present in
    blocks.ts/blocks-def.ts), chargeSound blocked on charging system (documented).
  * T11: F6 wired both fuelburn puffs + Fx.fuelburn is 1:1, BUT the chance
    math is wrong: ReloadTurret path uses chanceDelta(0.06·amount) (60× too
    rare — Java L35 Mathf.chance is per-frame, not delta-scaled) and LaserTurret
    path uses chanceDelta(0.06·used) (DOUBLE delta — Java L100 used already
    includes delta). Also reload increment misses Java's edelta() efficiency.
  * T13: liquid fill landed; Java forces color a(1) (.write(Tmp.c1).a(1f));
    port passes liquid.color raw. Region existence gates ✓, fraction ✓, recoil
    offset ✓, Drawf.liquid 1:1 ✓, no warmup in Java ✓.
  * T12 scope decision: plumbing IS a simple dispatch (DrawTurret.draw L90-119
    → partParams.set + part.draw). Port has full RegionPart/ShapePart/etc from
    W11 (drawparts.ts, incl. turretShading + -r/-l mirror loading). Rigs are
    static data → define ALL 13 vanilla part-turret rigs in turrets.ts (duo,
    scatter, salvo, cyclone, diffuse, sublimate, titan, disperse, afflict,
    lustre, scathe+ammoParts, smite, malign) + local HaloPart port (Java
    HaloPart.java — not in drawparts.ts).
  * F6 re-verification found (fix in Unit C): body region must be
    `block.region` (name), NOT `-preview` — duo-preview etc. are BASE+TURRET
    COMPOSITES (VLM + pixel verified: 34×34 = block-1 32×32 + turret + outline
    padding) → current port double-draws the base AND ROTATES the baked-in base
    with the turret (diamond artifact at non-0 rotation). -preview is for the
    SHADOW only (DrawTurret.java L83/preview load L148). Also missing z layering
    (Java: shadow @turret−0.5, body+parts @turret=50, heat @turretHeat=50.1 —
    above all blocks, below ground units; port drew at ambient Layer.block in
    tile order) → fix via queueZDraw (pattern already used by powerblocks).
  * Cracks on turrets: verified Java DOES draw cracks on turrets (renderer-side
    drawCracks, TurretBuild doesn't override) — port matches, no change.
- [UNIT A — T10 sounds] LANDED: TurretSoundLoop (SoundLoop.java 1:1 with
  documented re-anchor deviation), lazy soundLoop in updateTile (Turret.java
  L498-499 position), shouldActiveSound/activeSoundVolume + per-class
  overrides (LiquidTurret L71-73, LaserTurret L145-153, Continuous proxy),
  onRemoved/onDestroyed stop (L303-315), shootSoundVolume wired (L796),
  fallback 'shootDuo' (Turret.java L122). tsc clean.
- [UNIT B — T11 coolant] LANDED: ReloadTurret path per-frame chance
  (Mathf.chance, not chanceDelta) + edelta efficiency factor; LaserTurret
  path plain chance on delta-scaled `used` (no double-delta). tsc clean.
- [UNIT C — T12+T13+draw rewrite] LANDED:
  * TurretBuild.draw = DrawTurret.java L74-141 1:1: base+Draw.color(),
    shadow @Layer.turret−0.5 (queued), body @Layer.turret (queued — was
    ambient/tile-order), liquid fill a=1, top, outline under parts, parts
    with partParams.set(warmup,1−progress,1−progress,heat,curRecoil,charge,
    rx,ry,rotation) + setRecoil(curRecoils), ammoParts (scathe per item),
    heat @Layer.turretHeat (queued). Body region = find(name) (was -preview
    composite → double-base + rotating baked base — fixed).
  * 13 rigs (duo/scatter/salvo/cyclone/diffuse/sublimate/titan/disperse/
    afflict/lustre/scathe+ammoParts/smite/malign) + local HaloPart port
    (HaloPart.java) — all Java Blocks.java line-cited. Rigs built lazily once
    per name; turretShading=true + loadOnce(name).
  * curRecoils[] per-barrel recoil (Turret.java L517-522/L801-804) +
    barrelCounter++ moved per-bullet into the pattern incrementer.
  * runShootPattern(): ShootPattern/ShootAlternate/ShootBarrel/ShootSpread/
    ShootHelix/ShootSummon/ShootMulti dispatch with Java-exact offsets +
    incrementer semantics (base/Spread/Helix/Summon never increment).
    Delays still unmodeled (documented).
  * progressValue() (Turret.java L425) + getAmmoContent() base +
    LiquidTurretBuild.getAmmoContent (LiquidTurret.java L73-76).
  * TurretStats: +shootSoundVolume/loopSoundVolume/recoils; shootPattern
    widened to ShootPatternData.
  * Cross-file note: drawparts.ts RegionPart.turretHeatLayer literal type
    (50.1) needed a widened-view cast for Java's Layer.turret−0.2 — proper
    fix `turretHeatLayer: number = Layer.turretHeat` reported for orchestrator.
  * Verified: bun canary 'launcher graph + turret rigs OK (13 rigs built)';
  tsc src/game clean.
- [REMAINING] lint run, fresh-eyes draw() re-verify vs DrawTurret.java,
  effects.ts spot-check (no changes needed — Fx.fuelburn + Drawf.tri verified
  1:1), cleanup tmp scripts, final report.

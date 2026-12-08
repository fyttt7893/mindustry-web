# W10-C1-R2 Progress — defense wiring finish (resume of W10-C1)

## Task
Finish + verify defense blocks: defense.ts (60KB, written by W10-C1, imported at
content/blocks.ts L188) + wire the 6 defense rows (buildType, timers=7,
updateClipRadius, ConsumeCoolantDef) + verify module-init safety + static
walkthroughs + lint.

## Ownership
- EDIT: `src/game/mindustry/world/blocks/defense.ts`, defense rows in `src/game/mindustry/content/blocks.ts`
- Everything else read-only; cross-file one-liners in report.

## Milestones

### M1 — full defense.ts read + Java cross-check (done)
- Read defense.ts (1859 lines post-edit) fully against Java: ForceProjector.java,
  BaseShield.java, ShockwaveTower.java, Radar.java, BuildTurret.java,
  PointDefenseTurret.java, BaseTurret.java, ReloadTurret.java, ConstructBlock.java
  (construct L278-334 / checkRequired L401-437 / constructFinish L72-121),
  BuilderComp.java (updateBuilding L76-223, drawBuilding L317-380), UnitComp.lookAt
  L482-484, Logic.java L41-67 + L255-266, Blocks.java rows L1964-2063 + L3836-3848.
- Wiring verified in content/blocks.ts rows (L2227-2244 force-projector, L2256-2265
  radar, L2267-2280 build-tower, L2292-2302 shockwave-tower, L2305-2324 both
  base-shields, L3627-3641 segment): buildType + timers=7 + updateClipRadius (force
  + shields only, matching Java init) + ConsumeCoolantDef (force only, matching Java
  ctor L84-86). Rows match Blocks.java values 1:1 (radius 101.7, shieldHealth 750,
  cooldownNormal 1.5, radar fogRadius 34, build-tower range 200/buildSpeed 1.5,
  shockwave range 170/reload 80, segment range 180/bulletDamage 30/reload 8).
- apply.ts verified: the 6 blocks are only in gap() (console.debug list), buildType
  never overwritten; Block.init() keeps existing buildType (only fills null).

### M2 — bugs found + fixed in defense.ts (done, ~40 lines changed)
1. `Pal.accent.rgbaPacked()` (2×, ShockwaveTower) — Color has NO rgbaPacked method
   (it's a free fn in core/teams) → runtime TypeError on first wave. Fixed with
   `rgbaPacked(Pal.accent)` + import (L32).
2. PointDefenseTurretBuild.shouldConsume used TurretBuild's `isShooting ||
   reloadCounter < reload` — Java PDD extends ReloadTurret (NOT Turret), so its
   super = Building.shouldConsume = enabled. The turret variant ZEROES efficiency
   once reloaded-but-still-rotating → rotation frozen forever (deadlock). Fixed to
   `this.enabled && this.bulletTarget !== null`.
3. ForceProjector coolant heatCapacity line had a `?? 0.4 - 0.4` precedence trap
   (parsed as `?? 0`); rewrote Java-exact: `(hc - 0.4) * 0.9`.
4. ShockwaveTower Effect.shake was missing the position args (Java L86 passes
   `this` for camera falloff) → added this.x, this.y.
5. BuildTurret "suicide guard" compared plan.block === this.block; Java L223 is
   `b.build() == this` (plan on this turret's own tile) → `world.build(x, y) === this`.
6. Removed `state.rules.editor` from both `infinite` computations (Java BuildTurret
   L163 and ConstructBlock L294/L403 have no editor term).
7. constructPlan/checkRequired aligned to Java L296/L304/L428: team-infinite gates
   the accounting bypass; `remove && !infinite` gates inventory drain (state-infinite
   no longer drains core items).
8. RadarBuild.canPickup() → false (Java RadarBuild L74-77).
9. PDD turRotation init 90 (Java BaseTurretBuild.rotation = 90; shared TurretBuild
   defaults 0).

### M3 — verification (done)
- Module-init safety: defense.ts top-level only reads Vars.tilesize (plain object),
  registers 2 Events.on listeners (events.ts fully evaluated first), allocates
  Vec2/Rect temps. `world`/`control` only dereferenced inside methods (runtime).
  Cycle content/blocks → defense → inputhandler → content/blocks is safe
  (inputhandler top-level: consts + `new InputHandlerImpl()` field inits only).
- `bunx tsc --noEmit`: ZERO errors in src/game/** defense/blocks files (only
  agent-ctx/tmp/font-probe.ts scratch errors, not compiled; a later re-run showed
  2 transient errors in type/weather.ts = W10-C2's file mid-edit, not ours).
- M2 follow-up: constructPlan finish gate aligned to Java L308 (`progress >= 1 ||
  state.rules.infiniteResources` — team-infinite still spends build TIME, only
  skips item accounting).

### M4 — lint + walkthroughs (done)
- `bun run lint`: PASS (zero output, zero errors) — 1 of 2 budget used.
- `tail -20 dev.log`: clean (compiles + GET / 200, no errors) after all edits.
- Static walkthroughs (numbers cited in final report): (a) dome absorb→break→
  cooldown→regen cycle with shieldHealth 750/cooldownBrokenBase 0.35 → 35.7s
  broken cooldown, 101.7-unit hexagon, buildup regen 1.5/frame; (b) shockwave
  wave: reload 80, check every 8f, waveDamage min(160, 160*20/count), heat decay
  1/80 per frame; BaseShield unit repel overlapDst + kill at >1.5×hitSize;
  (c) build-tower plan pickup: BlockDestroyEvent→addPlan(true)→TeamData.plans,
  timer(3,15) pickup within 200u, validPlace + core items, tail-shift, ConstructBlock
  accounting, finishPlan → setBlock + config + placed + BlockBuildEndEvent →
  checkOverlappingPlans.

## Remaining work
- None in owned files. Cross-file one-liners for the orchestrator in the final
  report (stale apply.ts gap entries; inputhandler.validPlace team param;
  PayloadDropEvent listener when payloads land; fog reveal when G10 lands).


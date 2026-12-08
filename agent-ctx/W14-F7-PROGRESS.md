# W14-F7 PROGRESS — final patch batch (accumulated cross-file report patches)

Task: apply the accumulated small cross-file report patches still unapplied.
Queue (per dispatch):
1. F6's 3 cross-file patches (dialogs-info consumerDisplay noStatDisplay; inputhandler respawnAt Fx.spawn gate; placement-fidelity batch placeOverlapRange + validPlace gate)
2. R6-01 dialogs-campaign.ts L1148 canSelect adjacency term (PlanetGenerator.java L55-57)
3. R6-02/R6-03 LOWs (surgical per R6 patches)
4. A3b P3/P4 informational (apply only if not already landed)
5. R2c safe INFO leftovers not applied by F4/F6
6. R1 LOW leftovers (13; surgical font.ts/widgets.ts not superseded by A2d/A2e/A2f/A2g)

Protocol: verify each against Java refs; typecheck after each; lint once at end.
Avoid: TextField sections (A2g), fog files (FOG3).

## Milestones
- [m0] Brief + all queue reports read (F6/R6/A3b/R2c/R1 + F4/F5/A2e/A2f landed lists for
  cross-checking). F6.md's "Leftovers" paragraph found STALE vs F6-PROGRESS [x] marks —
  verified IN TREE: all R2c INFO turrets.ts items + R5-A3-1 wallDrop + parallax
  targetInterval + PowerTurret sense + NaN guard + sublimate acceptItem/acceptLiquid +
  handleItem triggers are LANDED (F6 applied them; report Remaining section predates).
- [m1] **1a APPLIED** dialogs-info.ts consumerDisplay: `if (cons.noStatDisplay) return;`
  first line (Java LiquidTurret.java L53-55 / ContinuousLiquidTurret.java L50-52 empty
  display() overrides; flag set by F6's ConsumeLiquidAmmoDef — wave/tsunami/sublimate no
  longer show the phantom input-liquid DB row). tsc 0.
- [m2] **1b APPLIED** inputhandler.ts respawnAt: `if (core.wasVisible) Fx.spawn.at(x, y)`
  (CoreBlock.java L98-100; wasVisible now meaningful after F6's B1 renderer pass). tsc 0.
- [m3] **1c APPLIED placement-fidelity batch**:
  - blocks-def.ts BaseTurretBlock.init: `if (!disableOverlapCheck) placeOverlapRange =
    max(placeOverlapRange, range + placeOverlapMargin)` (BaseTurret.java L56-58) before the
    fogRadius line; stale "NOT ported" comment replaced.
  - blocks-def.ts TurretBlock.init (NEW): `if (!targetGround) disableOverlapCheck = true`
    (Turret.java L212-214).
  - blocks-def.ts ItemTurretBlock/LiquidTurretBlock/ContinuousLiquidTurretBlock init (NEW):
    targetGround-gated ammo loop `placeOverlapRange = max(·, range + rangeChange + margin)`
    (ItemTurret.java L94-96 / LiquidTurret.java L57-59 / ContinuousLiquidTurret.java L56-58).
  - inputhandler.ts validPlaceIgnoreUnits: Build.java L268-271 gate
    `placeRangeCheck && !isEditor && getEnemyOverlap(...) !== null → return false` before
    return true (port's core-radius block always runs ≙ checkCoreRadius=true; getEnemyOverlap
    already existed for drawOverlapCheck — Build.java L275-277 verified verbatim).
  tsc 0.
- [m4] **R6-01 APPLIED** dialogs-campaign.ts canSelect final clause:
  `allowLaunchToNumbered && (sector.hasBase() || this.nearHasBase(sector))`
  (PlanetGenerator.java L54-57 allowLanding; nearHasBase helper already existed L1677).
  tsc 0.
- [m5] **R6-02 APPLIED** minimap.ts camera-bounds stroke `Scl.sclx(3) * scaleFactor`
  (MinimapRenderer.java L246; import Scl added). tsc 0.
- [m6] **R6-03 APPLIED** loadrenderer.ts markup run tint `runColor.setc(run.color).mul(base)`
  (FontCache.java L141; same pattern as F2's font.ts drawLayout fix). tsc 0.
- [m7] **R1-L4 APPLIED** icons.ts: alphachan alias → alphaaaa char after the icon parse
  loop (Fonts.java L188/230 stringIcons.put; port's stringIcons ≙ Iconc.codes).
- [m8] **R1-L5 APPLIED** icons.ts: NEW Iconc.codeToRegion map (code → REGION name,
  Fonts.java registerIcon L142 `unicodeToName.put(ch, regionName)`); unicodeToName() now
  reads it (was returning the icon name). No consumers yet (logic iconTag chain unported).
  tsc 0.
- [m9] **QUEUE ADJUDICATIONS (no edit)**:
  - A3b P3 SKIP — origin-sector replay needs sector saves (A3b: "future wave").
  - A3b P4 NO-ACTION — env-binding.ts L245-247 already routes to dialogs-messages.announce
    with ui.announce as the REQUIRED pre-init fallback (logic runs before scene exists);
    A3b's own wording is "consider ... later".
  - R2c INFO leftovers: ALL already landed by F6 (verified in tree, see m0). F6 Remaining
    #4 (PowerTurret sense heat case) needs the turret HeatConsumer system — not surgical,
    skip. F6 Remaining #5 (repair-tower hasPower) — F6's own note "no consumer → no
    behavior effect", no action.
  - R1 LOW triage: L1/L2/L9 superseded by A2e (hex pad, exact-case colors, Java wrap fit
    test — verified in font.ts); L3 resolved by A1's batch-2 packer work (verified:
    pixmap.ts pack reserves (w+2)x(h+2) + font.ts expandBorder ring into padding ≡ Java
    padding-2 + duplicateBorder, PixmapPacker.java L274-286); L6 (Fonts.logic font) + L8
    (markupEnabled default off) need ui.ts FONT_ASSETS companions — ui.ts outside this
    batch's ownership, skipping as a PAIR (flipping the font.ts default alone kills all
    markup); L7 (notdef/system-font fallback) non-surgical raster behavior change; L10
    (applyEllipsis glyph-level truncate, GlyphLayout.java L306-354) non-trivial; L11
    (getRegion page-0) benign-INFO; L12 blankLineScale INFO-unused; L13 TextField
    hasGlyph→space = A2g's TextField ownership.
- [m10] FINAL: tsc 0 src errors (10 per-patch checks); `bun run lint` once — exit 0 clean.
  Report written to agent-ctx/W14-F7.md. All 6 queue items resolved (8 patches applied,
  1 stale-report correction documented, skips adjudicated with reasons).

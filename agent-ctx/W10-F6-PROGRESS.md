# W10-F6 — UI stabilizer polish (batch 3, fix track)

Task: (1) clear ALL listed type errors in defense.ts ×8, widgets.ts L2608, hud.ts L2292,
dialogs-techtree.ts L66/576/1061, dialogs.ts L988, suicide-ai.ts L102; (2) port R3 MEDIUM
#1 drawSpawns (fullscreen map) + MEDIUM #2 attack indicators (both maps, needs Indicators);
(3) R3 LOW #5 getDisplayName hover names; (4) B2 follow-up #1 blockconfig payload
source/router dispatch; (5) `bun run lint` max 2.

Ownership: defense.ts (type-fix lines ONLY), ui/hud.ts (L2292 + minimap indicators only),
ui/dialogs-techtree.ts (type errors only), ui/dialogs.ts (L988 only), ui/blockconfig.ts,
arc/scene/widgets.ts (L2608 only), ai/types/suicide-ai.ts (L102 only).

## Milestones

- [t0] Read W10-SHARED-BRIEF (all addendums), W10-R3 findings, W10-B2 follow-up #1.
  Created this progress file. Next: run `bunx tsc --noEmit` for exact error text.
- [t1] Type-error pass 1 DONE (all 12 mine, verified against arc/Java sources):
  - defense.ts: replaced local `TextureRegionLike` duck-type w/ real `TextureRegion`
    import (fixes L656/975/1247/1342/1768); removed invalid `override` on range()
    (base has no slot; logic rangeOf() discovers it dynamically — comment added);
    vel.setZero()→set(0,0) (L1082); Fill.square 4-arg→Fill.squareRot (L1799, arc
    Fill.java L74-83 4-arg overload port name).
  - widgets.ts L2608: drawPane re-narrows widget via local const (draw() already
    early-returns on null).
  - hud.ts L2292: this.toggler?.setZIndex (build() fallback may leave null).
  - dialogs-techtree.ts: Item import moved to type/types (core/content only exports
    UnlockableContent); Core.graphics?.height ?? 0; l.parent!.visible w/ invariant
    comment (Java TechTree.checkNodes L1056).
  - dialogs.ts L988: GenerateWorldFn adapter (GenOptions.planet narrower union;
    game.ts call site never passes planet).
  - suicide-ai.ts L102: limitVec(vec, speed) from aicontroller (exact Java
    vec.limit(speed) L74; dropped the redundant len guard).
  Next: Java MinimapRenderer read for drawSpawns + attack indicators.
- [t2] R3 MEDIUM #1 + #2 DONE (minimap spawn/wave + attack indicators):
  - NEW `src/game/mindustry/game/attack-indicators.ts` — AttackIndicators.java
    1:1 (add/clear/update, 15s duration, Java stale-index removal quirk kept);
    Control.java wiring as module subscriptions: BuildDamageEvent (player team)
    → add, Trigger.afterGameUpdate → update (logic.ts fires it under Java's
    exact state.isGame && !paused gate), ResetEvent → clear.
  - `graphics/minimap.ts` drawEntities: +drawSpawns (Icon.units glyph region,
    waveTeam color HSV value 1.2 + absin pulse, dropZoneRadius rings w/
    Interp.pow3Out curve — fullView only, before camera rect, Java L297-319);
    +drawAttackIndicators (orange→scarlet Lines.square pulse, multiblock
    offset, BOTH views, Java L253-275); mapX/mapY now include Java's ts/2
    pre-translate (R3 #4 LOW fixed for units+camera-rect+new draws, L152);
    clampRgb helper (port packs colors to bytes; GL-clamp equivalence).
  - tsc: 0 errors in all my files after this pass.
  NOTE for report (NOT my file): entities/bullets.ts buildCollision L1922 calls
  plain build.damage() — Java collision L1771 calls damage(bullet, team, dmg)
  which FIRES BuildDamageEvent (BuildingComp L1786-89); without the one-liner
  `build.damageBullet(other, other.team, damage)` no bullet hit ever reaches
  attackIndicators (currently dormant-until-wired).
  Next: R3 LOW #5 getDisplayName + B2 blockconfig dispatch.

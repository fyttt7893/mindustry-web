# W11-A3 FX catalog expansion — PROGRESS

Task: Fix complaint #3 "大量特效没做" — expand `src/game/mindustry/entities/effects.ts` FX catalog toward vanilla, prioritizing user-visible effects (construction/destruction > mining/drill > combat > ambient).

Ownership: `src/game/mindustry/entities/effects.ts` (MAIN BODY only). W11-A4 owns tail after `// --- W11-A4 appended FX ---`; W11-A1 may append after `// --- W11-A1 appended FX ---`. Do not touch/restructure those markers.

Plan:
1. Inventory all `Fx.*` referenced by ported code; cross-check missing/stubbed in effects.ts.
2. Port missing referenced FX + construction/mining/death/core-land sets from `/home/z/mindustry-ref/mindustry/core/src/mindustry/content/Fx.java` with `// Java: Fx.java L<line>` citations.
3. Verify Effect runtime matches mindustry/entities/Effect.java (lifecycle: time/lifetime/rotation/color/data, follow, container).
4. tsc clean + lint (max 2). NO browser.

## Milestones

### 2025-XX-XX Session 1 — INVENTORY COMPLETE
- Catalog diff (script /tmp/fxaudit): Java Fx.java v159.7 has 266 named effects; effects.ts has ALL 266 by name (+1 extra `squareWaveEffect` which is also in Java L908). Name catalog is 100% complete.
- Referenced-but-missing: NONE (every `Fx.*` referenced by ported code exists).
- Numeric-literal body audit vs Java flagged 28; manual review: 23 are faithful (false positives: range-normalized rand calls like `rand.random(1f, 0.6f)` → `fxRand.random(0.6, 1)` produce identical value streams); 5 are true no-op stubs marked DEVIGATION: `trailFade`, `airBubble`, `payloadDeposit`, `legDestroy`, `arcShieldBreak`.
- REAL gaps found (mission item 3 — Effect.java runtime statics): `Effect.decal/scorch/rubble/floorDust/floorDustAngle/shockwaveDust` + the Decal entity (DecalComp) are MISSING entirely → no scorch marks (unit death), no rubble decals (building destroy), no core-land shockwave dust. `Effect.shake` distance falloff (Effect.java L201-208) not applied.
- Cycle safety (graph script): effects.ts → world.ts is cycle-SAFE (world.ts does not transitively import effects.ts); effects.ts → content/units.ts is a CYCLE (duck-type ShieldArcAbility); state.ts import safe.
- Atlas (public/assets/sprites/sprites.aatls) HAS: bubble-0..15, square-shadow, circle-shadow, hcircle, scorch-*, rubble-* regions.

### Session 1 — EDITS LANDED (effects.ts main body only)
- Header notes updated (DEVIGATION list → W11-A3 port notes).
- Imports added: Core ('@/game/core'), state (core/state), world (world/world — cycle-safe, graph-verified).
- NEW `export class Trail` (1:1, Java graphics/Trail.java L1-147: copy/width/clear/size/drawCap/draw/shorten/update; FloatSeq→number[], Angles.angleRad local, int-division semantics preserved via Math.trunc).
- Helpers: `curveMargin` (Mathf.java L624-628), lazy `bubbles()` 16-region array (Renderer.java L51/L108), `drawSoftShadow` (UnitType.java L1672-1678), `isTrailLike` guard, `floorHasSurface` (Floor.java L323-325).
- Ported 5 stub bodies 1:1 with citations: trailFade (Fx.java L43-53), payloadDeposit (L295-309; YeetData duck-typed; Draw.scl semantics via xscl/yscl), airBubble (L1156-1160), arcShieldBreak (L2818-2836; ShieldArcAbility structural duck-type), legDestroy (L2945-2958; guarded, legs unported).
- Drawf.squareShadow made region-exact ('square-shadow', Drawf.java L354-358).
- FIXED fidelity bug: local `curve()` was smoothstep; arc Mathf.curve(f, offset) is a LINEAR ramp (Mathf.java L599-605) — affects lancerLaserChargeBegin (Fx.java L2380-2389).
- NEW Effect statics (Effect.java): decal L234-247, scorch L249-256, rubble L258-263, shockwaveDust L265-289, floorDust L214-220, floorDustAngle L222-228 + DecalState list (DecalComp.java L19-26 draw: z=Layer.scorch, mixcol, alpha fade 1-curve(fin,0.98)) wired into Effect.update/render/clear; `renderDecals()` + `decalPassHooked` flag for exact renderer pass (report patch).
- Effect.shake distance falloff (Effect.java L201-208, shakeFalloff=10000) + `cameraPosition` hook.
- tsc: effects.ts CLEAN (only error project-wide is W11-A1's in-progress buildblock.ts L764 — not mine).

### Session 1 — VERIFICATION + WRAP-UP
- Verified construction set for W11-A1 (placeBlock/breakBlock/breakProp/rotateBlock/select/tapBlock/dynamicExplosion/blockExplosionSmoke/explosion/pulverize*/mine*) — all present, bodies 1:1 (numeric-literal audit + manual reads).
- Verified runtime vs Effect.java: create/add (baseRotation, followParent+Posc, color copy) ✓, render(id,color,life,lifetime,rotation,x,y,data) with Draw.z/reset/lifetime-return ✓ (matches EffectStateComp.draw exactly), update/clear ✓, at() overloads ✓. Camera-bounds culling remains a documented deviation.
- W11-A1's buildblock.ts uses Fx.placeBlock/breakBlock/colorSpark — all present; their construction animation + build beam are implemented in THEIR files (no Drawf.construct/buildBeam needed from me; noted no overlap).
- tsc: effects.ts 0 errors (only W11-A1's in-progress buildblock.ts parse error remains project-wide). eslint effects.ts: CLEAN (exit 0). Full `bun run lint` fails only on buildblock.ts L793 (not mine). No cycles introduced (graph-verified). dev.log: no effects.ts errors.
- Effects added: 5 bodies (was no-op) + Trail class + 6 Effect statics + decal system + shake falloff + 2 fidelity fixes (curve linear, squareShadow region). File: 3909 → 4360 lines.

## Remaining work
1. renderer.ts patch (orchestrator; no W11 owner): after `this.blocks.draw()` (renderer.ts ~L527): `Effect.renderDecals(); Effect.decalPassHooked = true;` and next to shakeHandler registration (~L207): `Effect.cameraPosition = () => this.camera.position;` — decals then draw at true Layer.scorch (under walls/units) and shake gets distance falloff. Until then both work in fallback mode (decals drawn first in the effects pass; shake without falloff — pre-existing behavior).
2. entities/unit.ts destroy() (no W11 owner): add `Effect.scorch(x, y, trunc(hitSize/5))` when `type.createScorch` (Java UnitComp.java L880-882) + wreck decals `<name>-wreck0..2` (Java L906-914) — exact patch in W11-A3.md report.
3. world/building.ts onDestroyed (W11-A1 owns): `if (block.createRubble && !floor().solid && !floor().isLiquid) Effect.rubble(x, y, block.size)` (Java BuildingComp.java L1521-1523); ConstructBlock destroy also calls `Fx.blockExplosionSmoke.at(tile); Effect.rubble(x, y, size)` (ConstructBlock.java L232-235).
4. CoreBlock land: `Effect.shockwaveDust(x, y, 40f + block.size*tilesize, 0.5f)` (CoreBlock.java L643) — static now available, caller patch for whoever owns core landing.
5. legDestroy stays guarded until leg units exist (body ready). Light renderer (Drawf.light) still no-op (documented wave gap).

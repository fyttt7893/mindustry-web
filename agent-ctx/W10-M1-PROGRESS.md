# W10-M1 — arc math typing fix (Mathf systemic defect)

Mission: fix `src/game/arc/util/math.ts` circular inference (Mathf implicitly `any`),
make implementations arc-exact (sin/cos/absin/clamp/curve/dst/dstm/equal/within/lerp),
then fix ALL call-site fallout surfaced by `bunx tsc --noEmit` (real bugs, surgical fixes).

Ownership: `arc/util/math.ts` + surfaced-fix call sites (NOT inputhandler.ts pickBlockAt-area [G17-R2]
or blockconfig.ts [F6-R2] — both files ended up clean anyway).

## Milestones

- m1: brief + D3-R2 finding read; progress file created. Real Java source located:
  `/home/z/mindustry-ref/arc/arc-core/src/arc/math/Mathf.java` (693 lines; no arc/util/ArcMath.java exists).
- m2: Read Java Mathf.java fully + port math.ts fully. Extracted arc-exact semantics:
  sin/cos table (L54-96, arg order (x, scl, mag) + Time-based 2-arg sin(scl,mag)),
  absin L74-80 (period 4π·scl), curve L599-616 (LINEAR, 2-arg + 3-arg), clamp L389-404
  (1-arg → [0,1]), equal/zero L522-556 (default 1e-6), dst/dst2 2-arg + 4-arg L642-660,
  dstm L663-665, within L684-691 (strict <), slope L594-596, lerp/approach/L415-432.
- m3: Inventoried all 720 `Mathf.*` usages (65 files). Missing-member / arity findings:
  `Mathf.slope` called at weather.ts:472 (member didn't exist → runtime TypeError when weather draws);
  2-arg `Mathf.absin(5,5)` at effects.ts:2303 (no 2-arg form → mag=undefined → NaN);
  1-arg `Mathf.clamp` ×14 sites (returned input UNCLAMPED); inputhandler L2730-31 sin used
  port order (scl, mag, time); payloads.ts:1862 sin already arc order (self-heals).
- m4: REWROTE math.ts L1-103 region: new `export interface MathfApi` (all members, arc
  overloads) + module-level primitives (clamp3/clamp01/lerpn/approachn) + annotated
  `export const Mathf: MathfApi`. All 43 existing members preserved (legacy constant
  names radiansDeg/degRad kept — values unchanged, arc citations documented). Added:
  PI2, slope, dstm, within, 2-arg dst/dst2, 1-arg clamp, 2-arg curve, 2-arg absin,
  1/2/3-arg sin, 1/3-arg cos, 0-arg random. Semantics corrected: absin (period 4π·scl),
  sin/cos arg order → arc (x, scl, mag), curve → LINEAR (was cosine smoothstep),
  equal/zero default epsilon 1e-4 → 1e-6 (arc FLOAT_ROUNDING_ERROR), approach → arc
  formula. Vec2/Rect/Circle/Angles/Scl/Rand untouched. Verified with a temp probe file:
  `const a: string = Mathf`, `Mathf.nope(1)`, `Mathf.clamp(1,2)` now ALL error (were silent);
  legal overloads (sin 3-arg, curve 2-arg, clamp 1-arg, absin 2-arg) pass. Probe deleted.
- m5: Call-site fix (only one needed): inputhandler.ts L2729-2732 — sin calls reordered
  to arc order `Mathf.sin(Time.time + 48, swingScl, swingMag)` (Java UnitType.java L1612-1613).
  Surgical 2-line edit far from G17-R2's pickBlockAt area (~L1878).
- m6: `bunx tsc -p tsconfig.check.json --noEmit` (fresh buildinfo) AND plain `bunx tsc --noEmit`
  (fresh buildinfo): src/ errors are ONLY in ai/types/{command-ai,builder-ai}.ts — C4b's
  in-flight AI batch-2 work (missing modules miner-ai/command-ai-stances, an
  AIController→CommandAI cast, commandPosition override arity; error set changed between
  runs as C4b landed files mid-session). NOT Mathf-related. inputhandler.ts (G17-R2's
  Block|null) and blockconfig.ts (F6-R2) are now CLEAN — those fixes landed.
  agent-ctx/tmp/*.ts scratch errors are outside src/ (other agents' probes).
- m7: `bun run lint` — CLEAN, zero findings (1 of 2 allowed runs used).

## Verification details (sites that changed behavior — all verified 1:1 vs Java)

- absin (all 3-arg sites were already arc arg order; semantics were ~25× too fast):
  inputhandler 2553/2603/2736, transport2 1097, power2 196/199, payloads 522, heat 246/833,
  defense 1342/1784/1800, dialogs-campaign 1000/1319, hud 1123/1185, unitrenderer 85/328,
  minimap 618 — all now `(sin(t/(2·scl))·mag + mag)/2`, period 4π·scl (Java timing).
- curve 3-arg → LINEAR: unitrenderer.ts:578 = LaserBulletType.java L98 `Mathf.curve(b.fin(), 0f, 0.2f)` ✓;
  minimap.ts:622 = Java MinimapRenderer L307 `Mathf.curve(Time.time % 240f, 120f, 240f)` ✓.
- 1-arg clamp now clamps to [0,1]: inputhandler 1861/1915, transport2 1071, powerblocks 506/716,
  production 451/778, turrets 1350, building 2016, soundctl 255, hud 850, unitrenderer 94/95/280,
  units.ts 135/277 — every Java counterpart uses `Mathf.clamp(x)` = [0,1].
- equal/zero default 1e-6: power.ts (PowerGraph.java L87-244 uses 1-arg zero / 2-arg equal = 1e-6),
  batch.ts:509/1612, distribution.ts:169, drawers.ts:768/774, heat.ts:767; command-ai.ts:826
  explicit `Mathf.epsilon` now equals arc FLOAT_ROUNDING_ERROR (Java via Vec2.epsilonEquals L651-653).
- sin arg order: inputhandler fixed (m5); payloads.ts:1862 verified = PayloadDeconstructor.java
  L82 `Mathf.sin(time, 20f, tilesize/2f*block.size - 3f)` (was already arc order, now computes right).
- weather.ts:472 `Mathf.slope(life)` = Weather.java L226 (was a runtime TypeError — member now exists).
- effects.ts:2303 `Mathf.absin(5, 5)` = Fx.java L1411 2-arg Time-based form (was NaN; Drawf.light
  is still a no-op hook so it was invisible — now correct for when lights land).

## Remaining work

None for this task. Follow-ups for other owners (notes, no edits made):
- drawers.ts arcAbsin/arcSin/arcCurve local helpers now duplicate the fixed central
  implementations — consolidation optional (they're arc-exact; do NOT remove blindly).
- dialogs-techtree.ts:135 local `dstm` can switch to central `Mathf.dstm` (A2's file).
- transport2.ts:879 `Mathf.random(0, data.items[i])` returns float; Java MassDriverBolt.java
  L80 uses the INT overload (inclusive). Add Math.floor() when touching that file (B3 owner).
- command-ai.ts ×3 tsc errors in flight by C4b (missing builder-ai/miner-ai modules +
  commandPosition override arity) — NOT Mathf-related.

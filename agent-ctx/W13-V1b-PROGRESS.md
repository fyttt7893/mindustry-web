# W13-V1b Progress — Erekir LIVE verification (browser, batch 2; successor of dead W13-V1)

Task: same brief as V1 — live-verify on The Onset (Erekir):
- Item #4 power node/beam-node lasers: textured beam sprite + end caps + satisfaction color
  (unsatisfied lerps toward Pal.powerLight fbd367), beam-node chain.
- Item #8 plasma bore: placement dashed lines (per-side, Pal.placing/Pal.remove) + drill-speed
  text; post-build rotating mining beams + sparks. NOTE: W13-R3-D1 fix landed — bore placement
  should now show ONLY dashed bore lines (no spurious node lasers).
- Plus: turret placement dashCircle, console errors per screen.
Deliverable: agent-ctx/W13-V1b.md + screenshots W13-V1b-*.png. NO source edits.

## Predecessor state (W13-V1, died after reaching Onset first frame)
- Screenshots 00-06b exist: menu → firstrun → erekir card → planet → onset loading → first frame
  + objectives label zoom. Grant/scan/power helper scripts in agent-ctx/W13-V1-js/ (grant.js,
  scan.js, power.js, screen.js, dump.js, cursor.js).
- Ground truth in W13-V1-PROGRESS.md: core-bastion @(276,107), camera viewpos (2405,989),
  mapArea (224,67)-(343,211), objectives chain beryllium 60 → turbine-condenser → plasma-bore →
  beam-node → core items. Evoke unit (flying, buildSpeed 1.2, mineWalls).
- Research API verified: __game.research.resolveContent(name) / unlockContent(c) / placementUnlocked(b);
  items: core.items.add(item, n) via __game.content.getByName(0,name). NEVER for-in over __game.

## Static spec (W12-R6 verified-correct list + W13-R3 D1)
- PowerNode lasers: Drawf.laser (textured 'laser'/'laser-end' 12·scale stroke + caps rot±180),
  setupColor = laserColor1 lerp laserColor2 t=(1-sat)*0.86+absin(3,0.1), a=laserOpacity 0.5,
  endpoint insets size*ts/2-1.5, z Layer.power 70 (beam-link 77). Unsatisfied → fbd367-ish.
- BeamNode (beam-node/beam-tower): drawPlace 4-dir dashLine Pal.placing + square +2.5; draw
  pulse width laserWidth+absin(7,0.05), per-dir guard, poff=ts/2, sprites power-beam/-end.
- Plasma bore: BeamDrill.drawPlace per-side dashed lines Pal.placing (found) / Pal.remove
  (none in range), len=min(j,range-1), drill-speed text + item icon; build draw = rotating
  drill-laser beams + glow (heatColor red pulse) + sparks at wall face, z Layer.power-1.
- Turret: BaseTurret.drawPlace dashCircle(x,y,range,Pal.placing).

## Milestones
- [t0] Brief + W13-V1-PROGRESS + W12-R6 + W13-R3-D1 read; R3-D1 fix confirmed in tree
  (production.ts L1021-1029 guard). Dev server healthy (200). Scripts reused from W13-V1-js.

- [t1] Browser session w13v1b (1280x720): boot → Play → Campaign → first-run card Erekir → OK(640,680)
  → planet view (Launch @640,687) → Launch → THE ONSET LOADED. state: sector erekir-10, 512x512,
  attackMode, waveTimer=false, camera (2405,989)=viewpos, player evoke (canBuild, bs 1.2, mineWalls),
  core-bastion @(276,107) [world 2212,860], mapArea [224,67,89,79], 20 objectives.
  Objectives banner visible top-left ("Obtain 0/60 beryllium" per VLM). Shots 00-05.
- [t2] GRANT OK (grant.js): turbine-condenser/plasma-bore/beam-node/beam-tower/breach/duct
  unlocked+placeable; core beryllium 600, oxide/silicon/graphite/tungsten 100 each.
- [t3] Map recon: steam vent 3x3 @(288-290,115-117); beryllium ore walls (block yellow-stone-wall +
  overlay ore-wall-beryllium) diagonal vein (290,105)→(294,110) + vertical (298,113)→(300,118);
  big open area x285-298 y105-120; static walls block most else. Enemy base (team 3) far south
  y168-184 (out of initial mapArea). Sizes runtime: beam-node 1/r10, beam-tower 3/r23,
  turbine-condenser 3, plasma-bore 2/r5/tier3, breach 3/r190.
- PLAN (all on screen, visible region ~x281-320,y112-134):
  bore 2x2 @(293,113) rot0 [mines (298,113)/(298,114)]; beam-node A2 @(294,119) [up→bore dst5];
  beam-node B2 @(299,119) [left→A2 dst5]; beam-node C @(289,119) [right→A2 dst5 through wall-gap
  (293,119); up→turbine dst2]; turbine-condenser 3x3 @(288,115) on vent. Unsatisfied shot BEFORE
  turbine (sat 0 → warm laserColor2 lerp), satisfied shot after. Invalid bore hover @(286,118)
  (no ore within range-5 → Pal.remove). Breach hover @(294,116) for dashCircle r190.
  Screen coords: bore(412,684) A2(444,492) B2(604,492) C(284,492) turbine(252,620) invalid(156,508).

## INCIDENTS
- [i1 @t4] Tab crashed → about:blank + daemon "Resource temporarily unavailable". dmesg: OOM killer
  killed next-server (pid 18854, 1.58GB rss) during a memory storm (lint + stale w13d1 browser + mine).
  Dev server died; RESTARTED it (bun run dev, recovery — precedent W11/W12 orchestrator restarts).
- [i2 @t5] Second tab crash right after clicking the production category (picker icon build = memory
  spike; 3683/4041MB used). Stale w13d1 daemon+browser killed earlier to free ~380MB. Lesson: keep
  evals small, avoid repeated full-scene dumps, act fast.
- Viewport gotcha: relaunched browser defaults to a DIFFERENT viewport (menu shifted ~71px) — ALWAYS
  `set viewport 1280 720` after a browser relaunch. A stray click during the shifted phase opened
  Database→Schematics (dimmed menu, submenu clicks dead until Back@532,680).

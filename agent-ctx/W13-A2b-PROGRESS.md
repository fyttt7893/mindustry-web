# W13-A2b — turret finish (successor of W13-A2) — PROGRESS

Task: fix track, NO browser. Ownership: src/game/mindustry/world/blocks/turrets.ts
ONLY (predecessor also owned effects.ts — spot-checks only, no changes expected).

Predecessor W13-A2 landed (per W13-A2-PROGRESS.md): Unit A T10 sounds
(TurretSoundLoop/shouldActiveSound/shootSoundVolume), Unit B T11 coolant chance
fixes, Unit C DrawParts rigs (13 rigs + HaloPart) + DrawTurret.java 1:1 draw
rewrite (body=find(name), queued z layers, per-barrel recoils, shoot patterns,
progressValue). tsc clean, bun canary OK. Died before lint + final report +
fresh-eyes verify.

My remaining fix list (from W13-R1.md + W12-SHARED-BRIEF W13 batch-2 row):
- H1  verify predecessor's body-region fix (find(name) not -preview composite);
      titan/afflict no-barrel/blades resolved by rigs — CONFIRM rationale
      corrected per R1 pixel evidence (outline rim + missing parts, NOT baked base).
- H2  parallax tractor beam: queueZDraw(Layer.bullet) in turrets.ts (mine);
      renderer.ts `flushStaticZ(Layer.bullet)` before units.drawBullets →
      REPORT PATCH (orchestrator file).
- M1  z-map confirm: base inline (ambient Layer.block), shadow 49.5
      (Layer.turret−0.5), outline 49.99 (turret−0.01), body/liquid/top/parts 50
      (Layer.turret), heat 50.1 (Layer.turretHeat).
- M2  lancer charge sequence: firstShotDelay 40 pause + chargeSound
      ('chargeLancer') + chargeEffect FX at barrel; charging()/shouldTurn()/
      charge ramp 1/delay (Turret.java L527/L665-667/L711-713/L749-771).
- M3  parallax beamParallax loop sound (TractorBeamTurret.java L112-114 —
      global single-voice loop, volume 0.9).
- M4  verify DrawParts rig params vs DrawTurret.java L90-119
      (set(warmup,1−progress,1−progress,heat,curRecoil,charge,rx,ry,rot) +
      setRecoil(curRecoils[idx])).
- L1  parallax impulse magnitude cap min(dist, limit) (arc Vec2.limit).
- L2  parallax shootCone default 6 (TractorBeamTurret.java L23) — via
      TractorBeamTurretStats default in turrets.ts (blocks.ts not mine).
- L4  meltdown AmmoData hitColor + timescaleDamage keys (AmmoDataExtra) —
      turrets.ts mapping; def values live in blocks.ts → report patch note.
- L5  liquid fill alpha forced to 1 (DrawTurret.java L129 write(Tmp.c1).a(1)).
- NOT mine: W13-R3 D2 DrillBuild.drawSelect (W13-F1 owns production.ts);
      H3 ammo bar (already applied by orchestrator); M2's blocks-def
      chargeEffect key if needed → keep key additions inside turrets.ts
      (AmmoDataExtra lives here).

Ground rules: tsc after each unit, lint ONCE total, Java citations, progress
after every unit, consolidated final report agent-ctx/W13-A2.md (mine +
predecessor's units).

## Milestones
- [BOOT] Read W12-SHARED-BRIEF (W13 batch-2), W13-A2-PROGRESS, W13-R1.
  Progress file created. Full turrets.ts read.
- [AUDIT] Static audit done (Java refs: Turret.java L490-535/640-830,
  ShootPattern.java + all 6 subclasses, DrawTurret.java (full),
  TractorBeamTurret.java (full), SoundControl.java L357-460, MultiEffect.java,
  Blocks.java lancer L3561-3600 + meltdown L4315-4349, RegionPart.java (full),
  port: blockrenderer queueZDraw/flushStaticZ, renderer draw order L558-584,
  layer.ts, weather.ts updateSoundLoops, audio.ts, blocks-def.ts, blocks.ts):
  * H1 predecessor fix CONFIRMED landed + atlas-verified by me: every turret
    plain region exists EXCEPT salvo/disperse/lustre/scathe/smite/malign (all
    6 have rigs) — the non-rig `-preview` body fallback is inert for vanilla
    but NOT Java-exact (Java never draws preview as body) → will remove.
    R1's "titan/afflict have NO -preview" claim is WRONG per my atlas scan
    (titan-preview + afflict-preview DO exist) — but harmless: the code fix is
    identical either way. Part region scan (mirror -r/-l expansion + -heat):
    84/87 present; the 3 missing heat regions (scathe-missile-heat,
    smite-front-heat, smite-back-heat) are absent in Java too (heat.found()
    false) → no defect.
  * M1 z-map CONFIRMED landed: base inline, shadow queued 49.5, outline
    49.99 inside the z=50 callback, body/liquid/top/parts 50, block heat
    queued 50.1. NEW cross-file finding: TURRET PART heat (RegionPart
    drawfAdditive → drawparts heatGlowQueue) flushes at unitrenderer
    drawGround END — z=50.1 glows paint OVER ground units (Java: under) →
    report patch (flush-split needed; drawparts.ts/unitrenderer.ts not mine).
  * M4 params CONFIRMED: partParams.set(warmup, 1−progress, 1−progress, heat,
    curRecoil, charge, rx, ry, rotation) + per-part setRecoil(curRecoils[idx])
    = DrawTurret.java L101/L104 verbatim; PartParams.set signature matches;
    rigs spot-verified vs Blocks.java (duo/salvo/sublimate/titan/scathe
    verbatim; RegionPart.load mirror -r/-l + unsuffixed -heat = Java).
  * M2 spec: delays = firstShotDelay + shotDelay·i passed by ALL Java patterns
    (base/Alternate/Barrel/Spread/Helix/Summon/Multi sums child delays).
    Vanilla users: lancer firstShot 40, scatter 5, swarmer 5, salvo 3.
    charging()=queuedBullets>0 && firstShotDelay>0 (L711-713); charge ramp
    1/firstShotDelay (L527); shouldTurn gated on moveWhileCharging (L665-667,
    default TRUE); handleReload gate reloadWhileCharging (L717, default TRUE);
    shoot(): chargeSound.at(bx,by,randPitch) + type.chargeEffect.at(bx,by,rot)
    at BLOCK shootX/shootY (L745-752); delayed bullet = Time.run(delay) with
    barrelCounter swap hack (L756-771). lancer chargeEffect = MultiEffect(
    lancerLaserCharge, lancerLaserChargeBegin) (Blocks.java L3587) — port has
    both Effects; MultiEffect = fire all children at same pos (MultiEffect.java
    L18-24). chargeSound 'chargeLancer' IS in blocks.ts def (L3800) +
    blocks-def TurretBlock L2282; manifest has chargeLancer.ogg ✓.
  * M3 spec: TractorBeamTurret.java L112-114 control.sound.loop inside the
    LOOK-AT gate (not cone-gated); SoundControl ONE voice per sound, per-frame
    falloff-scaled volume accumulation + weighted pos, fade lerpDelta 0.11,
    stop <= 0.001, ambientvol setting folded (SoundControl.java L357-460).
    Port data present: blocks-def TractorBeamTurretBlock L2430-2431
    shootSound 'beamParallax'/0.9 (class defaults — R1's "def sets neither"
    was about blocks.ts, missed the class default). manifest beamParallax.ogg ✓.
    Driver: singleton map ticked from TractorBeamTurretBuild.updateTile
    (stamp-guarded), ResetEvent/WorldLoadEvent stop (weather.ts pattern),
    onRemoved hard-stop (documented deviation: no fade on removal).
  * L1 fix: impulse magnitude = min(dist, limit) (arc Vec2.limit caps).
  * L2 NO FIX NEEDED: TractorBeamTurretBlock.shootCone = 6 class default
    (blocks-def L2421) is what the getter reads — R1's finding was stale.
  * L4: AmmoData (blocks-def) ALREADY has timescaleDamage (L166) — only the
    bulletFromAmmoData mapping is missing (mine); hitColor/chargeEffect keys
    live in my AmmoDataExtra view + mapping, def values (meltdown hitColor
    'ffb98b'/timescaleDamage true — Blocks.java L4334/L4337; lancer
    chargeEffect list) = report patches (blocks.ts + blocks-def AmmoData).
  * L5 CONFIRMED landed by predecessor (tmpLiquidColor.setc().aof(1)).
- [UNIT 1 — M2 lancer charge + shot delays] LANDED (turrets.ts only):
  * runShootPattern emit signature now (x, y, rot, delay) — delay =
    firstShotDelay + shotDelay·i for EVERY pattern (Java verbatim), ShootMulti
    sums source+dest delays (ShootMulti.java L40-44).
  * shoot(): charge branch — chargeSound (volume 1, random pitch) + all
    chargeEffect names (MultiEffect children) at block shootX/shootY muzzle
    (Turret.java L745-752); delayed bullets via Time.run(delay) with the
    barrelCounter swap hack (L756-771); queuedBullets++ at queue time.
  * charging() = queuedBullets>0 && firstShotDelay>0 (L711-713); charge ramp
    1/firstShotDelay (L527, was hardcoded 1/10); shouldTurn gated on
    moveWhileCharging ?? true (L665-667); handleReload gate
    reloadWhileCharging ?? true (L715-722, inert for vanilla — default true).
  * TurretStats: +chargeSound, +reloadWhileCharging (moveWhileCharging already
    existed — found + fixed my own duplicate-identifier slip before tsc pass).
  * AmmoDataExtra: +hitColor/+timescaleDamage/+chargeEffect(string|string[])
    + bulletFromAmmoData mapping (timescaleDamage only on ContinuousBulletType;
    hitColor = setHex; chargeEffect list → chargeEffectList WeakMap side
    table + type.chargeEffect = first name; chargeEffectsOf() helper).
    NOTE: def VALUES (lancer chargeEffect list, meltdown hitColor/timescale)
    are report patches — blocks.ts/blocks-def.ts are NOT my files.
- [UNIT 2 — H1 finish + H2 + M3 + L1] LANDED (turrets.ts only):
  * H1 finish: non-rig body fallback `?? find(-preview)` REMOVED — body is
    always find(name) (Java DrawTurret L123-125 never draws the preview as
    body; atlas-verified every non-rig turret has a plain region, so inert
    for vanilla but now Java-exact).
  * H2: parallax beam wrapped in queueZDraw(Layer.bullet, ...) (was inline
    Draw.z no-op → tile-order overdraw). renderer.ts one-liner is a REPORT
    PATCH (flushStaticZ(Layer.bullet + 0.01) before units.drawBullets —
    flushStaticZ is strictly z<upTo so exact-100 entries need +0.01).
  * M3: GlobalVoiceLoop singleton map (SoundControl.java L363-460 1:1:
    falloff-scaled volume accumulation clamped 1, weighted-position pan,
    lerpDelta 0.11 fade, start >0.01, stop <=0.001, ambientvol folded, pause
    skip) — request() from the parallax look-at gate (NOT cone-gated),
    tickTractorBeamLoops() once/frame from updateTile (Time.timeRaw stamp),
    stop on ResetEvent/WorldLoadEvent (weather.ts pattern) + onRemoved
    hard-stop (documented deviation: no ~15-tick fade on removal).
  * L1: impulse magnitude = min(dist, limit) (arc Vec2.limit caps).
- [VERIFY] tsc: 0 errors in src/ (agent-ctx/skills excluded per brief; a
  transient production.ts ShockwaveTowerBlock error seen mid-run belonged to
  concurrent W13-F1 and is gone). bun canary (tmp/w13a2b-graph-test.ts):
  13 rigs + meltdown hitColor #ffb98bff + timescaleDamage=true + lancer
  chargeEffect MultiEffect list + launcher graph boot — ALL PASS.
- [LINT] `bun run lint` ONCE: EXIT 0, zero findings.
- [REPORT] Consolidated final report written: agent-ctx/W13-A2.md
  (predecessor Units A/B/C + my Units 1/2 + report patches P1-P5:
  P1 renderer.ts flushStaticZ(Layer.bullet+0.01) before units.drawBullets;
  P2 blocks-def AmmoData hitColor/chargeEffect keys + blocks.ts lancer
  chargeEffect list + meltdown hitColor/timescaleDamage; P3 drawparts
  turretHeatLayer type widening (predecessor note); P4 NEW drawparts/
  unitrenderer part-heat flush split (z=50.1 glows flush after ground units);
  P5 = H3 already applied. Documented deviations + open live-verify list
  included).
- [DONE] All tasks complete: tsc clean (src/), lint EXIT 0 (one run), canary
  green, progress + final report written. Task W13-A2b closed.

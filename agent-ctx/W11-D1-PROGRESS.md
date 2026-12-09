# W11-D1 PROGRESS — FX inventory audit (REPORT ONLY)

## Task
Build the authoritative missing-effects inventory (user complaint #3: "大量特效没做")
for successors W11-A3/A4 and batch-2 agents. Also audit the Effect RUNTIME itself
(entities/effects.ts) vs mindustry/entities/Effect.java.

## Ownership
- READ ONLY: no source edits anywhere. Output: agent-ctx/W11-D1.md (~100 lines).

## Plan
1. Enumerate Java `Fx.*` usage in mindustry core src (world/blocks, entities, game, UI).
2. Read Java Fx.java for effect definitions + line numbers.
3. Parse our port src/game/mindustry/entities/effects.ts for implemented names.
4. Diff → prioritized table (P0/P1/P2, cap ~100 rows).
5. Runtime audit: Effect.java lifecycle vs TS port (follow, layering, rotation/data,
   removal conditions).

## Milestones
- [t0] Progress file created. Starting Java Fx.* usage enumeration.
- [t1] /home/z/mindustry-ref was NOT populated (5 files only); recovered full v159.7 source
  from git clone /tmp/mindustry-ref-clone (`git archive HEAD core/src/mindustry` → /tmp/mind-full,
  807 files, tag v159.7 verified). NOTE for successors: use /tmp/mind-full or re-extract from the clone.
- [t2] Enumerated: Java Fx.java = 265 effect defs (line numbers extracted to /tmp/fx-defs.txt);
  port effects.ts = 266 defs (all 265 Java names present + squareWaveEffect port-only).
  → The gap is NOT definitions. Gaps = call sites (turrets/statuses/etc.), 5 null stubs,
  9 missing effect combinators, decal subsystem, runtime approximations.
- [t3] Call-site audit done: bullets (hit/despawn/trail/laser) WIRED via onBulletEffect→apply.ts
  bridge; unit weapons WIRED (fireWeaponEffect); production/power/heat/defense craft/generate/
  update effects WIRED via runEffect→behavior-bridge→effects.ts registerEffectRunner.
  NOT WIRED: turret bullet() muzzle FX (shootEffect/smokeEffect/ammoUseEffect/charge),
  status-effect particles (updateStatuses has TODO), itemTransfer on deposit, payloadReceive/
  unitAssemble, core-land sequence, rubble/scorch decals, regenSuppress*, drillEffect field
  ignored (production.ts L256 hardcodes 'mine').
- [t4] Runtime audit done (Effect.java vs effects.ts): follow-offset lost (snap-to-parent),
  per-effect layer ignored (single render pass), shake falloff missing, camera/clip culling
  absent, decals absent, startDelay/lifetime-mutation/init parity OK.
- [t5] Wrote final report agent-ctx/W11-D1.md. DONE.

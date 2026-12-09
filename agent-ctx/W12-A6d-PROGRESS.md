# W12-A6d progress — planets: attackSectors + R2 leftover fixes + browser verify

Task (round-6 #7, batch 4): model the 45 serpulo attackSectors (generateEnemyBase) in
dialogs-campaign.ts (owned this batch), apply R2's remaining small fixes (R8 sectorTop
description, R9 single-click launch, R10 sectorTop x/y restore, R11 drawArcLine normal),
check W12-R1's largeIcon note for planet-view lock/warning icons, tsc + static sanity,
browser verify both planets vs D1's pre-fix shots.

Files owned: graphics/planet3d.ts, arc/graphics/camera3d.ts, ui/dialogs-campaign.ts.

## Milestones

- [17:00] Session start. Read W12-SHARED-BRIEF.md (batch 4 addendum) + W12-R2.md fully.
  Orchestrator already applied: R1 (Mat3D idt), R2 (mulRgb), R3 (MAP_COLORS), R4 (saltFlats),
  R7 (fallenVessel), R6 (randomDirection). Remaining for me: R5 (attackSectors), R8, R9, R10,
  R11, R1(largeIcon note from W12-R1.md).

- [17:10] DISCOVERY: predecessor W12-A6c (batch 3) did NOT die before editing — its
  W12-A6c-PROGRESS.md (final log entry "17:20 Edits landed") shows dialogs-campaign.ts edits
  COMPLETED + tsc clean, but no final report + no browser verify. Current dialogs-campaign.ts
  verified to contain all of it. I verified each claim against Java myself:
  * R5 attackSectors: SERPULO_ATTACK_SECTORS = exactly the 45 ids in
    /mindustry-ref/mindustry/core/assets/planets/serpulo.json ✓; CampaignSector.generateEnemyBase
    (Planet.getData Planet.java L478-488) ✓; hasEnemyBase() == Java Sector.java L144-146
    ((generateEnemyBase && preset==null) || (preset!=null && captureWave==0)) ✓.
  * A6c REVERTED orchestrator's R2-R4/R7 — and A6c is RIGHT (I re-derived):
    - SectorPresets.java L32-34: saltFlats = difficulty 5 ONLY, NO captureWave → attack
      preset (red) in vanilla; json remaps ctor 101→98. Port: 98/difficulty 5/no captureWave ✓.
    - SectorSubmissions.java L85-90: fallenVessel ctor sector=-1 BUT serpulo.json presets map
      has fallenVessel:95 (SectorPreset.initialize remap) → sector 95, captureWave 70,
      requireUnlock false ✓ (R2-R7 was wrong to delete).
  * R8 (no description line in sectorTop) ✓ matches Java updateSelected L1284-1354.
  * R9 (double-tap to launch, ClickListener getTapCount()===2) ✓ Java L630-644.
  * R10 (sectorTop center x/y stored + restored after pack) ✓ Java L1195/L1350-1352.
  * largeIcon (W12-R1 MED): font.ensureGlyphs(String.fromCharCode(code)) before getGlyph ✓.
  * Mesher wiring re-verified: serpulo.meshLoader = HexMesh3D(serpuloMesher(() => serpulo.sectors))
    — reads the LIVE sectors array; registerSectors (from ensureSolarSystem → attachNode) runs
    before any draw → ensureMeshes builds the mesh AFTER CampaignSectors registered →
    getEmissiveColor/getBlock see hasEnemyBase → red crux glow + metalFloor structures.
    getEmissiveColor/getBlock bodies byte-diffed vs SerpuloPlanetGenerator L130-235 ✓
    (crux f25555→(0.949,0.333,0.333), sharded ffd37f, basePos, metalDstScl 0.25, freqs).
  * renderSectors color chain vs Java PlanetDialog L451-500 ✓ — on fresh save attack sectors
    are NOT canSelect (Java canSelect L414-435 → allowLanding requires near-base) → shadow
    fill, red comes from the surface emissive (exactly vanilla fresh-save behavior).
  * renderProjections icon chain fresh-save subset ✓ (GZ icon white; lock on frozenForest/
    aegis only = PRESET_TECH_PARENTS — matches Java's techNode-parent-unlocked gating).

- [17:25] My edits (planet3d.ts, 2 parity fixes — everything else was already landed):
  1. R11: drawArcLine plane normal → Java (b−avg)×(avg−a) = crs3(p1−p2) (was negated;
     symmetric ribbon, byte-parity only). Planet.java L677.
  2. R12: Universe.update int-step (Universe.java L70-86): secondCounter accumulates
     Time.delta/60, seconds += trunc, %=1, save at seconds%10===1 (was float accumulation
     + save every 300 frames).
  tsc: src/ CLEAN (only pre-existing agent-ctx/*.ts + skills/image-edit script errors).

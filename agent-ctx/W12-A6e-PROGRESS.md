# W12-A6e PROGRESS — planets finish (4th-attempt successor to A6b/A6c/A6d)

## Scope (batch 5)
- Owns: ui/dialogs-campaign.ts, graphics/planet3d.ts, arc/graphics/camera3d.ts
- Mat3D rotate idt() fix + color fixes (mulRgb/MAP_COLORS/randomDirection) ALREADY LANDED by orchestrator (verified by R9 milestone 1: camera3d idt OK, mulRgb 3 call sites OK, MAP_COLORS 33/33 OK).

## Task list
1. R2-R5: 45 attackSectors → generateEnemyBase modeling; hasEnemyBase() = preset==null ? list.has(id) : captureWave===0 (Sector.java L144-146, Planet.getData L478-488). Wire into sector rendering (red/emissive enemy).
2. F3 P1/D5: PlanetDialog shouldPause=true 3-line patch (F3.md exact) into dialogs-campaign.ts.
3. R2-R8 (sectorTop description extra line) + R2-R9 (single-click launch vs Java double-tap) if unfixed.
4. R9 finding: percentStat() ternary INVERTED vs Java Difficulty.percentStat/percentStatNeg L40-45 — tooltip colors red/green swapped. Fix.
5. tsc after each unit; browser at END (short): both planets render vs D1 pre-fix shots, drag/zoom/clamps, red attack sector on Serpulo, GZ select. Screenshots W12-A6e-*.png + console errors. QUIT browser after.

## Milestones
- [start] Brief + R2 report + F3 report + R9 progress read. Starting recon of dialogs-campaign.ts / planet3d.ts / camera3d.ts.
- [recon] DISCOVERY: predecessors landed far more than the brief assumed —
  A6c (batch 3, dialogs-campaign.ts): R5 attackSectors FULLY implemented
  (SERPULO_ATTACK_SECTORS 45 ids — verified byte-exact vs serpulo.json via
  script; CampaignSector.generateEnemyBase; Java-exact hasEnemyBase),
  R8 description-line removal, R9 double-tap (ClickListener getTapCount()===2,
  arc 0.4s interval verified in element.ts L168-199), R10 sectorTop x/y
  restore, largeIcon ensureGlyphs, launch-button chain, R4/R7 reverts.
  A6d (batch 4, planet3d.ts): R11 drawArcLine normal, R12 Universe int-step.
  A6d re-verified A6c's R4/R7 reverts against Java (saltFlats = attack preset
  difficulty 5, NO captureWave — SectorPresets.java L32-34; fallenVessel json
  remap → sector 95). I independently re-verified all of the above:
  * attackSectors list 45/45 EXACT vs /mindustry-ref .../planets/serpulo.json ✓
  * Planet.java getData L478-488 (sectors.get(i).generateEnemyBase = true) ✓
  * Sector.java hasEnemyBase L144-146 ✓ (fresh-save subset)
  * SectorPresets.java full read: all difficulties + captureWaves match the
    port tables; cruxscape = sector 54 (port already correct), geothermal-
    Stronghold 264 ✓; SectorSubmissions hidden presets (requireUnlock=false,
    captureWave 0 → generateEnemyBase) are inert fresh-save → modeled as
    generateEnemyBase only ✓ (matches A6c's note).
  * renderSectors wiring: fresh-save attack sectors are NOT canSelect → shadow
    fill branch + red crux EMISSIVE via serpuloMesher getEmissiveColor/
    getBlock (both consult sector.hasEnemyBase()) + metalFloor structures —
    exactly vanilla fresh-save look. Mesh built lazily (ensureMeshes at draw)
    AFTER registerSectors (ensureSolarSystem at dialog show) ✓.
  * camera3d rotate() idt() (R1) confirmed present ✓.
- [edits] My 3 fixes (everything else was already landed):
  1. F3 P1/D5 PlanetDialog shouldPause: State import + wasPaused field +
     shown/hidden listeners (Java PlanetDialog.java L83 + BaseDialog.java
     L27-39; same shape as dialogs-techtree.ts D2).
  2. R9 finding: percentStat() split into Java-exact percentStat (positive →
     red [negstat]) / percentStatNeg (positive → green [stat]) — Difficulty.java
     L40-47; call sites enemyHealth/enemySpawn → percentStat, waveTime →
     percentStatNeg (old unified ternary + bool args produced BOTH colors
     swapped: hard +25% enemy HP showed green, +100% wave time showed red).
  3. R9 milestone-1 finding: ArcRand.randomDirection y/z component mapping —
     Vec3.java setFromSpherical L154-162: x=cosθ·sinφ, y=sinθ·sinφ, z=cosφ
     (port had y=cosφ, z=sinθ·sinφ → asteroid piece positions off vs vanilla).
  Note: no cruxscape fix needed — SERPULO_PRESETS already has 54:cruxscape
  (my earlier read of "254:cruxscape" was a line-number prefix misread).
- [tsc] bunx tsc --noEmit: src/ CLEAN (only pre-existing agent-ctx/*.ts +
  skills/image-edit errors remain, zero src/ matches).

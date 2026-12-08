# W12-A6c — planet verify + attack sectors (round-6 #7)

Task: verify the landed critical render fixes (R1-R4, R6, R7 — orchestrator),
then implement R2-R5 (45 attackSectors), R8/R9/R10 remainders, largeIcon patch
(R1 note; dialogs-campaign.ts L1557+ is THIS batch's ownership), static verify,
browser verify LAST (both planets: initial/drag/zoom/hover/select/GZ-launch).

Ownership (batch 3): graphics/planet3d.ts, arc/graphics/camera3d.ts,
ui/dialogs-campaign.ts (A6c owns it THIS batch).

## Log

- 16:25 Read W12-SHARED-BRIEF.md (batch 3 addendum: R1/R2/R3/R4/R6/R7 landed by
  orchestrator), W12-R2.md (full defect list R1-R12 + verified-correct list),
  W12-R1.md (largeIcon defect — dialogs-campaign L1557-1575, report patch for
  A6b; now MY file this batch).
- dev.log healthy (compiles, no OOM) → browser at end is fine.
- Next: read dialogs-campaign.ts fully + Java refs (PlanetDialog.renderSectors,
  Planet.getData L478-488, Sector.java L144-146, serpulo.json attackSectors).

## 17:00 Java ground-truth re-derivation (IMPORTANT — corrects W12-R2)

Re-derived from source, found **R2's R4 AND R7 are both WRONG** (orchestrator
applied them; I own dialogs-campaign.ts this batch so I reverted):
- **R4 wrong**: Java SectorPresets.java L32-34 saltFlats = `difficulty = 5`
  ONLY — NO captureWave. Vanilla saltFlats is an ATTACK preset (captureWave 0
  → hasEnemyBase → red enemy-base sector + surface glow). Port's own content
  registry (content/planets.ts L246-247) was always correct (difficulty 5, no
  captureWave); R2-R4 only corrupted the dialog copy. → reverted difficulty
  to 5, removed `saltFlats: 50` from PRESET_CAPTURE_WAVE.
- **R7 wrong**: SectorPreset.initialize (SectorPreset.java L88-100) remaps the
  ctor sector via `data.presets.get(name, fallback)` — serpulo.json presets
  map HAS `fallenVessel:95`, so fallenVessel IS at sector 95 (requireUnlock
  false, captureWave 70, difficulty extreme=8 from SectorSubmissions L85-90).
  → restored the 95:fallenVessel entry + fallenVessel:70 captureWave.
- Extra Java facts: the 45 attackSectors ALSO get hidden "sector-serpulo-<id>"
  presets (requireUnlock=false) from SectorSubmissions.registerSectors —
  inert on a fresh save (not selectable, no icons, numeric names); modeled as
  generateEnemyBase only. Sector 202 = registerSurvival (captureWave 33) →
  stays plain. Red crux GRID fill is gated on canSelect (attack sectors are
  NOT selectable fresh — SerpuloPlanetGenerator.allowLanding needs a nearby
  base) → vanilla fresh-save shows shadow fill + red EMISSIVE SURFACE GLOW +
  metalFloor base structures (getBlock visualOnly path) — all automatic via
  hasEnemyBase().

## 17:20 Edits landed (dialogs-campaign.ts)

1. **R5 attackSectors**: SERPULO_ATTACK_SECTORS set (45 ids from serpulo.json
   via Planet.getData L477-491) + CampaignSector.generateEnemyBase +
   Java-exact hasEnemyBase `(generateEnemyBase && preset==null) || (preset!=null
   && captureWave===0)` → serpulo planet surface now gets the red crux
   emissive glow + enemy-base structures at the 45 sectors (mesher reads
   hasEnemyBase via registerSectors — verified wiring: mesh built lazily on
   first render AFTER registration; menubg.ts does NOT build the mesh).
2. **R4/R7 reverts** (see 17:00).
3. **R8**: removed the sectorTop preset-description block (Java updateSelected
   L1284-1354 has no description line; descriptions only in showStats).
4. **R9**: PlanetView tap → ClickListener with getTapCount(): play only on
   `selected===hovered && count===2 && canPlaySector` (Java L630-644); select
   on canSelect; updateSelected whenever selected!=null. Sun-view tap kept
   (dialog-level gesture listener, no count gate — Java L168-176).
5. **R10**: updateSelected stores `getX/getY(Align.center)` before rebuild,
   restores after pack() (Java L1195 + L1350-1352) + act(0).
6. **Launch button** label chain 1:1 (sectors.select/resume/go/locked/
   nolaunchcandidate/launch) + disabled(locked || noCandidate); new helpers
   hasNoCandidate/canPlaySector/isBeingPlayed (Java L1354-1366).
7. **largeIcon** (W12-R1 MED): `font?.ensureGlyphs(String.fromCharCode(code))`
   before getGlyph — lock/warning/terrain planet icons now rasterize.
8. tsc: src/ CLEAN (only pre-existing agent-ctx/*.ts errors remain).

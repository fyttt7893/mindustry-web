# W11-A6d Progress — planet finish (batch 4, final slice)

## Task summary
- Apply W11-R6 remaining defects: D2 (canSelect hasBase clause), D3 (erekir campaignRuleDefaults
  fog/rtsAI), D4 (asteroid RNG order), LOW items D5 (uiAlpha=1 on show) + D6/D7 (hover guards),
  D10 (per-frame alloc cluster → module-scratch like Java Tmp).
- D1 (Simplex int32) already applied by orchestrator.
- Then M4 browser verification session `w11a6d` (≤20 actions): (a) planet renders terrain+atmo+grid,
  (b) horiz drag rotates, (c) vertical drag sign, (d) zoom .5..2, (e) hover label+highlight,
  (f) sun view + planet switch, (g) launch The Onset w/ fog ON, (h) zero console errors.

## Ownership (batch 4)
- src/game/mindustry/graphics/planet3d.ts
- src/game/arc/graphics/camera3d.ts
- src/game/mindustry/ui/dialogs-campaign.ts
- Browser: YES, short sessions, quit after.

## Milestones
- [x] M0: brief + predecessors + R6 read
- [ ] M1: apply D2/D3/D4 + LOW (D5/D6/D7) + perf D10
- [ ] M2: tsc + browser session w11a6d
- [ ] M3: fix anything broken + re-verify (max 1 short session)
- [ ] M4: final report agent-ctx/W11-A6d.md

## Log

### [M0] read brief (incl. batch-4 addendum), A6/A6b/A6c progress, W11-R6 report.
- A6c fixed: shader preprocessor (ESSL precision) + SunMesh black screen. Both intact per batch-4 addendum.
- Orchestrator applied R6-D1 (Simplex int32). My job: D2, D3, D4, D5, D6, D7, D10 + browser M4.

### [M1] ALL R6 patches applied — tsc clean (src/), lint exit 0 (1 of 2 used)
- **D2** dialogs-campaign.ts: removed PRESET_TECH_PARENTS-based selectablePresets addition
  (ctor loop now alwaysUnlocked-only; Java PlanetDialog.java L429-432 requires the parent
  SectorPreset's sector hasBase()). Comments updated; PRESET_TECH_PARENTS still used for
  locked-display/lock icons.
- **D3** loadCampaignRules: defaults now planet-conditional — fog/rtsAI true for erekir
  (Planets.java L85-87 campaignRuleDefaults via Planet.applyDefaultRules L308-310). Verified
  launch flow: ruleSetter sets fog=true then applyCampaignRules stomped it false before.
- **D4** planet3d.ts makeAsteroid: piece radius drawn FIRST, then direction, then length
  (Java Planets.java L197-205 arg-eval order).
- **D5** show(): uiAlpha = 1 (Java show() L262 sets 0 but shown-listener setup() L617 sets 1
  before first frame — no fade-in).
- **D6** hover label: planetLaunch → gray cancel icon; otherwise getLockedText port
  (PlanetGenerator.java L46-48 + SerpuloPlanetGenerator L113-124 with near().hasBase check —
  dead branch on fresh saves, noted). Added getUnicodeStr import.
- **D7** dropped `hovered !== selected` guard on hover fill/borders (Java L487-491 has none).
- **D10 perf** (~100 allocs/frame → 0):
  - camera3d.ts: module scratches MUL/INV/ROT/TRANS (Mat3D/Float32Array) + LOOK_DIR/VEX/VEY/VEZ
    (setToLookAt basis) + static FRUSTUM_ROWS (updateFrustum). All single-use non-reentrant.
  - planet3d.ts: AtmosphereShader u_rcampos → TMP_V31 (Shaders.java L96); getLightNormal →
    TMP_V31 (Planet.java L345-347); MatMesh3D static tmp (MatMesh.java L11); render() skybox
    lastPos → TMP_V31 (PlanetRenderer.java L90); drawArcLine → TMP_C3 (L187); drawArc passes
    Pal.accent directly (L190-192).
  - dialogs-campaign.ts renderSectors/renderProjections: TMP_C_SECTOR/TMP_C_DEST scratch
    colors (was ~700 Color allocs/frame on erekir grid).

### [M2] browser session w11a6d — in progress

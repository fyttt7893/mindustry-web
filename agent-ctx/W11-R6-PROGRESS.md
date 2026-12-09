# W11-R6 Progress — REVIEW of 3D planet rewrite (complaints #5, #6)

## Task summary
REPORT ONLY (no source edits). Independent 1:1 review of W11-A6b's landed rewrite:
1. `src/game/mindustry/arc/graphics/camera3d.ts` (451L) vs Arc Camera3D.java + Mat3D.java + Vec3.rotate semantics
2. `src/game/mindustry/graphics/planet3d.ts` (~2840L) vs PlanetRenderer/meshes/generators/Shaders/Planet
3. `src/game/mindustry/ui/dialogs-campaign.ts` (~1536L) vs PlanetDialog.java (drag math, zoom, hover, launch predicates, Erekir ruleSetter)
Focus: sign conventions, y-flips, seeds/constants, per-frame allocs, GL state leaks (depth mask/blend/cull).
Ground truth: W11-SHARED-BRIEF.md (batch 3), W11-A6-PROGRESS.md t1, W11-D4.md.

## Ownership
- REPORT ONLY. Output: agent-ctx/W11-R6.md (defect table + verified-OK constants table, ~90 lines max).

## Log
- [t0] Brief + A6-PROGRESS t1 + D4 spec read. Java refs found at /home/z/mindustry-ref (mindustry+arc-core) and /tmp/java-ref/Arc-159 (g3d extension: Camera3D/Mat3D/VertexBatch3D/PlaneBatch3D/Frustum/Quat + Simplex/Ridged/Rand).
- [t1] camera3d.ts full review vs Java: Vec3.rotate R(−deg) / Mat3D.rotate R(+deg) re-derived independently — CORRECT; setToProjection/setToLookAt/prj/mul/inv 1:1; unproject/project no y-flip; frustum deviation (Gribb-Hartmann) equivalent. Per-frame allocs noted.
- [t2] planet3d.ts full review (2852L): PlanetGrid/MeshBuilder.buildHex/buildPlanetGrid/HexMesh/HexSkyMesh/SunMesh/NoiseMesh/MatMesh/MultiMesh/PlanetRenderer pipeline/Shaders/Planet.java math/Planets params — all 1:1 EXCEPT: **perm() double-vs-int32 (69% gradient mismatch, proven by node test: 400/400 erekir heights differ)**, asteroid RNG order, drawArcLine normal sign (benign), per-frame allocs. GL state: no leaks. Existing arc/util/noise.ts already has the CORRECT Simplex/Ridged (Math.imul) — the local dup violates the brief.
- [t3] dialogs-campaign.ts review (1537L) vs PlanetDialog.java: drag/zoom/hover/launch/ruleSetter (W11-D2 applied EXACT) all correct; found: selectablePresets drops hasBase clause (frozenForest/aegis wrongly selectable fresh), erekir campaignRuleDefaults fog missing → applyCampaignRules stomps fog OFF, uiAlpha=0 on show (vanilla=1), locked-hover text + hover!==selected guards (cosmetic).
- [t4] tsc verified: 0 errors in the 3 reviewed files (only mapobjectives.ts — known A7b partial — fails). REPORT ONLY: no source edits made.
- [t5] Final report written: agent-ctx/W11-R6.md (defect table D1-D12 + verified-OK table). DONE.

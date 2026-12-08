# W12-R2 PROGRESS — Deep review of 3D planet system vs Java

Task: REVIEW ONLY. Diff planet3d.ts + camera3d.ts + dialogs-campaign.ts planet sections
vs Java (PlanetGrid/PlanetMesh/PlanetRenderer/planet shaders/PlanetDialog/planet generators).
W12-A6b fixes in parallel — review CURRENT tree state; check its progress file for overlap.

## Milestones
- [t0] Created progress file. A6b progress file not present yet at start (checked twice — still absent at t3).
- [t0] Read brief (incl. batch-2 addendum), W12-D1 screenshots listed; read our camera3d.ts + planet3d.ts (2886 L) + dialogs-campaign.ts planet sections in full.
- [t1] Java diffing: Camera3D.java, Mat3D.java (projection/rotate/lookAt/prj/Quat path), Vec3.rotate, PlanetGrid.java, MeshBuilder.java, PlanetMesh/HexMesh/HexSkyMesh/SunMesh/NoiseMesh/MatMesh/MultiMesh, Planet.java (all), PlanetRenderer.java, PlanetDialog.java (all 1463 L), Planets.java, SectorPreset.java, SectorPresets.java + serpulo.json + SectorSubmissions, Universe.java, Shaders.java, Rand/Angles/Blending/Content-id, Team/Pal colors, Erekir+Serpulo generators.
- [t2] Scripted byte-diff of all 8 GLSL strings vs public/assets/shaders (whitespace-only diffs, math identical). Decoded sprites.png+.aatls with a bun PNG decoder → verified all 33 MAP_COLORS center pixels (9 wrong). Decoded cubemaps (purple nebula = vanilla asset, NOT a defect) + planet card icons (vanilla pngs, faithful).
- [t3] **ROOT CAUSE FOUND + reproduced offline**: camera3d.ts Mat3D.rotate leaves ROT_SCRATCH.val[15]=0 (class has no identity ctor) → every getTransform/cloud/atmosphere matrix degenerate (w=0) → planet mesh/grid/atmosphere/clouds/sun all invisible. Matches every VLM symptom on W12-D1-05..09 (batch orbit rings + plane icons + skybox still render — they don't use .rotate). Timeline: regression = W11-A6d D10 scratch refactor (files saved Dec 3 17:14); A6d's own 17:24 screenshots ran stale Fast-Refresh modules (sun already dark = mulFloat bug active, sphere still OK = rotate bug not yet loaded); W11-final + W12-D1 (fresh loads) show the full breakage.
- [t4] VLM passes: D1-05a (cards ok, sun/black bg = R1+R2), serpulo 06/07/07b (NO sphere), 06b/08/09 (NO sphere; erekir too), W11-A6d-1/-2b (sun dark, sphere working → pins regression window), W11-final-17 vs D1-09 comparison.
- [t5] Secondary defects catalogued: Color.mulFloat ≠ arc mul(float) (sun alpha 0.09 + emissive corrupt), MAP_COLORS 9 values, saltFlas captureWave/difficulty, 44 missing attackSectors, RNG order in randomDirection, fallenVessel sector 95, extra description line in sectorTop, single-click launch vs Java double-tap, sectorTop position not preserved, drawArcLine normal sign (benign), universe float seconds (benign), bloom omitted (documented).
- [t6] VERIFIED-CORRECT list compiled (camera/matrix/grid/mesh/noise/generators/shaders/dialog math/presets/perf).
- [t7] Final report written: agent-ctx/W12-R2.md. No source edits (REPORT ONLY). tsc not needed (no edits; planet files have no type errors in isolation).

## Ownership respected
- No file edits. All patches are written in the report for A6b (planet3d/camera3d) + cross-file notes for A1b (color.ts mulFloat) and dialogs-campaign items.

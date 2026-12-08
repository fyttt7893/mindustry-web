# W11-A6b Progress — finish 3D planet renderer + PlanetDialog integration

## Task summary (resumes W11-A6; batch 2)
- Complaints #5 (planet-select rendering) + #6 (mouse rotation sign-invert on vertical drag).
- Predecessor left planet3d.ts (1291L: noise Simplex/Ridged/VectorTable, mapColors, GLSL sources verbatim). Orchestrator fixed a template-literal syntax error.
- REMAINING: fix type error L33 (Time import), finish planet3d.ts after L1291 region, NEW arc/graphics/camera3d.ts (Vec3.rotate R(-deg), Mat3D, Camera3D), VertexBatch3D-lite + PlaneBatch3D-lite, PlanetRenderer (render/renderPlanet/renderTransparent/renderOrbit), serpulo/erekir/sun meshers, dialogs-campaign.ts integration (replace 2D sphere; vertical drag sign fix: rotate around camUp.rotate(camDir,90) with +cy/10 after y-flip; polar clamp 1..179).
- ALSO: Erekir ruleSetter patch in dialogs-campaign.ts L2017-2027 (per W11-D2 §6.7: waveTeam=malis, fog/staticFog=true, onlyDepositCore, NO forced waves/waveTimer, no derelictRepair).
- ALSO: copy assets public/assets/{cubemaps,bloomshaders} from /tmp/java-ref/Mindustry-159/core/assets/ (additions only).

## Ownership (batch 2)
- src/game/mindustry/graphics/planet3d.ts
- NEW src/game/arc/graphics/camera3d.ts
- src/game/mindustry/ui/dialogs-campaign.ts
- public/assets/{cubemaps,bloomshaders} additions
- Browser: YES, ONE short session at END only (≤15 actions).

## Milestones
- [ ] M0: brief + predecessor + D4 read; state assessed
- [ ] M1: camera3d.ts (Vec3/Mat3D/Camera3D arc-exact)
- [ ] M2: planet3d.ts finish (meshes, batches, renderer, meshers) + tsc clean
- [ ] M3: dialogs-campaign integration (render + input + hover pick + blips + zoom lerp + uiAlpha + Erekir ruleSetter)
- [ ] M4: browser session (menu → planet view: drag h+v, zoom, hover, screenshot)

## Log

### [M0+M1] state assessed — camera3d.ts was ALREADY COMPLETE (predecessor finished it; 451 lines: arc-exact Vec3.rotate R(−deg), Mat3D, Camera3D y-up, intersectRaySphere). Only fix needed: none.
- Read W11-SHARED-BRIEF, A6-PROGRESS (t1), D4, D2, D5-PROGRESS.
- Verified remaining planet3d.ts gaps: mapColors absent (t1 table used), shaders/meshes/renderer/factory absent. dialogs-campaign.ts has 2D stand-in + wrong drag math (camDir sign flipped vs Java — root cause of #6 vertical inversion, independently re-derived from source: Java camDir = cam.direction = −camPos.nor(), port used +camPos.nor(), plus axis R(+90)/R(−90) mismatch).
- Java refs read in full: PlanetRenderer.java, Planet.java, PlanetDialog.java (drag L114-138, act L927-1024, renderSectors/Over/Projections L451-605, getHoverPlanet L868-885), HexMesh/HexSkyMesh/SunMesh/NoiseMesh/MatMesh/MultiMesh/MeshBuilder/PlanetGrid, Planets.java, both generators (mesh side), Shaders.java, Camera3D+PlaneBatch3D+VertexBatch3D+Blending+Cubemap, arc Element.dragged/SdlInput (arc input y-up CONFIRMED), Sector/SectorPreset/Block.createIcons.
- KEY DISCOVERY: Java PlaneBatch3D owns a SEPARATE VertexBatch3D(5000) — the projector's proj stays cam.combined while the main batch gets planet-transformed. Ported accordingly.

### [M2] planet3d.ts finished (1291 → ~2840 lines): tsc clean
- Time import fixed (arc/util/time). mapColors/albedos (t1 + raw-sprite re-extraction: erekir floors + 5 asteroid walls match t1; redStone ce735e from RAW sprites, atlas differs slightly).
- Universe port (utimei persisted, delta-accumulated) — replaces wall-clock rotation.
- ArcRand/randomSeed/randomDirection moved here from dialogs-campaign.
- Shaders3D: PlanetShader/CloudShader/PlanetGridShader/AtmosphereShader/Unlit + batch/planeBatch generated shaders (uniform apply 1:1, activeRenderer singleton = Java renderer.planets).
- Meshes: PlanetMesh3D/HexMesh3D/HexSkyMesh3D (own transform + relRot + alpha skip)/SunMesh3D/NoiseMesh3D/MatMesh3D/MultiMesh3D.
- Meshers: erekirMesher + serpuloMesher (full 13×13 biome table, tar/tars, megabase metalFloor/darkPanel6 branch, crux/sharded emissive glow, water=2/13 clamp) — fresh-save lightCoverage=0 noted.
- Planet3D: full render/orbit model (getTransform/lookAt/project/getSector/fill/drawBorders/drawSelection/drawSpecialSelection/drawArc/drawArcLine/renderSectors+u_mouse lerp/setPlane/drawAtmosphere/getWorldPosition).
- PlanetParams3D + PlanetInterfaceRenderer3D.
- CubemapMesh3D (stars skybox, async 6-face load, linear/clamp, no flipY upload).
- PlanetRenderer3D: render pipeline 1:1 minus bloom (clear depth, cull, skybox at origin w/ depthMask off, renderPlanet/renderTransparent/renderOrbit recursion, additive atmosphere, plane batch separate).
- solarSystem() factory: sun/erekir/serpulo/gier/notva/tantros(invisible)/verilus with exact ctor orbit math (17/5.72/30.12/43.24/57.24/70.36), SunMesh params, both cloud HexSkyMesh pairs, asteroids via NoiseMesh+MatMesh.

### [M3] dialogs-campaign.ts rewired (2166 → ~1536 lines): tsc clean
- Deleted: local V3/ArcRand/STARFIELD/PlanetGrid copy/2D projection engine/drawSolarSystem/SUN_CHILDREN model/poly helpers.
- CampaignSector implements SectorLike (+hasPreset/presetDifficulty/isCaptured).
- CampaignPlanet delegates getRotation to its Planet3D node (attachNode/registerSectors).
- PlanetView: dragged() = EXACT Java math (rotate(camUp, cx/9·speed); amount=−cy/10 clamp 1..179; axis=camUp.rotate(camDir,90)) — fixes #6 (vertical sign + polar-axis correctness); hover pick via cam.getPickRay (y-flip at boundary); draw() → renderer.render(params).
- PlanetDialogImpl implements PlanetInterfaceRenderer3D: renderSectors (ownership chain + shadow fills + current-sector fill + hover/selected), renderOverProjections (launch arc), renderProjections (preset icons + lock + hovered pulse via PlaneBatch3D, Fonts.getLargeIcon port via Core.fonts 'iconLarge').
- act(): zoom lerp/uiAlpha + hover label at planet.project (y-flip). show(): ensureSolarSystem + resets.
- Sun view: tap a planet sphere → viewPlanet (getHoverPlanet port); planet buttons work.
- Erekir ruleSetter PATCH (W11-D2 §6.7): per-planet setter — erekir: waveTeam=malis, fog/staticFog, hideSpawns=false, lighting=false, onlyDepositCore; serpulo: crux/derelictRepair/hideSpawns; NO forced waves/waveTimer anymore (map rules keep attackMode/waveTimer).
- Assets copied: public/assets/cubemaps/stars/*.png + bloomshaders/* (from /tmp/java-ref).

### [M4] browser verification — pending (next action)

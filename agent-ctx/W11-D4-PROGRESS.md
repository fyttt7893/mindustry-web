# W11-D4 Progress — 3D planet rendering + menu background spec (INVESTIGATION, REPORT ONLY)

Task: Produce implementation-ready spec of vanilla 3D planet pipeline for W11-A6 + batch-2.
No source edits, no browser. Final deliverable: agent-ctx/W11-D4.md (~120 lines, constants table w/ Java file:line citations).

## Milestones

- [t0] Created this progress file. Starting Java source location: PlanetGrid/PlanetMesh/Camera3D + PlanetDialog + generators + MenuRenderer + shaders.
- [t1] **IMPORTANT DISCOVERY**: `/home/z/mindustry-ref` mount does NOT exist in this sandbox session (checked /, /app, /opt, /home). Recovered instead:
  - Cached raw Java in `tool-results/` (previous sessions): PlanetDialog.java (1463 L), SerpuloPlanetGenerator.java (755 L), Planet.java (718 L) — verified authentic v159.7.
  - **Network fetch works.** Downloaded exact vanilla sources into `agent-ctx/tmp/d4-ref/`:
    mindustry tag v159.7: g3d/{PlanetGrid,PlanetRenderer,PlanetParams,HexMesh,NoiseMesh,MatMesh,GenericMesh}.java, PlanetDialog.java, Planets.java, PlanetGenerator.java, ErekirPlanetGenerator.java, SerpuloPlanetGenerator.java, MenuRenderer.java, Planet.java.
    Arc @ 208a754044 (pin from mindustry v159.7 gradle.properties `archash`), full tarball extracted to `agent-ctx/tmp/d4-ref/arc/`: extensions/g3d/src/arc/graphics/g3d/{Camera3D,VertexBatch3D,PlaneBatch3D}.java, arc/math/geom/Mat3D.java, arc/graphics/g2d/Bloom.java.
  - NOTE for A6/successors: `agent-ctx/tmp/d4-ref/` now holds a full vanilla reference mirror — use it if the mount is still absent.
- [t2] Read all fetched sources end-to-end: PlanetGrid, MeshBuilder, HexMesh, NoiseMesh, HexSkyMesh, SunMesh, MultiMesh, ShaderSphereMesh, PlanetMesh, PlanetParams, PlanetRenderer, Shaders.java, PlanetDialog (full 1463 L), Planet.java (full), Planets.java, ErekirPlanetGenerator (full), SerpuloPlanetGenerator (gen mesh parts), PlanetGenerator, MenuRenderer (full), Universe (positions/time), arc Camera3D/Mat3D/VertexBatch3D/PlaneBatch3D/Bloom/CubemapMesh/SdlInput, all planet GLSL shaders in public/assets/shaders.
- [t3] KEY FINDINGS (early, for A6):
  - Vanilla v159.7 menu background is 2D (MenuRenderer 100×50 tile world) — NO planet in main menu. The 3D planet is only PlanetDialog (campaign) + in-game rules.planetBackground.
  - Camera3D: fov 60, near 1 (default!), far 150; camPos length = (R+camRadius)*4 + (zoom-1)*(R+camRadius)*2; cam.up locked to +Y.
  - Drag: pos.rotate(camUp, cx/9*(1-|polar-90|/90)); vertical clamp polar 1..179°, rotate about camUp.rotate(camDir,90) by clamp(upV+cy/10,1,179)-upV. arc mouse/drag coords are Y-UP (SdlInput flips raw y) — OUR PORT IS Y-DOWN → A6 MUST flip cy and pick-ray/project y (top bug source, complaint #6).
  - arc Vec3.rotate(axis,deg) = standard RH quaternion rotation (Mat3D L744→Quat). Current port comment claims arc is R(-deg) — WRONG assumption, likely root cause of wrong rotation feel.
  - Missing assets: public/assets has NO cubemaps/stars/*.png (skybox) and NO bloomshaders/* — I fetched both into agent-ctx/tmp/d4-ref/assets/ for A6 to copy into public/assets.
  - Grid "spotlight": planetgrid.frag mixes grid color→transparent by RAW distance(u_mouse, vertex) — visible within ~1 world unit of cursor, d>1 extrapolates negative→clamped invisible; u_mouse lerps 0.2/frame, →(0,0,0) when off-planet (grid fades out).
  - uiAlpha = lerpDelta(→ num(zoom<1.9), 0.1): grid/fills/icons fade at zoom≥1.9; clouds alpha = 1-uiAlpha (fade IN when zoomed).
  - Full vanilla source mirror for this pipeline now at agent-ctx/tmp/d4-ref/ (+arc/ tarball, +assets/{cubemaps,bloomshaders}).
- [t4] Wrote final deliverable `agent-ctx/W11-D4.md` (78 lines): pipeline overview, 20-row constants table (all cited file:line), mesh-gen formulas (PlanetGrid/MeshBuilder/both generators), exact camera+input math (drag/zoom/pick/launch rules), full shader-by-shader breakdown incl. atmosphere scattering + grid spotlight + bloom chain, sector UI (fills/borders/icons/arcs), MenuRenderer (=2D, no planet in vanilla menu), and 8 A6 pitfalls (y-up/y-down flip, RH rotation sign, missing cubemaps/bloomshaders assets, albedo-in-alpha, GL state, universe time, u_mouse space, bloom params). Cleaned scratch (kept 52MB reference mirror in agent-ctx/tmp/d4-ref for A6/batch-2). DONE — no source edits, no browser, report only.

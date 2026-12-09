# W11-A6c Progress — 3D planet verify + polish (batch 3)

## Task summary (resumes W11-A6 + A6b)
- Complaints #5 (planet-select page rendering) + #6 (mouse planet rotation).
- Predecessor A6b finished: planet3d.ts ~2840L, camera3d.ts 451L, dialogs-campaign 3D rewiring,
  Erekir ruleSetter, cubemaps/bloomshaders assets. Only M4 browser verification remained.
- THIS TASK: (1) lint the 3 files (W11-F1 reported planet3d.ts lint errors), (2) ONE browser session
  `w11a6c` (≤20 actions) verifying (a)-(g), (3) fix defects + one re-verify session, (4) final report.

## Ownership (batch 3)
- src/game/mindustry/graphics/planet3d.ts
- src/game/arc/graphics/camera3d.ts
- src/game/mindustry/ui/dialogs-campaign.ts
- public/assets cubemaps/bloomshaders
- Browser: YES, short sessions only.

## Milestones
- [ ] M0: brief + predecessors read
- [ ] M1: lint pass — fix all errors in the 3 files
- [ ] M2: browser session w11a6c — verify (a)-(g) + screenshots
- [ ] M3: fix defects found (+ re-verify once if needed)
- [ ] M4: final report agent-ctx/W11-A6c.md

## Log

### [M0+M1] lint + tsc CLEAN
- `bun run lint` → exit 0, ZERO errors project-wide (F1's planet3d.ts lint errors already fixed — likely by orchestrator syntax fix or stale report). Lint budget: 1 of 2 used.
- `bunx tsc --noEmit` → zero errors in planet3d.ts / camera3d.ts / dialogs-campaign.ts (remaining project errors are all in agent-ctx scratch scripts, not mine).
- Files confirmed: planet3d.ts 2851L, camera3d.ts 450L, dialogs-campaign.ts 1536L.

### [pre-M2] static verification of drag math (all 1:1 vs Java)
- Java PlanetDialog.java L114-138 re-read: dragged → pos.rotate(camUp, cx/9·speed); amount=cy/10 clamp(upV+amount,1,179)-upV; axis=camUp.rotate(camDir,90).
- Port dialogs-campaign.ts L465-480: identical, with ONE y-flip (`amount = -cy/yscale`) because port drag deltas are y-down (arc is y-up) — correct boundary flip.
- Derived by hand: drag DOWN (port cy>0 → amount<0) → camPos rotates toward +Y → camera rises toward north pole → north pole tilts TOWARD viewer ✓ matches Java behavior (verified via arc Vec3.rotate = R(−deg), camera3d.ts header comment).
- PlanetRenderer3D.render (planet3d.ts L2526-2599) matches Java PlanetRenderer.render L47-130 incl. camUp/camDir writeback L2554-2555 (= Java L76-77), skybox-at-origin depthMask dance, otherCamPos skip (port notes pan-skip), bloom omitted (documented).
- getMouseRay flips y at boundary (L2519-2523) ✓; hover label flips projected y (dialogs-campaign L1320-1324) ✓.

### [M2 defect #1 FIXED] shader compile failed: "No precision specified for (float)"
- Browser: `__game.UI.campaign.show()` threw at first Shader3D compile (unlit.frag: `varying vec4 v_col; void main(){gl_FragColor=v_col;}` — ESSL fragment shaders REQUIRE a default float precision; desktop GL does not, so the verbatim vanilla source compiles on desktop but not WebGL).
- Java: arc Shader.preprocess (Arc-159 arc/graphics/gl/Shader.java L134-190) prepends `#ifdef GL_ES precision mediump/highp float; precision mediump int;` for fragment sources (highp iff `#define HIGHP` uncommented) and (gl30 path) converts attribute/varying/gl_FragColor/texture2D/textureCube for GLSL 300.
- Fix: planet3d.ts compileProgram() now runs every source through the port's EXISTING 1:1 preprocessor `preprocessShaderEx` (arc/graphics/shaders.ts L55-106) — same pipeline all other port shaders use; versioned sources stay verbatim. Sources stay byte-verbatim vanilla in the file.

### [M2 defect #2 FIXED] SunMesh3D.preRender TypeError → black screen + SpriteBatch error flood
- Browser trap caught original error: `TypeError: Cannot read properties of undefined (reading 'setv') at SunMesh3D.preRender` → escapes Scene.draw → SpriteBatch never end()ed → "SpriteBatch.begin: already drawing" ×1000/frame → campaign view BLACK. (Only visible in the first-show SUN view — direct render3d() from eval didn't throw because default planet serpulo view had the sun frustum-culled.)
- Root cause: port's HexMesh3D.preRender mutated `this.shader as PlanetShader3D`; SunMesh3D's shader is the UNLIT shader (no lightDir field) → undefined.setv.
- Java: HexMesh.preRender (HexMesh.java L20-26) writes the GLOBAL `Shaders.planet` singleton regardless of the mesh's own shader (SunMesh renders with Shaders.unlit). Fix: preRender now writes `this.planet.renderer.shaders.planet` — 1:1.

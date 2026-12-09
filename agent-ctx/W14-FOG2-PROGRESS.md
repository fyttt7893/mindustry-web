# W14-FOG2 — Fog RENDERER + minimap + save-compat (units G3+G5+G6) PROGRESS

## Task
NEW SUBSYSTEM fog-of-war, render side. Per W14-D4.md plan:
- **G3**: NEW `src/game/mindustry/graphics/fogrenderer.ts` — port FogRenderer.java (2 world-size FBOs 1px/tile, fog.frag quantize shader, static+dynamic composite) drawn at Layer.fogOfWar=155; renderer.ts insertion at A8's boundary; fixes A8's forceShrink-over-space residual.
- **G5**: minimap fog overlay — nearest-filter fog textures + realBlock gate (Minimap.java fog draw).
- **G6**: "static-fog-data" RLE chunk in saveio (SaveVersion.java / FogControl.java L440-512).

## Ownership
- NEW `game/mindustry/graphics/fogrenderer.ts`
- `graphics/renderer.ts` fog insertion tail (A8 boundary, L563-575 + L714-729)
- `graphics/layer.ts` flushZUpTo if needed
- `graphics/minimap.ts` fog overlay + realBlock gate
- `io/saveio.ts` static-fog-data chunk
- Integration: consume FOG1's fogcontrol accessors (isDiscovered/inFogTo/reset/update + per-team Bits). If not landed, build against the D4 contract + document integration points.

## Milestones
- [x] **Research complete** (Java FogRenderer.java/MinimapRenderer.java/FogControl.java/Renderer.java L320-440/arc Draw.fbo+FrameBuffer+Mat.setOrtho+batch UV order + port: renderer.ts tail/drawDarkness UV math/EffectBuffer/ScissorStack/minimap.ts/saveio.ts chunks/layer.ts queue). KEY findings:
  - arc Camera/Mat.setOrtho is Y-UP everywhere incl. the scene; the port's UI is y-down (documented deviation) → minimap fog region: Java `set(0,1,1,0)` (flipped-pixmap convention) ≡ port plain (0,0,1,1) UVs + quad top=north. World composite UV math = drawDarkness's exactly (v=north, v2=south).
  - Java drawFog dynamic pass draws polys in the CURRENT batch color (no explicit set — overlays' trailing reset makes it white); port's draw() has Draw.reset() after overlays → same white. VERBATIM port (no added color call).
  - FogBlit needed: port's batch cannot swap shaders (no Draw.shader) → direct GL quad (own program: SpriteShader-style vertex incl. 255/254 alpha quirk + fog.frag verbatim via preprocessShader) with u_projTrans; batch flush re-binds its own program after.
  - FBO passes need arc y-up ortho: `makeOrtho(batch.projection, 0,0,w,h, false)` — NOT the port's Draw.proj (y-down).
  - layer.ts flushZ() is called ONCE at frame end (W10-F8c limitation) — adding flushZUpTo(z) (strict z<upTo like flushStaticZ) fixes A8's space-over residual AND moves weather(130)/effect(110) queue entries under the fog (closer to Java).
  - FOG1 NOT landed yet (no game/fogcontrol.ts) → building against the contract via a late-bound `installFogData()` seam + FogEvent codec exported from fogrenderer.ts (x16|y16|rad16|team8, ≤2^53-safe).
  - saveio custom region currently `int 0` + skips unknown chunks → replacing with Java-verbatim registry (SaveVersion.java L89-111).
  - G5 activation gate: minimap realBlock/fog-overlay gated on `fogDataActive()` (data layer installed) — without it, Erekir (rules.fog=true today) would blank every building from the minimap until G4's wasVisible-set lands. Documented bridge.

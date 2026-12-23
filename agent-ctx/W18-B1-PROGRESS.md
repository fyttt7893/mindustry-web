# W18-B1 PROGRESS — RENDERING ENGINE AUDIT (review-only except unowned files)

## Task
Carpet-bomb audit of rendering engine core vs Java arc mirror + Mindustry Java.
User items 25/28 (+ tearing reports 22/23: conveyor item tearing, floor tearing).

## Audit checklist
1. [ ] batch.ts / gl.ts vs Gl.java + Batch.java — vertex format, UV precision, flush, projection, blend, scissor
2. [ ] region.ts UV math vs TextureAtlas.java — half-texel insets, bleed, filtering params
3. [ ] camera.ts vs OrthoCamera — zoom clamp, viewport, DPR
4. [ ] Framebuffer usage (fog/minimap) — scale vs Java
5. [ ] Draw order / Layer constants vs Layer.java + Renderer.java
6. [ ] color.ts vs Color.java — ABGR packing, cpy semantics
7. [ ] Flip flag math vs arc
8. [ ] GC in hot render paths

## Findings log (static audit — TS vs Java side-by-side)

### VERIFIED-PARITY (engine core OK — no action)
- Vertex format/quad order/UV mapping: batch.ts emit() ≡ Java SpriteBatch.constructVertices
  (L376-452). Corner1=(x,y)→(u,v2), corner2=(x,y+h)→(u,v) both sides (arc v> v2 unflipped;
  our v< v2 flipped — consistent bridging, documented region.ts L18-29).
- Draw.quad vs Fill.quad UV conventions differ IN JAVA TOO (Draw.java L331: corner1=(u,v2);
  Fill.java L62: corner1=(u,v)) — our port mirrors both exactly (batch.ts L577/L588 vs L907). NOT a bug.
- Atlas filtering: parsed real sprites.aatls — ALL 4 pages nearest/nearest + clampToEdge (NOT
  linear as assumed in task text). launcher.ts L80-85 passes page filters through 1:1 ✓ parity.
  (4096/2048/4096/2048 px pages, 5182 regions total — parsed, see report.)
- Layer constants (layer.ts) ≡ Layer.java 1:1 (also duplicated in units.ts L133 + effects.ts L205
  — consistent values, but 3 copies = drift hazard [LOW]).
- Blend state: normal = (SRC_ALPHA, 1-SRC_ALPHA, ONE, 1-SRC_ALPHA) ✓ batch.ts L420-426 ≡
  Blending.java (incl. blendFuncSeparate alpha terms). depthMask(false) at flush ✓ both.
- Scissor rounding/merge logic ✓ ≡ ScissorStack.java fix()/push()/pop().
- Camera.update ≡ arc Camera.update (ortho box centered on position) — camera.ts L180-200.
- Region flip() ≡ TextureRegion.flip L235-246.
- Color packing (a<<24|b<<16|g<<8|r) ✓ both; rgba8888 hex path ✓.

### DEVIATIONS FOUND (ranked)
- [HIGH|mobile tearing] shaders.ts L283-285: fragment `v_texCoords` + `u_texture` default
  mediump; Java SpriteBatch.createShader L472-476 uses `highp vec2 v_texCoords` +
  `highp sampler2D`. On mobile GPUs mediump = fp16 (11-bit mantissa) → UV error up to
  ±2 texels at 4096-wide atlas pages → BLEED/TEARING of sprites. FIX (unowned file — mine).
- [MED] batch.ts L1603-1647 preparePointyJoin: our port added shapedrawer's MITER_LIMIT=4 +
  bevel-fill + flatEnd machinery. Java v159.7 Lines.java L240-256 is the SIMPLE version —
  ALWAYS miter (only exact 0/2π → straight join). Visual diff on sharp-join polylines
  (hairpin joins: Java spikes, ours blunt+bevel). FIX (batch.ts unowned — mine).
- [MED-low] region.ts setRegion L31-39 does NOT apply arc's 1x1-region quarter-texel inset;
  Java set(int,int,int,int) L103-111 delegates to set(float..) L113-132 which insets 1x1
  regions (±0.25 texel). Ours only insets via setUV. FIX (region.ts unowned — mine).
- [LOW] shaders.ts: Java multiplies mix-color alpha by 255/254 too (L481:
  `v_mix_color.a *= (255.0/254.0)`); ours uploads u_color.a without it → 0.4% mix-alpha
  shortfall. FIX while editing shaders.ts.
- [LOW] batch.ts Lines.arc L1467 allocates `const floats: number[] = []` per call; Java
  reuses a static FloatSeq (GC parity). FIX.
- [LOW] ScissorStack.push allocates `new Rect` + boolean push per clip (Java reuses caller
  rect). UI clips every frame per widget → GC churn. FIX: free-list pool.
- [LOW-dormant] ScissorStack.calculateScissors projects in Core.graphics CSS px, but
  pushWindow consumers pass raw GL (device) px — mismatch on DPR≠1. Currently unused
  (only fogrenderer uses pushWindow with FBO px, correct). Report-only.
- [LOW] Java SpriteBatch.setBlending does NOT flush (override drops base flush; blending
  applies at flush time); ours flushes on change (base-class semantics). Conservative
  direction — visual result equal in practice. Report-only.
- [LOW] Java Lines/Fill statics: Fill.circle re-checks `texture.isDisposed()`; ours caches
  forever (Fast Refresh canvas swap → no-op draw). Report-only.
- [INFO] 3 duplicate Layer constant tables (layer.ts / units.ts / effects.ts) — same values
  today; consolidation suggestion for orchestrator.
- [INFO] renderer.ts world pass flips ALL atlas regions' v/v2 per frame (setWorldFlip) —
  by design; ad-hoc regions created during world pass would be wrong-flipped. No live bug
  found; note for porters.

## Fixes landed (all in unowned files)
1. shaders.ts L282-298 — fragment `v_texCoords`/`u_texture` → highp (Java parity;
   mobile fp16 UV quantization fix). [HIGH item 22/23-class]
2. batch.ts flush() L604-618 — mix-color alpha ×255/254 at upload (Java
   SpriteBatch.createShader L481 vertex-shader hack parity).
3. batch.ts preparePointyJoin → Java v159.7 simple miter version (was: MITER_LIMIT
   + bevel + flatEnd non-Java machinery). polyline() x3/x4 now from D/E (Java
   L179-180); wrap-start/final-connection quads match Java L191-193/L218-221.
   endLineFlat/flatEnd removed (no external callers). MITER_LIMIT/pushBevelFill/
   D2/E2/D02/E02 dead code removed.
4. batch.ts Lines.arc — reuses module-level arcFloats (Java static FloatSeq; GC).
5. batch.ts ScissorStack — Rect free-list pool (≤16) on push/pop (GC; Java passes
   caller rects).
6. region.ts setRegion — arc 1x1-region quarter-texel inset parity (Java
   TextureRegion.set(float) L119-126 via set(int) L106).
7. tsc: src/ clean; dev.log compiles ✓. (agent-ctx/* tsc noise = pre-existing.)

## Session 2 (re-dispatch) — resumed from checklist items 3-8

### Static audit continued (camera/FBO/draw-order/GC)
- Camera: renderer.ts minScale/maxScale/scaleCamera/clampScale L319-348 == Java
  Renderer.java L505-527 (Scl.scl bounds); resize L292-299 == L197-199; zoomBy
  anchored variant snaps camerascale (RTS-style, documented; input feel = A12's
  item 8). camera.ts near/far [0,1] with z=0 batch -> NDC -1 OK (arc Mat has no z).
- DPR: webapp.ts applyResize L188-199 backing = CSSxDPR, logical = CSS
  (graphics.ts L40-43) — pointer/GL spaces kept separate by design OK.
  Viewport restore via drawingBufferWidth OK (fogrenderer FogBuffer.end L159,
  blockrenderer EffectBuffer).
- Fog FBO: FogBuffer (fogrenderer.ts L94-189) == GLFrameBuffer: 1px/tile,
  linear set AFTER draw (L555-556 == FogRenderer.java L107-110), begin
  flush->bind->viewport->clear, end flush->unbind->restore == Java begin/end;
  resizeCheck ==. Minimap nearest hook == MinimapRenderer.java L215/227.
- EffectBuffer (blockrenderer.ts L1023-1081): screen-size, linear+clamp ==
  Java Renderer.effectBuffer. end() unbinds BEFORE flush (Java flushes first)
  — correct only because drawLayerRange pre-flushes (documented in-file); no
  live bug (verified draw path flushes before end).
- Floor cache: ours = full-float meshes (Java = 16-bit packed pos+UV via
  Pack.packUv + packPad/packWidth normalize — FloorRenderer.java L371-379/444);
  ours strictly higher precision, no seams. Walls-only grow=0.04 replicated
  (blockrenderer.ts L1683 == Java growSprites walls-only behavior).
  LAYER_DRAW_ORDER L298 == CacheLayer.init order (water,mud,tar,slag,arkycite,
  cryofluid,space,normal,walls). Chunk range math == (viewRange L1718-1729).
- MISSING FEATURE [MED, cross-task A2/A7]: Java FloorRenderer.drawLayer
  underwaterDraw (FloorRenderer.java L244-260) + Drawf.underwater (Drawf.java
  L63-65) + underwaterBlend (SRC_ALPHA,1-SRC_ALPHA,DST_ALPHA,1-SRC_ALPHA
  L65-68) — naval units (WaterMovec: risso/minke/... UnitTypes.java) + bullets
  with underwater=true (BulletComp.java L319-321) draw ONCE PER LIQUID LAYER
  with alpha clamped to the liquid. Our port: NO underwater mechanism anywhere
  (rg 'underwater' -> 0 hits in src/game) -> naval units/torpedoes draw ABOVE
  water. Serpulo naval visual deviation.
- Conveyor item z [LOW-MED, cross-task A2]: Java Conveyor.java L168
  `Draw.z(layer + (ix/wwidth + iy/wheight)*0.01f)` per item (deterministic
  position-sorted overlap); ours distribution.ts L457-471 draws all items at
  fixed z -> tile-order at junction overlaps. Item icon resolution
  ('item-<n>') + itemSize=5 (Vars.itemSize L114) VERIFIED OK (fallback chain
  lands on item-copper; atlas has NO item-copper-full/copper-full — parsed
  aatls: item-copper 30x30 off[1,1,32,32]).
- Atlas re-parse (own parser, AATLS format from TextureAtlas.java L300-360):
  4 pages 4096^2/2048^2/4096x2048/2048^2, ALL min=nearest mag=nearest
  wrap=clampToEdge, 5182 regions — confirms predecessor + launcher.ts L80-85
  filter passthrough OK. No mipmaps OK.
- Java SpriteBatch Draw.sort(true) z-request queue (SpriteBatch.java L41-56,
  counting sort stable) vs our fixed-pass architecture (renderer.ts L667-770,
  (z,seq) stable sorts in flushStaticZ/flushZ) — architectural equivalent,
  audited pass boundaries documented in-file; no defect found this pass.
- GC minor (cross-task notes, all LOW): flushStaticZ allocates run/keep arrays
  per call (blockrenderer.ts L221-223); queueZDraw allocates {z,seq,fn} object
  per queued draw (L195); drawf.ts constructStripeBands allocs bands per call
  (L680-696, only while construct-anim on screen). Java pools DrawRequests.
- Lint: bun run lint exit 0 (after predecessor fixes) OK. dev.log compiles OK.

## Session 3 (2nd re-dispatch) — review landed W18 engine diffs + live verify

### Review of just-landed W18 changes (batch/region/shaders) vs Java — ALL VERIFIED CORRECT
- shaders.ts highp: arc SpriteBatch.createShader L489-492 fragment declares
  `varying lowp vec4 v_color; varying lowp vec4 v_mix_color; varying highp vec2
  v_texCoords; uniform highp sampler2D u_texture;` — our source now matches
  1:1 (lowp v_color ✓ lowp u_color(mix) ✓ highp UV+sampler ✓). Java default
  float precision via arc Shader.java L146-156 prepend = mediump unless
  `#define HIGHP`; our preprocessShaderEx L83-94 replicates exactly. Compile
  risk on GPUs w/o GL_FRAGMENT_PRECISION_HIGH = same risk Java takes. ✓
- shaders.ts vertex L277 `v_color.a *= 255/254` ✓ = Java L481.
- batch.ts mix uniform `(a&0xfe)/254` ✓ = Java effective mix alpha
  (Color.toFloatBits L751-753 → intToFloatColor L345-347 masks &0xfeffffff;
  shader L483 ×255/254). Verified Color.java L151-164/L345-347/L751.
- region.ts 1x1 quarter-texel inset ✓ = Java TextureRegion.set(float)
  L113-132 (set(int) L103-111 delegates). Direction verified in image space
  (our v<v2 flip bridging keeps the inset toward pixel center). ✓
- batch.ts preparePointyJoin/polyline/arc/ScissorStack pool — re-checked,
  no regressions; endLineWrap building-reset restored ✓ (Java L153-157).
- Atlas filters RE-VERIFIED by parsing public/assets/sprites/sprites.aatls
  with the project parser: 4 pages ALL min=nearest mag=nearest
  wrap=clampToEdge, 5182 regions, item-copper 30x30. Java TextureAtlas.load
  L87-92 applies page filters verbatim → NEAREST is true Java behavior
  (task text's "GL_LINEAR main atlas" assumption is WRONG — nearest is parity).

### New deviation found + fixed (session 3)
- [LOW, exactness] batch.ts emit(): a_color vertex attribute alpha byte was
  written RAW; Java always writes float-bits (alpha byte & 0xfe — arc
  Color.java L345-347) expanded by shader ×255/254 → effective (byte&0xfe)/254.
  FIXED: mask c1..c4 with 0xfeffffff at emit() entry (single choke point for
  all vertex color writes). Odd alpha bytes now match Java exactly (≤0.4%
  alpha shift; also alpha-byte=1 now renders invisible like Java).

### Session 3 continued — more engine findings (static)
- Sort stability: Java SpriteBatch L747 Arrays.sort(stable, by z) == our
  `(a,b)=>a.z-b.z||a.seq-b.seq` (blockrenderer.ts L227) ✓; blenders sort keys
  L1216-1258 == Java FloorRenderer blend sort ✓. Checklist item 5 CLOSED.
- camera.ts FULL re-audit vs arc Camera.java: update/resize/unproject/project/
  bounds/setToOrtho ≡ (Java L25-34/L50-54; ortho has NO 0.5 offsets either
  side — arc Mat.setOrtho L76-90 == makeOrtho). Checklist item 3 CLOSED.
- Draw.rect overload family == Java Draw.java L369-423 (all 4 sizes/origins/
  rotation dispatch, incl. region-size paths applying Draw.scl*xscl/yscl —
  Java L382/L418). Draw.quad(region,c...) == Java L331-365 exactly.
- Lines.poly == Java L359-373; Lines.arc == Java L447-461 (incl. static
  FloatSeq reuse, ceil(sides*fraction), i/max*fraction*360+rotation);
  polyline + preparePointyJoin/FlatEndpoint/StraightJoin/angleRad re-verified
  line-by-line == Java L169-266 (predecessor's rewrite is CORRECT).
- Fill.quadC uses white-region 4-corner UVs; Java plain Fill.quad uses ONE
  (u,v) texel for all corners (Fill.java L16-55). With the solid white 1x1+
  atlas region both sample white → identical output. INFO only.
- TextureRegion.scale (region.scl() = scale*Draw.scl, TextureRegion.java
  L312) not ported — vanilla never sets region.scale≠1 (only Mods.java L344
  textureResize). INFO for D1 (mod support).
- [FIXED, unowned files] Blending.additive alpha-channel factors: 4 sites
  used the 2-arg setBlendFunc(SRC_ALPHA, ONE) → alpha factors (SRC_ALPHA, ONE)
  instead of arc (ONE, ONE_MINUS_SRC_ALPHA) (Blending.java L8). Fixed to
  4-arg: power2.ts L191 (ImpactReactor plasma), defense.ts L780 (drawfAdditive
  copy), transport2.ts L588+L738 (edge/glow). Visible when additive glows are
  drawn into FBOs (effect buffer) — dst-alpha corruption → halos; on the
  default framebuffer it was invisible. drawf.ts/unitrenderer.ts/drawparts.ts/
  drawers.ts/heat.ts/production.ts/apply.ts already had the correct 4-arg form.
- [PORTED, engine] Draw.zTransform (arc Draw.java L141-157) now exists in
  batch.ts Draw (transformer applied to batch-visible z; Draw.z() getter keeps
  raw actualZ, exactly like Java). Enables A11 to port BuildPayload.draw's
  z-rescale (payloads.ts L703 documents the gap — CROSS-TASK).
- [MISSING FEATURE, cross-task A2/renderers*] Java EnvRenderers.java entirely
  unported: Env.underwater renderer (water tint + Shaders.caustics blit +
  50 god-rays + suspended particles) and Env.scorching renderer (distortAlpha
  noise layers). renderer.ts L813 acknowledges. Weather.drawParticles itself
  IS ported (weather.ts L351+) — only the env hooks + caustics shader missing.



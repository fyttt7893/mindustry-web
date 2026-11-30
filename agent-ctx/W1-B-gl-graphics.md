# W1-B — WebGL2 graphics foundation (gl / camera / pixmap / shaders)

Task ID: W1-B. Status: COMPLETE. All checks green:
- `bun /tmp/w1b-test.ts` -> 76 passed, 0 failed (also mirrored at /home/z/w1b-test.ts)
- `bunx tsc --noEmit`: 0 errors from my 4 files (178 errors exist in OTHER agents' files: batch.ts, scene/*, core.ts type-imports of not-yet-created modules, examples/, skills/)
- `bunx eslint <my 4 files>`: clean; `bun run lint` failures are all in scene/element.ts + scene/widgets.ts (scene agent's files)

## Files created (owned by me)
1. `src/game/arc/graphics/gl.ts` — GL class, thin WebGL2 wrapper. Raw ctx exposed as `gl.raw`; constants NOT wrapped (use `gl.raw.TEXTURE_2D` etc.). Methods: createProgram (throws detailed compile/link error incl. numbered source lines), getUniformLocationCached (per-program WeakMap cache, caches null), useProgram/deleteProgram, buffer/VAO helpers (createBuffer, createVertexArray, bindBuffer, bindVertexArray, bufferData(target, data|size, usage), bufferSubData(target, byteOffset, data), deleteBuffer, enable/disableVertexAttribArray, vertexAttribPointer), state (enable/disable/blendFunc/clearColor/clear/viewport/scissor/activeTexture(unit index 0..n -> TEXTURE0+unit)/bindTexture/deleteTexture), draw (drawArrays, drawElements), FBO (createFramebuffer/bindFramebuffer/framebufferTexture2D/checkFramebufferStatus(target?)/deleteFramebuffer), getError(): string (human readable name, drains flag).
2. `src/game/arc/graphics/camera.ts` — Camera (port of arc.graphics.Camera upgraded to mat4) + exported `mat4Identity/mat4Ortho/mat4Mul/mat4Invert` (column-major OpenGL layout, gl-matrix formulas; invert throws on singular like arc Mat.inv).
3. `src/game/arc/graphics/pixmap.ts` — Pixmap (Uint32Array, 0xRRGGBBAA per pixel, row-major y*width+x — same int layout as arc Pixmap/Color.rgba()) + PixmapPacker (shelf, 1px padding, multi-page) + PackPageRegion.
4. `src/game/arc/graphics/shaders.ts` — abstract Shader (arc.graphics.gl.Shader port), SpriteShader, preprocessShader/preprocessShaderEx (GLSL 100 -> 300 es, arc Shader.preprocess port).

## Key semantics (READ THIS if you consume these modules)
### Camera (W1-C batch, renderer, input agents)
- `position` is the CENTER of the view (arc). `width`/`height` = visible WORLD units (Mindustry: `camera.width = graphics.getWidth() / camerascale`). Aliases `viewportWidth/viewportHeight` get/set the same fields.
- `update()`: projection = mat4Ortho(-w/2, w/2, -h/2, h/2, near=0, far=1) (y-up), view = translate(-position), combined = projection*view, invProjectionView = inverse. VERIFIED: combined equals arc Mat.setOrtho(px - w/2, py - h/2, w, h) values exactly (combined[0]=2/w, [12]=-2*px/w, ...). yDown=true flips the y axis in the projection (world y grows downward, origin top-left).
- `project/unproject`: screen coords in PIXELS, origin BOTTOM-LEFT, y UP (arc convention — arc's input backends flip mouse Y: `Core.graphics.getHeight() - y`). The WEB INPUT MODULE MUST DO THE SAME FLIP. Viewport resolution order: explicit args > Core.graphics (like arc) > camera.screenWidth/screenHeight (set by setToOrtho; fallback width/height).
- `setToOrtho(yDown, w, h)`: libGDX semantics — sets width/height AND screenWidth/screenHeight, centers position at (w/2, h/2), update(). Use for UI/pixel cameras. `resize(w, h)` = arc resize (world size + update). `translate/setPosition` do NOT auto-update (arc requires explicit update()).
- `bounds(out: Rect)` ported (needs a real Rect from arc/util/math).
- Roundtrip unproject(project(p)) == p verified (float32 precision ~1e-4).

### Pixmap
- get/set take/return 0xRRGGBBAA ints. `get` returns 0 out of bounds (arc); `set` ignores OOB; both console.warn ONCE total (module flag), no throw. Raw fast paths: getRaw/setRaw (no checks), in(), getClamp().
- Ported arc-exact: fillRect (clipped), drawRect outline, drawCircle (midpoint; NOTE `p = Math.trunc((5 - r*4)/4)` — Java int division; r=1 -> 4 px, r=2 -> 8 px), fillCircle (r=2 -> 21 px, r=3 -> 37 px — fat disc, arc-exact), drawLine (Bresenham), drawPixmap/drawPixmapRegion (1:1 clipped blit, self-draw safe via TypedArray.set), static blend (arc integer math) + empty (alpha = LOW byte).
- `toImageData()` unpacks to RGBA bytes. `fromImage(img)` via OffscreenCanvas 2D (willReadFrequently).
- Color.abgrPacked()/packRgba() in color.ts use DIFFERENT layouts — for Pixmap always use 0xRRGGBBAA (r<<24|g<<16|b<<8|a).

### PixmapPacker (font glyph cache W1-D)
- `pack(w,h)` reserves (w+2)x(h+2) allocation, returns inner rect offset by 1 -> regions never share an edge pixel. Shelf rows per page; new page when row doesn't fit; oversized rects get a dedicated page (max(pageW, w+2) x max(pageH, h+2)) — pack never fails.
- `pageImages: (OffscreenCanvas | null)[]` created LAZILY via getPageImage(i)/drawTo() (so pack() is headless-testable). `pageDirty[i]` set by drawTo — the font/texture uploader should clear it after texSubImage2D.
- `drawTo(region, (ctx, x, y) => ...)` — draw with top-left at (x, y).

### Shader / SpriteShader (batch W1-C, render agents)
- `new Shader(gl, vertexSrc, fragmentSrc)` AUTO-PREPROCESSES arc-style GLSL 100 sources to 300 es (so `/assets/shaders/*.vert|frag` can be passed verbatim after fetch). Sources already containing `#version` are used as-is. Compiles via gl.createProgram (throws with numbered source on failure).
- Shader API: bind(), abstract apply(), dispose(), getUniformLocation (cached via GL), hasUniform, getAttributeLocation/hasAttribute (cached), setUniformi/f (1-4 scalars; f also accepts {x,y}/{x,y,z}/Color objects), setUniformMatrix4(name, Float32Array, transpose=false), setUniformMatrix3, setUniform4fv. Arc statics kept: Shader.positionAttribute etc.
- `preprocessShader(src, defines?)` auto-detects stage (gl_FragData/gl_FragColor present OR (sampler* && no attribute) -> fragment; attribute present -> vertex). `preprocessShaderEx(src, fragment, defines?)` forces stage. Conversion: attribute->in (vertex), varying->out/in, texture2D(/textureCube( -> texture(, gl_FragColor -> fragColor with `out vec4 fragColor;`, `#version 300 es` first line, defines injected after version, GL_ES precision header (highp iff uncommented `#define HIGHP`, else mediump float + mediump int). Throws on source containing #version / #ifdef GL_ES / attribute-in-fragment. All 33 real shader files in public/assets/shaders preprocess cleanly (verified).
- SpriteShader = arc SpriteBatch.createShader() port adapted to OUR batch vertex layout: `a_position vec2` (arc had vec4; we build vec4(pos, 0, 1)), `a_texCoord0 vec2`, `a_color vec4` (4xUNSIGNED_BYTE normalized, keeps arc's `a *= 255.0/254.0` alpha correction). Mix color is a UNIFORM `u_color` vec4 (arc used per-vertex a_mix_color; our batch layout has no mixcolor attribute — Draw.mixcol is batch-level state). Fragment math identical to real default.frag: `fragColor = v_color * mix(c, vec4(u_color.rgb, c.a), u_color.a)`. Uniforms: u_projTrans (mat4, EXACT arc name), u_texture (sampler, unit 0), u_color (mix). API: setProjectionMatrix(Float32Array), setMixColor(Color | r,g,b,a), apply() uploads all three; mixColor defaults to clear (0,0,0,0) = no mix (arc Draw.mixcol() resets to clear).
- NOTE for W1-C batch: upload combined matrix via `shader.setProjectionMatrix(camera.combined)`; bind texture unit 0; if the batch stores per-vertex mix color later, extend SpriteShader then.

## Deviations from the letter of the contract (all documented in code)
1. `u_color` as the mix uniform name: verified against the REAL default.frag — it has NO mix uniform (mix comes from `v_mix_color` varying fed by arc's a_mix_color attribute, which our batch layout lacks). `u_color` chosen to match Mindustry's own u_color tint convention (atmosphere.frag, PlanetShader).
2. Camera: contract's `u_proj_trans` spelled `u_projTrans` everywhere (the exact name in the real shader files).
3. Camera is 2D only: no direction/up/offset fields (arc Camera has none); yDown boolean replaces libGDX's up/direction vectors.
4. Camera stores `width/height` (arc names) with `viewportWidth/viewportHeight` accessors (contract names) — both work.
5. GL.checkFramebufferStatus takes optional target (WebGL2 DOM API requires it; defaults to gl.FRAMEBUFFER).
6. PixmapPacker.pageImages entries are null until first drawTo (lazy) — enables headless pack() tests; contract showed OffscreenCanvas[].
7. OOB get/set warn: single module-level console.warn (not per-instance), no dev/prod detection (keeps it dependency-free).
8. preprocessShader signature per contract; ALSO exported preprocessShaderEx(src, fragment, defines?) for callers that know the stage (Shader uses it).

## Integration notes for other agents
- W1-C batch: use GL wrapper + SpriteShader + camera.combined. Vertex layout the shader expects: [x f32, y f32, u f32, v f32, color u32-normalized-4ub]. gl.bufferData accepts ArrayBufferView or size number (NOT ArrayBuffer — TS rejects it).
- Input agent: mouse Y must be flipped (getHeight() - clientY) to match Camera.unproject's bottom-left convention (arc does this in its backends).
- Webapp/boot agent: set camera.screenWidth/screenHeight on canvas resize if you rely on project/unproject before Core.graphics is mounted (Core.graphics takes priority once available).
- Render agent: load /assets/shaders/* with fetch -> text -> `new Shader(gl, vertSrc, fragSrc)` (auto-preprocessed); Mindustry MindShader subclasses become `class X extends Shader { apply() { setUniformf(...) } }`.

Test artifacts: /tmp/w1b-test.ts (runnable: `bun /tmp/w1b-test.ts`), source copy /home/z/w1b-test.ts (Write tool cannot write outside /home/z). Not committed to repo per rules.

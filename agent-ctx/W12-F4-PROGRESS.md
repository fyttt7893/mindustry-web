# W12-F4 PROGRESS — worldrender-low (fix track, NO browser)

## Task
Apply R8's remaining world-render defects in MY files (blockrenderer.ts + renderer.ts darkness call site):
- D3 (MED) darkness overlay z-order (draw(withDarkness) + renderer.ts darkness after tall-block flush)
- D5 scorch decals z-order (fold into D3 patch)
- D6 mapArea incremental updateDarkness (blockrenderer.ts method; env-binding.ts call site = REPORT PATCH)
- D7 nonLayer blender sort by id
- D11 dynamic-prop customShadow defer
- D4 water animation — assess effort, minimal 1:1 path if feasible
- D8 (blocks-def.ts), D9 (world.ts), D10 (weather/renderer order) — outside ownership → report patches if applicable
- D1/D2 already applied by orchestrator — DO NOT REDO.

## Ownership
- src/game/mindustry/graphics/blockrenderer.ts (all)
- src/game/mindustry/graphics/renderer.ts — ONLY darkness call-site lines (+D5 fold per R8's combined patch)
- Everything else: patches in report only.

## Milestones
- [t0] Progress file created. Read R8 + blockrenderer.ts (2013L) + renderer.ts draw() (L494-572).
- [t1] Java facts verified: Layer.java (scorch 10, block 30, blockProp 32, groundUnit 60, power 70,
  darkness 80, bullet 100, flyingUnit 115, overlayUI 120, buildBeam 122, shields 125, weather 130);
  Renderer.java L356-358 Draw.draw(Layer.darkness, blocks::drawDarkness); DecalComp.draw z=scorch;
  Floor.drawBlended L377-378 sorts blenders by id even when checkId=false (drawNonLayer path);
  TallBlock.init L25-28 hasShadow=true after Block.init L1369-1371 customShadow→false;
  LExecutor.checkMapArea L1848-50/L1877-79 → renderer.updateAllDarkness() (Renderer.java L251-254
  = blocks.updateDarkness + minimap.updateAll ONLY); CacheLayer.ShaderLayer begin/end (effectBuffer
  FBO + blit), animateWater default TRUE (SettingsMenuDialog L530), water.frag/mud/tar/slag/
  arkycite/cryofluid/space frags read; SurfaceShader.apply (u_campos=cam bl-left, u_resolution=
  camera w/h world units, u_time=Time.time); space.png + noise.png exist in public/assets/sprites.
- [t1a] FINDING: R8-D2 (wall-large seed) is NOT in the working tree (L811 still `(ry<<16)|(rx&
  0xffff)`) despite the batch-4 addendum claiming it was applied — D1 IS applied (processDirty
  uses world.tile(pos)). Will re-apply D2 (my file, exact R8 patch) + flag in report.
- [t1b] Ownership split per R8 coordination: D3/D5 mine (renderer.ts darkness-call-site block
  L532-545 only); D6 blockrenderer method mine + env-binding call site = report patch; D7/D11 mine;
  D8 (blocks-def.ts) / D9 (world.ts) / D10 (weather.ts drawZ wrap or renderer overlay loop) =
  report patches (outside ownership).
- [t2] IMPLEMENTING Unit 1: D3 draw(withDarkness) + renderer hoist, D5 decals mid-hook,
  D11 prop-shadow pre-pass flush before walls layer.
- [t3] Unit 1 LANDED (tsc clean, src/ zero errors): blockrenderer.draw(withDarkness=true)
  — Effect.renderDecals()+decalPassHooked between drawFloor and drawShadows (scorch z=10);
  queuePropShadows() pre-pass + flushStaticZ(Layer.block-0.09) before drawWallsLayer (D11;
  shadow-queue removed from drawStaticBlock, prop sprite z=32 stays queued); drawDarkness()
  gated on withDarkness. renderer.ts: blocks.draw(false), renderDecals lines removed,
  blocks.drawDarkness() inserted between flushStaticZ(Layer.darkness) and
  drawOutOfBoundsDarkness() (D3). Doc comments updated both files.
- [t4] Unit 2 LANDED (tsc clean): D7 floorDrawNonLayer blenders.sort by id (Floor.java
  L377-378 — +99999 term is always 0 on this path); D6 buildWorldTextures split into
  buildShadowTexture/buildDarknessTexture + public updateDarkness() (dark tex only,
  disposes old, clears darkDirty — Java updateDarkness L309-342); D2 seed swap re-applied
  (rx<<16|ry&0xffff, StaticWall.java L60) — the orchestrator's claimed patch was MISSING
  from the working tree.
- [t5] Unit 3 (D4 water animation) LANDED (tsc clean for my files): verbatim ports of all 7
  surface frags (token-diff IDENTICAL vs Java assets — script /tmp/fragdiff.ts) + SS_VERT;
  SurfaceShaderFx (own quad VAO, uniforms u_campos/u_resolution/u_time/u_noise/u_stars —
  SurfaceShader.apply L356-371, SpaceShader L317-328); EffectBuffer (drawingBuffer-sized,
  LINEAR+CLAMP, clear(0,0,0,0)); drawFloor wraps each ShaderLayer with begin/drawLayerRange/
  end-blit when animateWaterOn() (per-frame Core.settings read of "animatedwater" default
  true = Java Renderer.java L169 + SettingsMenuDialog L530); noise.png (repeat+linear) +
  space.png (mirroredRepeat+mipmapLinearLinear) async standalone textures; fallback = direct
  draw until texture ready / shader fails / animateWater off. dispose() cleans the FBO.
- [t6] FINAL: renderer.ts doc pass-list updated; lint runs 1+2 CLEAN (max used).
  Headless smoke (agent-ctx/W12-F4-smoke.ts, renderer-first order): imports OK,
  animateWaterOn()=true, updateDarkness exists, renderer.blocks===blockrenderer.
  NOTE: importing blockrenderer/minimap FIRST trips a PRE-EXISTING module cycle
  (minimap→…→renderer→blockrenderer→minimap TDZ) — verified minimap-alone fails
  identically; NOT a regression (my change added zero module edges — `Effect` was
  added to an existing effects import). Harnesses must import renderer or the boot
  path first (A7's harness does).
  src/game/mindustry/world/blocks/production.ts currently has 4 tsc errors —
  W12-F1's concurrent edits, NOT mine (my two files: 0 errors).

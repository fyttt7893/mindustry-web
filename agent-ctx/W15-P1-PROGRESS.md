# W15-P1 patch-batch PROGRESS

Queue: 12 items from wave reports. Applied in priority order; tsc after each.

## Milestones
- [x] Read W15-SHARED-BRIEF.md; created this file.
- [x] Q1: tsc blocker widgets.ts:3158 — ALREADY RESOLVED by M1/M2 (listener signature now
      type-correct; src/ has 0 tsc errors at start). No action needed.
- [x] Q2: Label.getPrefWidth wrap→0 applied (widgets.ts L357-363 + comment refresh in
      dialogs-techtree.ts L1050-1057 — F4's wrapFit stays, now redundant). tsc clean.
- [x] Q3: launch fade banner — loadrenderer.ts WorldLoad.toFront() added; launchanim.ts
      FadeOverlay.act calls worldLoad.toFront() (Java CoreBlock L335/L349 verified).
      tsc clean, dev.log compiles.
- [x] Q4: duct-bridge b.range=4 applied (blocks.ts L2684-2688; Java DirectionBridge L31).
      DuctBridgeBuild.range getter now reads 4.
- [x] Q6: F8b patches applied: inputhandler.ts validPlaceIgnoreUnits + ai/plans.ts
      validPlace — Build.java L224-227 floor branch (instanceof FloorBlockDef/
      OverlayFloorBlock from blocks-def, aliased to avoid the tile.ts FloorBlock
      TYPE name clash) + !type.environmentBuildable() in the checkVisible branch
      (Build.java L194-196). tsc clean, dev.log compiles.
- [x] Q7: transport ghost — inputhandler.ts drawPlan: conveyor families draw
      name-0-0 belt frame; duct/armored-duct draw bottom-0 (alpha 0.5) + top-0,
      both rotation*90, pulse mixcol as existing (Java Conveyor.java L72-78 /
      Duct.java L73-83; bits[0]=0 simplification per F2's patch). tsc clean.
- [x] Q8: custom maps persistence — launcher.ts boot now chains
      maps.loadCustomMaps() after loadDefaultMaps() (Java Maps.load parity).
- [x] Q9: invalid-map validation — game.ts: MapIO.loadMap failures throw
      InvalidMapError("@map.invalid") (World.java L350-357); 'contentcreate'
      stage runs the Java L358-392 core-count validation (nospawn/.pvp/.attack)
      with world.setInvalidMap wired; dialogs.ts recoverFromMapLoadError shows
      the InvalidMapError message verbatim (composes with F10b's recovery —
      no duplication). tsc clean.
- [x] Q10: editor resize keeps buildings — dialogs-editor.ts resize(): two-pass
      (bare tiles then re-create CENTER buildings w/ team+rotation via setBlock,
      Java MapEditor.resize L304-360 reuses tiles; single-pass would clobber
      multiblock parts; direct setBlock not mutate — Java does no undo here).
- [x] Q11: mobile leftovers — mobileui.ts swapdiagonal default true→false (x2,
      Java arc Settings default) + stale glyph-raster comment refreshed; MapPlay
      Dialog: port-only buttons .pad(3) dropped (Java addCloseButton has no pad;
      12px narrower) + preview size now Java L72 (mobile landscape 150, else
      250). Residual ~426px width = vanilla parity on 412 logical screens.

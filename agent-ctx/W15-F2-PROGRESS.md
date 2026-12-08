# W15-F2 Transport render fix — PROGRESS LOG

Task: (a) Ducts parallel/flush against output building render wrong (Erekir).
(b) Serpulo conveyors: items inside NOT displayed + wrong textures (belt frames/edge-caps/corner blends).

## Status: DONE (report: agent-ctx/W15-F2.md)

## Milestones
- [x] Read W15-SHARED-BRIEF.md
- [x] /home/z/mindustry-ref DOES NOT EXIST in this sandbox. Internet works —
      ground truth fetched from GitHub tag v159.7 into /tmp/msrc (full core source,
      from the release tarball) + /tmp/mref. Successor: re-fetch if /tmp wiped:
      `curl -sL https://codeload.github.com/Anuken/Mindustry/tar.gz/refs/tags/v159.7`
- [x] Read Java: Conveyor/Duct/DuctRouter/DuctBridge/ArmoredConveyor/ItemBridge/
      Sorter/Router/Autotiler/BlockRenderer/Block/BuildingCacheLayer/ContentLoader
- [x] Read port: distribution.ts (2881 LOC — the REAL conveyor/duct code; transport2.ts
      is stack-conveyor/mass-driver) + blockrenderer dispatch + batch (Draw.z = no-op hint)
- [x] Atlas verified (sprites.aatls): conveyor-{0..4}-{0..3} ×3 families, duct-top/bottom-0..4,
      armored-duct-top-0..4, duct-bridge-*, duct-router-top, item-<name> for all items.
      BARE item names ('copper') DO NOT EXIST (extraction dedup gap).
- [x] ROOT CAUSES: (1) squareSprite never computed from block_colors.png alpha
      (ContentLoader.java L151) → Autotiler bits[4] mask always 0 → no 0.75-tile blend
      stubs toward non-square output buildings (complaint a). (2) ConveyorBuild
      buildBlending was a simplified stub (wrong blendbits/scales, blending≡0, bits[3]
      instead of bits[4]) → wrong belt textures (complaint b). (3) Item draw used
      item.name region (missing) → items invisible (complaint b). (4) Missing
      Layer.blockUnder blending-slice loop. Decoded 110 non-square names from PNG.
- [x] FIXES APPLIED (distribution.ts + transport2.ts):
      - NON_SQUARE_SPRITES (110 names) + blockSquareSprite() (exported) used by
        buildBlending bits[4] + StackConveyor stubs (transport2 L558/L568)
      - blockRotatedOutputAt() = Block.rotatedOutput(x,y,dest) incl. StackConveyor
        build-state override (duck-typed rotatedOutputNow) — used by lookingAtEither,
        blendsArmoredBase/Duct/Conveyor
      - conveyorBlends + blendsArmoredConveyor (conveyorFamilyNames gate) — verbatim
      - ConveyorBuild: verbatim buildBlending, blending=bits[4], full draw() with the
        blockUnder sliced-stub loop, body at block-0.2, items at block-0.1 with
        item.icon() regions
      - Router/Sorter draws verbatim (no item sprites — Java has none; sorter cross
        @Load chain '-cross' → 'cross-full')
      - ArmoredConveyor acceptItem restriction (ArmoredConveyor.java L30-33)
      - StackConveyor stack item icon → lastItem.icon() (was item.name → null)
- [x] tsc --noEmit: clean for src/** (only pre-existing agent-ctx/skills errors)
- [x] eslint both files: clean
- [x] Report written: agent-ctx/W15-F2.md

## Remaining (in report)
- inputhandler.ts drawPlan conveyor/duct ghost patch (F7 owns) — exact code in report
- Optional loadColors port into block.ts/content (then table can be dropped)
- Atlas extraction gap note (bare item/conveyor/duct regions) for orchestrator
- DuctRouter/ItemBridge/OverflowDuct/duct-bridge draws verified 1:1 — no change needed

## Notes for successors
- Java ref: /tmp/msrc (tarball extract). Port atlas: public/assets/sprites/sprites.aatls
  (binary AATLS; region list = `rg -ao '[a-z0-9\-]{3,}' sprites.aatls | sort -u`).
- block_colors.png pixel i = block content id i (Java registration order = blocks.ts
  load() order — 446 entries incl. build1..16); RGBA byte order → alpha = low byte.
- distribution.ts↔transport2.ts import direction: transport2 → distribution ONLY
  (blockSquareSprite exported from distribution; no cycle).

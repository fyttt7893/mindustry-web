# W14-A7 Progress — Beam node placement preview

Task: Laser node (BeamNode, Erekir) shows no placement preview. Diagnose + fix.

## Milestones
- [x] Read W14-SHARED-BRIEF.md (round-7 item 9) + W12-A3c.md + W13-R3.md
- [x] NOTE: /home/z/mindustry-ref Java tree is GONE from this sandbox (only
      ui/dialogs/PausedDialog.java survives — W14-A5's). Relied on W12-A3c's
      line-by-line citations (verified session) + recalled v159.7 sources.
- [x] Static trace: inputhandler L3611-3644 ghost pass → drawBlockPlace
      (production.ts L1339, R3-D1 guard skips only BeamDrill/WallCrafter) →
      drawPowerBlockPlace (powerblocks.ts L936) → isBeamNodeBlockName('beam-node')
      ✓ registered → drawBeamNodePlace (L854). Dispatch chain INTACT.
- [x] **FINDING 1 (atlas gap, confirmed via strings sprites.aatls)**: extracted
      atlas has NO `block-beam-node-full` / `block-beam-tower-full` (only
      `-ui` + bare `beam-node`/`beam-tower` world sprites). inputhandler.drawPlan
      L3777 does `findRegion(block.icon())` (icon() = `block-<name>-full`) with
      NO fallback → early return → NO ghost sprite. ~100 blocks lack -full
      (walls, power-node, beam-node, beam-tower…) but on The Onset the tutorial
      blocks (duct/plasma-bore/turbine-condenser) all HAVE -full → user only
      noticed beam node. Vanilla Block.load: fullIcon = atlas.find(name+"-full",
      region) — falls back to base sprite.
- [x] Cursor check: port cursor = CSS url() sprite (platform-level, arc
      Graphics.java port) — drawn by browser OVER canvas, same as vanilla
      desktop OS cursor. Not a z-order bug in-scene. 64x64 center-hotspot CAN
      cover a 1-tile ghost (user's "被鼠标挡住" hunch) but can't hide 10-tile dashes.
- [x] Browser attempt 1: FAILED (dev server died mid-boot at 13:08 — restarted by
      someone, then Fast-Refresh reload loops from other agents' edits wedged the
      page; second open → ERR_CONNECTION_REFUSED, server gone). Closed browser.
- [x] Runtime-equivalent proof of the atlas gap: parsed sprites.aatls directly
      (node script, port's own parseAatls format) — 5182 regions; beam-node/
      beam-tower bare world sprites + block-*-ui exist; block-*-full MISSING.
      All placeable walls/power nodes/beam blocks: bare OK, NO -full.
- [x] Dash path audit (drawBeamNodePlace → Drawf.dashLine → Lines.dashLine →
      lineRegionColors): code 1:1 with Java (W13-V1 ground truth + W12-A3c
      citations); no runtime hazard (world.build OOB → null, no throw).
      Dashes DO render; the missing GHOST is the whole bug ("预览图").
- [x] FIX LANDED (my file): graphics/drawf.ts +`Drawf.planRegion(block)` —
      Java Block.load fullIcon fallback chain (icon() ?? block.region), with
      import of findRegion from behavior-bridge (verified no import cycle).
      tsc: my files clean (remaining errors are launchanim.ts/dialogs-campaign.ts
      — other agents' in-flight edits).
- [x] Report patch P1 prepared: inputhandler.ts drawPlan L3777
      `findRegion(block.icon())` → `Drawf.planRegion(block)`.
- [ ] Browser verify (ghost + dashes) — retry when server returns
- [ ] Final report agent-ctx/W14-A7.md

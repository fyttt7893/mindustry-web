# W11-F4 PROGRESS — conduit liquid-flow patches (distribution.ts)

## Task
Apply W11-R5 defects D1-D4 (+ LOWs D5/D6/D7 if quick) to `src/game/mindustry/world/blocks/distribution.ts` (sole ownership).

Defects:
- D1 HIGH: ConduitBuild.acceptLiquid missing (Conduit.java L241-245 + ArmoredConduit.java L25-26)
- D2 MED: LiquidBridgeBuild.acceptLiquid missing (ItemBridge.java L434-439)
- D3 MED-HIGH: DirectionLiquidBridgeBuild inherits acceptItem → `items!.total` null crash (DuctBridge.java L60-67)
- D4 MED: findLink radial scan vs Java lastBuild heuristic (ItemBridge.java L167-173)
- D5 LOW: ItemBridgeBuild.shouldConsume (ItemBridge.java L495-497)
- D6 LOW: linkValid dropped clause (ItemBridge.java L152)
- D7 LOW perf: per-frame findRegion string allocs → cache (Java @Load regions)

## Milestones

### t0 — setup
- Read W11-SHARED-BRIEF.md (batch 4 addendum) + W11-R5.md section 2. ✅
- Read Java: Conduit.java (acceptLiquid L241-245), ArmoredConduit.java (L23-27),
  ItemBridge.java (findLink L167-173, linkValid L149-155, acceptLiquid L434-439,
  shouldConsume L495-497, playerPlaced L211-220), DirectionLiquidBridge.java,
  DuctBridge.java (acceptItem L61-67), BuildingComp.java (base acceptItem/acceptLiquid).
- Read TS: distribution.ts (2787L), building.ts base signatures, apply.ts wiring
  (conduit/pulse-conduit/plated-conduit/reinforced-conduit → ConduitBuild;
  bridge-conduit/phase-conduit → LiquidBridgeBuild; reinforced-bridge-conduit →
  DirectionLiquidBridgeBuild; liquid-junction* → LiquidJunctionBuild —
  instanceof build class == Java `block instanceof X` for vanilla).
- Verified: ItemBridgeBuild.findLink(x,y) only called from playerPlaced (contained);
  playerPlaced IS wired (buildblock.ts L783 = Java ConstructBlock L109);
  no findRegion result is mutated (cache-safe); TS `this.tile === null` on the
  narrowed `declare tile: Tile` compiles (scratch-tested, strict).
- Hand-traces done: D1 base gate + armored gate, D2 checkAccept unlinked→false,
  D3 crash path (duct moveForward→inherited acceptItem→items!.total on null).

### t1 — edits (applying)
- [x] D7 cachedRegion helper + replace 40 findRegion call sites
- [x] D1 ConduitBuild.acceptLiquid (+armored gate)
- [x] D2 ItemBridgeBuild.acceptLiquid (Java location, inherited by LiquidBridgeBuild)
- [x] D3 DirectionLiquidBridgeBuild.acceptItem → false
- [x] D4 lastItemBridgeByBlock + findLink lastBuild heuristic + playerPlaced
- [x] D5 ItemBridgeBuild.shouldConsume
- [x] D6 linkValid missing clause
- tsc: ✅ 0 errors in src/** (only pre-existing agent-ctx/skills scratch errors remain;
  distribution.ts clean — baseline unchanged).
- lint: ✅ clean (1 of 2 budget used, single run).
- Fixed a self-introduced bug before it shipped: the replace_all also rewrote the
  cachedRegion helper's internal call → infinite recursion; reverted that one line
  to `findRegion(name)`.
- Post-edit hand-traces:
  - D4 chain: place A, place B in range → findLink returns A (link -1, valid,
    not same tile) → playerPlaced configures A.link=B.pos; B becomes lastBuild.
    Adjacent bridges skip (proximity check) = Java. Dead lastBuild → linkValid
    false (air block) = Java.
  - D5 regression check: updateConsumption for consumer-less blocks uses
    shouldConsume; linked+enabled → 1 (unchanged), unlinked never calls
    updateTransport anyway, logic-disabled → 0 (Java-equal stall).
  - D3 gating: every item path (duct moveForward, DuctRouter/OverflowDuct/DuctJunction
    targets, dump) calls acceptItem before handleItem → unreachable now.
  - D7: verified no findRegion result is mutated anywhere (only tmpTr1 clones in
    topHalf/botHalf + one-time rotateRegions build) — cache-safe.

## Remaining work
- None in distribution.ts for D1-D7. NOT applied (out of scope/ownership):
  - D8 LOW (UI): bridge drawSelect/drawConfigure/onConfigureBuildTapped +
    DuctRouter drawItemSelection still missing.
  - R5-B1/B2 (buildblock construction visuals) belong to A1d.
  - drawers.ts still has ~8 per-frame findRegion call sites (L279/334/1141/1606/
    1639/1648/1654/1780) that could use the same cachedRegion memo — file not in
    my ownership matrix; one-liner for the orchestrator: replicate the
    cachedRegion helper in drawers.ts (or export it from behavior-bridge.ts) and
    swap the per-frame call sites.
- Final deliverable: agent-ctx/W11-F4.md ✅

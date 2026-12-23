# W10-A1 Progress — Click-to-mine input (player unit)

## Task summary
User cannot click an ore tile to make the player unit mine it. Unit-side mining logic exists in
`src/game/mindustry/entities/unit.ts` (~L799-890, MinerComp port). Mission: port the Java INPUT side
(`DesktopInput` tap dispatch + `InputHandler.tryTapPlayer/canTapPlayer/tryBeginMine/tryStopMine/canMine`)
into `src/game/mindustry/input/inputhandler.ts`, wire full Java tap ordering, port `doubletapmine`
setting (default false), verify unit fly-to/beam/deposit/sound flow statically, port right-click cancel.

## Ownership
- Own (edit rights): `src/game/mindustry/input/inputhandler.ts`, `src/game/mindustry/input/*.ts`
- Shared exception: minimal surgical mining-focused edit in `src/game/mindustry/entities/unit.ts` allowed if hook missing (unit.ts otherwise owned by review-only W10-R6).

## Milestones

### M1 — Java reference read + port gap analysis (done)
- Java refs read: `DesktopInput.java` L695-732 tap dispatch, L608-610 right-click mine cancel, L794
  drop-on-release; `InputHandler.java` L1968-2314 (checkConfigTap/tryTapPlayer/canTapPlayer/
  tryBeginMine/tryStopMine/canMine/tryRepairDerelict/tryDropItems/canDepositItem), L949 cooldown tick;
  `BuilderComp.java` L301-315; `MinerComp.java` (whole); `UnitType.java` L1477-79/L1597-1628/L1172-73;
  `Drawf.java` L521-541; `MinerAI.java`; `PlayerComp.java` (no mining); `UnitComp.java` update() L652-852.
- KEY FINDING: Java desktop has NO auto-approach of the player unit to mineTile (task premise wrong);
  UnitComp.update() has no mining branch and PlayerComp.updateUnit is a no-op — the player flies
  within mineRange (70) manually. MinerAI does the approach for AI units only (already ported at
  unit.ts L1128-1148). Port matches Java 1:1 (no approach for player).
- `doubletapmine` setting: already registered default=false in port dialogs.ts L709 (Java
  SettingsMenuDialog.java L416). Only a read was needed.
- `minelaser`/`minelaser-end` atlas regions exist in sprites.aatls; UnitType.init (units.ts L1676)
  resolves mineBeamOffset for every unit.
- Gaps found: (1) no tap→mine chain (inputhandler.ts only did tileTapped+shooting); (2) NO mine beam
  draw anywhere (unitrenderer.ts drawUnit lacks UnitType.draw's drawMining call — file NOT owned;
  beam drawn from inputhandler.drawOverlays with citation + deviation note); (3) no tryTapPlayer/
  droppingItem/drop flow; (4) no right-click mine cancel; (5) unit.ts mining update already complete
  (progress/pickup/core-deposit/beam-sound/pulverize).

### M2 — inputhandler.ts edits (done)
All in `src/game/mindustry/input/inputhandler.ts` (owned):
- Header SOURCES/DEVIATIONS updated (tap chain + beam-in-overlay-pass note).
- Imports: `Color` (arc/graphics/color), `contentUnlockedNow` (game/research). Dropped unused Layer import.
- `playerSelectRange = 11` module const (Java InputHandler.java L55 desktop).
- New fields (L218-225): `selectMillis`, `prevSelected`, `droppingItem`, `itemDepositCooldown`.
- `update()` L330-331: `itemDepositCooldown -= Time.delta / 60` (Java InputHandler.java:949).
- `begin()`/`reset()`: clear droppingItem/itemDepositCooldown/prevSelected/selectMillis (Java reset L923).
- `pollInputPlayer()`:
  - L539-545 right-click mine-cancel (Java DesktopInput.java:608-610; minimap-shown check noted as
    covered by hasMouse gating).
  - L565-596 FULL tap dispatch chain 1:1 (Java DesktopInput.java:722-732): checkConfigTap →
    tryRepairDerelict → tryTapPlayer → tileTapped → activelyBuilding → droppingItem →
    tryStopMine/tryBeginMine (prevSelected+selectMillis 500ms double-tap) → hasKeyboard → shooting;
    selectMillis/prevSelected updated after tap (L731-732).
  - L615-619 select-release `tryDropItems` (Java DesktopInput.java:794).
- New methods L1599-1787: checkConfigTap (L1968-70), tryTapPlayer (L2032-38), canTapPlayer (L2040-42),
  tryBeginMine (L2044-51), tryStopMine both overloads (L2053-68), canMine (L2083-90 incl.
  floor/overlay playerUnmineable + doubletapmine), doubleTapMine (settings read, default false —
  SettingsMenuDialog.java L416), playerActivelyBuilding (BuilderComp.java L301-309, core-builder
  deviation documented), tryRepairDerelict/canRepairDerelict (L2070-81), tryDropItems (L2284-2306 +
  transferInventory L512-30 + dropItem L673-83), canDepositItem (L2308-14).
- drawOverlays L2038-2051: mining beam for every mining unit (Java UnitType.draw L1477-79);
  drawMiningBeam L2177-2204 (UnitType.java L1607-28: swing/flash/color/unitLaserOpacity/accent
  4-poly on player tile); drawLaser L2213-2231 (Drawf.java L521-41, minelaser regions L1172-73).
- Verified: tsc --noEmit → no errors in src/** (only agent-ctx/tmp/font-probe.ts leftover errors,
  not mine); targeted `eslint inputhandler.ts` clean.

### M3 — static end-to-end trace (done)
Click ore in range, empty stack: checkConfigTap F → repair F → tryTapPlayer F (no items) →
tileTapped(null) F → not building → not dropping → tryStopMine F → (doubletapmine off → B true) →
tryBeginMine: canMine = !hasMouse && alive && validMine(70) && result(copper) && acceptsItem &&
ore overlay bypasses floor.playerUnmineable → mineTile set, NO shooting. Unit update() →
updateMining(): progress 50+15*hardness ticks → addItem / near-core instant deposit (offloadImmediately
= player), Fx.pulverizeSmall puffs, loopMineBeam sound; validMine fails when out of range → auto-stop.
Click same tile again → tryStopMine consumes (stop). Right-click (not placing/plans/command) →
mineTile=null + breaking mode. Player does NOT auto-approach (Java desktop parity — see M1 finding).
Items flow: tap own unit → droppingItem; release over accepting building → deposit (acceptStack/
handleStack, cooldown), over ground → Fx.dropItem + clearItem (Java v7 drops no pickup entity).

### M4 — parity fixes after self-review (done)
- selectMillis/prevSelected update moved to the END of the whole left-tap block (Java L731-732 updates
  them for EVERY select tap, including placing/command branches — matters for double-tap-mine edges).
- pollInputPlayer end guard now uses the full Java InputHandler.canShoot chain (L2267-2270: no shooting
  while placing/dropping/activelyBuilding/MINING/commandMode) + the port's unit-disarm check, so a tap
  on a non-mineable tile while mining can't leave weapons firing (Java DesktopInput L821-823).
- Verification: `bun run lint` (both allowed runs) PASSED clean; `tsc --noEmit` clean for src/**
  (only pre-existing agent-ctx/tmp/font-probe.ts parse errors remain — not mine, outside src/).
- dev.log tail: server healthy, no compile errors.
- NO unit.ts edit needed (its MinerComp port was already complete; mining()/validMine/getMineResult/
  updateMining/deposit/sound all present; `mining()` lacking the `&& !activelyBuilding()` term is
  behaviorally identical since no unit in this port holds build plans).

## Remaining work
- (Optional, for a later wave) Move the mine beam draw from inputhandler.drawOverlays into
  unitrenderer.drawUnit (Java UnitType.draw L1477-1479) at Layer.flyingUnit+0.1 for exact layering —
  unitrenderer.ts is not owned by W10-A1; current overlay-pass placement is visually near-identical.
- (Optional) Port the drill CURSOR over mineable tiles (Java DesktopInput L863-865 ui.drillCursor) —
  needs custom CSS cursors; skipped (no browser-use task).
- (Optional) Expose control.input.isDroppingItem()/canDropItem() if the inventory fragment ever needs
  the Java drag-drop-to-deposit UI (InputHandler L2276-2282).

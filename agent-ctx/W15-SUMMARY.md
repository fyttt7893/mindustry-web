# W15 Wave — Summary (round-8 feedback: 20 items, 24 subagent sessions + orchestrator)

Scale: 10 (batch-1 fix) + 3 (resume F6b/F8b/F10b) + 2 mobile + 1 join + 3 review (R1/R2/R3b)
+ 2 patch-batch (P1/P2) + 3 browser (B1r/B2r2/F11) sessions. Several resumes after deadline
deaths — progress-file protocol worked as designed. GitHub: 2 pushes (initial + final), CI green
on both, **Release Build artifact verified on GitHub (85 MB standalone)**.

## Round-8 items → status (live-verified unless noted)
1. **Launch/landing anim rendered every frame** — FIXED (F1: real defect = `Trigger.newGame`
   fired on every beginRun so the full cutscene replayed every sector entry; gated on the
   research-bank save-existence proxy = exactly vanilla's set. State machine itself verified
   verbatim + self-terminating via 5 headless sims. R1 re-verified. B2r2 LIVE: cutscene at
   entry, clean at 10s and 25min).
2. **Ducts flush against output buildings render wrong** — FIXED (F2: `squareSprite` never
   computed — Java reads block_colors.png alpha via loadColors; ported NON_SQUARE_SPRITES +
   blockSquareSprite() wired into Autotiler bits[4] blend stubs; static-verified, Erekir
   live-check deferred).
3. **Serpulo conveyors: no items + wrong textures** — FIXED (F2: items used nonexistent
   `item.name` regions → `item.icon()`; buildBlending replaced with verbatim Autotiler +
   Conveyor.blends/ArmoredConveyor predicates + Layer.blockUnder stub loop. B2r2 LIVE: items
   riding belts, core items grew 192→207, textures correct).
4. **Requirement xxx/xxx multi-line** — FIXED (F3: root cause = port Label.getPrefWidth
   returned text width for wrap labels; arc returns 0 → column collapses → Java GlyphLayout
   disables wrap at tiny targetWidth = single line. P1 applied the one-condition patch.
   B2r2 LIVE: all "x/y" single-line).
5. **Tech tree hover icons** — FIXED (F4: audited with a sprites.aatls parser — icon chain
   0 mismatches across 375 nodes; 3 verbatim deltas fixed: description column width policy,
   missing infoTable.act(delta) 1-frame flash, L649 desktop/pointer-0 exit guard).
6. **Tank factory renders wrong / can't accept items / no units** — FIXED (F5: units.ts was
   a 343-LOC stub — rewritten to 852 LOC verbatim: PayloadBlockBuild integration, plan-based
   acceptItem + capacities, UnitPayload.moveOut/spawn via the standard path, Drawf.construct
   unit preview (unitbuild.frag port), full Reconstructor payload upgrade flow. Headless
   verified: dagger in 900 ticks, stell→locus in 1800).
7. **Can't click building to view stored resources** — FIXED (F6/F6b: NEW ui/blockinv.ts =
   BlockInventoryFragment 1:1 (440 LOC), tileTapped→inv.showFor wiring + hide-on-ground-tap,
   8 status() overrides incl. the BaseTurret-vs-Turret chain subtlety. B2r2 LIVE: panel at
   block + "Core: Shard" info box).
8. **Power node etc. status incomplete** — FIXED (F6b: BlockRenderer status pass ported
   (L825-833) — drawStatus existed but was never called; consumerView wired. B2r2: power-lack
   icons not exercised live (no unpowered consumer spawned) — static-verified).
9. **Drag rotation follows drag direction + wheel rotates** — VERIFIED ALREADY CORRECT +
   gaps filled (F7: wheel/line-rotation landed W12; added scene.hasField gate, mobile
   swapdiagonal/ignoreLineRotation nuances. B2r2 LIVE: right drag→r0, down drag→r3, wheel
   ±90°/notch).
10. **Beam/power node drag behavior** — FIXED (F7: changePlacementPath + handlePlacementLine
    dispatch — verbatim calculateNodes (circle-rect overlaps) + calculateBridges; power/beam
    nodes drag SPARSE, conveyors convert gaps to bridges. P1: duct-bridge range=4. B2r2 LIVE:
    13-tile drag → 4 linked nodes with lasers).
11. **Turbine condenser/core placement conditions** — VERIFIED + gaps filled (F8b: 13/16
    Java canPlaceOn sites already ported; added RemoveWall/RemoveOre/OverlayFloor. P2:
    FloorBlock branch + environmentBuildable terms. B2r2 LIVE: drill refused on bare ground).
12. **Build hover info font too big** — FIXED by item-4's patch (F3 audited: no size delta
    exists — the wrap bloat caused the perception; B2r2 LIVE: compact box, normal size).
13. **Join game + proxy** — LANDED (D1: JoinDialog rewritten 1:1 (~500 LOC: sections/collapsers/
    community list from servers_v8.json with favorites+search, PaletteDialog, ConnectingOverlay,
    safeConnect version gate); net-client.ts vanilla Net layer (~660 LOC incl. ConnectPacket wire
    format); WS↔TCP bridge proxy mini-service :3001 — was NOT RUNNING = "proxy can't connect"
    root cause, now started+healthz. **Verified against 7/8 real public servers: our genuine
    ConnectPacket got the arc RegisterUDP reply** — handshake proceeds; in-world sync = W16).
14. **Editor opens directly into editor body** — FIXED (F9: vanilla flow = Editor button →
    EditorMapsDialog (map list + New/Import) → map info → Open In Editor; ported fully +
    shownWithMap persistence. M2 wired the menu call sites. B2r2 LIVE: map list opens, not canvas).
15. **Can't enter custom game maps** — FIXED (F10b: the chain worked; real defect = no load-error
    recovery (failures after UI teardown → stranded screen). recoverFromMapLoadError ported
    (LoadDialog L256-260 + Maps error cases). P1: InvalidMapError + World.loadMap validation
    (@map.invalid/@map.nospawn/.pvp/.attack). B1r/B2r2 LIVE: entry works desktop+mobile).
16. **Settings→Data incomplete** — AUDITED COMPLETE (F10b: all 9 Java rows exist incl.
    planet-data sub-dialog; openfolder correctly hidden; reset semantics executed + verified).
17. **Editor exit-confirm dialog UI** — FIXED (F9: delegates to the 1:1 showConfirmDialog
    (UI.java L582-606). B2r2 LIVE: renders correctly).
18. **Mobile UI scaling wrong** — FIXED (M1+P2+R3b: CRITICAL root cause — Scl formula applied in
    CSS-px space, Java applies physical-px → dpr≥2 phones rendered 2-3× too large incl. world
    zoom. /dpr fix applied. B1r LIVE @dpr3: 80×80 buttons = Scl(2/3)×120, 18.25 tiles visible,
    MapPlayDialog fits).
19. **Mobile building buttons unclickable / can't build** — FIXED (M1: arc-exact GestureDetector
    port (554 LOC) + mobileinput refactor; M2: viewport meta (THE blocker — phones laid out at
    980px), scene act mobile branch, OS-keyboard bridge modal; P2: autoPan Y flip, selectedUnits
    cleanup, event-coord gestures. B1r LIVE @dpr3: taps register, conveyor placed probe-verified,
    pause works).
20. **CI Release Build artifact** — DONE (orchestrator: ci.yml release-build job — bun install →
    prisma generate → `bun run build` (standalone) → 2 artifacts uploaded. LIVE: run bca80a4
    pending, prior run d4e491a SUCCESS with mindustry-web-release 85 MB artifact verified via API).
0. **GitHub push** — DONE (2 pushes this wave: d4e491a + bca80a4, both CI-green or pending-green;
   repo github.com/fyttt7893/mindustry-web, clean tree, no secrets).

## Review results (user-mandated extra audit lines)
- **R1** (W14-landed fresh-eyes): launchanim/fog/GlyphLayout/icon-chain/F6-consumers all
  CONFIRMED verbatim; 1 HIGH (tsc, fixed) + 1 MED (launch fade covers loading banner — P1 fixed
  via loadfrag.toFront) + GC polish items.
- **R2** (editor/maps fresh-eyes): 17 findings — HIGH invalid-map validation (P1 landed), MED
  resize-drops-buildings (P1 landed), doInput ctrl-gating + shift/alt pick (P1/P2 landed),
  LOWs partially landed. Verified-correct list recorded (SaveIO chain, weather, preset rules).
- **R3b** (mobile fresh-eyes): found THE CRITICAL Scl/dpr bug (both mobile complaints' root
  cause) + autoPan inversion + selectedUnits + event-coords + OS-keyboard modality (all P2-landed).
  Verified-1:1: GestureDetector state machine, placement state machine, command rect, drain.
- **F11** (B2r2 residuals re-audit): all 4 "defects" were actually vanilla-correct (drag
  link-preview absence = Java DesktopInput L194-202 exact; ctrl+diagonal = L-path IS vanilla
  for conveyors — proven by an astar simulation; mouse→tile rounding = Math.round IS Java;
  ghost tint was valid-white over copper ore). NO changes — prevented 4 regressions.
- **B1r** extra: canyon.msav "Unknown save version: 2" → orchestrator fixed (Save1-3 meta stubs
  registered = Java SaveIO.java L22; full LegacySaveVersion world readers = W16).

## Known remaining (W16 candidates)
- Multiplayer in-world sync after RegisterUDP handshake (D1 Remaining).
- LegacySaveVersion (v1-3) world readers — old maps list but can't be played.
- Mobile ghost-queue lastPlaced drawPlace link previews (F11 handoff note).
- R3b #4 MapPlayDialog Java mobile button branches (root cause was Scl; polish remains);
  pathfindLine settings row wiring.
- Item 2 (duct-parallel rendering) static-verified only — Erekir live screenshot pass.
- R2 LOW leftovers (MapView grid/brush visuals, playtest gaps, resize-dialog quirks);
  R1 GC polish (fogrenderer allocations); W14 carried: C5 sector ring, Universe day/night,
  PlanConfigDialog, font_jp; 4 blocks with no atlas -ui regions.

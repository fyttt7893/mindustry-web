# W10-F1 — Input HIGH fixes (batch 2, fix track)

## Task summary
Fix HIGH-severity input bugs found by W10-R1, in priority order:
1. H1 pointer multi-button release bug (arc/input/input.ts)
2. H2 keyboard actions without dialog guards (inputhandler.ts L388-435)
3. H3 space pause double-handled (inputhandler.ts + hud.ts)
4. M2 tileTapped over-consumes taps
5. M3 wrong canShoot predicate (reconcile with W10-A1's version)
6. M6+A3 leftover eyedropper lock gate in pickBlockAt
7. If time: M7 wheel zoom over scroll focus; M4 keybind gaps (hud.ts keybind section)

## Ownership
- `src/game/arc/input/input.ts`
- `src/game/mindustry/input/inputhandler.ts`
- `src/game/mindustry/ui/hud.ts` (space handler + keybind section ONLY)
- Do NOT touch unit.ts / research.ts / blocks.ts

## Milestones
- [2025-xx-xx] Created progress file. Read W10-SHARED-BRIEF.md (incl. batch-2 addendum),
  W10-R1.md (work list), W10-A1.md (mining landed; canShoot chain wired L588-591 area),
  W10-A3.md (placementUnlocked export exists in game/research.ts; eyedropper one-liner
  spec in its Remaining §1). Next: read the three owned TS files + Java references.
- [M1/H1 DONE] `arc/input/input.ts`: replaced onPointerUp/onPointerCancel with shared
  emitPointerUp(e, cancel): mouse/pen ups now take the button from e.button (not the
  stale `touched` entry), keep the pid→0 mapping while `e.buttons !== 0` (delete only on
  last release / cancel), keep touched[0] while other buttons held. Added
  evictedMousePids set (acquirePointerIndex eviction now records losers; their later
  ups map to 0 so key state can't get stuck; cleared in resetState). Java: SdlInput.java
  L48-66, KeyboardDevice.java L52-61. Traced H1 repro (hold L, tap R, release R, release
  L) + reverse order + pen-evicts-mouse edge: all releases now emit TouchUp with the
  correct button. No consumers of isTouched()/getTouchesCount() outside input.ts
  (verified by grep) so touched-map semantics change is safe.
- [M2/H2/H3/M6/M7 DONE — inputhandler.ts]
  - H2: keyboard section (now ~L455-525) gated `!hasField` (hasField=hasField()||
    hasDialog(), matching Java DesktopInput L469-475 early return + pollInputPlayer
    L583 hasField return): ESC/R/E/Q/shift dead while chat/dialog open. commandMode
    got Java L300-310's else-branch (forced OFF when a block is selected).
  - H3: DELETED inputhandler's space-pause block (sole owner = hud.ts); removed
    now-unused `State` from the state import.
  - M2: tileTapped rewritten 1:1 to InputHandler.java L1973-2028 (consumed only
    for commandable+commandMode / configurable / config-fragment switching /
    consumesTap; tapped() called when not consumed; configureSound; onConfigure
    BuildTapped switching; hasConfigMouse guard). inv.showFor + planConfig +
    commandBuildings documented N/A. Clicking own conveyor now falls through to
    shooting like Java.
  - M6/A3 leftover: pickBlockAt gate → `(state.rules.editor || (block.isVisible()
    && placementUnlocked(block)))` per Java updatePick L164; import updated.
  - M7: wheel zoom branch gated `(!hasScroll() || keyDown(controlLeft)) &&
    !chatfrag.shown()` per Java DesktopInput L478-482 (rotate branch ungated,
    matching Java L832).
  - M4 subset: Java DesktopInput L449-467 keybinds added in update(): M=minimap
    toggle, N=planet/campaign (UI.campaign.toggle()), J=research (campaign),
    F6=blockstatus toggle, F5=lasersopacity 0⇄preferred (renderer fields
    re-applied — dialogs.ts applyGraphicsSettings is module-private).
  - M3: verified ALREADY FIXED by W10-A1 (canShoot chain at ~L720: block==null &&
    !droppingItem && !playerActivelyBuilding && !mining() && !commandMode, plus
    unit.canShoot() disarm) — matches InputHandler.java L2267-2270; no edit needed.
  - Imports added: chatfrag+minimapfrag (ui/hud), UI (ui/ui), settings
    (arc/settings) — all already in inputhandler's transitive graph via
    core/game→ui/ui→hud; runtime reads only (no init-order risk).
- [M2/H3-hud DONE — hud.ts (owned section only)] space handler tightened to
  Control.java L731-737: `!dialog && !keyboard (hasKeyboard) && !UI.restart
  .isShown()` (was `!field`); pauseDisabled still refuses silently (Java shows a
  toast — not ported). C/ESC handlers untouched.
- [VERIFY] `bunx tsc --noEmit`: clean for all of src/** (only pre-existing parse
  errors in agent-ctx/tmp/font-probe.ts, another agent's scratch). Next: lint
  run 1, then trace-throughs of H1/H2/H3 behavior for the report.
- [L5 BONUS DONE — inputhandler.ts] camera follow branch dropped its !hasField
  gate (Java DesktopInput.java L283-290 has NO field/dialog guard → camera now
  follows the player while a dialog/chat is open, W10-R1 L5); panning-reset
  now gated !hasField (Java L265-270 block); arrow-pan deviation documented in
  the comment (Java moveX/moveY axis = WASD only, Binding.java L10-11).
- [VERIFY-FINAL] tsc clean again; `bun run lint` run 2 (final, both runs used):
  0 errors — the single warning is W10-C2's brand-new type/weather.ts L83
  (unused eslint-disable), NOT my file. dev.log: all recompiles OK, page loads
  200, no boot errors (import-cycle analysis for the new chatfrag/minimapfrag/
  UI/settings imports: all already in inputhandler's transitive graph via
  core/game→ui/ui→hud; runtime reads only). Frame order verified (launcher.ts
  L448-451 input.update → control.update → …): exactly one space handler now.
- [DONE] All mission items complete: H1 H2 H3 M2 M3(verified A1) M6 M7 + M4
  subset (M/N/J/F5/F6) + L5 bonus. Report written to agent-ctx/W10-F1.md.

## Remaining work (for follow-ups; none blocking)
1. Regression test for H1 (browser pass): hold LMB → tap RMB → release RMB →
   release LMB must leave weapons off within one frame; also L-down/R-down/
   L-up/R-up order. Eval via `__game.Core.input.keyDown(KeyCode.mouseLeft)`
   or mounts[].shoot.
2. M4 leftovers (need other owners / N/A): 1-0 block combo select + arrow
   directional select + comma/period category cycle = PlacementFragment
   gridUpdate (Java L186-256) — needs blockfrag internals in hud.ts (NOT in
   W10-F1's hud slice); Tab player list + P ping = net-only, N/A; F12
   screenshot + F1 = browser-reserved (R1 N/A list); V respawn needs
   controlledType/posession (R1 L10); T schematic menu = schematics wave.
3. inv.showFor (BlockInventoryFragment) for synthetic item blocks — tapping a
   container currently falls through to shooting (Java shows item inventory,
   InputHandler.java L2016-2022); needs a new UI fragment (unowned).
4. ESC-cancels-placement while simultaneously opening the pause menu is a
   pre-existing documented deviation (Java Control L743 opens the menu only;
   modes clear next frame via L469-475, block selection survives). Left as-is.
5. pauseDisabled space press: Java shows showPauseDisabled() toast; port
   silently refuses (no toast API). Minor.
6. L8 touch key-state latent trap left AS-IS deliberately: matches arc
   KeyboardDevice exactly (touchDown adds button key state for any pointer,
   touchUp removes only pointer 0 — arc has the same quirk on Android);
   desktop-only port unaffected.

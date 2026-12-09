# W15-F10b PROGRESS (custom game entry + settings Data tab)

Resuming dead W15-F10 (which only read the brief). Task: round-8 items 15 + 16.

## Plan
1. Java reads: MapListDialog.java / CustomGameDialog / Control.playMap / SettingsMenuDialog data section.
2. Port trace dialogs.ts custom-game flow → fix stall (must reach state.playing).
3. Settings Data tab rows 1:1 (clear research/campaign, export/import data, open data dir, crash logs, version).
4. tsc --noEmit; final report agent-ctx/W15-F10b.md.

## Findings so far (item 15)
- Java: CustomGameDialog extends MapListDialog("@customgame", displayType=false); showMap(map) →
  MapPlayDialog.show(map) → Play → control.playMap(map, rules, playtest) (Control.java L400-425:
  loadAnd → logic.reset → world.loadMap → rules.retainContentFields → sector=null, editor=false →
  logic.play → savecreate → Trigger.newGame).
- Port trace: ALL links exist & wired (menu L355 → UI.custom → CustomGameDialogImpl L1675 →
  cards L1803 → showMap L1937 → MapPlayDialogImpl.showMap L1984 → Play L2060 → startGame).
- HEADLESS VERIFICATION (bun, tmp-tests/w15f10b-ui-sim.ts + w15f10b-sim.ts, real scene pointer
  dispatch + real dialogs + real .msav fetch/IO from the live dev server): FULL CHAIN WORKS —
  card click at (323,168) → MapPlayDialogImpl up → Play click at (748,622) → State.playing
  (wave=1). Matches toolchain coords (~215,217 card / 748,668 play).
- REAL DEFECT: Play/random-map failure path is UNGUARDED — `void startGame(...)`; stage 3 already
  ran UI.hideAll, so any load error (broken/old-format custom map, IndexedDB hiccup) = unhandled
  rejection → menu gone, no HUD → stranded screen = "cannot be ENTERED". Java LoadDialog.java
  L256-260 catch: Log.err + logic.reset() + ui.showErrorMessage("@save.corrupted"); Maps.java
  L295-311 tryCatchMapError: errornot/errorheader special cases + ui.showException(errorload).
- FIX: catch on Play + random-map buttons → logic.reset(); quitToMenu(); UI.showMenu();
  map-load error dialog (same pattern as port's paused-quit L2689-2694 + runLoadSave L2311-2314).

## Log
- [t0] Created this file. Starting Java reads.
- [t1] Java reads done (MapListDialog/MapPlayDialog/CustomGameDialog/Control.playMap/LoadDialog/Maps.tryCatchMapError/SettingsMenuDialog data + planetData + Universe.clearLoadoutInfo).
- [t2] Port trace done — flow complete; headless sims prove chain reaches State.playing.
- [t3] FIX LANDED (dialogs.ts, my section): `recoverFromMapLoadError` + local `showMapLoadErrorMessage`
  (UI.java L495-508 chrome) wired to MapPlayDialog Play + random-map button. tsc clean on my file at
  the time; eslint dialogs.ts clean.
- [t4] Item 16: Data tab AUDITED COMPLETE — all 9 Java rows already present (W12/W13-era code,
  dialogs.ts L961-1075 + planetDataDialog L892-958): cleardata/clearplanetdata/clearsaves/
  clearresearch/clearcampaignsaves/data.export/data.import/openfolder(hidden+noted)/crash.export.
  Research reset verified: TechNode.reset()→save() persists; clearUnlockContent→"<name>-unlocked"
  =false; no loadout keys exist (clearLoadoutInfo no-op correct). Campaign reset verified:
  clearSectorInfo removes sector-items-/sector-base-/sector-captured-<planet>-<id> keys;
  deleteSectorSaveSlots scans saves' rules.sector. NO missing rows → no edits needed.
- [t5] BLOCKER for final dynamic re-verify: W15-D1 mid-edit removed `connectProxy` from
  net-client.ts while dialogs.ts L71 still imports it → tsc error (D1's JoinDialog section) AND
  **dev server GET / 500** (build broken box-wide until D1 lands). My sims (tmp-tests/w15f10b-*)
  are blocked on it; one unresolved sim observation: settings menu row clicks appeared dead in a
  headless run (possibly sim artifact — W13-D1 browser screenshots prove the menu rows worked in
  browser). Flagged for B2 live-verify.
- [t6] Final report written: agent-ctx/W15-F10b.md.

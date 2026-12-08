# W14-M2 Mobile UI adaptation — PROGRESS

Task: Port Java Mindustry mobile UI (build bar, dialogs sizing, touch targets) behind
`vars.mobile` flag; desktop output pixel-identical. Static verification only (batch 1).

Ownership: ui/hud.ts (mobile build-bar sections), ui/styles.ts, ui/dialogs.ts (mobile hooks),
NEW ui/mobileui.ts if cleaner. widgets.ts/inputhandler: report patches ONLY.

## Milestones
- [t0] Created progress file. Starting Java truth study (UI.java, HudGroup.java, InputHandler.java,
  MobileInput.java, Fonts.java, dialogs).
- [t1] Reference env: /home/z/mindustry-ref was EMPTY (only PausedDialog.java from A5). Populated it
  with the full v159.7 (tag c9686eb5) mindustry core sources (partial clone → git archive). Private
  stable copy at /tmp/mref. Arc at commit 208a7540445a extracted to /tmp/aref (NOT copied to
  mindustry-ref — A1/A2 may want it there).

## Java truth — mobile UI branch table (v159.7, exact lines)
| Where | Java branch |
|---|---|
| HudFragment.java L41 | `dsize = 65f` (mobile button cell size) |
| HudFragment.java L290 | paused banner visible `!(mobile && isPortrait())` |
| HudFragment.java L360-449 | overlaymarker mobile branch: marginTop rect inset; portrait paused label (L366-372, h20, padTop -40, fillX); "mobile buttons" table (L377-446: black6 bg, defaults().size(dsize).left(), clearNonei): menu(L386)→ui.paused.show, flip(L387-400)→terminal/console or toggleMenus (upOpen/downOpen), paste(L403)→ui.schematics, pause(L406-419)→net? players : state pause toggle (play/pause icon, disabled pauseDisabled/afterGameOver), chat(L422-433)→net?chat : campaign?research:database (tree/book icon); gray 4px image divider L435; L448 cont.image 4px gray fillX |
| HudFragment.java L536-549 | editor-only spacerY (portrait h/2 / schematic 156 / cancel 50) — editor unported, skip |
| HudFragment.java L593 | coreItems collapser `getBool("coreitems") && !mobile` |
| HudFragment.java L651 | boss bar visible `!(mobile && isPortrait())` |
| PlacementFragment.java L373 | `if(!mobile)` keyCombo text in top table (empty on mobile) |
| InputHandler.java L2243-2256 | add(): inputTable cleared + buildPlacementUI(table); uiGroup → hudGroups → buildUI(group) |
| DesktopInput.java L545-558 | desktop inputTable: paste/book/tree/map 48f clearNonei |
| MobileInput.java L192-267 | mobile inputTable (defaults 48f, clearNoneTogglei): hammer break-mode L196-200, diagonal swap L203-206, rotate/schematic L209-224 (imageUp right/copy, icon rotation*90 origin center, setChecked schematicMode), confirm ok L227-266 (visible !selectPlans.isEmpty()||schematicMode||rebuildMode; imageUp wrench/ok; disabled player.dead) |
| MobileInput.java L270-275 | showCancel(): !dead && (unit.isBuilding()||block!=null||mode==breaking||!selectPlans.isEmpty()) && !hasSchematic() && !consolefrag.shown |
| MobileInput.java L274-275 | hasSchematic(): lastSchematic!=null && !selectPlans.isEmpty() |
| MobileInput.java L279-344 | buildUI: [1] bottom-left cancel+pause-build pair (155/2x50, margin 12, cleari/clearTogglei, visible showCancel) L282-296; [2] command buttons (155x48 clearTogglet, @command.queue visible commandMode, @command, spacerY showCancel?50:0, black6 bottom inset rect) L298-322; [3] schematic table (Tex.pane, 4x50f grid: save/cancel/flipX/flipY/rotate, margin 4, visible hasSchematic) L324-343 |
| ChatFragment.java L119-123 | `if(Vars.mobile){ marginBottom(105f); marginRight(240f); }` |
| MinimapFragment.java L108 | mobile double-tap ping (fullscreen map — report patch) |
| UI.java L140-142 | `if(mobile) Tooltips.getInstance().offsetY += Scl.scl(60f)` (scene.ts report patch) |
| UI.java L584/L610 | showConfirm/showCustomConfirm text width `mobile ? 400f : 500f` |
| UI.java L314-332 | showTextInput mobile → native TextInput (M1 platform) |
| SettingsMenuDialog.java L510-522 | pref defaults: coreitems listed only !mobile; minimap default !mobile; detach-camera/mouseposition listed only !mobile; linear default !mobile (L547) |
| Scl.java (arc 208a754) | desktop/web scl=product(1); mobile scl=max(round((density/1.5+add)/0.5)*0.5,1) — density=devicePixelRatio |
| Fonts.java L249/254 | font size/borderWidth Scl.scl'd (font.ts = A1/A2 report patch) |
| Tooltip.java L77-92/128 (arc) | tooltips hidden on touch unless allowMobile (port's hover-only tooltip already matches) |
| MenuFragment.java L134-193 | buildMobile: 120f MobileButtons grid (play/join/custom/maps + editor/tools/mods/exit[about]) — mainmenu.ts report patch |
| SchematicsDialog.java L836 | info dialog buttons `isPortrait() ? 150f : 210f` x64 — dialogs-schematics report patch |
| ResearchDialog.java L466-483/518-530/758 | tap selects node + pan-to-fit + "@research" button on locked mobile — dialogs-techtree report patch |
| DatabaseDialog.java L179/199 | mobile: unlocked icons Color.white (no hover lightGray) — dialogs-info report patch (A6) |
| HudFragment.java L1012-1019 | health-hex tapped: mobile clears unit command (`Call.unitClear`) — input behavior, M1 report |
| MobileButton.java | icon+wrap-label ImageButton (main menu) |

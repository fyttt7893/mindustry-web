# W12-A2c Progress — UI text alignment (fix track, NO browser)

Successor of W12-A2b (died after extracting S1/S2/S3 specs into W12-A2b-PROGRESS.md).
Successor of W12-A2 (13 analysis scripts agent-ctx/W12-A2-*.ts).

Task: round-6 complaint #3 POSITION aspect only (boldness = A1c, font.ts).
R3 verdict: settings rows are ALREADY aligned (perceived offsets = outline-font bug A1c).
So: do NOT chase phantom layout offsets. Only fix REAL deviations R3 listed
(defects routed to A2b: R3 #3, #4, #6, #7, #8, #10, #12-patch-in-report):
- dialogs.ts L638 settings category icons isize 30 → 32 (iconMed) [R3 D3]
- hud.ts makeStatusTable missing unitfactoryactivation wave-text branch [R3 D4]
- mainmenu.ts version text missing explicit Color.white [R3 D6]
- hud.ts memory-row fallback must be vanilla "Mem: {0}mb" [R3 D7]
- hud.ts L1066 skip-wave click plays sound; Java plays none [R3 D8]
- dialogs.ts settings missing Controls category row + port-only Name textPref [R3 D10]
- scene.ts tooltip style (NOT my file — patch goes in report) [R3 D12]
Plus verify S1 (FPS label), S2 (menu version format — "[lightgray]v[accent]" is
NON-VANILLA), S3 (CheckSetting/SliderSetting cell specs) already match.

Ownership:
- src/game/mindustry/ui/dialogs.ts (settings dialog ONLY)
- src/game/mindustry/ui/hud.ts (fps/wave/label sections ONLY — build bar = A8 LANDED)
- src/game/mindustry/ui/mainmenu.ts
- src/game/mindustry/ui/dialogs-messages.ts (tutorial label position ONLY)

## Milestones
- [2026-06-15] Read W12-SHARED-BRIEF.md (batch 3 addendum), W12-R3.md, W12-A2b-PROGRESS.md.
  Progress file created. Next: read Java refs (SettingsMenuDialog/HudFragment/MenuFragment/
  Version/UI tooltip) + our port files; check mainmenu.ts for partial A2b edits.
- [2026-06-15] Java refs read: SettingsMenuDialog.java L330-420 (categories: marg=8,
  isize=iconMed=32; Controls row L350-352 gate !mobile||keyboard; Game tab starts at
  saveinterval L374), L818-905 (CheckSetting/SliderSetting/TextSetting cells), HudFragment.java
  L550-574 (fps table — desktop always "Mem: {0}mb" via mem.get(javaHeap)), L502-508 (skip
  button: logic.skipWave() only, NO sound), L1108-1110 (unitfactoryactivation branch: after
  objectives, before attackMode), MenuFragment.java L112-131 (version: [#fc8140aa]/[#ffffffba]
  + combined(); Fonts.outline.setColor(white); draw at fy-logoh/2-Scl.scl(2), Align.center),
  Version.java combined(), KeybindDialog.java L19-124 + Binding.java (88 KeyBind.add entries),
  UI.java L631-653 (announce: update = setPosition→toFront→menuCheck; t.act(0.1f) before add).
- [2026-06-15] mainmenu.ts state check (A2b partials): version format ALREADY vanilla
  ("[#fc8140aa]"/"[#ffffffba]"+combined() — no "[lightgray]v[accent]" anywhere in src/game);
  no other partial edits found. Only missing piece = explicit white tint.
- [2026-06-15] Measurement runs (bun, agent-ctx scripts):
  * W12-A2-row-measure.ts on W12-D1-02b-settings-game.png: check rows icon-center Δ0.0
    from panel center, text Δ+0.5..+2.5 (def-font shadow rows) — rows ALIGNED (confirms R3:
    no phantom layout offsets to chase).
  * NEW agent-ctx/W12-A2c-cat-icons.ts (band/cluster measurement) on W12-D1-02a: 6 category
    rows (Controls missing ✓ defect), icon glyph boxes ~26-31px (isize 30 → 2px small),
    icon centers Δ0.0, text Δ+1.5..+5.
  * On W12-D1-01-menu.png: logo ink y11-104 → sprite top y=6 (Java formula 6 ✓), version ink
    y111-131, x487-792 centered ✓ (cap-line 111 = Java 6+logoh+2 minus the constant ~4px
    arc-font y-convention offset that vanilla ALSO shows: vanilla fill 160 vs formula 165 —
    same −4/−5 ⇒ our version position is 1:1 with vanilla modulo A1c's missing border).
  * Vanilla evidence-orig-menu.png: logo top y56/icon x291 vs Java-formula y6/x139 — uniform
    +50/+152 offset = capture-environment safe insets (UI.updateMargins) or custom-build
    layout, NOT a port deviation (logo pins scale 1.0 + width 1280; play-icon→text gap 82px
    vanilla vs 83px ours ✓, play triangle 15px ✓, DB icon 30px + label 94px ✓).
  * W12-A2-atlas-dump.ts: logo 768x107, check-off/on 32x32, slider-back 36x27, slider-knob
    29x42 (row-artifact ground truth for S3 — matches R3's measurements).
- [2026-06-15] EDITS LANDED (all 4 files, tsc CLEAN src/, eslint CLEAN):
  1. mainmenu.ts: outline.draw now passes Color.white (Java MenuFragment L129 setColor).
  2. hud.ts: (a) skip-wave click no longer plays 'waveSpawn' (R3 D8); (b) memory row always
     "Mem: {0}mb" — performance.memory heap or 0 (R3 D7); (c) unitfactoryactivation branch
     inserted after objectives (R3 D4) using Team.activateUnitFactories (teams.ts L197) +
     state.rules.unitActivationDelay + UI.formatTime + bundleFormat.
  3. dialogs.ts: (a) category icons isize 30→32=iconMed (R3 D3); (b) Controls row added
     between Language and Data, gate !Vars.mobile||settings keyboard (R3 D10) opening NEW
     KeybindDialogImpl — read-only KeybindDialog port (BaseDialog shell, search field with
     Icon.zoom + functional filter, scrollable binds table, gray category headers + 3px gray
     dividers, accent key labels darkGray-when-unset, Java pad chain; rebind/reset buttons
     OMITTED — no KeyBind value system in the port, placebo buttons rejected); KEY_BINDS =
     all 88 Binding.java entries, order + defaults VERIFIED vs Java by script
     (order identical, 88=88; 4 leftover bundle keys shoot/drop_unit/zoom_minimap/
     unit_stance_shoot are unregistered legacy — the Java dialog does not show them either);
     (c) port-only 'name' textPref removed from Game tab (R3 D10 — name lives in JoinDialog's
     @name field like vanilla, same settings key); (d) check/slider row widths now divide by
     Scl.sclx(1) verbatim (Java L838/L880; no-op at uiscale 100%).
  4. dialogs-messages.ts announce(): t.toFront() every update after setPosition (R3 D11);
     t.act(0.1f) equivalent before scene.add (life=0.1 + pre-center + alpha set).
- [2026-06-15] S1/S2/S3 spec verification (A2b's extraction):
  S1 FPS ✓ (top().left().margin(4), same row right of wave stack, outlineLabel rows, fps
  default-off gate, IntFormat keys; net-only ping/tps correctly absent).
  S2 version ✓ (format string vanilla in vars.ts combined() = Version.java L81-86 verbatim;
  position verified by measurement above; white tint now explicit).
  S3 settings rows ✓ (CheckSetting Button grayt+grayPanel margin(10), check Image 32
  padRight(8) padLeft(-4), plain def-font title, minWidth(min(500,w/1.2/Scl)).fillX().height
  (45).left().padTop(7); SliderSetting Stack(slider, content) margin(3,33,3,33), title
  outlineLabel left().growX().wrap(), value padLeft(10).right(), stack width(min(w/1.2/Scl,
  500)).left().padTop(4) — now with the /Scl too; TextSetting kept for API completeness).
- [2026-06-15] NOT MINE (report patches): scene.ts ensureTooltip (R3 D12) — exact patch in
  W12-A2c.md (black8-equivalent 0x000000cc bg, margin 4, lightGray text; needs Color import).
  Dev server untouched. Lint used 1×.

## Remaining work
- Browser verification (D1c/R-agent): re-capture settings menu (expect 7 category rows with
  Controls, 32px icons, Game tab starting at Save Interval), erekir wave pane with the
  unitfactoryactivation line (Serpulo Ground Zero does NOT set unitFactoryActivationDelay,
  so the line won't show there), FPS overlay with "Mem: Xmb".
- Rebind functionality: needs a KeyBind value system (settings keys "keybind-<name>-single/
  -key/-min/-max" per arc KeyBind.save) + inputhandler reading bound values — cross-file,
  inputhandler is READ-ONLY this batch; orchestrator decision.
- textPref (SettingsTable) is now unused but kept — Java has TextSetting (mods use it).
- Vanilla evidence-orig-menu.png carries +50/+152px safe-inset (or custom-build) offsets —
  do NOT treat its absolute positions as pixel ground truth; use the Java formulas.

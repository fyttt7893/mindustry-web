# W12-R3 PROGRESS — REVIEW track: HUD + dialogs text/layout vs Java

## Task
Deep review of HUD + dialogs text/layout vs Java (supports complaints #3 text positions + #5 block selection UI).
Owners whose work I review: W12-A2b (text align, in-flight) and W12-A8 (build bar, landed).

Report-only: no source edits, no browser (static verification: code reading + Java diffing + pixel
measurement of existing D1 screenshots + VLM via z-ai SDK on local PNGs — no dev-server browser).

## Milestones
- [2025-12-04] Read W12-SHARED-BRIEF.md, W12-D3.md (S1/S2/S3 spec), listed D1 screenshots.
- [2025-12-04] Read ui/hud.ts (2793 LOC) IN FULL vs HudFragment.java (1238 LOC) IN FULL.
  Findings: fps block position/structure ✓; wave pane ✓ 1:1 (incl. padRight 8↔−42 quirk); missing
  unitfactoryactivation branch; skip button plays extra sound; 'saving' stub; PlacementFragment
  1:1 vs Java PlacementFragment.java (gridUpdate/updatePick/rebuildCategory/topTable/info box all
  verified; missing ResetEvent selectedBlocks.clear; hovered-building/tile header icon uses FULL
  icon instead of uiIcon; command-mode table absent).
- [2025-12-04] Read ui/dialogs.ts settings section vs SettingsMenuDialog.java (945 LOC) incl.
  SettingsTable inner classes (CheckSetting/SliderSetting/TextSetting). Row structure VERIFIED 1:1
  (check: margin10/32px/padRight8/padLeft−4/height45/padTop7/minWidth; slider: Stack overlay,
  content margin(3,33,3,33) — arc signature (top,left,bottom,right) confirmed, outline labels).
  Defects: category icon size 30 vs Java iconMed 32; missing Controls row; port-only Name row.
- [2025-12-04] PIXEL MEASUREMENTS (W12-A2 scripts + custom): slider rows: frame 42px tall
  (slider-back 36x27 9patch stretched, knob 29x42), title/value ink CENTERED ±1px in the frame
  (y134.5 vs 133.5, y179.5 vs 179.5) — row alignment is CORRECT. Check rows: icon 32px hexagon
  + def-font title (white + solid 2px #3f3f3f shadow below ✓ correct def font).
- [2025-12-04] ROOT CAUSE of complaint #3 "行内上下偏移/太粗": the OUTLINE FONT BORDER IS NOT
  RENDERING. Outline-font glyphs (slider titles/values, version text) = white body + SPORADIC
  ~1px #3a pixels (x=740 y129, x738 y143 etc.), NO solid 2px #3f3f3f ring. Vanilla
  evidence-orig-menu.png outline text: 200-580 #3f3f3f px/row (solid ~2px ring + AA, measured
  ring rows 158-162 above glyph fill 164-177). Our version text rows 112-127: 0-7 gray px/row.
  Suspect: font.ts rasterizePixels L681-691 (canvas strokeText borderCov) — A1b's file.
- [2025-12-04] Read ui/blockconfig.ts vs BlockConfigFragment.java: 1:1 ✓ (show/hide tweens,
  updateTableAlign, configTapped, ItemSelection incl. search + selectionSize clamp).
  ConstructBuild config table = W11-A1b mission-mandated addition (non-vanilla, documented).
- [2025-12-04] Read ui/mainmenu.ts vs MenuFragment.java: version text format/position ✓;
  menu column/submenu fade/offset ✓; discord banner ✓. Minor: outline.draw without Java's
  explicit setColor(white).
- [2025-04-04] Read ui/dialogs-messages.ts vs UI.announce + Renderer markers: ✓ 1:1 (announce
  black3/outline/center/pow4In; markers scaleFactor 4/displayScale; missing only per-frame toFront).
  Tutorial objective TEXT = wave pane labelWrap (hud.ts) ✓ 1:1 incl. formatIcons + [white] joins.
- [2025-12-04] Verified bundle keys (fps/memory/ping/tps/coreattack/nearpoint/wave.*/settings.*)
  present; skip_wave keybind default unset in Java (port omission invisible); tooltip: port
  white label on #000000c8 pad 5 vs Java black8 + margin 4 + lightGray text (minor).
- [2025-12-04] Wrote final deliverable agent-ctx/W12-R3.md.

## Remaining work
- None for this review; follow-ups assigned in the report (A1b: outline border; A2b: icon size +
  small patches; A8: selectedBlocks reset + hover icon variant).

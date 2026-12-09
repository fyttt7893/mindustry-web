# W13-D1 Progress — FINAL text-fidelity diff (round-6 #3 verdict)

Task: capture FRESH post-batch-5 screenshots (menu/version, settings rows +
graphics sliders, in-game FPS/Mem + tutorial objective banner, tech tree text)
at 1280x577, VLM-compare vs vanilla refs (evidence-orig-menu.png RELATIVE
GEOMETRY ONLY — it has +50/+152px safe insets per D5 triage; W12-A7-ref1.jpg =
best in-game ref) + W12-D3.md spec. Judge specifically: (1) is text still
"特别粗" (too bold) after A1e MAIN_COV_LUT 2.45 gamma calibration? (2) outlines
visible on outline-font text (slider titles ~2px #3f3f3f ring)? (3) icons in
text (item names) on-line, no overlap? Mark each VLM diff
CONFIRMED / NEEDS-VERIFY / LIKELY-FALSE-POSITIVE (human-check via pixel
analysis + W12-D3.md code ground truth).

Deliverable: agent-ctx/W13-D1.md — verdict + numbered remaining deltas
(severity + owner domain) for the next fix wave.

## Coordination
- Browser allowed; V1 runs first. Checked: no W13-V1-PROGRESS.md exists yet,
  no chrome processes, dev.log shows a freshly restarted server with only 2
  page loads → NO browser pressure → proceeding now (session `w13d1`, short,
  quit at end).

## Ground truth loaded
- Batch-5 font fixes (all in tree, verified by grep + byte-dump):
  - A1d: rasterizePixels clearRect(boxLeft,boxTop,srcW,srcH) device-space wipe
    + getScratch setTransform hardening (font.ts L744-752, L352).
  - A1e: MAIN_COV_EXPONENT 2.45 LUT applied to main coverage before Java
    gamma 1.8 (font.ts L362-366, L776 = `GAMMA_LUT[MAIN_COV_LUT[mainCov[...]]]`
    — byte-verified via od; an earlier rg display glitch showed it garbled).
  - Icon metrics (R1 patches, batch-2→3): Scaling.fit + y-down yoffset + v/v2.
- W12-D3.md spec (code-derived): settings check rows = plain def-font label,
  45px height, checkbox 32px padRight 8 padLeft -4; slider rows = outlineLabel
  title + value, content margins (3,33,3,33); menu version = Fonts.outline
  white+#ffffffba markup, centered under logo, 2 scaled px below logo bottom;
  FPS block = outlineLabel right of wave pane; wave text = objectives text
  (GZ shows tutorial "Obtain" text, NOT "Wave 1"); tech tree node text.
- Prior VLM state (D5c, on D1e shots = post-A1d but PRE/A1e-ambiguous): menu
  diff #4 "ours renders heavier weight/thicker glyphs" — A1e verdict pending.
  Settings verified MATCH except "text centered not left-aligned" (D5c Fact 2).
- Prior screenshots exist (W12-D1e-*) but NOT post-A1e-guaranteed → capture
  fresh as required.

## Plan
1. [in progress] Browser session `w13d1` @1280x577: boot fresh →
   01 menu (+01b version 2x crop), 02 settings category rows (+02b 3x crop),
   03 settings graphics sliders (+03b 3x crop for outline ring check),
   fps=on via `__game.Core.settings.put('fps',true)` eval (hud.ts L1096
   per-frame setVisible → appears live), Play→campaign→first-run→Serpulo→GZ
   launch → 04 GZ in-game (+04b top-left 3x crop: FPS/Mem + objective banner
   with embedded copper icon), press j → 05/06 tech tree (+node click 06).
   Console dump. QUIT browser.
2. VLM jobs (z-ai vision CLI → agent-ctx/W13-D1-vlm/*.md):
   cmp-menu (rel. geometry only), cmp-hud (vs A7-ref1 wave pane/objective),
   verify-settings (vs D3 spec), read-version, read-slider-outline,
   read-icon-inline, read-techtree.
3. Human-check each VLM claim via PIL pixel measurement + D3 spec.
4. Report W13-D1.md.

## Milestones
- [t0] Briefs (W12-SHARED-BRIEF W13 section + ground rules + batch-5
  addendum), W12-D5-PROGRESS (ref triage), W12-D3.md spec, W12-A1e/A1d
  reports, D5c VLM results read. font.ts A1e LUT byte-verified intact.
  Browser pressure checked: none. Progress file created.

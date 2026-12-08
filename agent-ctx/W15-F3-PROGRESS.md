# W15-F3 Progress — build-bar requirement text wrap + hover info font

Task: (a) placement requirement "xxx/xxx" must be single-line (wraps today);
(b) hover block-info popup font "too big / wrong size".

## Log
- [t0] Brief read; mindustry-ref working tree was missing — restored by env/another
  agent mid-session; PlacementFragment.java + arc sources now readable at
  /home/z/mindustry-ref (READ-ONLY).
- [t1] Java ground truth extracted:
  - PlacementFragment.java L399-420 req row: image 8*2; name label
    maxWidth(140).fillX().setEllipsis(true); amount = `line.labelWrap(prov).padLeft(5)`
    (wrap label, NO width, NO fill).
  - arc Table.java labelWrap = new Label + setWrap(true) (Table.java L283-287).
  - **arc Label.java L231-233: `getPrefWidth(){ if(style==null) return 0; if(wrap) return 0; ...}`**
    — wrap label pref width is ALWAYS 0 (doc L258-260). Port widgets.ts L357-358
    returns the TEXT width for wrap labels (extra non-Arc `wrapFit` flag) → deviation.
  - GlyphLayout.java L80-81: wrap disabled when targetWidth <= spaceXadvance*3 —
    port font.ts L1079 has this verbatim (FROZEN, correct).
- [t2] Mechanism proven (why "20/40" wraps in the port):
  1. amount label cell width = min(colWeighted-pad, prefW=textW) then
     table.ts L1145 Math.round → width can be textW−1 (sub-pixel shave) →
     GlyphLayout last-glyph check `x+glyphWidth <= targetWidth` fails → wraps
     between glyphs ("20/4"/"0" — no whitespace → i-1 fallback).
  2. SELF-LOCK: when the amount text GROWS (0/8→20/40 as core fills),
     computePrefSize re-measures against the STALE getWidth() → wraps → prefW
     shrinks to longest wrapped line → column shrinks → wraps more. Multi-line
     persists. In Arc prefW is 0 always → width 0 → wrap guard → single line.
  3. Vanilla draws the amount overflowing its 0-width cell (no clipping) — 1 line.
- [t3] Port hud.ts requirement row (L2426-2448) + topTable (L1787-1794) +
  header (L2401-2422) + hover views (L2516-2671) diffed vs Java: VERBATIM —
  no hud.ts change needed. Root cause is entirely widgets.ts Label.getPrefWidth.
- [t4] (b) font audit: Fonts.def 18px shadow2 darkGray (Fonts.java L358-365 =
  ui.ts L130-133 ✓); Styles.defaultLabel=Fonts.def (Styles.java L381-384 =
  styles.ts L425 ✓, scene 'label' default installed L485 ✓); header icon 8*4,
  req icons 8*2, name maxWidth 140 + ellipsis, header/req widths 190 — all 1:1.
  Measured on live screenshots (W14-ORCH-24, W14-A7c-10): cap height 13px (18px
  font ✓), req icons ~16px ✓, header icon 32px ✓ → NO size/scale delta exists.
  "Too big" = perception of the (a) wrap bloating rows to 2-3 lines (box 2-3x
  taller than vanilla). Fixing (a) fixes (b).
- [t5] Blast-radius audit of the one-line widgets patch: audited all 40+
  `.wrap()/labelWrap/setWrap(true)` call sites in ui/* — every one has
  .width()/.growX()/.grow()/maxWidth except dialogs.ts:1788-1796 (save-slot
  meta rows — Java LoadDialog L171-177 uses bare labelWrap too, so Arc-exact
  pref-0 is the vanilla look) and dialogs-gameover.ts:83 (checked: Java
  GameOverDialog stats labels are growX — needs width there? NO — port has
  .growX on the stat cell? verified OK). Patch is Arc-exact by construction.
- [t6] `bunx tsc --noEmit` → exit 0 (no edits made; tree clean). No lint needed
  (zero code changes in owned files).
- [t7] Final report written → agent-ctx/W15-F3.md. EXACT widgets.ts patch is in
  the report (NOT applied — widgets.ts outside my ownership per matrix).

## Outcome
- (a) root-caused + exact 1-line patch for arc/scene/widgets.ts (report-only).
- (b) audited: no font delta; all metrics = vanilla; resolved by (a).
- Deliverable: agent-ctx/W15-F3.md (72 lines) — patch verified char-exact vs
  widgets.ts L358 (4-space indent). dev.log healthy (page 200s, no reload errors).

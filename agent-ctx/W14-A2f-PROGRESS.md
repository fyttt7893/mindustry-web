# W14-A2f — text-misc RETRY (fix track, batch 3; successor of A2d)

Task: A2d's 2 REMAINING fixes (milestone 1 "1x" run-advance fix already landed
in font.ts layoutInto — `acc.start = pen`; do NOT touch):
1. TextField placeholder "搜索" drifts UP — replicate Java TextField.java
   message vertical-centering math in widgets.ts TextField draw.
2. Markup palette — font.ts registers ~70 Pal colors + [gray]=#454545 override;
   vanilla UI.java L104-110 registers ONLY ~5 colors; [gray]=arc gray 0x7f7f7f.
   Fix table to vanilla's exact set (keep internal Pal code usage).

Ownership: widgets.ts TextField (message rendering), font.ts markup
color-table section ONLY. NOT: wrapText/GlyphLayout/layoutInto (A2e
concurrent), NOT run.x fix (landed by A2d), NOT format.ts.

## Milestones
- [t0] PROGRESS file created. Read W14-SHARED-BRIEF (all 3 addenda) +
  W14-A2d-PROGRESS (milestone 1 landed; items 2+3 remain). Reading Java
  TextField.java + UI.java L104-110 + port widgets.ts/font.ts now.
- [m1] DIAGNOSIS fix-1 (placeholder drift): NOT the centering math — port
  getTextTop/textHeightOf ≡ Java TextField.java L233/L379-390 (verified
  algebraically: capline lands at (H+bgTop-bgBottom)/2 - capHeight/2 from
  widget top in BOTH). ROOT CAUSE: widgets.ts L1737-1742 font.draw calls pass
  `textTop + descent` WITHOUT `this.y` — x includes this.x but y is missing
  entirely, so message+typed text render at ABSOLUTE y≈(H-capH)/2+descent ≈
  top of the SCREEN, far above the field ("搜索" floats above the search box).
  Label.draw L331 (`this.y + y`) proves the absolute-coords convention
  (Group.drawChildren offsets children into parent space, element.ts
  L1126-1144). Secondary Java deltas to replicate in same unit: messageFont
  (style.messageFont ?? font, Java L346; port styles.ts DOES set messageFont),
  message color a *= color.a*parentAlpha + 0.7-gray fallback (L349-353),
  markup disabled around both draws (L356-360/L398-401), message drawn at
  x+bgLeftWidth with halign=textHAlign within targetWidth=width-bgLeft-bgRight
  + truncate "..." (L358-359), drawText uses substring
  [visibleTextStart, visibleTextEnd) (L400), getTextY (int) truncation for
  integer-position fonts (L388).
- [m2] DIAGNOSIS fix-2 (markup palette): vanilla = arc Colors.reset()
  (arc-core/src/arc/graphics/Colors.java L52-97: ~37 UPPER keys + lowercase
  derivations with `_` stripped; BLUE=royal, GREEN=38d667, RED=e55454
  overrides; GRAY=arc gray 0x7f7f7f) + UI.loadColors() (core/UI.java L104-110:
  accent=Pal.accent, unlaunched=8982ed, highlight=accent.lerp(white,0.3),
  stat=Pal.stat, negstat=Pal.negativeStat). NOTHING else (ContentLoader
  .loadColors = block_colors.png mapColor, not markup). Port font.ts
  registerMindustryColors (L1546-1643) additionally registers ~70 Pal colors +
  'negativeStat' + [gray]=#454545 override → 26 bundle strings using [gray]
  render darker than vanilla. Called once from styles.ts L475.
- [m3] FIX-2 LANDED (font.ts L1702-1776): registerMindustryColors rewritten
  to vanilla-exact: arcColors table (37 UPPER keys incl. LIGHT_GRAY/GREY
  spellings, CLEAR alpha 0, BLUE=royal/GREEN=38d667/RED=e55454 overrides) +
  Colors.java L96 lowercase derivation (toLowerCase + '_' strip) + UI.java
  5 additions (accent/unlaunched/highlight/stat/negstat). DELETED: ~70 Pal
  entries, 'negativeStat', suppress/shadow/shield, [gray]=#454545 override
  ([gray] = arc #7f7f7f now). KEPT (port-internal, commented): 9 logic-editor
  highlight names (darkishGray, logicIo/Blocks/Operations/Control/Units/World,
  ammo, place) — vanilla LogicDialog.java L84 uses direct Pal.* objects, port
  lcanvas/dialogs-logic emit [name] markup; zero bundle impact. Verified: no
  port code string uses any other removed name (bundle markup names are all
  vanilla: accent/cyan/gray/lightgray/orange/red/royal/scarlet/stat/white);
  logic.ts mlog %[] literals use their own already-vanilla ColorsMap.
  tsc: 0 src/ errors (agent-ctx pre-existing only).

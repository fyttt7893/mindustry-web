# W14-R1 PROGRESS — Exhaustive font/text subsystem audit (REPORT ONLY, NO EDITS)

Task: round-7 item 10 — "对字体渲染等进行彻头彻尾的审查". Audit the ENTIRE text/font
subsystem: glyph generation (font.ts/pixmap.ts), layout (GlyphLayout/wrap/break-chars),
icon injection paths (icons.ts + dialogs-messages.ts markup), consumers (widgets, format.ts,
hud, bundle font selection), caches. Deliverable: agent-ctx/W14-R1.md defect catalog +
verified-correct list. Cross-check W12-R1.md findings (fixed vs still-open).

Reference paths discovered:
- arc Java ref is NOT at /home/z/mindustry-ref (missing) — actual copy:
  /home/z/my-project/agent-ctx/tmp/d4-ref/arc/ (arc-core + extensions/freetype).
  Font.java/GlyphLayout.java/Pixmap.java/FreeTypeFontGenerator.java all present.
- mindustry/ (Fonts.java, I18N, StatValues) java sources NOT on disk — will use
  prior-agent excerpts (w11a8-java-tree.json, W12-R1.md citations) + web if needed.

## Milestones
- [t0] Brief read. Created this file. Confirmed arc commit unavailable (no .git in
  d4-ref; note in report). Starting W12-R1.md re-read + font.ts full read.

- [t1] Read W12-R1.md + full font.ts (1423→1611 lines: A1/A2/A4 landed concurrent
  edits at 13:13 — sequential compositing, blendPx, expandBorder ring, space
  width, drawWorld) + pixmap.ts + icons.ts + ui.ts + bundles.ts + dialogs.ts
  (language) + widgets.ts (Label/TextField) + format.ts + mapobjectives.ts
  (WorldLabel/markers) + hud.ts toast/objective paths + styles.ts. Java refs:
  arc Font/GlyphLayout/FontCache/Colors/Label/TextField/FreeTypeFontGenerator/
  PixmapPacker (d4-ref) + GitHub v159.7 fetches (Fonts.java, Styles.java,
  UI.java, LanguageDialog.java, StatValues.java → agent-ctx/tmp/w14r1-ref/).
- [t2] KEY DISCOVERIES: (a) round-7 item-4 flip root cause = world-pass text via
  y-down font.draw (A4 landed drawWorld fix at 13:13 — audited it, found a
  −ascent sign error, ≤1px); (b) round-7 item-6 CJK wrap root cause = widgets.ts
  wrapText has NO mid-word/CJK break (Labels never use font.ts's wrap);
  (c) [gray] markup renders Pal.gray #454545 in ours vs arc #7f7f7f in vanilla
  (26 bundle strings); (d) vanilla registers only 5 markup colors (UI.java
  L104-110) — ours registers ~70 extra; (e) font_jp (ja override) never loaded;
  (f) zh_CN → font.woff CONFIRMED vanilla behavior (fontTools: font.woff has
  20932 CJK ideographs; font_jp = Noto Sans JP, ja-only).
- [t3] tsc clean for src/game (agent-ctx noise ignored). NO EDITS made.
- [t4] Wrote agent-ctx/W14-R1.md (defect catalog: 1 CRITICAL / 3 HIGH / 7 MED /
  13 LOW + verified-correct list + W12-R1 status table). DONE.

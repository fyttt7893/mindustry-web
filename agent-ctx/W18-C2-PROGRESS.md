# W18-C2 Progress — FONT stack + Mobile UI comparator (item 25 slice; item 5 focus)

COMPARATOR — NO EDITS. Deliverable: /home/z/my-project/agent-ctx/W18-C2.md master deviation
table (prioritized worklist for A14 font files, A1/A3 mobile input/UI).

## Task list
- [ ] Read arc Font.java (glyph cache, draw paths, FontCache, kerning, scale, integer snap, metrics, markup, ellipsis, wrap)
- [ ] Read arc GlyphLayout.java (wrap algorithm, parseMarkup, target width)
- [ ] Read arc scene/ui/Label.java (wrap mode, ellipse, fontScale, invalidate, setFont)
- [ ] Read arc scene/ui/TextField.java (glyphPositions/caret/selection post-W17 verify)
- [ ] Read Mindustry Fonts.java (font list, generator settings, CJK, cursor)
- [ ] Read Mindustry UI.java (font selection, mobile font-size math, addStatic, titlefont)
- [ ] Mobile UI adaptation semantics (Scl, BaseDialog sizing, MobileButton, HudFragment)
- [ ] MenuFragment version label (item 5)
- [ ] Compare TS implementations (arc/graphics/font.ts, GlyphLayout, Label, TextField, ui/fonts?, mobileui)
- [ ] Live view: iPhone 16 dpr3 mobile emulation + desktop: version number, map list labels, in-game status bar text, dialogs, CJK bundle (zh_CN)
- [ ] Screenshots → agent-ctx/W18-C2-*.png
- [ ] Write /home/z/my-project/agent-ctx/W18-C2.md

## Findings log
(appended as discovered)

## Java source digest (verified, with line refs)
- arc Font.java (g2d): draw() always goes cache.clear→cache.addText→cache.draw (L204-209);
  draw(str,x,y,color,scale,integer,halign) temporarily sets font scale+integer and restores, then setColor(white) (L211-222).
  FontData: capHeight from capChars 'M..Z' minus padY (L731-741); xHeight from xChars; down=-lineHeight; ascent=baseLine-capHeight (L743-744);
  setScale multiplies ALL metrics + pads (L958-976). getGlyphs() applies kerning: (lastGlyph.xadvance+lastGlyph.getKerning(ch))*scaleX (L890);
  first-on-line xadvance = -xoffset*scaleX - padLeft; [[ escape skip (L894); last xadvance = (width+xoffset)*scaleX - padRight (L896-900).
  missingGlyph used when glyph==null (L880-883). integer flag → FontCache.addGlyph rounds x,y,w,h (FontCache L416-421).
  translate() rounds delta when integer (L85-88).
- FontCache: addText adds y+font.data.ascent (L556-558) — draw y = capHeight top; tint() multiplies run colors (L127-153);
  Label.draw: cache.tint(color-with-parentAlpha-×fontColor) then cache.setPosition(x,y) (Label L215-228). No per-frame relayout — layout computed once in layout().
- GlyphLayout.setText: runs split on \n and [; parseColorMarkup: #RRGGBB(AA), [][] → pop, [[ escape, named colors via Colors map (L427-471).
  wrap: targetWidth<=spaceXadvance*3 → wrap=false (L80); truncate forces wrap; wrap index via getWrapIndex (whitespace/breakChars);
  blank line scale; height = capHeight - lines*down - blankLines*down*blankLineScale (L302). halign center/right shifts runs per line.
- Label.java: uses FontCache via style.font.newFontCache() (L81); layout() re-lays text into cache with labelAlign/lineAlign;
  ellipsis disables wrap (L160); wrap&&ellipsis==null → prefWidth 0, prefHeight from layout;
  getPrefHeight subtracts descent*2*descentScaleCorrection (L242-251); fontScale via font.getData().setScale temporarily (L128-138, L153-212).
- Fonts.java (mindustry): fonts = def, outline, icon, iconLarge, tech, logic, monospace.
  def=font.woff size18 shadowOffset2 incremental; outline=font.woff borderColor darkGray + loader adds borderWidth=Scl.scl(2f), spaceX-=borderWidth, borderWidth; 
  monospace=monospace.woff size16 incremental chars "\0 " fallback def; icon=icon.ttf size30 incremental; iconLarge size48 borderWidth5 non-incremental (unscaled);
  logic=logic.ttf size16 ASCII non-incremental (unscaled); tech=tech.ttf size18 (down*=1.5).
  Loader: all except unscaled{iconLarge,logic}: size = (int)Scl.scl(size); mag/minFilter=linear; packer=UI.packer (4096x2048 if maxTex>=4096 else 2048x2048, RGBA8888-ish 2 channels? = PixmapPacker(max,2048,2,true)).
  font_jp (locale ja): font_jp.woff size18 incremental, def/outline data.setOverride.
  registerIcon: glyphs into def+outline, size=(lineHeight/scaleY), fixedWidth, Scaling.fit, xoffset=(size-w)/2, yoffset=(size-h)/2 - size, xadvance=size.
- UI.java loadSync: outline+def markupEnabled=true; ALL fonts setUseIntegerPositions(true); Tooltips offsetY += Scl.scl(60) if mobile (L119-142).
- Scl: desktop/web scl=product; mobile scl=max(round((density/1.5+addition)/0.5)*0.5,1)*product; product = max(settings uiscale,25)/100 (Vars L516).
- MenuFragment: versionText = "[#fc8140aa]"(build==-1) or "[#ffffffba]" + Version.combined(); drawn via Fonts.outline.draw(versionText, fx, fy-logoh/2-Scl.scl(2), Align.center) inside a fill() render — NOT a Label. logo scaled by Scl.scl(1)*logo.scale, width clamped to screen-Scl.scl(20).
  Mobile menu: buttons size 120f pad5 padTop4, marginTop 60 landscape; portrait 2 cols.
- BaseDialog: setFillParent(true), title centered + accent underline 3f; addCloseButton width 210f height 64f. Dialog.show packs, centerWindow() accounts scene margins.
- HudFragment: dsize=65f pauseHeight=36f; mobile top-left buttons size 65; stack spacer Scl.scl(123f); wave table width dsize*5+4;
  coreInfo unit icon size(120f,80).

## TS-side static findings (vs Java)
- font.ts = Font+FontData+Glyph+GlyphLayout merged; canvas-2D rasterizer w/ FreeType-exact metrics
  tables (EXACT_METRICS_RAW incl. mobile sizes 27/36/45 for font, 24/32/40 mono, 45/60/75 icon).
  layoutInto = line-for-line GlyphLayout.java port (verified wrap/adjustLastGlyph/getWrapIndex/
  parseColorMarkup/blankLine/height formula). NO FontCache — drawLayout re-walks runs each frame
  (visual-equivalent, perf-only deviation; integer snap at draw-time on raster grid ×rasterScale).
- DEFICIENCY: drawLayout skips `g.width>0&&g.height>0` glyphs and `getGlyph`-null chars silently.
- Label (widgets.ts L139-420): NOT FontCache-based. Uses wrapText(font,text,width) (a re-emit of
  layout.runs as strings w/ re-escaped markup) + per-line font.draw in draw(); computePrefSize via
  wrapText; alignment per-line block; prefHeight = capHeight + (n-1)*lineHeight + 2*descent ✓;
  getPrefWidth wrap→0 ✓; ellipsis via applyEllipsis (chars dropped until fits — Java = glyph-exact
  truncate(), APPROX); Label(Prov) update() re-setText ✓.
  → markup colors ARE re-emitted per line (W14-R1 C1) ✓ but mid-line tag-open + wrap across lines
  re-emits [] at line starts (arc keeps run color; equivalent visually).
- TextField (widgets.ts L1468+): glyphPositions = exact xAdvances port (R9-19 fixed), fontOffset,
  calculateOffsets 1:1 (incl. textOffset/minX/maxX + cursorX subtraction L1822), drawText disables
  markup + substring visibleStart..End ✓, cursor/selection box math y-down converted ✓, messageText
  path w/ applyEllipsis ✓, password bullet U+2022 (Java BULLET char 149 — approx), hidden-input
  OSK bridge present (sync focus, W17-A9) — verify live for items 19/20 (A1/A8 own).
- ui.ts loadFonts: def 18 shadow2, outline 18 border2(+Scl), icon 30, iconLarge 48 border5 unscaled,
  tech 18 (down*1.5 ✓), monospace 16 fallback def ✓ — matches Fonts.java. markupEnabled=true on ALL
  fonts (Java: only def+outline; icon/tech/logic/monospace default FALSE) — MINOR deviation.
- Scl (math.ts) static scl=1; vars.ts L466-469 + mobileui.ts applyMobileScl set
  Scl = max(round((dpr/1.5)/0.5)*0.5,1)/dpr on mobile (CSS-space; Java physical-space ≡ /dpr) ✓.
  font.ts ctor: rasterSize = trunc(size × Scl.scl × dpr) w/ 0.5-grid snap; outline scaled, shadow raw ✓.
- mainmenu.ts version label: outline.draw(versionText, fx, 6+logoh+Scl.sclx(2), white, center) —
  MISSING Java's portrait logo shift (−Scl.scl(30) in portrait) and Core.scene.marginTop handling
  (MenuFragment.java L115-124). Version markup [#ffffffba] ✓.
- PlacementFragment hover header (hud.ts L2489-2549): labelWrap width(190) padLeft(5) defaultLabel ✓
  1:1 (Java L387). displayBuilding/displayUnit/displayTile same. (item 5 status-bar text + item 13.)
- dialogs.ts JoinDialog columns()/targetWidth() = width/Scl*0.9 formulas ✓ (Java JoinDialog L503-647).
- mobileui.ts: applyMobileScl + buildMobileHudButtons + Scl.sclx'd overlays; MobileButton.java is a
  simple ImageButton + wrap label (port builds equivalent inline).
- Bundles: zh_CN layered over EN when locale resolves to zh (bundles.ts) — CJK strings render through
  def/outline fonts with lazy CJK rasterization via fallbackFaces... NOTE: def font fallbackFaces=[]
  (ui.ts L137-140) — CJK glyphs rely on cssFont '18px mindustry-font' hitting a system CJK font via
  canvas fallback? FontFace 'mindustry-font' has no CJK → measureText/rasterize would produce blanks
  unless fallback chain includes generic families. CHECK LIVE (Chinese text = tofu/blank on ALL
  devices if broken — user's item 5 mentions Chinese text disappearing on MOBILE only, desktop OK).

## Infra note
- agent-browser Chrome launch failing since ~14:36 (fork: Resource temporarily unavailable —
  sandbox oversubscribed by 4-5 concurrent agent Chrome instances, ~220MB free). Background retry
  loop every 60s running. Static comparison continues meanwhile.

## ── RE-DISPATCHED SESSION (C2', 19:40+ UTC) ─────────────────────────────
- Predecessor's static digest verified accurate; several of its "deviation" notes are now
  STALE because A14/A3 landed fixes THIS WAVE mid-comparison (mainmenu portrait shift now
  present). Chrome STILL fork-failing at 19:45 (other agents' 4-5 instances alive, ~240MB
  free); retry loop running (/tmp/w18c2-retry.sh, logs /tmp/w18c2-open.log). Static deep-pass
  done meanwhile.

### NEW findings (C2' static pass, verified line-by-line)
1. **font.woff contains CJK** (fontTools: 35,953 glyphs; 中/文/电/力/あ/ア/Ж/ü ALL present).
   So Chinese strings rasterize from the SAME FontFace on every device — desktop-OK/mobile-
   broken CJK ⇒ NOT a missing-glyph problem ⇒ page-spill (A14's W18 fix, font.ts L907-917
   ensurePageTexture + L1139-1195 flushDirtyPages/uploadPage) is the right root cause;
   VERIFY LIVE.
2. **font_jp never loaded** (grep: no font_jp in src/game; asset exists at
   public/assets/fonts/font_jp.woff, 15,603 glyphs, has kana+kanji but NOT ASCII 'A').
   Java Fonts.java L102-117: locale ja loads font_jp + outline variant and
   def/outline.data.setOverride. Port: Japanese users get font.woff (has kana+kanji TOO —
   verified あ/ア present) so it mostly renders, but shapes differ from vanilla JP font.
   MISSING (cosmetic-approx, ja locale only) — A14.
3. **UI.announce: TWO impls.** dialogs-messages.ts L64-101 announce = 1:1 (black3, margin 8,
   outlineLabel, center, fadeOut pow4In over full duration, update toFront/remove, pack,
   act(0.1) ✓≡Java UI.java L631-653) — the REAL path (sector capture L208, launchanim L247,
   logic announce via setLogicMessageUI). ui.ts L496-514 = LEGACY variant (fontScale 1.6, no
   black3, 0.3/1.2 fade, default 5s) used ONLY as env-binding fallback when messageUI==null
   (pre-init window). LOW-RISK leftover — recommend A14/A3 delete or alias the legacy one.
4. **markupEnabled on ALL port fonts** (FontData default true, font.ts L150) vs Java
   (FreeTypeFontParameter default false; UI.java L119-120 sets ONLY def+outline). Icon/
   tech/monospace/logic strings containing '[' get parsed as color tags in the port.
   MINOR (icon font strings rarely contain '['; logic editor uses its own path).
5. **No scene margins / safe insets** (grep updateMargins|safe-area: none in port).
   Java UI.java L258-274 updateMargins() = Core.graphics.getSafeInsets() + uiEdgePadding
   setting, called from loadSync L127 + resize L280; consumed by Scene root placement
   (scene.ts L143-146 in port has the fields, always 0) → Dialog.centerWindow
   (dialog.ts L246-251 ✓ ported with margins), MenuFragment height (Java L115
   height -= scene.marginTop — port mainmenu.ts L219 MISSING), HudFragment mobile top
   inset pane (Java HudFragment.java L360-367 paneRight draw — port mobileui.ts L193
   explicitly skipped). MISSING — A3 (item 4 overflow-adjacent, notch/safe-area).
6. **PixmapPacker page 1024×1024** (font.ts ctor L667) vs Java UI.packer 4096×2048
   (Fonts.java L241, maxTextureSize>=4096) — 8× less area per page ⇒ CJK sessions spill
   to page 2-3 where Java stays on page 1. With A14's spill fix this is CORRECT but
   perf-relevant (whole-page 1024² uploads). NOTE for A14.
7. **Label ellipsis APPROX** (widgets.ts applyEllipsis L86-91, used L279-281) vs Java
   GlyphLayout.truncate (GlyphLayout.java L305-353, glyph-exact: truncateWidth from
   advances, count-fit loop, ellipsis glyph splice). Port drops whole CHARS until
   `font.getWidth(s + ellipsis) <= width` — can differ by one glyph + double-measures.
   APPROX (visible when labels ellipsize: long CJK names in mobile lists) — A14.
8. **Label is not FontCache-based** (structural): port Label (widgets.ts L139-420) =
   wrapText re-emit + per-line font.draw in draw(); Java Label = GlyphLayout once +
   cache.tint/setPosition/draw. Verified alignment/prefHeight math EQUIVALENT
   (block-align + per-line align ≡ GlyphLayout halign; prefH capHeight+(n-1)lineHeight
   +2·descent ≡ Java L247 -descent·2·correction). Perf-only + ellipsis path above.
9. Version.combined ✓ 1:1 (vars.ts L74-85 ≡ Version.java L81-86; 159.7 → "official
   build 159.7 (c9686eb5)").
10. drawLayout/drawLayoutWorld skip glyphs with `g.texture == null || width<=0`
    (font.ts L1762/L1870) — Java FontCache.addGlyph never skips (glyph without texture
    = Java impossible; port: silent skip). Defense-in-depth candidate for A14: assert
    instead of skip so future regressions LOUDLY fail (this exact skip masked the page-
    spill bug for 6 rounds).
11. rasterize() g.texture assigned ONCE at raster time (font.ts L945); initGL patches
    all glyphs (L1132-1135). Glyph rasterized while glRef==null keeps texture=null
    until next initGL — safe in current boot order (precacheCommon pre-initGL →
    patched by fontsInitGL; lazy glyphs post-initGL get live textures). OK.
12. HudFragment mobile block verified 1:1 (mobileui.ts L192-268 vs HudFragment.java
    L360-446): dsize 65, black6, clearNonei, icons, portrait paused label (height 20,
    padTop -40, outlineLabel) ✓; missing: netServer.isWaitingForPlayers() in visible
    (port L202), console-setting flip branch (Java L388-399), marginTop inset pane (5).
    MobileButton.java = ImageButton + row + wrapped centered label ✓ (port inline equiv).
13. Boot order VERIFIED for mobile raster size: vars.ts L466-474 (module-init Scl CSS +
    __mindustryMobile__) runs before UI.load→loadFonts (ui.ts L132-185) → Font ctor sees
    Scl=0.667/dpr=3 → sclJava snap 2.0 → raster 36 ✓ = EXACT_METRICS_RAW['mindustry-font'][36]
    (present ✓ L371). mono 32/icon 60/tech 36 entries all present (L379/L388/L395).
14. UI.java L138-141 Tooltips: textProvider black8 margin4 + mobile offsetY Scl.scl(60)
    ✓ ported (scene.ts L599-636, hover suppressed on mobile ✓ Tooltip.enter L135).
15. Dialog.centerWindow margins ✓ ported (dialog.ts L246-251 ≡ Dialog.java L327-329);
    BaseDialog accent underline/close button 210×64 ✓ (predecessor digest).

### Live-view status
- BLOCKED on agent-browser daemon fork failures (sandbox memory). Retry loop active
  (/tmp/w18c2-retry.sh, 40×75s; log /tmp/w18c2-open.log; screenshot target
  W18-C2-menu-mobile.png).

### RESUME POINT for next C2 session (live pass — the only remaining work)
Static comparison is COMPLETE (see W18-C2.md master table). What's left = live evidence:
1. `agent-browser --session W18-C2 set device "iPhone 16"` then reload
   `http://localhost:3000/?device=mobile`; wait boot (~30-75s; console to check).
2. Menu: version label visible under logo? (item 5a) → W18-C2-01-menu-mobile.png
   Desktop contrast (viewport 960×540, ?device=desktop): W18-C2-02-menu-desktop.png
3. Force zh_CN: `__game.Core.settings.put('locale','zh_CN')` + reload (bundles.ts reads
   'locale' setting), then map list / custom game → CJK labels visible?
   (verifies page-spill fix + font.woff CJK on dpr3) → W18-C2-03-zh.png
4. In-game (Play → Custom Game → map → Play): tap/select a building → block name +
   item counts above hotbar (blockconfig.ts L387 labels, blockinv.ts itemImage) →
   W18-C2-04-hover.png; world labels (Erekir Onset markers) → W18-C2-05-world.png
5. Dialog: settings dialog on mobile (dpr3) — text crisp? → W18-C2-06-dialog.png
6. z-ai vision on each vs Java screenshots.
7. Append verdicts to W18-C2.md §3 (replace "Live: BLOCKED").
Known-good re-checks after live pass: T1 (spill fix), T23 (version label), T30 (zh bundle).
Arc PixmapPacker GuillotineStrategy L706-731 "always try last page" == port shelf packer
(last-page-only) ✓ VERIFIED — port page-selection semantics match Java exactly.
Page.updateTexture L671-687 (create-if-null/reupload-if-dirty) == port ensurePageTexture/
uploadPage/flushDirtyPages ✓ VERIFIED (W18-A14 fix is the correct Java semantics).

# W7-1b — Button / NinePatch / Font-metrics widget work: COMPLETE + VERIFY

**Agent:** W7-1b (widgets completion). **Scope files (owned):**
`src/game/arc/scene/widgets.ts`, `src/game/mindustry/ui/styles.ts`,
`src/game/arc/scene/drawable.ts`, `src/game/mindustry/ui/icons.ts`.

**Verification:** `tsc --noEmit -p tsconfig.check.json` = **0 errors** (before and after my edits).
No browser verification possible (dev server down per infra warning) — everything below is
verified 1:1 against the READ-ONLY Java/Arc reference sources, line-by-line.

---

## 0. What the dead agent had already done (audited: ALL CORRECT, kept)

I audited every hunk of its partial diff against the Java reference before touching anything:

### drawable.ts (dead agent) — verified correct
1. **NinePatch pad sentinels**: `padLeft/Right/Top/Bottom = -1` unset sentinel +
   `getPad*()` falling back to the split size — matches arc `NinePatch.java`
   (`padLeft = -1` field defaults; `getPadLeft()` returns `left` when unset).
2. **NinePatch V-flip fix** (THE root cause of defects #1/#2/#7): old code sampled the
   top patch strip from GL-v `[0, vTop]` = the image's *bottom* strip; the port's atlas
   regions store `v` = image BOTTOM, `v2` = image TOP (`region.ts` L173-174, textures
   uploaded with `UNPACK_FLIP_Y_WEBGL`; batch replicates arc `constructVertices`
   (x,y)-corner ← `region.v2`). Fixed rows: top strip samples `[1-vTop, 1]`, bottom
   strip `[0, vBottom]`. I re-derived the math against arc `NinePatch.prepareVertices`
   (y-up bottom row at `y`, top row at `y+height-topHeight`, sub-regions created from
   the image TOP): **1:1 correct**. This single fix repairs: open-frame corners,
   underlines drawing at the top, vertically-mirrored zigzag decorations (buttonEdge2/4,
   buttonRight*), and the mirrored selection bracket.
3. **`setPadding()` + `atlasDrawable()` pads plumbing**: matches arc
   `TextureAtlas.createPatch` (L263-273) — splits from the region, pads applied after.
   Verified the atlas loader DOES parse `.aatls` splits+pads (`region.ts parseAatls`
   L118-119) and dumped the real atlas to confirm: `button [12,12,12,12]`,
   `button-select [4,4,4,4]`, `pane [12,12,12,12]`, `flat-down-base [12,12,12,12]`,
   `underline [12,12,12,12]`, `scroll [10,10,6,5]`, `scroll-horizontal [6,5,10,10]` —
   all with `pads=null` (so drawable padding = split size, like arc). **No hardcoded
   splits remain** (only a never-triggering `?? [12,12,12,12]` fallback in flatDown).
4. **NinePatchDrawable.setPatch** uses `patch.getPad*()` (not the raw pad fields) —
   byte-identical to arc `NinePatchDrawable.java setPatch`.
5. **ScaledNinePatchDrawable**: `getPad*() * scale` getters — matches arc
   `ScaledNinePatchDrawable.java`.

### widgets.ts (dead agent) — verified correct
6. **Label metrics** (`computePrefSize`/`layout`/`draw`): prefH =
   `capHeight + (lines-1)*lineHeight + 2*descent` = arc `Label.getPrefHeight`
   (`prefSize.y - font.getDescent()*2`, arc descent NEGATIVE) with
   `GlyphLayout.height = capHeight - lines*down` (`down = -lineHeight`, GlyphLayout L302).
   Draw places `font.draw`'s y at the **cap-line** (port font convention, font.ts L15-17);
   I re-derived all three vertical alignments from arc `Label.layout` L198-213 (y-up →
   y-down): top → `y += descent`, bottom → `y += height - textHeight - descent`,
   center → `(height - textHeight)/2` — **exact**. Single line uses `textHeight =
   capHeight`; multi uses the GlyphLayout formula. **Defect #3 fixed.**
7. **TextField**: `textHeight = capHeight + 2*descent` (arc TextField L228);
   `getTextTop()` = `bgTop + (h - bgTop - bgBottom - textHeight)/2` — algebraically
   identical to arc `getTextY` (y-up) flipped; text/selection/cursor box spans
   `[capline - descent, baseline + descent]` exactly like arc `drawSelection/drawCursor`
   (L374-402). Message text drawn at the same cap-line. **Defect #5 (rendering half)
   fixed.**
8. **ScrollPane fade**: scrollbar color `* Interp.fade.apply(fadeAlpha/fadeAlphaSeconds)`
   (smootherstep) — matches arc `ScrollPane.draw` L598.
9. **Table.button factories**: `resizeImage(icon.imageSize())` (was wrongly
   `style.imageUp.imageSize()`), plus the `(text, image, style, clicked)` variant with
   `.size(image.imageSize())` + `getCells().reverse()` — matches arc `Table.java`
   L474-486 + L536-554. **Defect #4 (factory half) fixed.**

### styles.ts (dead agent) — verified correct
10. `Pal.stat` added (#ffd37f ✓ Java `Pal.stat = Color.valueOf("ffd37f")`).
11. `pane` drawable + `Styles.pane` field (Java `Tex.pane`, used by flatBordert.up,
    squareTogglet.up, squarei.up).

---

## 1. What I fixed in this pass

### styles.ts
- **`flatBordert.over`**: was `this.flatDown` (zero-padding variant). Java
  `Styles.flatBordert` uses `over = flatDownBase` — the **raw** `flat-down-base`
  atlas ninepatch (padding = splits = 12). Now `tex('flat-down-base')`. (Affects the
  placement-frame "?" info button hover state.)

### icons.ts
- **`GlyphDrawable.drawTransformed`**: drew the icon at the CELL size × scale
  (→ oversized/clipped icons whenever the Image cell ≠ glyph size, e.g. rotated build-bar
  arrow). Now verbatim Java `Fonts.getGlyph` override: glyph drawn at **natural
  `g.width/g.height` × scale**, centered (int-floored) in the scale-multiplied box,
  rotation origin `g.width/2, g.height/2` via the 7-arg `Draw.rect` (arc Draw.java
  L389-391 semantics: center + corner-relative origin). Plain `draw()` was already
  Java-exact (natural size, centered, int-floored). `imageSize()` = `max(w,h)` ✓ Java.

### widgets.ts (ScrollPane — 1:1 completion)
- **Removed `drawFallbackBar`** (port-only invention): with a null knob style arc draws
  NOTHING (ScrollPane.java L601-613). The old always-maybe-gray overlay drawn ON TOP of
  content was the **"plain gray rectangle overlapping content"** defect (#6). Knobless
  panes (`noBarPane`) now correctly show no bar; real panes draw the atlas
  `scroll`/`scroll-knob-vertical-black` ninepatches (splits [10,10,6,5] from the atlas).
- **Added the `!fadeScrollBars && scrollbarsOnTop` widget-position offset** from arc
  draw L563-577 (y-up `y += barH` → y-down `y -= barH`); dead code in Mindustry (never
  sets it true) but now faithful.
- **Layout clamp now matches arc L481-482 exactly**: only `amountX` is clamped in
  layout (the `scrollY` clamp is commented out upstream); amountY is left to act()'s
  overscroll spring-back/clampScroll.
- Dropped the now-unused `Fill` import.

### drawable.ts (ScaledNinePatchDrawable — 1:1 completion)
- **`ScaledNinePatchDrawable.draw` override**: passes `scale` into
  `NinePatch.draw(..., scale)` — replicates arc
  `patch.draw(x, y, 0, 0, width/scale, height/scale, scale, scale, 0)` (dest split
  sizes × scale, source fractions unscaled). Previously the scale was ignored in draw.

---

## 2. Per-defect status

| # | Defect | Status |
|---|--------|--------|
| 1 | Button border ninepatch misaligned (open corners) | **FIXED** (dead agent: atlas-split sourcing + NinePatch V-flip/pad math; I audited the math 1:1 vs `NinePatch.java`/`NinePatchDrawable.java`/`TextureAtlas.createPatch`) |
| 2 | Zigzag (buttonEdge2/4, buttonRight*) direction wrong | **FIXED** by the same V-flip (source was vertically mirrored). Verified Java usage: placement top frame `frame.table(Tex.buttonEdge2,…)` → hud.ts L1336 uses `Styles.buttonEdge2` ✓; wave skip button `buttonRight*` + `Icon.play` → hud.ts L910-928 (resizeImage(30), width 40, toBack) ✓ |
| 3 | Icon/text vertical misalignment in buttons | **FIXED** (Label cap-line/prefHeight rework, audited vs `Label.java` L140-260). Relies on font.ts metrics: `lineHeight`(=FT height), `capHeight`(=hinted M + shadow), `data.descent`(positive below baseline) — consistent with the reworked font.ts |
| 4 | Play icon oversized/clipped | **FIXED** (dead agent: `resizeImage(icon.imageSize())` factory; me: GlyphDrawable.drawTransformed now natural-size like Java `Fonts.getGlyph`; plain draw was already exact) |
| 5 | TextField single line / search icon misplaced | **Rendering FIXED** (dead agent: textHeight/getTextTop/cap-line). NOTE: the "single horizontal line" IS the correct Mindustry look — Java search fields use the default style with the `underline` ninepatch background (DatabaseDialog L58-59, MapListDialog L98-99, verified). Remaining nit (NOT my files): dialogs.ts L940 `search.add(new Image(Icon.zoom))` lacks Java DatabaseDialog's `.padRight(8)` — cosmetic, for the dialogs owner |
| 6 | Scrollbar gray rect overlapping content / no clipping | **FIXED** (dead agent: ScissorStack child clipping + atlas knob draw + fade; me: removed the port-only fallback gray bar — arc draws nothing without a knob style; scrollbarsOnTop offset + arc layout clamp) |
| 7 | Checked/selection bracket misaligned | **FIXED** by the V-flip + atlas splits (`button-select [4,4,4,4]`, `selecti.checked`, padding=4 insets the image like arc). Needs eyes-on confirmation in browser |

**All 7 defects are code-fixed.** Items that need browser verification (cannot run —
dev server down): visual confirmation of #2/#7 pixel alignment, scroll fade timing feel,
and TextField caret/selection pixels.

---

## 3. Metrics contract with font.ts (for other agents)

- `font.draw(text, x, y)` y = **cap-line** (top of capitals; baseline = y + capHeight;
  lines stack downward by `lineHeight`).
- `font.lineHeight` = data.lineHeight (FT height, already scaled by `setScale`/`withScale`).
- `font.capHeight` = data.capHeight (hinted 'M' ink + |shadowOffsetY|).
- `font.data.descent` = **positive** distance baseline→lowest glyph (arc's is negative).
- Arc formula translations used everywhere: `prefHeight = layout.height + 2*descent`;
  `TextField.textHeight = capHeight + 2*descent`; selection box
  `[capline − descent, baseline + descent]`.

## 4. Follow-ups (out of my file scope)

1. `dialogs.ts` L940: add `.padRight(8)` to the search icon cell (Java DatabaseDialog) —
   dialogs owner.
2. Editor teams panel (`editorMain.table(Tex.buttonEdge4, …)` HudFragment L516) —
   verify the editor HUD uses `Styles.buttonEdge4` when that fragment is built.
3. Browser smoke test of: placement frame zigzag, skip-wave button, database dialog
   search field, checked placement bracket, research scroll fade.

# W2-a — Main-menu button styling 1:1 fix (work record)

Task ID: W2-a. Status: COMPLETE (audit + 1 real deviation fixed + full test coverage).
Files owned/edited: `src/game/mindustry/ui/mainmenu.ts`, `src/game/mindustry/ui/styles.ts` (only these).
Test: `/tmp/w2a-test.ts` (canonical copy `/home/z/tmp-tests/w2a-test.ts` — never commit).

## 1. Java ground truth (v159.7 reference — AUTHORITATIVE)

There is **no `ui/dialogs/MainMenuDialog.java` in v159.7** — the desktop menu is
`mindustry/ui/fragments/MenuFragment.java` (this was already noted in mainmenu.ts's
header; the task description's "MainMenuDialog" / "400x64" / "menubutton" / "smaller
submenu variants" wording matches older Mindustry versions, not this ref).

Verified sources:

- `MenuFragment.java` L196-242 `buildDesktop()`: column strip = `Styles.black6`,
  width **230**, rows **230×70** via `t.defaults().width(230).height(70)`;
  `container.add().width(W/10)` spacer; `t.button(b.text, b.icon, Styles.flatToggleMenut,
  listener).marginLeft(11f)` for EVERY button; submenu table = same `black6` background,
  same 230×70 defaults, same `buttons()` recursion → **submenu uses the IDENTICAL style**.
- `Styles.java` L210-219 `flatToggleMenut` (the menu button style):
  - `up = clear` — **`Tex.clear` = atlas region "clear", a 4×4 FULLY TRANSPARENT
    texture** (verified: `core/assets-raw/sprites/ui/clear.png` is 100% alpha-0;
    packed region in `sprites4.png` @1429,1789 is alpha-0). The RESTING menu buttons
    in the real game are **plain icon+text on the black6 strip BY DESIGN**.
  - `over = flatOver` = `whiteui.tint(#454545)` — opaque dark-gray hover box.
  - `down = checked = flatDown` = `createFlatDown()` — `flat-down-base` ninepatch
    (36×27, splits [12,12,12,12]) = **black fill + 4px `Pal.accent` #ffd37f border**,
    padding & minSize zeroed. This is the "orange accent" box while a submenu is open.
  - `disabled = black`, `font = Fonts.def`, `fontColor = white`,
    `disabledFontColor = gray`. **No overFontColor/downFontColor/checkedFontColor**
    (Java leaves them null for this style — hover does NOT recolor the text).
- `arc/scene/ui/layout/Table.java` L544-550 `button(text, image, style, listener)`:
  `new TextButton(text, style)` + `add(new Image(image)).size(image.imageSize())` +
  `getCells().reverse()`; `arc/scene/style/Drawable.java`: `imageSize()` defaults to
  `getMinWidth()`.
- `arc/scene/ui/layout/Cell.java` L356-361: `Cell.marginLeft` delegates to the child
  **Table's internal margin** (button spans the full 230px row; content inset 11px).
- `Tex` generation (`annotations/.../AssetsProcess.java` L90-105): every png in
  `assets-raw/sprites/ui` becomes `Tex.<name> = Core.atlas.drawable(name)` — so
  `clear` is exactly the atlas region, nothing special-cased.
- Atlas regions/pixels verified against the real `public/assets/sprites/sprites.aatls`
  + `sprites4.png`: `whiteui` 3×3 pure white; `clear` 4×4 alpha-0; `flat-down-base`
  36×27 splits [12,12,12,12], pixels = opaque black `#000000` + accent `#ffd37f`.

**Actual v7 desktop menu look** (matches all of the above): translucent black column
on the left; buttons are icon+text rows with NO box at rest; hover = solid #454545
box; submenu-open (checked) button = black box with orange border; submenu slides in
on a second translucent strip.

## 2. Audit result — what was already 1:1

Field-by-field diff of `styles.ts` vs `Styles.java` and `mainmenu.ts` vs
`MenuFragment.java` (plus headless full-pipeline draws with the real atlas):
`flatToggleMenut`, `black6`, `flatOver`, `flatDown/createFlatDown` (zeroed padding +
minSize), `noBarPane`, 230×70 rows, marginLeft 11, `buttons()` recursion, checked
state via `update(setChecked(currentMenu == out[0]))`, submenu spacer/alignment —
**all already matched Java**. The port's `TextButtonStyle` has the
over/down/checked font-color fields and `TextButton.draw()` applies them exactly like
arc; `flatToggleMenut` correctly leaves them null (Java 1:1 — wiring in a value would
DEVIATE). The earlier "Play label mis-indent" is confirmed fixed (label cell = grow+
wrap after the icon cell, text centered; verified in test C).

## 3. Changes made (this task)

1. **Discord banner style was a real 1:1 deviation** (mainmenu.ts): it copied
   `Styles.defaulti` and overrode `up`, inheriting `over`/`down` = button ninepatches
   that would draw gray bordered boxes over the banner on hover/press. Java builds a
   **fresh** `new ImageButtonStyle(){ up = discordBanner; }` — now ported exactly
   (`new ImageButtonStyle()` + `up` only). Banner cell stays 84×45, imageUp =
   `Icon.discord` glyph.
2. `menuButton()` icon size fallback `?? 40` → `?? b.icon.getMinWidth()` (arc
   `Drawable.imageSize()` default); removed the lying `as TextButtonStyle` cast in
   favor of `Styles.flatToggleMenut ?? undefined` (null-safe, honest types); dropped
   the now-unused `TextButtonStyle` type import.
3. Documentation: file-header "button styling ground truth" block in mainmenu.ts +
   contract comment on `flatToggleMenut` in styles.ts (so nobody "fixes" the
   transparent up-state into a visible box — that would break 1:1).

## 4. Verification (all green)

- `bunx tsc --noEmit` → **0 errors** from the two files (only unrelated
  `examples/`+`skills/` template leftovers project-wide).
- `bunx eslint src/game/mindustry/ui/mainmenu.ts src/game/mindustry/ui/styles.ts` →
  **clean**.
- `bunx bun run /tmp/w2a-test.ts` → **32 passed, 0 failed, PASS**. Builds the REAL
  menu (REAL `Styles.load()` + real aatls region metadata with fake page textures,
  mock fonts/scene, recording batch) and asserts:
  - every main button (6) + submenu button (4) uses the SAME `Styles.flatToggleMenut`
    object with **non-null up/down/over/checked/disabled** drawables;
  - the Java drawable contract (up = "clear" 4×4 transparent region, over = whiteui
    tinted #454545, down=checked = flat-down-base ninepatch splits [12,12,12,12] with
    zeroed padding/minSize, fonts/colors, no over/down font colors);
  - draw-state selection: resting draws `clear` 230×70; hover draws the #454545 box
    and keeps the label white; checked draws the 9-slice orange-border box;
  - geometry: black6 strip (alpha 0.6) at x=W/10, buttons 230×70 uniform, min size
    > 0, marginLeft 11, arc `Table.button` cell recipe, **label text centered inside
    its cell**; submenu same style family + spacer = clicked button y;
  - discord banner fresh style (up only) + 84×45 + imageUp glyph.
- Dev server hot-reloaded the edits; `GET / 200`, no compile errors in dev.log.
- Pixel-level check of the packed atlas (PIL over `sprites4.png`): whiteui pure
  white, clear alpha-0, flat-down-base black+#ffd37f — the drawables are faithful.

## 5. About the reported live visual bug

"Buttons render as plain icon+text rows" — **that IS the original's resting look**
(up = fully transparent `clear`; see §1). The "flat bordered boxes … orange accent on
hover/selected" appear as: hover = #454545 gray box (over), selected/pressed = black
box with #ffd37f orange border (down/checked). The headless full-pipeline run proves
the port emits exactly those quads with the right tints and geometry, and the GL batch
uses standard alpha blending, so the live page draws them too — **provided pointer
input reaches the buttons**. If the live page showed no hover/checked response when
this task was written, the likely cause was the input/DPR misalignment that was fixed
in commit `2e79d41` ("DPR-aware logical size for graphics/scene/input alignment") or
an intermediate state of the parallel scene-layer work (several agents are editing
`arc/**` + `graphics/**` concurrently). Re-verify visually: hover a menu button (gray
box + white text) and click Play (orange-bordered black box + submenu fade-in).

## 6. Notes for other agents / follow-ups

- **Do not** add `overFontColor`/`downFontColor` to `flatToggleMenut` or replace
  `up: tex('clear')` with a visible box — both would break 1:1 with v159.7.
- `/home/z/tmp-tests/r-a-mainmenu.ts` (R-A agent's older test) has **7 pre-existing
  failures unrelated to this task** — verified identical on a clean HEAD (git stash
  round-trip): it expects 7 buttons (Java has **6**: play/database/editor/mods/
  settings/quit — their own doc comment even says "6 desktop buttons + quit" from 5
  desktopButtons + quit), label.x=115.5 (old padLeft(-20) recipe; correct is 41 =
  margin 11 + 30px icon), play.y=155 (for 7 rows; correct is 190 for 6 rows),
  `Cell.heightV` (field is `minHeightV` now), submenu 230×70 measured before the
  submenu table was validated (layout happens per-frame in the real scene), flyer
  count 15 vs 30 (menubg randomness), and a logo-overlay lookup that isn't recursive
  (`menufrag.build` nests everything one WidgetGroup deeper). Its layout/camera
  checks that matter still pass; a refresh pass would be nice but it is not this
  task's file.
- `arc/scene/widgets.ts` (scene agent's file) was audited read-only: `Button.draw`,
  `TextButton.draw` font-color selection, `Cell.marginLeft` delegation and
  `Image`/`GlyphDrawable` sizing all match arc semantics — no scene-layer blockers
  found for the menu.

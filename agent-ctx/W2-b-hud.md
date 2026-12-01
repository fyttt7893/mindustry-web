# W2-b — In-game HUD fixes (work record)

Task ID: W2-b. Status: **COMPLETE** (all mandated checks green).
File owned/edited (ONLY this file): `src/game/mindustry/ui/hud.ts` (+167/−52).

## Verification (mandated)

- `bunx tsc --noEmit` → **0 errors from hud.ts** (remaining project-wide errors are
  pre-existing, outside this file: `examples/`, `skills/`).
- `bunx eslint src/game/mindustry/ui/hud.ts` → **clean** (exit 0).
- `bun /tmp/w2b-test.ts` → **ALL PASS** (25/25 checks, exit 0). The wrapper imports
  `/home/z/tmp-tests/w2b-test-main.ts` (real game modules; fake scene/atlas/fonts +
  real `sprites.aatls`, semi-real bundle, recording font; full `UI.init` boot):
  - (a) core items: 3 fake-resource items → exactly ONE amount Label per item cell,
    one icon Image per item, texts `2000/2000/15[gray]K[]` (UI.formatAmount),
    amount change (2000→2001) does NOT rebuild/duplicate (Java `usedItems`
    semantics), new item type rebuilds to one-label-per-item, and each amount
    string drawn **exactly once per frame** (the live-browser symptom's
    regression check).
  - (b) block inventory: for **every** category (10) the placement frame's right
    edge ≤ 1280 at 1280x800 and ≤ 800 after the browser resize path
    (scene.resize + graphics.setSize + ResizeEvent) at 800x600; heights fit too.
  - (c) wave block: wave number label `Wave 1` with fontScale 1.4 (bigger font),
    `waveprogress` element inside the status table, `Wave in 1:35` text.
- Full-boot end-to-end smoke (`bun /home/z/tmp-tests/w2b-diag.ts`, real
  `startGame(wasteland)` through `core/game.ts`): game boots, core items show one
  label each ("400" drawn once; 6 items × "2000" drawn 6×), wave pane
  (number/bar/timer), fps + position labels present, bar at 302px flush
  bottom-right at both sizes. Dev server :3000 recompiled clean (GET / 200).

## Root-cause notes (live-browser bugs)

1. **Item counts duplicated ("2000" twice stacked).** Headless repros of the
   CURRENT code (single rebuild, repeated rebuilds, full browser-flow boot, font
   draw counting) could not reproduce a structural double-Label — `Table.label()`
   creates one Label and `Element.update()` is a single *replacement* slot, so
   providers cannot accumulate. What WAS wrong and is now fixed: the display
   rebuilt the whole row on **every amount change** (signature included amounts),
   tearing down and re-creating icon+label cells every drill tick (layout churn +
   the pre-DPR-fix scene/canvas size mismatch from commit 2e79d41 is the most
   likely live trigger). Now a 1:1 port of Java `CoreItemsDisplay`: rebuild only
   when a NEW item type appears (`usedItems` set); amounts update via the label
   providers.
2. **Build bar cropped at the right edge.** The natural bar width is ~302px
   (4×46px block grid + 2×50px categories) and fits 1280x800 / 800x600; the live
   crop lined up with the pre-2e79d41 DPR size mismatch (scene laid out at the
   canvas backing-buffer size, not CSS px). Defensive fix added regardless: the
   placement frame + grid cells get `maxWidth(screenWidth)` (re-applied only on
   resize), and the blocks pane can shrink (`minWidth(50)`) so the ScrollPane
   enables `scrollX` (it auto-enables when the widget is wider than the area).
3. **Wave display.** v159.7 `makeStatusTable` is a single multi-line label; the
   W2-b spec asks for the classic layout — implemented: wave number
   (`fontScale(1.4)`), thin wavetime progress bar (new `WaveTimerBar`: darkishGray
   back + accent fill, fills 0→1 as the wave approaches; peak-wavetime reference
   so the 2x first-wave grace spans the full bar), then the enemies line +
   "Wave in m:ss" / "wave.waveInProgress" / "waiting" text (Java bundle keys and
   order).
4. **Buttons/position/FPS.** Menu/pause button (top-right, next to the minimap)
   already existed; ADDED the missing Java HUD info lines: `fps` label
   (`cont.table(info -> …)` position: top-left, under the wave pane; settings
   `fps`, default off) and the `position` label (player tile coords under the
   minimap; settings `position`, default off).

## Change list (hud.ts only)

- `iconSmall = 8*3` (24) added; `iconMed` 30 → **32** (v159.7 `Vars.java`:
  `iconXLarge=8*6, iconLarge=8*5, iconMed=8*4, iconSmall=8*3`) — also fixes the
  block-button icon size (`resizeImage(iconMed)`).
- `CoreItemsDisplay`: rewritten as a 1:1 port of Java — `usedItems` set, cached
  core, `background(Styles.black6) + margin(4)` when used, per item
  `image(iconSmall).padRight(3)` + ONE `label(provider).padRight(3).minWidth(52).left()`
  (minWidth stops "999"→"1000" layout jitter), row wrap `% 4` (Java) instead of
  `% 8`; `resetUsed()` on ResetEvent (Java `resetUsed()+clear()`).
- `makeStatusTable`: split into wave-number label (bigger font) / `WaveTimerBar`
  (named `waveprogress`) / enemies+"Wave in m:ss" label (Java key order kept).
- New `WaveTimerBar extends Element` (needs the scene `Element` import — TS
  otherwise silently resolves `Element` to the DOM type, the same trap W4-U2 hit).
- HudFragment.build: fps table (top-left under waves, `fps` setting), position
  label (top-right under pause button, `position` setting), ResetEvent handler
  uses `resetUsed()+rebuild()`.
- PlacementFragment.build: frame cell captured + named `blockinventory` (test
  hook), per-resize width clamp (`frameCell/gridCell.maxWidth(screenWidth)`),
  blocks pane `minWidth(50)` (horizontal scroll fallback), category grid iterates
  Java `getCategories()` order (empty categories sorted last — no holes).

## Notes for downstream waves

- `blockinventory` / `waveprogress` / `position` / `fps` element names are stable
  test hooks (like the existing `coreinfo`, `statustable`, `skip`, `menu`).
- `Cell.update()` REPLACES the element's update listener — never use it on a
  provider Label created via `Table.label()` (it would kill the text provider).
- Fake-font headless tests: implement `FontData.setScale` (ratio multiply of
  lineHeight/capHeight) or font-scaled pref sizes read wrong; see
  `/home/z/tmp-tests/w2b-test-main.ts` for the full-boot fake environment
  (atlas-from-disk + recording fonts + drawable batch + `UI.init`).
- Repro/diagnostic scripts left in `/home/z/tmp-tests`: `w2b-test-main.ts`
  (mandated test), `w2b-diag.ts` (full game-flow dump at 1280x800 + 800x600),
  `w2b-fontscale.ts` (fontScale/pref-size probe).

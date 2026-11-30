# W3-d — Settings dialog 1:1 audit (SettingsMenuDialog + LanguageDialog)

**Files owned/changed:** `src/game/mindustry/ui/dialogs.ts` (settings + language + data dialog sections; one JoinDialog line).
**Java reference (AUTHORITATIVE):** `mindustry/core/src/mindustry/ui/dialogs/SettingsMenuDialog.java` (v159.7 — note: the file is `SettingsMenuDialog.java`, not `SettingsDialog.java`), `LanguageDialog.java`, `Renderer.java` (update()), `SoundControl.java`, `JoinDialog.java`, `Vars.java` (locales init).

## Audit findings → fixes (all in dialogs.ts)

### Bugs fixed
1. **`@settings.data` menu button opened the DEV tab** (`visible(3)`, same as Developer Options). Java opens a separate `dataDialog`. → Added `dataDialog()` (web subset): *Clear Game Data…* (confirm → keep usid/uuid keys, `settings.clearAll()`, delete data dir, page reload ≈ Java `Core.app.exit()`) and *Clear Saves* (confirm → `Vars.saveDirectory.deleteDirectory()` ≈ `control.saves.deleteAll()`). Zip export/import, planet/research/campaign clears need unported subsystems (FileChooser, TechTree, sectors) — omitted.
2. **`sliderPref` had no `step` parameter** (all sliders step 1). Java passes step (saveinterval 10, uiscale 5, fpscap 5, chat/lasers/unitlaser/bridge opacity 5, magnification 25). → signature is now Java's `sliderPref(name, def, min, max, step, s, changed?)`.
3. **Missing graphics sliders** (Java order): `bloomintensity` (6, 0–16, `i/4*100 %`), `bloomblur` (2, 1–16, `i x`), `maxmagnificationmultiplierpercent` (100, 100–200, 25 → mirror key `maxzoomingamemultiplier`), `minmagnificationmultiplierpercent` (100, 100–300, 25 → `minzoomingamemultiplier`). Mirror-key puts live inside the string processors behind a `settingsUiBuilt` guard, exactly like Java's `if(ui.settings != null)`.
4. **Game-tab order** didn't match Java → reordered (saveinterval, communityservers, savecreate, blockreplace, conveyorpathfinding, hints, backgroundpause, buildautopause, distinctcontrolgroups, doubletapmine, commandmodehold).
5. **`en` missing from the language list.** Java's generated `locales` file lists the default-bundle locale (English) although no `bundle_en.properties` exists. → `availableLocales()` now always includes `'en'`. (Java's joke `router` locale has no bundle in the web assets — skipped.)
6. **Language dialog "Default" button** called `loadBundles('default')` (treated 'default' as a locale tag → always English). → `loadBundles()` with no override: reads the `'locale'` setting, `'default'` resolves through browser languages (Java `findClosestLocale`).
7. **JoinDialog name field** wrote only `Vars.name`; Java also does `Core.settings.put("name", text)` → added `settings.putString('name', …)`.

### Wiring added (Java parity for live-apply)
- **Sound:** musicvol/sfxvol changed handlers set `audio.musicVolume/soundVolume` (0–1) live; `soundctl.setVolumes()` now runs at dialog construction and on every `show()` (boot gap — nothing called it before). `ambientvol` persists only (no ambient loop system yet).
- **Graphics:** Java `Renderer.update()` re-reads settings every frame; the port pushes instead (changed handlers + `applyGraphicsSettings()` at construction/show): lasersopacity/unitlaseropacity/bridgeopacity → `renderer.*Opacity`, blockstatus → `renderer.drawStatus`, effects → `enableEffects`, drawlight → `drawLight`, showweather → `drawWeather`, magnification sliders → `minZoomInGame`/`maxZoomInGame` (incl. mirror settings keys). fps/coreitems/minimap were already read by `hud.ts` — unchanged.
- **Locale hot-reload:** LanguageDialog persists `'locale'`, hot-reloads via `loadBundles()`, then fires module listeners (`onLocaleReloaded`, exported). The settings dialog rebuilds its four SettingsTables + menu + title (设置), so labels refresh while open — vs Java which requires a restart (`@language.restart`). Setting titles are now resolved at `add()` time (not registration time) so rebuilds re-translate. A "Default" button remains (web addition, returns to browser locale).
- **TextSetting** now mirrors Java's `field.update(() -> setText(settings.getString(name)))` (reset-to-defaults sync).

### Confirmed already-correct (no change)
- Menu structure/order: game/graphics/sound/language/data/dev, flatt style, back-button navigation (menu vs tab, escape key), shown() → back()+rebuildMenu(), SettingsTable rows (CheckSetting grayt+checkbox image, SliderSetting stack+label, Reset to Defaults), defaults registration.
- Sound tab content/order (alwaysmusic, musicvol, sfxvol, ambientvol) incl. `%` formatting.
- Menu wiring: main menu `UI.settings.show()` (mainmenu.ts:227) and pause menu (dialogs.ts PausedDialog) — task item 3 ✓.

### Task-spec items resolved against Java (v7 = authoritative)
- **Player name in Game tab:** Java v7 has NO name row in settings (it's in Join/HostDialog writing the same `'name'` key). Kept in Game tab per task spec (v6-style) + test (d); documented as deviation.
- **Core incinerate:** NOT a setting in Java v7 — it's a rule (`rules.coreIncinerates`, CustomRulesDialog). Not added.
- **Autotile:** NOT a setting in Java v7 (`Floor.autotile` is a content property). Not added.

### Gaps (persist-only, noted; consumers unported)
- `smoothcamera` — no input/camera reader yet (Java DesktopInput lerps camera).
- `bloom` — no bloom pipeline (`renderer.toggleBloom` unported); `pixelate` — no Pixelator; `linear` — no live atlas texture re-filter; `vsync` — no web setVSync API (fullscreen IS wired).
- `animatedshields`/`animatedwater`/`hidedisplays`/`showpings`/`showotherbuildplans`/`atmosphere`/`destroyedblocks`/`screenshake`/`uiscale`/`uiEdgePadding`/`chatopacity`/`fpscap` — persisted; renderers don't read them yet (Java reads per-frame in Renderer/BlockRenderer/Weather).
- `@settings.controls` (KeybindDialog) omitted from the menu — dialog unported.
- Dev tab: `modcrashdisable` omitted (no mod loader).

## Verification
- `bunx tsc --noEmit`: 0 errors in `src/` (pre-existing unrelated errors in `examples/`, `skills/`, `tmp-tests/` only). `bunx eslint src/game/mindustry/ui/dialogs.ts`: clean.
- Headless test `/tmp/w3d-test.ts` (copy: `tmp-tests/w3d-test.ts`, pattern of `/home/z/tmp-tests/*.ts`; fake scene/atlas/fonts, fetch mock serving `public/assets`, `RecordingSettings` mock): **49 passed, 0 failed — PASS**, covering (a) 6 Java tabs + per-tab controls + data dialog; (b) music slider 60 → `put('musicvol',60)` + `audio.musicVolume===0.6` (+ sfx 25 → 0.25, stored value 40 shown, `60%` label); (c) 34-entry language list incl English/简体中文, zh_CN → `'locale'` persisted + bundle reloaded (`settings`→`设置`) + settings dialog relabeled (游戏/图形/声音, title 设置); (d) name field → `put('name','Anuke')`.
- Regression: `bun /home/z/tmp-tests/w2d-test.ts` → 39 passed, 0 failed (other dialogs in the same file unaffected).
- Dev server on :3000 not reachable from this shell (connection refused; `bun run dev` processes exist in another namespace) — not restarted per instructions; compile validity covered by tsc.

## Next actions (for later waves)
- Input/camera wave: read `smoothcamera` (camera lerp), `screenshake` in `renderer.shake`, zoom clamps from `minZoomInGame/maxZoomInGame` getters.
- Renderer waves: bloom pipeline (`toggleBloom`), Pixelator, animated shields/water, atmosphere, drawDisplays, linear texture filtering.
- KeybindDialog (`@settings.controls`) if keybinds get ported.
- Consider moving `soundctl.setVolumes()` into `soundctl.update()` (Java re-reads volumes per frame) so volume changes apply even without opening settings.

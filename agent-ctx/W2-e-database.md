# W2-e — Database / ContentInfo dialog completion

**File owned:** `src/game/mindustry/ui/dialogs-info.ts` (only file edited; +2 test files outside the project).
**Java reference (AUTHORITATIVE, v159.7):** `mindustry/ui/dialogs/DatabaseDialog.java`, `mindustry/ui/dialogs/ContentInfoDialog.java`, plus the per-type `setStats()` sources (`world/Block.java`, `type/UnitType.java`, `type/Item.java`, `type/Liquid.java`, `type/StatusEffect.java`), `ctype/UnlockableContent.java` (loadIcon/isHidden/bundle keys), `world/meta/{Stats,StatValues,StatUnit}.java` (formatting), `arc/util/Strings.java` (autoFixed/fixed).

## What was wrong in the previous skeleton (all fixed)

1. **`isHiddenContent` was broken for most types.** It only checked a `hidden`
   field on Item/Liquid/StatusEffect — but TS `StatusEffect` has **no `hidden`
   field** (it has Java's `show`), and Block/UnitType/SectorPreset/Planet were
   not handled at all → 0 hidden blocks (air, `build1..build16`, 5 legacy
   blocks, debug/sandbox-only blocks all shown). Now 1:1 with the Java
   overrides: Block → `buildVisibility`-based `isHidden()`; UnitType/Item/
   Liquid/Weather → `hidden` field; StatusEffect → `localizedName === name ||
   !show` (so `none` and `!show` effects are excluded); SectorPreset →
   description missing; Planet → always hidden.
2. **`contentIcon` chain was wrong.** It tried `c.icon()` first (the FULL
   sprite) then `c.icon() + '-ui'` (a region that never exists, e.g.
   `block-copper-wall-full-ui`). Java `uiIcon` = `'<type>-<name>-ui'` with the
   full icon as fallback. Fixed: `item-<n>-ui` / `block-<n>-ui` /
   `unit-<n>-ui` / `liquid-<n>-ui` / `status-<n>-ui` first, then full icon,
   then `error`; SectorPreset keeps its `sector-<name>` override. Verified:
   every content type resolves the **-ui** variant (blocks have no
   `block-*-full` atlas regions in this build).
3. **Stats diverged from Java setStats().** Item showed hardness/cost (not in
   Java), missed `charge`; everything was `Math.round(v*100)/100` instead of
   Java's `Strings.autoFixed`; unit stats were 4 rows; block stats missed
   buildTime/armor/capacities/consumers; status stats ignored the `!= 1`
   gating and healing. All redone per Java (below).
4. **`statLabel`/unit suffixes didn't lowercase.** Java `Stat.localized()`
   reads `"stat." + name.toLowerCase()` and `StatUnit.localized()` reads
   `"unit." + name.toLowerCase()` (bundle keys are `stat.buildtime` /
   `unit.persecond`, not camelCase), so half the labels and the "/sec" unit
   fell back to raw keys. Fixed both.
5. **Filler-cell loop** used `cols - (count % cols)`; Java's quirk is
   `cols - count` (only pads a partial *first* row). Now 1:1.
6. Locked content was tinted instead of Java's lock icon; hover lerp
   lightGray→white (Java desktop behavior) was missing.

## What the file contains now

- **Layout** (per task spec, replacing Java's single-pane planet-tab view):
  left category tabs (`database-category.*`: Items/Blocks/Fluids/Status
  Effects/Units/Sectors, Java content-map order), top search row
  (`Icon.zoom` + `@players.search` field), middle scrollable icon grid
  (32px cells, `clamp((w-30)/44, 1, 22)` columns, grouped by Java's
  `database-tag.*` sub-headers with gray dividers — blocks by `Category`,
  units by air/naval/ground), right detail pane.
- **Detail pane = ContentInfoDialog.show(content)**: 48px uiIcon +
  `[accent]` localizedName, `@category.purpose` + wrapped description,
  `@category.general` header (only when a description exists — Java quirk),
  stat rows (`[lightgray]Label:[] value`), `details` with the
  `@unlock.incampaign` lock fallback when not unlocked.
- **Stats 1:1 per Java setStats():**
  - Block: size `WxH`, health + armor (>0) when `synthetic()`, build time
    (seconds) + build cost when `canBeBuilt()`, `maxConsecutive: 2` for
    instantTransfer, consumer stats (power capacity/use `⚡ power units/second`,
    item/liquid input & boosters), liquid & item capacities.
  - Unit: health, armor, speed (tiles/s), size (`NxN blocks` from hitSize),
    item capacity, range (blocks), crush damage, targetsAir/Ground (`@on/@off`),
    abilities (localized `ability.*`), flying, boost speed, mine speed/tier
    (percent), build speed, weapons (damage + shots/sec, `x2` when mirrored),
    immunities.
  - Item: explosiveness/flammability/radioactivity/**charge** as integer
    percents (hardness/cost removed — not in Java).
  - Liquid: explosiveness/flammability/temperature/heatCapacity/viscosity
    percents.
  - Status: damage/health/speed/reload/buildSpeed multipliers only when
    `!= 1` (colored `[stat]`/`[negstat]`), damage/healing per second,
    interval damage + frequency, opposites/affinities.
  - Number formats ported: `Strings.autoFixed/fixed`, `StatValues.fixValue`,
  integer `addPercent`, `multStat`, `StatUnit` suffixes with icon prefixes and
  space flags (`%`, `x`, `/sec`, `blocks`, `tiles/second`, `items`, …).
- **Search** (Java: `localizedName.toLowerCase().contains(text)`) filters the
  active category live and shows `@none.found` when empty.
- **Visibility lifecycle:** `shown()` and window resize rebuild the grid
  (Java `shown(...)` + `onResize`); search text persists across rebuilds.
- **Unlocked gating (documented deviation):** Java menu DB locks
  unresearched content; the web port has no campaign/unlock persistence, so
  the menu DB behaves like a Java non-campaign custom game — everything
  browsable/clickable; the lock-icon branch is implemented and activates
  automatically once `state.isCampaign` is true.
- **Exports:** `contentName`, `contentIcon`, `contentStats`,
  `isHiddenContent`, `DATABASE_CATEGORIES`, `databaseDialog()`, and new
  `showDatabase()` (opens the singleton). `ui.ts` already instantiates it as
  `UI.database` (ui.ts:294).

## Verification (all green)

- `bunx tsc --noEmit` — no errors from this file (only pre-existing unrelated
  errors in `examples/websocket` / `skills/image-edit`).
- `bunx eslint src/game/mindustry/ui/dialogs-info.ts` — clean.
- Headless test `bun /tmp/w2e-test.ts` (source: `/home/z/tmp-tests/w2e-test.ts`)
  — real bundles + real sprites.aatls + real content modules, launcher boot
  order, per-block `init()`: **ALL CHECKS PASSED**
  - (a) items: 22 registered; Java hides fissile-matter + dormant-cyst →
    **20 cells** (the task brief's "all visible → 22 cells" contradicts
    Java v159.7 `Items.java` `hidden = true` on those two; the 1:1 count is
    20 = 22 − 2).
  - (b) blocks: 241 of 446 visible; air, build1..build16, legacy-* and
    command-center excluded; matches `!isHiddenContent()` exactly; grouped
    under Java database tags.
  - (c) copper-wall detail: title "Copper Wall", 4 stat rows
    (Size 1x1 / Health 320 / Build Time 0.3 seconds / Build Cost Copper 6).
  - (d) search "copper" → exactly `db-cell-copper`; clearing restores 20.
  - extras: every visible block resolves an atlas icon; unit tab 56/64
    (missiles hidden) with unit-air/ground/naval tags; sector tab 46/46.
- Dev server on :3000 still serves the page (HTTP 200).

## Wiring needed from other owners (NOT edited by me — one line each)

1. **mainmenu.ts:221** — Database submenu button is still `notImplemented`:
   ```ts
   new MenuButton(UI.get('database'), Icon.book, () => UI.database.show()),
   // or: import { showDatabase } from './dialogs-info'; … () => showDatabase()
   ```
2. **boot/launcher.ts:125** — sector presets are never registered, so the
   Sectors tab shows `<none found>` in the app today. Add after
   `Planets.load();`:
   ```ts
   SectorPresets.load(); // from '@/game/mindustry/content/planets'
   ```
   (Java `SectorPresets` is separate content; the port's launcher only loads
   `Planets`.)

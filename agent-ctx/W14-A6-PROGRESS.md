# W14-A6 Progress — Database UI 1:1 + ore-xxx drill tier bug

## Task summary
- Item 7: Core Database dialog (`ui/dialogs-info.ts`) must be 1:1 with Java DatabaseDialog.java
  (tabs, search, grid cards, detail pane, ordering, hidden-content rules).
- Item 12: Mechanical drill detail page shows "ore-xxx" — Stat.drillTier must emit localized
  ITEM names (Java Drill.java stats → StatValues.content on mineable items), not ore block keys.
- Ownership: ui/dialogs-info.ts, production.ts (drill stats sections ONLY), block.ts
  (Stat.drillTier emit sites only), content/ items/blocks name lookups if localization call is wrong.
- Report-only for widgets.ts/format.ts/hud.ts (A2 owns).

## Milestones
- [t0] Created progress file. Java ref tree was WIPED (only PausedDialog.java left) —
  RESTORED needed files from GitHub tag v159.7 (raw.githubusercontent): DatabaseDialog,
  ContentInfoDialog, UnlockableContent, ContentType, Block, Drill/BurstDrill/BeamDrill,
  OreBlock/Floor, StatValues + world/meta, Styles, TechTree (content/), Planets, SectorPreset,
  Planet, Item/Liquid/UnitType, StatusEffect/Weather, CoreBlock.
- [t1] ROOT CAUSE ore-xxx: port's `contentName(c)` in dialogs-info.ts does its own
  `block.<name>.name` bundle lookup → ore blocks have NO bundle key → falls back to raw
  "ore-copper". Java OreBlock OVERRIDES localizedName = itemDrop.localizedName (+ " wallore");
  the port model already implements that override (blocks-def.ts OreBlock.get localizedName)
  — dialogs-info just doesn't use it. FIX: contentName delegates to c.localizedName.
  Also found: BurstDrill stats missing drillTier/drillSpeed (Java BurstDrill.setStats calls
  super); blockedItems read as Set but port stores Item[] (never filters); BeamDrill filter
  missing blockedItems + not restricted to StaticWall. All in dialogs-info.ts (mine).
- [t2] Database deltas vs Java v159.7 (to fix): tabs must be PLANET tabs (sun/erekir/serpulo
  icon row, 50px, eyeSmall for "all"), NOT left content-type tabs; single scroll pane with
  all categories stacked (item→block→liquid→status→unit→[weather/planet hidden]→sector);
  no right detail pane (click opens ContentInfoDialog popup); search no trim; shown() follows
  campaign planet; menu unlock gating now faithful (menu shows locks for unresearched —
  port has persistence since W13).

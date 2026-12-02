# W10-F6-R2 — UI stabilizer finish (batch 4, fix track) — RESUME of W10-F6

Task (from W10-F6 handoff):
1. Fix 3 tsc errors in `ui/blockconfig.ts` (L93/102 partial ItemSelection.Selectable
   widening; L214 'hidden' not on Selectable) — complete B2 follow-up #1: payload
   source/router config tables selecting Block/UnitType via ItemSelection with
   `hidden` unbuildable entries. Keep ALL existing callers compiling.
2. F6 remaining item: hover display names via Java `getDisplayName(tile)`
   semantics (wall ores "…Wall Ore", deep water "Deep Water" — W10-R3 finding;
   fix in hud.ts hover path).
3. F6 one-liner: `entities/bullets.ts` buildCollision L1922 plain build.damage()
   → bullet-damage variant firing BuildDamageEvent (Java collision L1771 →
   BuildingComp L1786-89) so attack indicators activate.
4. `bun run lint` max 2 + tsc clean for my files.

Ownership: `ui/blockconfig.ts`, `ui/hud.ts` (hover path only),
`entities/bullets.ts` (single damage-call line only).
NOT mine: inputhandler.ts (G17-R2), dialogs-schematics.ts.

## Milestones

- [t0] Read W10-SHARED-BRIEF (all addendums), W10-F6-PROGRESS, W10-B2.
  Created this progress file. Next: tsc + read blockconfig.ts / Java refs.
- [t1] Mission 1 DONE — blockconfig.ts 3 tsc errors fixed (B2 follow-up #1 complete):
  - payloadSourceOptions/payloadRouterOptions L91-111: Block[].concat(UnitType[])
    → array spread `[...blocks, ...units]` (TS concat overload can't mix; Java
    is a single Seq via `.<UnlockableContent>as().add(...)` — blocks first, kept).
  - NEW isHidden(item) helper (L143-156): Java ItemSelection.java L68
    `item.isHidden()` polymorphic — Item.java L67-69 / Liquid.java L102-104 /
    UnitType.java L783-785 return `.hidden` field; Block.java L1542-44 override
    = `!buildVisibility.visible() && !revealedBlocks.contains` = port
    Block.isHidden() (block.ts L1537). L237 `if (item.hidden)` → `isHidden(item)`
    (without it the payload tables would list build-1..16/air/legacy blocks).
  - Verified F6's earlier widening kept all callers compiling: tsc now reports
    ZERO errors in blockconfig.ts (remaining: inputhandler.ts ×2 +
    dialogs-schematics.ts ×1 — all G17-R2's).
  - Java refs re-verified 1:1: PayloadSource.java L114-118 (8x8 grid, config()
    = unit==null?configBlock:unit), PayloadRouter.java L183-187 (default 5x4,
    config()=sorted), ItemSelection.java L50-113, selectionSize Item/Liquid 24
    (UnlockableContent.java L44) / Block 28 (Block.java L443) / UnitType 30
    (UnitType.java L532) — F6's selectionSizeOf + uiIconRegion chains already
    match (loadIcon UnlockableContent.java L108-117).
  Next: mission 2 — hover display names (W10-R3 finding) in hud.ts.
- [t2] Mission 2 DONE (verify + complete F6's in-flight work):
  - F6 had ALREADY landed tileDisplayName/tileDisplayIcon helpers in its
    uncommitted hud.ts diff (progress tail was stale) — verified 1:1 vs Java:
    displayTile dispatch = Tile.java L711-724 (block.itemDrop → overlay
    (itemDrop|wallDrop) → floor; port Tile.wallDrop tile.ts L738-743 matches
    Tile.java L575-581 incl. solid/synthetic/wallOre gates); OreBlock → bare
    itemDrop.localizedName (OreBlock.java L87-89; port OreBlock.localizedName
    getter blocks-def.ts L548-556 appends bundle "wallore" — override strips
    it); Floor liquidDrop → liquid name/icon (Floor.java L207-210).
  - Completed the remaining building-header gap in the same hover path:
    displayBuilding L2135-2146 now calls build.getDisplayName() (building.ts
    L1100-1108 = BuildingComp.getDisplayName L1546-1553) instead of inlining
    only the emoji suffix — gains the missing derelict "\n block.derelict"
    branch (Java L1568 labelWrap(block.getDisplayName(tile))).
  Next: mission 3 — bullets.ts damageBullet one-liner.
- [t3] Mission 3 DONE — entities/bullets.ts Damage.buildCollision L1951:
  `build.damage(damage)` → `build.damageBullet(other, other.team, damage)`
  (Java BuildingComp.collision L1771 → damage(Bullet,Team,float) L1786-89
  fires the reused BuildDamageEvent; port damageBullet building.ts L1020-25).
  This activates F6's attack-indicators (game/attack-indicators.ts subscribes
  BuildDamageEvent on player-team builds → minimap pulses). Verified chain:
  buildCollision → damageBullet → Events.fire(BuildDamageEvent) →
  attack-indicators add → minimap.drawAttackIndicators (minimap.ts L584/659,
  import attackIndicators L77 — module side-effects live via hud→minimap).
- [t4] tsc clean for ALL my files (blockconfig/hud/bullets): remaining
  src/game errors are inputhandler.ts ×2 + dialogs-schematics.ts ×1 (G17-R2's).
  Next: bun run lint (run 1).
- [t5] MISSION COMPLETE. `bun run lint` ×2 (both runs exit 0, zero findings —
  project-wide clean) + targeted `bunx eslint` on my 3 files exit 0. tsc: 0
  errors in blockconfig.ts/hud.ts/bullets.ts. dev.log: clean compiles, no
  server restart (per rules). Report: agent-ctx/W10-F6-R2.md.

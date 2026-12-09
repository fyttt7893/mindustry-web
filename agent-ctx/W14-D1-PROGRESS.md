# W14-D1 Progress — round-7 evidence capture (browser slot #2)

## Task
Capture browser evidence (screenshots + scene-tree coordinates) for every round-7 complaint:
1. Database tabs (Blocks/Items/Liquids/Units/Planets) + search field "搜索" drift (item 8) → crop 3x
2. Mechanical Drill detail "ore-xxx" bug (item 12) → crop of drillTier row
3. "1x" multiplier overlap in turret/production stats (item 2) → crop 3x
4. Esc/pause menu in-game (item 5)
5. The Onset tutorial messages w/ inline icons upside-down (item 4) → crop
6. Erekir steam vents near fog (item 11)
7. Win/sector transition (item 1, skip if slow)
8. Fresh menu + settings font-fidelity 2x crops (item 3/10)

## Ownership
- Investigate-only: NO source edits. Deliverable: `agent-ctx/W14-D1.md` + `agent-ctx/W14-D1-NN-*.png`.

## Milestones
- [12:xx] Created progress file. No browser process running (V1 not started); proceeding as slot #2 within 2-browser limit.

## Milestones (contd)
- [13:00] Boot OK EN menu (1280x800). Database captured EN: tabs = Items/Blocks/Fluids/Status Effects/Units/Sectors (NO Planets tab), default tab shows item grid; search box 1221x45. Screenshots 00-03.
- [13:02] Switched locale zh_CN via localStorage 'arc-settings' (key: locale='zh_CN'). Menu zh captured (04).
- [13:05] Page wedged (CDP Internal error) → 60s wait → recovered but boot broke ("Failed to fetch" — dev server OOM'd; FOUR concurrent tsc --noEmit from other agents ate ~2.9GB).
- [13:07] Dev server restarted by someone else (dev.log fresh). Reloaded OK; zh menu verified.
- [13:10] DB open attempt → wedge #2 (blank tab). Recovered via re-open. Viewport drift 800→720 noted.
- [13:14] set viewport caused blank-tab replacement (suspect OOM storm coincided). Tab blank again; dev server dead AGAIN (4x tsc running).
- STATIC FINDING (Java): DatabaseDialog.java v159.7 = NO text tabs; top row of 50px planet-icon toggles (sun/all eye icon first) + search field (Icon.zoom + @players.search = "搜索") + category headers with 3px accent dividers + tag rows + 32px icon grids. Port's left text-tab column = major 1:1 deviation. zh names: 物品/流体/单位/建筑/状态效果/区块/派系.
- PLAN: wait tsc storm out → restart dev server → The Onset first (tutorial icons + vents) → Esc menu → Database zh + drill + 1x → font crops.

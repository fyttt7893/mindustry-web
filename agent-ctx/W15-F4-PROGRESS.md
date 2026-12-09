# W15-F4 PROGRESS — Tech tree node hover icons

Task: round-8 item 5 — tech tree node hover tooltip (icon/name/desc/cost) vs
ResearchDialog.java. File: `src/game/mindustry/ui/dialogs-techtree.ts` (hover/tooltip
sections only; mobile sections = W15-M2's).

## Milestones
- [x] Shared brief read; progress file created.
- [x] Java ref NOT on disk (/home/z/mindustry-ref missing) → fetched v159.7 sources from
      raw.githubusercontent.com into /tmp/w15f4-ref: ResearchDialog.java (816L),
      UnlockableContent.java, SectorPreset.java, Fonts.java (+ arc Cell/Table/ImageButton/
      Label/Image from agent-ctx/tmp/d4-ref, commit-matched).
- [x] Read port dialogs-techtree.ts hover/tooltip sections in full (L655-805 node buttons,
      L898-1075 rebuild info table). No separate dialogs-research.ts exists (grepped).
- [x] Line-by-line diff vs Java View.rebuild L632-784 + button build L457-516.
- [x] AUTOMATED ICON-CHAIN AUDIT (agent-ctx/tmp/w15f4-icon-audit.ts, real sprites.aatls
      parse + techtree data): port contentIcon chain ≡ Java uiIcon chain for ALL 375 nodes
      (0 mismatches), all cost items (item-<n>-ui present), all 46 sector presets
      (sector-<camelCase>, Java SectorPreset.loadIcon L131-136). Icon sizes: node 32 fit
      (resizeImage(32) + Scaling.fit), cost rows 8*3=24 padRight(3) — verbatim. Info-table
      anchor = button top-right corner (y-flip handled, verified vs arc Align math).
      Styles.nodei/flati, Tex.button bg + margin(8), colors (white/gray/Pal.gray,
      lightGray/scarlet, accent) all 1:1. W12-D1d-11 live screenshot (VLM re-check): hover
      panel layout/icons matched vanilla already.
- [x] REAL divergences found → FIXED 3 (all in my ownership, Java-verbatim):
  1. Description cell pinned `.width(270)` (workaround for port Label prefWidth) — left a
     dead gap when name/cost rows wider than 270. Now `minWidth(270)` + growX +
     setWrap(true, true) (wrapFit = arc Label.java L233 `if(wrap) return 0` prefWidth
     semantics) → description fills panel width like Java L772-775.
  2. Missing `infoTable.act(delta)` after pack() (Java L783) → 1-frame flash at unpositioned
     origin on hover-enter. Added.
  3. Missing Java L649 exit guard `(Core.app.isDesktop() || pointer == 0)` → added as
     `(!Vars.mobile || pointer === 0)` (port platform flag; desktop behavior unchanged).
- [x] bunx tsc --noEmit: 0 errors in src/ (only pre-existing agent-ctx/ + skills/ noise).
- [x] dev.log clean (no compile errors; turbopack recompiles on demand).
- [x] Final report written: agent-ctx/W15-F4.md.

## Findings (for the report)
- The user's vanilla description ("tooltip with the content's icon + name") does NOT match
  any vanilla version (v146 checked too): the hover infoTable has NO content icon — the
  icon is the node button itself; the tooltip = [ⓘ btn][name][progress][item cost rows
  w/ 24px item icons][description]. Port already matched this (W12 live-verified).
- v159.7 facts re-verified: node button = ImageButton(uiIcon, nodei) resizeImage(32)
  Scaling.fit; update() up=buttonOver/buttonRed/button, imageUp=uiIcon|Icon.lock,
  color=white/gray/Pal.gray; hover tooltip = infoTable at button top-right, Tex.button
  bg margin(8), pad(9) desc, 8*3 item icons, lightGray/scarlet counts, @completed.
- Cross-file (NOT edited, report-only): arc/scene/widgets.ts Label.getPrefWidth should
  return 0 when wrap (arc Label.java L231-233) — the techtree now works around via
  wrapFit; other wrapped labels port-wide may still mis-size. Owner: font/widgets owner
  (W14-A2e frozen territory).
- Mobile: hover is desktop-only in vanilla (L491 `!mobile`); mobile = tap-select (M2b,
  M2's ownership) — if the complaining user was on a touch device, that's expected
  vanilla behavior, not this bug.

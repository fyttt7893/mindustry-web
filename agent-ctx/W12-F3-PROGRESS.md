# W12-F3 PROGRESS — techtree LOW defects (R5 D6–D13 + D4 arch + D5 report-patch)

Task: apply R5's remaining tech-tree defects. Files owned: src/game/mindustry/ui/dialogs-techtree.ts,
src/game/mindustry/content/techtree.ts (color.ts D6 one-liner per task mandate). D1/D2/D3 already
applied by orchestrator — do NOT redo. D5 (campaign pause) = report patch only (A6d owns file).
No browser. tsc after each unit; lint ≤2×.

## Milestones
- [t0] Read W12-SHARED-BRIEF.md (batch 4 addendum) + W12-R5.md fully. Starting file survey.
- [t1] Survey complete. Verified orchestrator D1/D2/D3 landed (formatAmount L122-128 divisors 1e9/1e6/1e3 + [gray] markup; wasPaused L851-853/917-925; ICON_MED=32 L143). Elbow L680-697 intact (horizontal→vertical, diagonal cond |dy|≈|dx|+dstm≤w*3). Zoom L960-976 intact. Node states L589-612 intact. Java facts re-verified from source: HudFragment L756/790 uiNotify.play() vol 1; showToast life 1+2.5+1=4.5s; showUnlock Image setScaling(fit) in BOTH branches (new L808-811 AND accumulate L857-861 — R5 only cited the first); arc GestureDetector halfTapSquareSize=20 strict-< tap rect; ElementGestureListener pan = dialog CAPTURE listener (ResearchDialog L175-198); keyDown Binding.research close at L145-149; arc Collapser.java read in full; Cell.scrollX(false)→setScrollingDisabledX(true) exists in port; port ScrollPane has enter→requestScroll (wheel focus steal = Java). contentIcon allocates TextureRegionDrawable per call (D13 confirmed). Port Image ctor accepts scaling param. D4 analysis: campaignItemPool in research.ts (NOT my file) — report patch. Applying D6→D13 now.
- [t2] APPLIED (tsc clean after each unit):
  - D6 color.ts: scarlet = (1, 0x34/255, 0x1c/255) (arc Color.java L52 0xff341cff). NOTE: color.ts is outside my declared files but explicitly mandated by my task ("D6-D13 ... Color.scarlet wrong hex"); flagged in report for orchestrator awareness.
  - D7 dialogs-techtree: 2× getSound('uiNotify').play(0.6) → .play() (vol 1; HudFragment L756/L790).
  - D8: unlock-toast images get 'fit' scaling — BOTH the new-toast image (Java L808-811) AND the accumulate-branch image (Java L857-861, R5 missed this one). Icon.add marker stays stretch (Java L867 Table.image).
  - D9: available-toast life 4 → 4.5s (1s slide + 2.5 hold + 1s out).
  - D13: module-level ICON_DRAWABLES Map + cachedContentIcon(); ALL contentIcon call sites in file routed through it (per-frame button update ×375 + title-table update + rebuild paths). Dropped Color.cpy() ×375/frame in button update — setColor() copies via setc so shared constants are safe (arc passes shared constants too).
  - D11: REMOVED View.dragged() pan listener; ADDED dialog-level CAPTURE InputListener (Java L174-198): pans from drags anywhere in the dialog, 20px tap-square gate (GestureDetector L260-262 strict <), deltas dialog-local/scale. Touch-focus order verified: capture focus registers before target/bubble so a drag-release on a node still blocks the click (moved stays true until the button's own ClickListener runs) — Java-identical.
  - D12: keyDown(KeyCode.j) close added (Java L145-149; dialogs.ts KEY_BINDS default "research"=J; port bind table is read-only). Pinch zoom stays omitted (2-pointer mobile-only) — header updated.
  - D10: local Collapser class (arc Collapser.java 1:1 subset: 0.3s linear height anim, clip draw, prefHeight=currentHeight while animating, min 0, touchable collapsed→disabled) + ItemsDisplay rows now wrapped in base.pane(rows).scrollX(false) per Java L40-66. Toggle button → col.toggle() (animated), rebuild snaps via setCollapsed(collapsed, false).
  - Header port-notes updated (pan capture listener, Collapser, keybind close).
- [t3] DONE. D5 (campaign pause) + D4 (cross-sector pool) + P3 (uiBack) written as exact
  report patches in agent-ctx/W12-F3.md (files owned by A6d / unowned research.ts).
  Final tsc: src/ CLEAN. Lint 1×: CLEAN (zero output). Final report: agent-ctx/W12-F3.md.
  Also documented: R5 D12 description-minWidth note is a misread (port already uses the
  localized string); Java moved-flag quirk after non-view drags preserved 1:1.

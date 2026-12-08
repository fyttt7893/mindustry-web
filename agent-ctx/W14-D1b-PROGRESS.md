# W14-D1b Progress — menu-side round-7 evidence (browser slot #1, batch 2)

## Task
Capture BEFORE-state evidence for round-7 fixes landing in parallel (A2b/A5/A6b):
1. Database tabs full + search "搜索" 3x crop (item 8 drift)
2. Mechanical Drill detail + drillTier "ore-xxx" 3x crop (item 12)
3. "1x" multiplier stat row 3x crop (item 2)
4. Ground Zero Esc pause menu full (item 5 — check if A5 campaign buttons live)
5. Settings text-dense page 2x crops x3-4 (font fidelity items 3/10)
6. CJK wrap sample in dialog (item 6, if A2b live)
Deliverable: agent-ctx/W14-D1b.md + W14-D1b-NN-*.png. NO source edits.

## Failure-mode plan (from D1/V1 deaths)
- D1 died from OOM storms (4x tsc concurrent) → keep evals TINY, screenshot early, quit promptly.
- NEVER for-in over __game. Set viewport 1280x720 after relaunch.
- D1 already set locale via localStorage 'arc-settings' key locale='zh_CN' — do same.
- Java ground truth from D1: DatabaseDialog v159.7 = NO text tabs; top row of 50px planet-icon toggles + search field (Icon.zoom + 搜索).

## Milestones
- [t0] Brief + D1/V1 progress read; this file created. Next: server health + browser.

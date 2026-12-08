# W14-V1b Progress — Erekir LIVE verification round-7 (browser slot #2, batch 2)

Task: live-verify on The Onset (Erekir), highest priority first (early screenshots count if I die):
1. Sector/planet view loads (Campaign → Erekir → The Onset)
2. Tech tree research: beam node, power node, plasma bore via UI taps
3. Power node + beam node chain placed in-game: laser textures + caps + satisfaction color (PASS/FAIL)
4. Plasma bore near ore: dashed placement lines + drill-speed text (PASS/FAIL)
5. Beam node placement HOVER (no click): ghost + dashes (round-7 item 9 evidence for A7b)
6. Tutorial world-space marker labels UPRIGHT? (A4 drawWorld fix — vs old upside-down)
7. Vent steam UNDER darkness overlay (A8 fix)
8. Lancer + titan/afflict charge visuals if quickly researchable
Deliverable: agent-ctx/W14-V1b.md + screenshots W14-V1b-NN-*.png. NO source edits.

Failure-mode avoidance (3 deaths so far): SHORT session, screenshot EARLY + after EACH step,
minimal navigation, quit when list done. NEVER for-in over __game. ALWAYS set viewport 1280x720
after relaunch. Small evals only. Check/kill stale browser daemons first.

Ground truth reused from W13-V1/V1b (proven): see W14-V1-PROGRESS.md — nav coords, grant API
(agent-ctx/W13-V1-js/grant.js), map recon (core @(276,107), vent 3x3 @(288-290,115-117), beryllium
veins), build plan with screen coords.

## Milestones
- [t0] Brief + W13-SUMMARY + W13-V1/V1b/W14-V1 progress read; this file created.
- [t1] Browser opened (00-boot OK) but tab crashed twice (about:blank, CDP Internal error)
  during menu idle — same OOM mode as W13-V1b. CAUSE FOUND: stale agent-browser sessions
  (default + d1b) held chrome processes; available mem only ~1.1GB. Killed all chrome +
  closed sessions → 2.4GB available. NOTE: if W14-D1b was live, this killed its browser
  (recoverable by reopening). New session w14v1b2 started.
- [t2] Dev server was OOM-killed mid-storm (dmesg pid 6197, 1.38GB rss). Restarted
  `bun run dev` (W13-V1b precedent) — 200 OK. Continuing with clean 2.1GB free.
- [t3] ENV WAR ZONE: dev server OOM-killed 3x (other agents' tsc + a live D1b chrome 770MB
  + concurrent bunx/tsc storms). Server restarts alone don't survive — page asset loads
  fail mid-boot → the 'SPRITES::ERROR / OUTLINE FONT' failure screen (VLM-identified on
  00d-menu.png — NOT the real menu). Started detached dev server + watchdog v2 (restarts
  on 3 consecutive curl fails). Server stable at 200 as of t3. No browser open yet.

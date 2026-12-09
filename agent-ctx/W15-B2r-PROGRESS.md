# W15-B2r desktop E2E — VERIFY LANDED round-8 fixes (2nd browser pass)

Task: verify fix agents' landed work live (items 1,2,3,4,7,8,9,10,11,12,14,15).
Session: `agent-browser --session W15-B2r`. Dev server :3000 (localhost OK, verified 200).
Gotchas inherited from W15-B2 (previous session):
- mouse move X Y + mouse down/up left for canvas; eval uses `window.__game`
- boot ~29s (atlas+maps); wait for __game before interacting
- screenshots during world-gen fail (main thread blocked) — wait it out
- Fast Refresh from fix-agent edits wipes in-game state — check dev.log compile quiet first

## Plan (one focused pass)
1. Boot → Play(243,225) → Custom Game(473,365) → map card(215,217) → Play(748,668) → wait 6s
   [item 15 PASS-by-construction, note dialog issues]
2. Build category → multi-cost block → req text shot W15-B2r-01-reqtext.png (+VLM) [items 4+12]
3. Click core → W15-B2r-02-blockquery.png [item 7]; drill/power block → 03 [item 8]
4. Conveyors from drill → core, wait 10s → 04 [items 2+3]; junction/router → 05; duct skip-note
5. New sector entry → 06a/b/c at 0/2/4s + 06d after 10s [item 1]
6. Conveyor diagonal drag → 07 [item 9]; power node drag → 08 [item 10]; wheel → 09 [item 9]
7. Drill hover on bare ground → 10 [item 11]
8. Menu → Editor → 11 map-list check [item 14]; open map → exit confirm → 12
9. Console errors verbatim → W15-B2r.md → close session

## Log
- Started. Dev server OK both URLs.

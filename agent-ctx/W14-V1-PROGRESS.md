# W14-V1 Progress — Erekir LIVE verification round-6 leftovers (browser slot #1, FIRST in wave)

Task: live-verify on The Onset (Erekir) the items still only static-verified:
a. Power node lasers: textured beam + laser-end caps + satisfaction-tinted color
b. Beam node chains: daisy-chained beam nodes render lasers
c. Plasma bore placement: dashed range lines (drawPlace) + drill-speed text near ghost
d. Plasma bore active: mining beams + item output
e. Lancer charge-up visuals (if reachable)
f. Titan/Afflict REAL barrels/blades (if buildable)
g. Parallax beam layering above blocks (P1 flushStaticZ may be pending — note, don't file new defect)
PLUS round-7 adjacent: beam-node placement preview visibility (ghost+dashes) screenshot for W14-A7
PLUS vent+fog screenshot evidence for W14-A8.

Deliverable: agent-ctx/W14-V1.md + screenshots W14-V1-NN-*.png. NO source edits.

Failure modes from W13-V1/V1b (avoid):
- OOM tab crashes: keep evals SMALL, no repeated full-scene dumps, act fast, quit browser promptly.
- ALWAYS `set viewport 1280 720` after any browser relaunch (default differs → misclicks).
- Stale browser daemons: check/kill leftovers before starting.

Reusable ground truth (W13-V1b, PROVEN):
- Nav: Play → Campaign → (first-run? Erekir card → OK 640,680) → planet view Launch @640,687 → The Onset.
- Grant API (agent-ctx/W13-V1-js/grant.js): __game.research.unlockContent(resolveContent(name)); core.items.add(item,n).
- Map: core-bastion @(276,107); camera viewpos (2405,989)=tile(300.7,123.6); vent 3x3 @(288-290,115-117);
  beryllium ore vein (290,105)→(294,110) + vertical (298,113)→(300,118); open area x285-298 y105-120.
- Build plan (V1b t3, screen coords @1280x720 with default camera): bore 2x2 @(293,113) rot0 screen(412,684)
  [mines (298,113)/(298,114)]; beam-node A @(294,119) scr(444,492) [up→bore]; B @(299,119) scr(604,492)
  [left→A]; C @(289,119) scr(284,492) [right→A, up→turbine]; turbine-condenser 3x3 @(288,115) scr(252,620)
  on vent; invalid-bore hover @(286,118) scr(156,508). UNSATISFIED shot BEFORE turbine, satisfied after.
- NEVER for-in over __game.

## Milestones
- [t0] Brief + W13-SUMMARY + W13-V1/V1b progress read; this file created. Next: helper scripts + server health + browser.

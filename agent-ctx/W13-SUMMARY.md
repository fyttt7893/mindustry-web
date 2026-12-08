# W13 Wave — Summary (continuous improvement after round-6)

Wave scale: 12 subagent sessions (2 batches) + orchestrator patches. Builds on W12 (read W12-SUMMARY.md for the round-6 fixes — all live-verified).

## Landed
- **W13-A1 research pool** (C7): cross-sector item banks + Java's proportional deduction (ResearchDialog L212-299) + menu research + bank-restore-on-reentry. 32/32 headless tests. Two hazards beyond the spec found+fixed (bank-before-world-clear ordering; multi-core single-module read).
- **W13-A2/A2b turret finish**: DrawParts rigs for 13 turret families (titan/afflict get REAL barrels/blades — the -preview composite hid them), lancer 40-tick charge sequence (pause/sound/FX/delays), parallax beam z-order + GlobalVoiceLoop (SoundControl 1:1), T10/T11 sound gaps, T13 liquid regions, impulse min() cap, AmmoData hitColor/timescaleDamage/chargeEffect keys.
- **W13-F1 production quick wins** (W13-R3 D2-D11): DrillBuild.drawSelect dominant-item icon, AttributeCraffer env multiplier (silicon crucible 1.8x), canPlaceOn family gates on 17 blocks (no drills on bare ground / condensers without vents), pulverizeSmall, Separator dump, wasVisible gates, BeamDrill blendFunc, +10 new drawPlace families (projectors/radar/repair towers/bridges).
- **Orchestrator patches**: W13-R3-D1 (spurious power-link lasers during plasma-bore placement — Java BeamDrill/WallCrafter drawPlace never call super), W13-D2-D1 (campaign pause menu Research + Planet Map buttons — PausedDialog L135-143), W13-R1-H3 (ItemTurret ammo bar, Pal.ammo), W13-R2b-D1 (turret plan-ghosts rotated 90° — Java DrawTurret.drawPlan base-unrotated + preview at rot*90-90), W13-R2b-D3 (lost sector removes its base flag — OnSector objectives no longer stay complete).
- **Reviews**: R1 (turret draw — meltdown beam verified line-by-line; found H1/H2/H3), R3 (production assembled-whole — 13 defects, "remarkably faithful" core), R2b (regression hunt — 11 CONFIRMED-CORRECT; 3 defects, 2 now applied), D2 (tutorial live audit — engine 1:1, full 60s timeline built; mapArea decode CORRECTED: port was right, D2's doc was wrong; pause-menu gap found+fixed).

## Live verification status
- Verified live in W12 (orchestrator browser E2E): tech-tree elbows, text/FPS/settings, cursor state machine, planet 3D rendering, Ground Zero winter map + viewpos + tutorial banner + waveTimer, build-bar→select→ghost flow.
- Still static-verified only (browser agents kept dying): Erekir power-node lasers + plasma-bore dashed placement in-game (R6/R3/A3c/A4 verified the code 1:1; R3-D1 just removed the one visual pollutant). FIRST ITEM for the next browser pass.

## Open for W14
1. Erekir live verification (power lasers + bore dashes + lancer charge + titan/afflict barrels + parallax beam layering — needs A2b's report patches P1-P4 applied: renderer flushStaticZ(Layer.bullet+0.01), blocks-def AmmoData keys, drawparts turretHeatLayer widening, part-heat flush split).
2. W13-R2b D2: pause menu desktop-campaign @objective + @abandon buttons (pairs with abandon semantics).
3. W13-F1's report patch P1 (ItemBridge lastPlaced arrow) + Separator RNG/craftEffect findings.
4. W13-R1 leftovers (M4 DrawParts param audit complete list, LOW/INFO items).
5. W13-D1b text-fidelity side-by-side (browser agent failed 2x — the D1 brief is ready in W12-SHARED-BRIEF).
6. W12-SUMMARY's carried list (C5 sector ring, C6-under, Universe day/night, PlanConfigDialog, font_jp...).

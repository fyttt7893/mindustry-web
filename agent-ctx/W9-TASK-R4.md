# W9-R4 — Entities/units review (Task ID: W9-R4)

Read W9-SHARED-BRIEF.md first. You are agent 14 of 17 (review track: recently-changed + unaudited code).

MISSION: Deep 1:1 review of src/game/mindustry/entities/** (units AI, bullets, weapons) + spot-check graphics/unitrenderer.ts (changed in W8-U1) vs Java. Special attention: the user reports the PLAYER UNIT fires bullets for no reason — audit the weapon firing chain (controlWeapons, autoTarget, UnitController logic, team checks, target validation) and report the exact cause (the fix itself is W9-A1's in inputhandler.ts; you fix anything in entities/** you find).

OWNED FILES: src/game/mindustry/entities/** (all files); graphics/unitrenderer.ts (careful — W8-U1 fixed NaN/artifacts; don't regress those, read W8-SUMMARY first)

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/entities/comp/** (UnitComp, WeaponsComp, BulletComp), entities/units/ai/ (GroundAI/FlyingAI/LogicAI), entities/bullet/** (BulletType), mindustry/entities/Units.java (targeting queries), mindustry/type/Weapon.java (reload, shoot, autoTarget, targetAir/targetGround).

STEPS:
1. List entities/** files; read the unit/weapon/bullet core files fully.
2. Trace the firing chain: who calls controlWeapons/weapon.shoot; what makes a weapon fire with no target; player unit (PlayerComp) vs AI units. Java: player units only fire when player input says so; weapons with autoTarget pick targets automatically (isPlayer aim override). Find our divergence.
3. Audit bullets: lifetime/damage/hit handling; units: movement AI, team hostility, wave spawn AI.
4. FIX definite bugs in entities/** (cite Java lines). If root cause of stray shooting is in inputhandler.ts → CROSS-TASK REQUEST to W9-A1 (do not edit).
5. Verify E2E: agent-browser (session W9-R4): enter game, wait 60s, screenshot — no player-unit bullets without input; enemy wave units fight correctly when a wave arrives (skip waves via eval if possible).
6. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-R4.md (gap table + fixes + remaining) + W9-R4-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-R4-*.png.

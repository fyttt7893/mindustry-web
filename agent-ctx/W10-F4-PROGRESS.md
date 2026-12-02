# W10-F4 PROGRESS — unit entity fixes (batch 2, fix track)

Task: fix HIGH/MED unit-entity bugs from W10-R6 review.
Ownership: `entities/unit.ts`, `entities/damage.ts`, `world/blocks/turrets.ts`, `content/statuses.ts`, NEW `logic/predict.ts` (or util).
NOT mine: `entities/bullets.ts`, `content/units.ts`, `logic.ts`, `unitrenderer.ts` (patches for those go in report).

Work list (priority order):
1. HIGH status damage: `damageContinuousPierce` per Java StatusEffect.java L145 (unit.ts:600)
2. HIGH Predict.intercept port + wire 3 sites (turrets.ts L15, unit AI sites)
3. HIGH (if time) dead-unit fall simulation (Java UnitComp L783-810)
4. MED floor statuses applied (StatusComp L180-184)
5. MED closestCore nearest (Teams semantics)
6. MED Fx.unitShieldBreak + unit abilities update loop
7. If time: boost elevation, drowning/floor damage/kill-on-solid, MinerAI ore priority

## Milestones

- [setup] Read W10-SHARED-BRIEF.md + W10-R6.md; created this progress file. Reading Java refs + TS files next.
- [reading] Verified Java: StatusEffect.update L145-162 (damageContinuousPierce per frame, flat interval damage, %= remainder), HealthComp L91-97 (hitDuration=9, pierce threshold hitTime<=-11), StatusComp L179-184 (floor status), TeamComp L32-34 + Teams L56-58 (closestCore = nearest), ShieldComp L57-81 (unitShieldBreak), UnitComp L532-549 (setType abilities copy), L630-649 (drowning), L756-758 (ability update loop), L770 (drag), L783-810 (dead fall sim), L816-836 (floor damage + kill-on-solid), L839 (!dead controller gate), L864-929 (destroy + abilities death), L960-971 (killed — NO fixed delay), Predict.java (all 5 vanilla call sites: Weapon L334, AIController L124/232, Turret L465, MobileInput N/A). TS side read: entities/unit.ts (1471), turrets.ts, content/units.ts (Weapon L760-819), blocks-def FloorBlock fields, teams.ts, events.ts, effects.ts signatures.
- [edit 1] NEW file `src/game/mindustry/entities/predict.ts` (~175 LOC): 1:1 Predict.java port — quad, intercept (7-arg), interceptPos, interceptBullet (keepVelocity), interceptOffset, interceptFull, interceptHitbox (with upstream deltaX-in-Y bug documented). Scratch Vec2s like Java; Hitboxc deltas resolved structurally (deltaX() method > vel*Time.delta > 0).

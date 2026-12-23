/**
 * StatusEffect content registry — port of mindustry.content.StatusEffects (v159.7).
 * REGISTRATION ORDER IS SAVE-CRITICAL: none, burning, freezing, unmoving, slow,
 * fast, wet, muddy, melting, sapped, electrified, spore-slowed, tarred,
 * overdrive, overclock, shielded, boss, shocked, blasted, corroded, disarmed,
 * invincible, dynamic.
 *
 * v160.8 check (W20-R6, 2026-12-11): content/StatusEffects.java is byte-
 * identical between v159.7 and v160.8 (diff = 0 lines); type/StatusEffect.java
 * changed only a doc comment (effectChance, L42). No values to migrate.
 *
 * The affinity/opposite wiring at the bottom of load() corresponds to the Java
 * `init(() -> ...)` blocks, which run after ALL statuses exist.
 */
import { Color } from '../../arc/graphics/color';
import { Mathf } from '../../arc/util/math';
import { content } from '../core/content';
import { state } from '../core/state';
import { Events, Trigger } from '../core/events';
import { StatusEffect } from '../type/types';

// W19-D1 EMERGENCY BOOT FIX #3 (statuses.ts is C1-owned — cross-ownership
// edit documented in agent-ctx/W19-D1.md): this file MUST NOT statically
// import behavior-bridge. The C1 step-4 static import flipped the chunk
// eval order — the content chunk now enters the cycle
//   statuses → behavior-bridge → building → world → generators →
//   content/blocks → world/blocks/* (whose `class X extends BehaviorBuild`
// evaluates at module scope!)
// while behavior-bridge.ts is still mid-evaluation → TDZ crash
// "Cannot access 'BehaviorBuild' before initialization" ([boot] failed,
// every session since 17:20). The bridge is resolved lazily instead: these
// affinity callbacks only fire in-game, long after the module graph is
// complete, so a dynamic import on first use is always safe (module cached;
// only the very first burning transition drops one cosmetic FX puff).
let runEffectFn: ((name: string, x: number, y: number) => void) | null = null;
let runEffectResolving = false;
function runEffectLazy(name: string, x: number, y: number): void {
  if (runEffectFn !== null) {
    runEffectFn(name, x, y);
    return;
  }
  if (!runEffectResolving) {
    runEffectResolving = true;
    void import('../world/blocks/behavior-bridge').then((m) => {
      runEffectFn = m.runEffect;
    });
  }
}

function hex(h: string): Color { return new Color().setHex(h); }

export const StatusEffects = {
  none: null as unknown as StatusEffect,
  burning: null as unknown as StatusEffect,
  freezing: null as unknown as StatusEffect,
  unmoving: null as unknown as StatusEffect,
  slow: null as unknown as StatusEffect,
  fast: null as unknown as StatusEffect,
  wet: null as unknown as StatusEffect,
  muddy: null as unknown as StatusEffect,
  melting: null as unknown as StatusEffect,
  sapped: null as unknown as StatusEffect,
  electrified: null as unknown as StatusEffect,
  sporeSlowed: null as unknown as StatusEffect,
  tarred: null as unknown as StatusEffect,
  overdrive: null as unknown as StatusEffect,
  overclock: null as unknown as StatusEffect,
  shielded: null as unknown as StatusEffect,
  boss: null as unknown as StatusEffect,
  shocked: null as unknown as StatusEffect,
  blasted: null as unknown as StatusEffect,
  corroded: null as unknown as StatusEffect,
  disarmed: null as unknown as StatusEffect,
  invincible: null as unknown as StatusEffect,
  dynamic: null as unknown as StatusEffect,

  load(): void {
    this.none = content.handle(new StatusEffect('none'));

    this.burning = content.handle(new StatusEffect('burning'));
    this.burning.color = hex('ffc455');
    this.burning.damage = 0.167;
    this.burning.effect = 'burning'; // Fx.burning
    this.burning.transitionDamage = 8;

    this.freezing = content.handle(new StatusEffect('freezing'));
    this.freezing.color = hex('6ecdec');
    this.freezing.speedMultiplier = 0.6;
    this.freezing.healthMultiplier = 0.8;
    this.freezing.effect = 'freezing'; // Fx.freezing
    this.freezing.transitionDamage = 18;

    this.unmoving = content.handle(new StatusEffect('unmoving'));
    this.unmoving.color = hex('454545'); // Pal.gray
    this.unmoving.speedMultiplier = 0;

    this.slow = content.handle(new StatusEffect('slow'));
    this.slow.color = hex('a2a2a2'); // Pal.lightishGray
    this.slow.speedMultiplier = 0.4;
    this.slow.show = false;

    this.fast = content.handle(new StatusEffect('fast'));
    this.fast.color = hex('ffad4d'); // Pal.boostTo
    this.fast.speedMultiplier = 1.6;

    this.wet = content.handle(new StatusEffect('wet'));
    this.wet.color = hex('4169e1'); // Color.royal
    this.wet.speedMultiplier = 0.94;
    this.wet.effect = 'wet'; // Fx.wet
    this.wet.effectChance = 0.09;
    this.wet.transitionDamage = 14;

    this.muddy = content.handle(new StatusEffect('muddy'));
    this.muddy.color = hex('46382a');
    this.muddy.speedMultiplier = 0.94;
    this.muddy.effect = 'muddy'; // Fx.muddy
    this.muddy.effectChance = 0.09;
    this.muddy.show = false;

    this.melting = content.handle(new StatusEffect('melting'));
    this.melting.color = hex('ffa166');
    this.melting.speedMultiplier = 0.8;
    this.melting.healthMultiplier = 0.8;
    this.melting.damage = 0.3;
    this.melting.effect = 'melting'; // Fx.melting

    this.sapped = content.handle(new StatusEffect('sapped'));
    this.sapped.color = hex('665c9f'); // Pal.sap
    this.sapped.speedMultiplier = 0.7;
    this.sapped.healthMultiplier = 0.8;
    this.sapped.effect = 'sapped'; // Fx.sapped
    this.sapped.effectChance = 0.1;

    this.electrified = content.handle(new StatusEffect('electrified'));
    this.electrified.color = hex('98ffa9'); // Pal.heal
    this.electrified.speedMultiplier = 0.7;
    this.electrified.reloadMultiplier = 0.6;
    this.electrified.effect = 'electrified'; // Fx.electrified
    this.electrified.effectChance = 0.1;

    this.sporeSlowed = content.handle(new StatusEffect('spore-slowed'));
    this.sporeSlowed.color = hex('7457ce'); // Pal.spore
    this.sporeSlowed.speedMultiplier = 0.8;
    this.sporeSlowed.effect = 'sapped'; // Fx.sapped
    this.sporeSlowed.effectChance = 0.04;

    this.tarred = content.handle(new StatusEffect('tarred'));
    this.tarred.color = hex('313131');
    this.tarred.speedMultiplier = 0.6;
    this.tarred.effect = 'oily'; // Fx.oily

    this.overdrive = content.handle(new StatusEffect('overdrive'));
    this.overdrive.color = hex('ffd37f'); // Pal.accent
    this.overdrive.healthMultiplier = 0.95;
    this.overdrive.speedMultiplier = 1.15;
    this.overdrive.damageMultiplier = 1.4;
    this.overdrive.damage = -0.01;
    this.overdrive.effect = 'overdriven'; // Fx.overdriven
    this.overdrive.permanent = true;

    this.overclock = content.handle(new StatusEffect('overclock'));
    this.overclock.color = hex('ffd37f'); // Pal.accent
    this.overclock.speedMultiplier = 1.15;
    this.overclock.damageMultiplier = 1.15;
    this.overclock.reloadMultiplier = 1.25;
    this.overclock.effectChance = 0.07;
    this.overclock.effect = 'overclocked'; // Fx.overclocked

    this.shielded = content.handle(new StatusEffect('shielded'));
    this.shielded.color = hex('ffd37f'); // Pal.accent
    this.shielded.healthMultiplier = 3;
    this.shielded.show = false;

    this.boss = content.handle(new StatusEffect('boss'));
    this.boss.color = hex('f25555'); // Team.crux.color
    this.boss.permanent = true;
    this.boss.damageMultiplier = 1.3;
    this.boss.healthMultiplier = 1.5;

    this.shocked = content.handle(new StatusEffect('shocked'));
    this.shocked.color = hex('a9d8ff'); // Pal.lancerLaser
    this.shocked.reactive = true;

    this.blasted = content.handle(new StatusEffect('blasted'));
    this.blasted.color = hex('ff795e');
    this.blasted.reactive = true;

    this.corroded = content.handle(new StatusEffect('corroded'));
    this.corroded.color = hex('e4ffd6');
    this.corroded.intervalDamage = 20;
    this.corroded.intervalDamageTime = 15;
    this.corroded.effectChance = 0.1;
    this.corroded.effect = 'corrosionVapor'; // Fx.corrosionVapor

    this.disarmed = content.handle(new StatusEffect('disarmed'));
    this.disarmed.color = hex('e9ead3');
    this.disarmed.disarm = true;
    this.disarmed.show = false;

    this.invincible = content.handle(new StatusEffect('invincible'));
    this.invincible.healthMultiplier = Infinity;
    this.invincible.show = false;

    this.dynamic = content.handle(new StatusEffect('dynamic'));
    this.dynamic.show = false;
    this.dynamic.dynamic = true;
    this.dynamic.permanent = true;

    // ---- init() blocks (run here, after all statuses exist) ----
    const { burning, freezing, slow, fast, wet, melting, tarred } = this;

    burning.opposite(wet, freezing);
    burning.affinity(tarred, (unit, result, time) => {
      unit.damagePierce(burning.transitionDamage);
      // Java StatusEffects.java L57-58: Fx.burning.at(unit.x + Mathf.range(unit.bounds() / 2f), ...)
      runEffectLazy('burning', unit.x + Mathf.range(unit.bounds() / 2), unit.y + Mathf.range(unit.bounds() / 2));
      result.set(burning, Math.min(time + result.time, 300));
    });

    freezing.opposite(melting, burning);
    freezing.affinity(this.blasted, (unit) => {
      unit.damagePierce(freezing.transitionDamage);
      // Java StatusEffects.java L70-72: wave-team blast-freeze trigger
      if (unit.team === state.rules.waveTeam.id) {
        Events.fireTrigger(Trigger.blastFreeze);
      }
    });

    slow.opposite(fast);

    fast.opposite(slow);

    wet.affinity(this.shocked, (unit) => {
      unit.damage(wet.transitionDamage);
      // Java StatusEffects.java L105-107: wave-team shock trigger
      if (unit.team === state.rules.waveTeam.id) {
        Events.fireTrigger(Trigger.shock);
      }
    });
    wet.opposite(burning, melting);

    melting.opposite(wet, freezing);
    melting.affinity(tarred, (unit, result, time) => {
      unit.damagePierce(8);
      // Java StatusEffects.java L131-132: Fx.burning.at(unit.x + Mathf.range(unit.bounds() / 2f), ...)
      runEffectLazy('burning', unit.x + Mathf.range(unit.bounds() / 2), unit.y + Mathf.range(unit.bounds() / 2));
      result.set(melting, Math.min(time + result.time, 200));
    });

    tarred.affinity(melting, (unit, result, time) => result.set(melting, result.time + time));
    tarred.affinity(burning, (unit, result, time) => result.set(burning, result.time + time));
  },
};

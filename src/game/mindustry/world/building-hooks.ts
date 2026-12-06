/**
 * world/building-hooks.ts — LEAF MODULE (zero imports).
 *
 * Placeholder-hook pattern used to break the module-eval cycle
 *   building.ts → entities/effects.ts → world/blocks/behavior-bridge.ts → building.ts
 * (and building.ts → entities/puddles.ts → … → building.ts), which TDZ-crashed
 * boot after W11-A1b's restructure flipped the chunk evaluation order.
 *
 * building.ts calls these no-op defaults; effects.ts / puddles.ts overwrite
 * them at module evaluation (they do not import world/building.ts, and this
 * leaf evaluates first as a dependency of both sides). Same pattern as
 * entities/damage.ts `DamageHooks` (wired lazily by entities/fires.ts).
 *
 * Java sources for the wired implementations:
 *   - rubble: mindustry/entities/Effect.java L268-272 (Effect.rubble → Decal)
 *   - liquidLeak: mindustry/entities/comp/BuildingComp.java L936-938
 *     (moveLiquidForward leak → Puddles.deposit, initial=true, cap=true)
 *   - destroyed/playDestroySound: BuildingComp.java L1519-1543 —
 *     Damage.dynamicExplosion + destroy-sound defaults
 *     (Block.java L1347-1353, Wall.java L73-74) + conditional
 *     explosive/flammable/electric sounds (L1527-1538).
 */

/**
 * Structural view of the Block fields the destroyed hooks read — keeps this
 * leaf module import-free (Block.java L331-335, L746, L927).
 */
export interface DestroyedBlockInfo {
  size: number;
  flammabilityScale: number;
  explosivenessScale: number;
  /** Fx name (default 'dynamicExplosion'). */
  destroyEffect: string | null;
  baseShake: number;
  destroySound: string | null;
  destroySoundVolume: number;
  destroyPitchMin: number;
  destroyPitchMax: number;
}

export interface BuildingFxHooks {
  /** Wired by entities/effects.ts → Effect.rubble(x, y, size). */
  rubble(x: number, y: number, size: number): void;
  /** Wired by entities/puddles.ts → Puddles.depositFull(next, source, liquid, amount, true, true). */
  liquidLeak(next: unknown, source: unknown, liquid: unknown, amount: number): void;
  /**
   * Wired by entities/fires.ts (ClientLoadEvent) → the Damage.dynamicExplosion
   * half of BuildingComp.onDestroyed (L1519): explosion scaled by block
   * contents (flammability·flammabilityScale, explosiveness·3.5·
   * explosivenessScale, power, radius tilesize·size/2, rules.damageExplosions,
   * block.destroyEffect, block.baseShake). Receives RAW (unscaled) values.
   * Wired from fires.ts because effects.ts must not statically import
   * ./damage — that edge reorders the module graph and TDZ-crashes boot
   * (fires.ts already imports damage.ts; see its CYCLE NOTE).
   */
  exploded(
    block: DestroyedBlockInfo, x: number, y: number,
    flammability: number, explosiveness: number, power: number,
  ): void;
  /**
   * Wired by entities/effects.ts → the sound half of BuildingComp.onDestroyed
   * (L1525-1543): playDestroySound + conditional blockExplodeExplosive[Alt] /
   * Flammable / Electric[Big] content sounds (raw thresholds).
   */
  destroySounds(
    block: DestroyedBlockInfo, x: number, y: number,
    flammability: number, explosiveness: number, power: number,
  ): void;
  /** Wired by entities/effects.ts → BuildingComp.playDestroySound (L1543) — the main destroy sound only (core-capture call site). */
  playDestroySound(block: DestroyedBlockInfo, x: number, y: number): void;
}

export const BuildingFxHooks: BuildingFxHooks = {
  rubble() {
    /* wired by entities/effects.ts */
  },
  liquidLeak() {
    /* wired by entities/puddles.ts */
  },
  exploded() {
    /* wired by entities/fires.ts (ClientLoadEvent) */
  },
  destroySounds() {
    /* wired by entities/effects.ts */
  },
  playDestroySound() {
    /* wired by entities/effects.ts */
  },
};

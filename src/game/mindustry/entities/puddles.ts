/**
 * entities/puddles.ts — port of mindustry.entities.Puddles + the Puddle
 * entity (mindustry/entities/comp/PuddleComp.java), v159.7, incl.
 * CellLiquid (neoplasm) puddle update/react and Liquid.drawPuddle.
 *
 * Sources:
 *   mindustry/core/src/mindustry/entities/Puddles.java (L15-146)
 *   mindustry/core/src/mindustry/entities/comp/PuddleComp.java (L20-154)
 *   mindustry/core/src/mindustry/type/Liquid.java (drawPuddle L124-149,
 *     willBoil L111-113, canExtinguish L115-117, react L157-159)
 *   mindustry/core/src/mindustry/type/CellLiquid.java (update L36-93,
 *     react L95-100, drawPuddle L102-124)
 *
 * DEVIATIONS (documented):
 *  - Puddles live in a flat array + per-tile Map (Java: pooled Puddle
 *    entities in world.tiles puddle array). Puddle ids come from a module
 *    counter (Java entity ids).
 *  - Java updates puddles in Logic.updateEntities; this port runs
 *    Puddle.update() from Trigger.afterGameUpdate (same frame, after the
 *    unit/building/bullet passes).
 *  - Liquid.drawPuddle draws at Layer.debris-1 in Java; drawn from the
 *    blockrenderer draw() puddle hook here (W20-F2/R9-15) — after the scorch
 *    decals (10), before the debris FX (20)/shadow texture (29)/blocks (30),
 *    the exact Java sorted-batch position. CellLiquid cell sub-layers
 *    (blockOver 35 on solid tiles) still draw at this single hook point —
 *    the non-sorted batch has no boundary between 19 and 35 (documented).
 *  - Building.puddleOn(puddle) is not ported: the Java base implementation is
 *    empty and no vanilla block overrides it (verified rg puddleOn).
 *  - Liquid particle/effect names are resolved through the Fx registry
 *    (Fx[name].at) like effects.ts does for block behaviors.
 *  - net.client() gates dropped (singleplayer port).
 */
import { Color } from '@/game/arc/graphics/color';
import { Draw, Fill } from '@/game/arc/graphics/batch';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { state, Env } from '@/game/mindustry/core/state';
import { Events, ResetEvent, WorldLoadEvent, ClientLoadEvent, Trigger } from '@/game/mindustry/core/events';
import { Team } from '@/game/mindustry/core/teams';
import { world } from '@/game/mindustry/world/world';
import type { Tile } from '@/game/mindustry/world/tile';
import { Groups } from '@/game/mindustry/entities/groups';
import { ArcRand, Effect, Fx } from '@/game/mindustry/entities/effects';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { Fires } from '@/game/mindustry/entities/fires';
import { CellLiquid } from '@/game/mindustry/type/types';
import type { Liquid, StatusEffect } from '@/game/mindustry/type/types';
import { Liquids } from '@/game/mindustry/content/liquids';
import { BuildingFxHooks } from '@/game/mindustry/world/building-hooks';
// W20-F2 (R9-15): puddles draw from the blockrenderer pass (Layer.debris-1
// position), not renderer.drawOverlays (Layer.overlayUI 120). Hook pattern —
// blockrenderer must not import this module (puddles → renderer →
// blockrenderer would cycle); registration below is runtime (ClientLoad).
import { setPuddleDrawHook } from '@/game/mindustry/graphics/blockrenderer';

/** Java Puddles.maxLiquid (L16). */
export const maxLiquid = 70;

/** arc rand stream for chance/chanceDelta (Java Mathf.rand). */
const puddleRand = new ArcRand();
/** Java Puddles/PuddleComp draw rand (Weather.rand analogue). */
const drawRand = new ArcRand();

/** Java Geometry.d4 (cardinal) / d4c (diagonal). */
const d4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const d4c = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Java Mathf.chanceDelta — rand.nextFloat() < d * Time.delta. */
function chanceDelta(d: number): boolean { return puddleRand.nextFloat() < d * Time.delta; }
/** Java Mathf.chance — d >= 1 || rand.nextFloat() < d. */
function chance(d: number): boolean { return d >= 1 || puddleRand.nextFloat() < d; }
/** Java Mathf.range. */
function mrange(amount: number): number { return puddleRand.range(amount); }
/** Java Mathf.random(min, max) (float). */
function mrandom(min: number, max: number): number { return puddleRand.random(min, max); }

/** Resolve an Fx NAME to the Effect (effects.ts bridge pattern). */
function fxOf(name: string): Effect | null {
  const fx = (Fx as unknown as Record<string, unknown>)[name];
  return fx instanceof Effect ? fx : null;
}

/** Java Color.shiftValue — HSV value shift keeping hue/saturation. */
function shiftColorValue(c: Color, amount: number): Color {
  return c.fromHSV(c.hue(), c.saturation(), Math.max(0, Math.min(1, c.value() + amount)));
}

/** All live puddles. */
export const puddles: Puddle[] = [];

/** Per-tile puddle map (Java world.tiles puddle array). Keyed by tile.array(). */
const puddleMap = new Map<number, Puddle>();

/** Structural unit view for the status application pass. */
interface PuddleUnit {
  x: number;
  y: number;
  vel: { len2(): number };
  type: { hovering?: boolean; rippleScale?: number };
  isGrounded(): boolean;
  apply(effect: StatusEffect | null, duration: number): void;
}

/** Java PuddleComp (pooled Puddle entity). */
export class Puddle {
  static nextId = 0;

  id = ++Puddle.nextId;
  tile: Tile | null = null;
  liquid: Liquid | null = null;
  x = 0;
  y = 0;

  amount = 0;
  // Java transients (L42)
  accepting = 0;
  updateTime = 0;
  lastRipple = Time.time + mrandom(0, 40);
  effectTime = mrandom(0, 50);

  added = false;
  dead = false;

  /** Java PuddleComp.getFlammability (L47-49). */
  getFlammability(): number {
    return this.liquid != null ? this.liquid.flammability * this.amount : 0;
  }

  add(): void {
    this.added = true;
    this.dead = false;
    puddles.push(this);
    Puddles.register(this);
  }

  /** Java PuddleComp.remove (L139-141). */
  remove(): void {
    if (!this.added) return;
    this.added = false;
    this.dead = true;
    Puddles.remove(this.tile);
    const i = puddles.indexOf(this);
    if (i !== -1) puddles.splice(i, 1);
  }

  /** Java PuddleComp.update (L52-124). */
  update(): void {
    if (this.liquid == null || this.tile == null) {
      this.remove();
      return;
    }
    const liquid = this.liquid;
    const tile = this.tile;

    const addSpeed = this.accepting > 0 ? 3 : 0;

    this.amount -= Time.delta * (1 - liquid.viscosity) / (5 + addSpeed);
    this.amount += this.accepting;
    this.amount = Math.min(this.amount, maxLiquid);
    this.accepting = 0;

    // Java L65-76: overflow spreads to neighbors
    if (this.amount >= maxLiquid / 1.5) {
      const deposited = Math.min((this.amount - maxLiquid / 1.5) / 4, 0.3 * Time.delta);
      let targets = 0;
      for (const point of d4) {
        const other = world.tile(tile.x + point[0], tile.y + point[1]);
        if (other !== null && (other.blockID === 0 || liquid.moveThroughBlocks)) {
          targets++;
          Puddles.deposit5(other, tile, liquid, deposited, false);
        }
      }
      this.amount -= deposited * targets;
    }

    if (liquid.capPuddles) {
      this.amount = Mathf.clamp(this.amount, 0, maxLiquid);
    }

    if (this.amount <= 0) {
      this.remove();
      return;
    }

    // Java L87-94: a foreign puddle took this tile — force removal
    if (Puddles.get(tile) !== this && this.added) {
      this.added = false;
      this.dead = true;
      const i = puddles.indexOf(this);
      if (i !== -1) puddles.splice(i, 1);
      return;
    }

    // effects-only code (Java L97-111)
    if (this.amount >= maxLiquid / 2 && this.updateTime <= 0) {
      // Java: Units.nearby(rect.setSize(clamp(amount / (maxLiquid/1.5)) * 10)
      // .setCenter(x, y), unitCons)
      const size = Mathf.clamp(this.amount / (maxLiquid / 1.5)) * 10;
      this.applyToNearbyUnits(size);

      if (liquid.temperature > 0.7 && tile.build !== null && chance(0.5)) {
        Fires.create(tile);
      }

      this.updateTime = 40;

      // tile.build.puddleOn(self()) — not ported (empty base impl; see header)
    }

    if (liquid.particleEffect !== 'none') {
      const particleEffect = fxOf(liquid.particleEffect);
      if (particleEffect !== null) {
        if ((this.effectTime += Time.delta) >= liquid.particleSpacing) {
          const size = Mathf.clamp(this.amount / (maxLiquid / 1.5)) * 4;
          particleEffect.at(this.x + mrange(size), this.y + mrange(size));
          this.effectTime = 0;
        }
      }
    }

    this.updateTime -= Time.delta;

    // liquid.update(self()) — CellLiquid (neoplasm) spread
    cellLiquidUpdate(this);
  }

  /** Java PuddleComp unitCons (L24-36) over a centered square. */
  private applyToNearbyUnits(size: number): void {
    if (this.liquid == null) return;
    const hw = size / 2;
    const cx = this.x, cy = this.y;
    const liquid = this.liquid;

    Groups.unit.each((u) => {
      const unit = u as unknown as PuddleUnit;
      if (!unit.isGrounded() || unit.type.hovering) return;
      // hitbox overlap with the centered square
      const hs = (u.hitSize ?? 8) / 2;
      if (Math.abs(unit.x - cx) > hw + hs || Math.abs(unit.y - cy) > hw + hs) return;

      unit.apply(liquid.effect, 60 * 2);

      if (unit.vel.len2() > 0.1 * 0.1) {
        Fx.ripple.at(unit.x, unit.y, unit.type.rippleScale ?? 1, liquid.color);
      }
    });
  }

  /** Java Liquid.drawPuddle (L124-149) + CellLiquid.drawPuddle (L102-124). */
  draw(): void {
    if (this.liquid == null || this.tile == null) return;
    // Layer.debris - 1 (Java PuddleComp.draw L127-128). Tracked no-op on this
    // batch (arc batch z() parity); the REAL layer is the call site — the
    // blockrenderer draw() hook, between the scorch decals (10) and the
    // debris FX (20) — see the deviations header (W20-F2/R9-15).
    Draw.z(20 - 1);
    drawPuddleLiquid(this);
    if (this.liquid instanceof CellLiquid) {
      drawCellPuddle(this, this.liquid);
    }
  }


  /** Java PuddleComp.clipSize @Replace → 50. */
  clipSize(): number { return 50; }
}

/** Java Liquid.drawPuddle (L124-149). */
function drawPuddleLiquid(puddle: Puddle): void {
  const liquid = puddle.liquid!;
  const x = puddle.x, y = puddle.y;
  const f = Mathf.clamp(puddle.amount / (maxLiquid / 1.5));
  const smag = ((puddle.tile?.floor as unknown as { isLiquid?: boolean } | undefined)?.isLiquid === true) ? 0.8 : 0;
  const sscl = 25;

  // Java: Draw.color(Tmp.c1.set(color).shiftValue(-0.05f))
  Draw.color(shiftColorValue(tmpDrawColor.setc(liquid.color), -0.05));
  Fill.circle(x + Math.sin((Time.time + puddle.id * 532) / sscl * Math.PI * 2) * smag,
    y + Math.sin((Time.time + puddle.id * 53) / sscl * Math.PI * 2) * smag, f * 8);

  const length = f * 6;
  drawRand.setSeed(BigInt(puddle.id));
  for (let i = 0; i < 3; i++) {
    const ang = drawRand.random(0, 360) * Math.PI / 180;
    const len = drawRand.random(0, length);
    const vx = x + Math.cos(ang) * len;
    const vy = y + Math.sin(ang) * len;

    Fill.circle(
      vx + Math.sin((Time.time + i * 532) / sscl * Math.PI * 2) * smag,
      vy + Math.sin((Time.time + i * 53) / sscl * Math.PI * 2) * smag,
      f * 5,
    );
  }

  Draw.color();

  // Java: Drawf.light(x, y, 30f * f, lightColor, color.a * f * 0.8f) — light
  // renderer disabled in this port (omitted).
}

/** Java CellLiquid.drawPuddle tail (L102-124). */
function drawCellPuddle(puddle: Puddle, liquid: CellLiquid): void {
  const tile = puddle.tile!;
  // Java: baseLayer = tile.block().solid || tile.build != null ? blockOver : debris-0.5
  const baseLayer = (tile.block.solid || tile.build !== null) ? 35 : 20 - 0.5;

  const id = puddle.id;
  const x = puddle.x, y = puddle.y;
  const f = Mathf.clamp(puddle.amount / (maxLiquid / 1.5));
  const smag = (tile.floor as unknown as { isLiquid?: boolean }).isLiquid === true ? 0.8 : 0;
  const sscl = 25;
  const length = Math.max(f, 0.3) * 9;

  drawRand.setSeed(BigInt(id));
  for (let i = 0; i < liquid.cells; i++) {
    Draw.z(baseLayer + i / 1000 + (id % 100) / 10000);
    const ang = drawRand.random(0, 360) * Math.PI / 180;
    const len = drawRand.random(0, length);
    const vx = x + Math.cos(ang) * len;
    const vy = y + Math.sin(ang) * len;

    tmpDrawColor.setc(liquid.colorFrom).lerp(liquid.colorTo, drawRand.random(0, 1));
    Draw.color(tmpDrawColor);

    // radius: f * 3.8f * rand.random(0.35f, 1f) * absin(time + ((i+id)%60)*54, 75f * rand.random(1f, 2f), 1f)
    // Java evaluates the radius product left-to-right: random(0.35,1) is
    // consumed from the seeded sequence BEFORE random(1,2) (CellLiquid.java
    // L122-125) — keep the call order so seeded draws are bit-exact.
    const radiusScale = drawRand.random(0.35, 1);
    const wobble = 75 * drawRand.random(1, 2);
    const phase = Time.time + ((i + id) % 60) * 54;
    Fill.circle(
      vx + Math.sin((Time.time + i * 532) / sscl * Math.PI * 2) * smag,
      vy + Math.sin((Time.time + i * 53) / sscl * Math.PI * 2) * smag,
      f * 3.8 * radiusScale * Math.abs(Math.sin(phase / wobble * Math.PI * 2)),
    );
  }

  Draw.color();
}

/** Java CellLiquid.update(Puddle) (L36-93) — neoplasm spread. */
function cellLiquidUpdate(puddle: Puddle): void {
  const liquid = puddle.liquid;
  const homeTile = puddle.tile;
  if (!(liquid instanceof CellLiquid) || homeTile == null) return;
  if (!state.rules.fire) return;

  const spreadTarget = liquid.spreadTarget;
  if (spreadTarget == null) return;

  const scaling = Math.pow(Mathf.clamp(puddle.amount / maxLiquid, 0, 1), 2);
  let reacted = false;

  for (const point of d4c) {
    const tile = homeTile.nearby(point[0], point[1]);
    if (tile !== null && tile.build !== null && tile.build.liquids !== null && tile.build.liquids.get(spreadTarget) > 0.0001) {
      const amount = Math.min(tile.build.liquids.get(spreadTarget), liquid.maxSpread * Time.delta * scaling);
      tile.build.liquids.remove(spreadTarget, amount * liquid.removeScaling);
      Puddles.deposit5(tile, tile, liquid, amount * liquid.spreadConversion, true);
      reacted = true;
    }
  }

  // damage thing it is on
  if (liquid.spreadDamage > 0 && homeTile.build !== null && homeTile.build.liquids !== null && homeTile.build.liquids.get(spreadTarget) > 0.0001) {
    reacted = true;

    // spread in 4 adjacent directions around thing it is on
    const amountSpread = Math.min(homeTile.build.liquids.get(spreadTarget) * liquid.spreadConversion, liquid.maxSpread * Time.delta) / 2;
    for (const dir of d4) {
      const other = homeTile.nearby(dir[0], dir[1]);
      if (other !== null) {
        Puddles.deposit5(homeTile, other, liquid, amountSpread, true);
      }
    }

    homeTile.build.damage(liquid.spreadDamage * Time.delta * scaling);
  }

  // spread to nearby puddles
  for (const point of d4) {
    const tile = homeTile.nearby(point[0], point[1]);
    if (tile !== null) {
      const other = Puddles.get(tile);
      if (other != null && other.liquid === spreadTarget) {
        const amount = Math.min(other.amount, Math.max(liquid.maxSpread * Time.delta * scaling, other.amount * 0.25 * scaling));
        other.amount -= amount;
        puddle.amount += amount;
        reacted = true;
        if (other.amount <= maxLiquid / 3) {
          other.remove();
          Puddles.deposit5(tile, homeTile, liquid, Math.max(amount, maxLiquid / 3), true);
        }
      }
    }
  }

  if (reacted && liquid === Liquids.neoplasm) {
    Events.fireTrigger(Trigger.neoplasmReact);
  }
}

/** Java Liquid.react (L157-159) + CellLiquid.react (L95-100). */
function liquidReact(dest: Liquid, other: Liquid, _amount: number, _tile: Tile | null, _x: number, _y: number): number {
  if (dest instanceof CellLiquid && other === dest.spreadTarget) {
    return _amount;
  }
  return 0;
}

// scratch color
const tmpDrawColor = new Color();

/**
 * Puddles — port of mindustry.entities.Puddles (L15-146).
 */
export const Puddles = {
  /** Java Puddles.deposit(tile, source, liquid, amount) (L19-21). */
  deposit(tile: Tile | null, liquid: Liquid, amount: number): void {
    Puddles.depositFull(tile, tile, liquid, amount, true, false);
  },

  /** Java Puddles.deposit(tile, source, liquid, amount, initial) (L33-35). */
  deposit5(tile: Tile | null, source: Tile | null, liquid: Liquid, amount: number, initial: boolean): void {
    Puddles.depositFull(tile, source, liquid, amount, initial, false);
  },

  /** Java Puddles.deposit(tile, source, liquid, amount, initial, cap) (L37-98). */
  depositFull(tile: Tile | null, source: Tile | null, liquid: Liquid, amount: number, initial: boolean, cap: boolean): void {
    if (tile == null || source == null) return;

    const ax = (tile.worldx() + source.worldx()) / 2;
    const ay = (tile.worldy() + source.worldy()) / 2;

    // Java L42-47: boiling liquids vaporize
    if (liquidWillBoil(liquid)) {
      if (chanceDelta(0.16)) {
        const vapor = fxOf(liquid.vaporEffect);
        vapor?.at(ax, ay, 0, liquid.gasColor);
      }
      return;
    }

    // Java L49-54: space environments fling liquid orbs
    if (state.rules.hasEnv(Env.space)) {
      if (chanceDelta(0.11) && tile !== source) {
        // Java: source.angleTo(tile) + Mathf.range(50f)
        const angle = Math.atan2(tile.worldy() - source.worldy(), tile.worldx() - source.worldx()) * 180 / Math.PI + mrange(50);
        Bullets.spaceLiquid.create(null, source.team(), ax, ay, angle < 0 ? angle + 360 : angle,
          mrandom(0, 0.2), mrandom(0.6, 1), liquid);
      }
      return;
    }

    const floor = tile.floor as unknown as { isLiquid?: boolean; liquidDrop?: Liquid | null; solid?: boolean };

    // Java L56-66: dropping onto an incompatible liquid floor reacts
    if (floor.isLiquid === true && floor.liquidDrop != null && !canStayOn(liquid, floor.liquidDrop)) {
      reactPuddle(floor.liquidDrop, liquid, amount, tile, ax, ay);

      const p = Puddles.get(tile);

      if (initial && p != null && p.lastRipple <= Time.time - 40) {
        Fx.ripple.at(ax, ay, 1, floor.liquidDrop.color);
        p.lastRipple = Time.time;
      }
      return;
    }

    if (floor.solid === true) return;

    const p = Puddles.get(tile);
    if (p == null || p.liquid == null) {
      const puddle = new Puddle();
      puddle.tile = tile;
      puddle.liquid = liquid;
      puddle.amount = Math.min(amount, maxLiquid);
      puddle.x = ax;
      puddle.y = ay;
      puddle.add();
    } else if (p.liquid === liquid) {
      p.accepting = Math.max(amount, p.accepting);

      if (initial && p.lastRipple <= Time.time - 40 && p.amount >= maxLiquid / 2) {
        Fx.ripple.at(ax, ay, 1, p.liquid.color);
        p.lastRipple = Time.time;
      }
    } else {
      let added = reactPuddle(p.liquid, liquid, amount, p.tile, (p.x + source.worldx()) / 2, (p.y + source.worldy()) / 2);

      if (cap) {
        added = Mathf.clamp(maxLiquid - p.amount, 0, added);
      }

      p.amount += added;
    }
  },

  /** Java Puddles.get (L29-31). */
  get(tile: Tile | null): Puddle | null {
    return tile == null ? null : puddleMap.get(tile.array()) ?? null;
  },

  /** Java Puddles.hasLiquid (L100-104). */
  hasLiquid(tile: Tile | null, liquid: Liquid): boolean {
    if (tile == null) return false;
    const p = Puddles.get(tile);
    return p != null && p.liquid === liquid && p.amount >= 0.5;
  },

  /** Java Puddles.remove (L106-110). */
  remove(tile: Tile | null): void {
    if (tile == null) return;
    puddleMap.delete(tile.array());
  },

  /** Java Puddles.register (L112-114). */
  register(puddle: Puddle): void {
    if (puddle.tile != null) {
      puddleMap.set(puddle.tile.array(), puddle);
    }
  },
};

/** Java Liquid.willBoil (L111-113): Attribute.heat.env() >= boilPoint. */
function liquidWillBoil(liquid: Liquid): boolean {
  return state.envAttrs.get('heat') >= liquid.boilPoint;
}

/** Java Liquid.canExtinguish (L115-117). */
export function canExtinguish(liquid: Liquid): boolean {
  return liquid.flammability < 0.1 && liquid.temperature <= 0.5;
}

/** Java Puddles.canStayOn (L143-145). */
function canStayOn(liquid: Liquid, other: Liquid): boolean {
  return liquid.canStayOn.has(other);
}

/**
 * Java Puddles.reactPuddle (L117-138): reacts two liquids at a location.
 * Returns the amount added to the destination puddle.
 */
function reactPuddle(dest: Liquid | null, liquid: Liquid, amount: number, tile: Tile | null, x: number, y: number): number {
  if (dest == null) return 0;

  if ((dest.flammability > 0.3 && liquid.temperature > 0.7) ||
    (liquid.flammability > 0.3 && dest.temperature > 0.7)) { // flammable + hot
    Fires.create(tile);
    if (chance(0.006 * amount)) {
      // Java: Bullets.fireball.createNet(Team.derelict, x, y, Mathf.random(360f), -1f, 1f, 1f)
      Bullets.fireball.create(null, Team.derelict, x, y, mrandom(0, 360));
    }
  } else if (dest.temperature > 0.7 && liquid.temperature < 0.55) { // cold onto hot
    if (chance(0.5 * amount)) {
      Fx.steam.at(x, y);
    }
    return -0.1 * amount;
  } else if (liquid.temperature > 0.7 && dest.temperature < 0.55) { // hot onto cold
    if (chance(0.8 * amount)) {
      Fx.steam.at(x, y);
    }
    return -0.7 * amount;
  }
  return liquidReact(dest, liquid, amount, tile, x, y);
}

// ---------------------------------------------------------------------------
// frame loop + boot wiring
// ---------------------------------------------------------------------------

function updatePuddles(): void {
  if (!state.isGame || state.isPaused) return;
  // snapshot: updates may remove/deposit puddles
  const snapshot = puddles.slice();
  for (const puddle of snapshot) {
    if (puddle.dead || !puddle.added) continue;
    puddle.update();
  }
}

function drawPuddles(): void {
  for (const puddle of puddles) {
    puddle.draw();
  }
}

/** World unload — drop every puddle without fx (Java Groups.clear). */
function clearPuddles(): void {
  for (const puddle of puddles) {
    puddle.added = false;
    puddle.dead = true;
  }
  puddles.length = 0;
  puddleMap.clear();
}

Events.run(Trigger.afterGameUpdate, updatePuddles);
Events.on(ResetEvent, clearPuddles);
Events.on(WorldLoadEvent, clearPuddles);
// W20-F2 (R9-15): register the puddle pass on the blockrenderer draw() hook —
// the exact Java position (PuddleComp.java L127-131 Draw.z(Layer.debris-1)=19,
// a Drawc entity in the globally z-sorted batch: over floors(0)/decals(10),
// under debris FX(20)/shadows(29)/blocks(30)/units(60)/bullets(100)). Was:
// renderer.drawOverlays (Layer.overlayUI 120) — painted puddles over walls,
// units and bullets. Registration is runtime (ClientLoad) so the import graph
// stays acyclic (blockrenderer has no edge into this module).
Events.on(ClientLoadEvent, () => {
  setPuddleDrawHook(drawPuddles);
});

// Wire building.ts's liquid-leak hook (leaf world/building-hooks.ts — see its
// header for the module-eval cycle rationale). Java BuildingComp.java L936-938:
// moveLiquidForward leaks onto the ground as a puddle (initial=true, cap=true).
// Safe at module eval: this module never imports world/building.ts.
BuildingFxHooks.liquidLeak = (next, source, liquid, amount) => {
  Puddles.depositFull(next as Tile, source as Tile, liquid as Liquid, amount, true, true);
};

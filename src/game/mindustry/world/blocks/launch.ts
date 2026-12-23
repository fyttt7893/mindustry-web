/**
 * launch.ts — campaign launch logistics behavior (W20-A7).
 *
 * Java sources (v159.7 @ c9686eb5):
 *   mindustry/world/blocks/campaign/LaunchPad.java     (LaunchPad + LaunchPadBuild
 *     L30-223 + LaunchPayloadComp L225-312)
 *   mindustry/world/blocks/campaign/LandingPad.java    (LandingPad + LandingPadBuild
 *     L32-482, static waiting queue L33-41)
 *   mindustry/world/blocks/campaign/Accelerator.java   (Accelerator +
 *     AcceleratorBuild L35-645; the launch animator methods L322-643)
 *   mindustry/game/SectorInfo.java                     (export/import statistics —
 *     the runtime + persistence layer lives in game/research.ts, W20-A7)
 *
 * Deviations (documented; all campaign-economy semantics preserved):
 * - The per-block configuration tables (`buildConfiguration`) are not ported
 *   through ui/blockconfig.ts (its dispatch chain is name-hardcoded and
 *   shared with other agents); instead each Build overrides `configTapped()`
 *   and opens the equivalent UI directly (SwitchBuild precedent —
 *   configTapped() false ⇒ no fragment table is shown).
 * - LaunchPayload is not a world entity: the rising pod is drawn from the
 *   pad's own draw() via drawZ layer queues, and its `remove()` (the export
 *   write) fires from pad.updateTile() when the 120-tick lifetime ends. A
 *   world reset destroys the pad and its payload together — the same net
 *   effect as Java's entity-group clear (no remove() hook runs on either).
 * - v159.7 fresh-install semantics: `campaignRules.legacyLaunchPads` is false
 *   for BOTH planets (nothing in vanilla v159.7 ever sets it — Planets.java
 *   only sets the planet-level allowLegacyLaunchPads gate, and
 *   CampaignRulesDialog v159.7 has no such toggle). Launch payloads therefore
 *   only write export statistics; the items materialize in the destination
 *   sector through its LandingPads, driven by the import rates.
 * - The Accelerator's blockbuild-shader construct ghost is approximated by a
 *   progress-reveal sprite draw (no blockbuild shader on this port), and its
 *   launch lightning bolts are visual-only (the Lightning damage entity is
 *   not wired to world blocks).
 */
import { Time } from '@/game/arc/util/time';
import { Mathf, Scl } from '@/game/arc/util/math';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Events, ResetEvent, LaunchItemEvent, Trigger } from '@/game/mindustry/core/events';
import { Effect, Fx, Pal, Interp } from '@/game/mindustry/entities/effects';
import { Layer, drawZ } from '@/game/mindustry/graphics/layer';
import { queueZDraw } from '@/game/mindustry/graphics/blockrenderer'; // W21-B1: Accelerator z-order (blockBuilding/bullet-ε queues)
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Drawf } from '@/game/mindustry/graphics/drawf';
import { world } from '@/game/mindustry/world/world';
import { Reads, Writes } from '@/game/arc/util/io';
import { Building } from '../building';
import type { Block } from '../block';
import { ConsumeLiquid } from '../block';
import type { Item, Liquid } from '../../type/types';
import { ItemStack } from '../../type/types';
import { Geometry } from '../tile';
import { Core } from '@/game/core';
import { bundle } from '@/game/mindustry/core/bundles';
import { Team } from '@/game/mindustry/core/teams';
import {
  parseSectorKey, sectorDestination, setSectorDestination, handleItemExport, handleItemImport,
  getImportRate, getImportRates, getImportCooldownTimer, setImportCooldownTimer,
  refreshImportRates, sectorHasExport, hasSectorBase, updateLaunchResources, updateLoadout,
  contentUnlockedNow, resolveContent, unlockContent, TechTree, allKnownSectorIds,
} from '@/game/mindustry/game/research';
import type { Planet } from '@/game/mindustry/type/types';
import type { LaunchAnimator } from '@/game/mindustry/game/launchanim';
import { drawTiledFrames } from './drawers';
import {
  BehaviorBuild, canDraw, findRegion, playSound, st, randomRange, angleTo, trnsx, trnsy, lerpDelta,
} from './behavior-bridge';

// UI widgets for the config dialogs (configTapped overrides)
import { Table } from '@/game/arc/scene/table';
import { BaseDialog } from '@/game/arc/scene/dialog';
import { ButtonGroup, ScrollPane } from '@/game/arc/scene/widgets';
import type { ImageButton } from '@/game/arc/scene/widgets';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { Element } from '@/game/arc/scene/element';
import { Styles } from '@/game/mindustry/ui/styles';
import { Icon } from '@/game/mindustry/ui/icons';

// ===========================================================================
// stats interfaces (structural views of the content-wave stat carriers)
// ===========================================================================

export interface LaunchPadStats {
  /** Java LaunchPad.launchTime (ticks). */
  launchTime?: number;
  /** Java LaunchPad.acceptMultipleItems. */
  acceptMultipleItems?: boolean;
  /** Java LaunchPad.drawLiquid (advanced-launch-pad: oil). */
  drawLiquid?: Liquid | null;
  /** Java LaunchPad.launchSoundPitchRand. */
  launchSoundPitchRand?: number;
}

export interface LandingPadStats {
  arrivalDuration?: number;
  cooldownTime?: number;
  consumeLiquidAmount?: number;
  consumeLiquidType?: Liquid | null;
  coolingEffect?: string;
  coolingEffectChance?: number;
}

export interface AcceleratorStats {
  launchBlock?: string;
  launchDuration?: number;
  chargeDuration?: number;
  buildDuration?: number;
  powerBufferRequirement?: number;
}

// ===========================================================================
// local helpers
// ===========================================================================

const bundleGet = (key: string, def: string): string => (bundle.has(key) ? bundle.get(key) : def);

/** Vars.tilesize (8) — world units per tile (payloads.ts pattern). */
const tilesize = Vars.tilesize;

/** Java LaunchPad.lightColor = Color.valueOf("eab678") (L39). */
const LAUNCH_PAD_LIGHT_COLOR = new Color().setHex('eab678');
/** Java LaunchPad fields: lightStep = 1f, lightSteps = 3, liquidPad = 2f (L42-45). */
const LIGHT_STEP = 1, LIGHT_STEPS = 3, LIQUID_PAD = 2;

/**
 * Java LaunchPayloadComp lifetime: entity.lifetime(120f) (LaunchPad.java
 * L153) — 2 seconds of flight before remove() performs the export write.
 */
const PAYLOAD_LIFETIME = 120;

/** arc Mathf.randomSeedRange — deterministic float in -range..range. */
function randomSeedRange(seed: number, range: number): number {
  // visual-only scramble (exact arc xorshift sequence not required)
  let s = (seed + 0x9e3779b9) | 0;
  s ^= s << 13; s |= 0;
  s ^= s >>> 17;
  s ^= s << 5; s |= 0;
  return ((s >>> 0) / 4294967295) * 2 * range - range;
}

/** arc Mathf.slerpDelta / lerpDelta fallback for the decaying time spin. */
function slerpDeltaLocal(from: number, to: number, frac: number): number {
  return from + (to - from) * Math.min(1, frac * Time.delta);
}

/** Java Drawf.shadow(x, y, radius[, alpha]) (Drawf.java L350-357):
 *  circle-shadow tint (alpha default 1 — used by the LandingPad pod branches
 *  with fin/cooldown, Java LandingPad.java L247/L257). */
function drawfShadow(x: number, y: number, rad: number, alpha = 1): void {
  const region = findRegion('circle-shadow');
  if (region === null) return;
  Draw.color(0, 0, 0, 0.4 * alpha);
  Draw.rect(region, x, y, rad, rad);
  Draw.color();
}

/**
 * Java Drawf.tri (Drawf.java L543-554): a width×length triangle rotated to
 * `rotation` — Fill.tri over the trnsx/trnsy base/forward offsets.
 */
function drawfTri(x: number, y: number, width: number, length: number, rotation: number): void {
  const fx = trnsx(rotation, length), fy = trnsy(rotation, length);
  const rx = trnsx(rotation - 90, width / 2), ry = trnsy(rotation - 90, width / 2);
  Fill.tri(x + rx, y + ry, x + fx, y + fy, x - rx, y - ry);
}

/** Java LandingPad waiting queue (static, L33) — cleared on ResetEvent (L36-41). */
const waiting = new Map<Item, LandingPadBuild[]>();
let lastUpdateId = -1;
Events.on(ResetEvent, () => {
  waiting.clear();
  lastUpdateId = -1;
});

/** item name → the planets whose tech trees contain it (lazy, from TechTree). */
let itemPlanetsCache: Map<string, Set<string>> | null = null;
function itemPlanets(): Map<string, Set<string>> {
  if (itemPlanetsCache === null) {
    itemPlanetsCache = new Map();
    for (const node of TechTree.all) {
      if (node.planet === null) continue;
      let set = itemPlanetsCache.get(node.content.name);
      if (set === undefined) {
        set = new Set<string>();
        itemPlanetsCache.set(node.content.name, set);
      }
      set.add(node.planet.name);
    }
  }
  return itemPlanetsCache;
}

/** Java UnlockableContent.isOnPlanet (L132-134): planet == null/sun, or the
 *  content's shownPlanets is empty/contains it. */
function itemOnPlanet(item: Item): boolean {
  const planet = state.getPlanet();
  if (planet.length === 0 || planet === 'sun') return true;
  const planets = itemPlanets().get(item.name);
  return planets === undefined || planets.has(planet);
}

// ===========================================================================
// LaunchPayload — Java LaunchPad.LaunchPayloadComp (L225-312)
// ===========================================================================

/**
 * The rising launch pod. Java is a Drawc/Timedc entity spawned by the pad;
 * here it lives on the pad and is drawn from LaunchPadBuild.draw() through
 * drawZ queues at the same layers (effect+0.001 / weather-1 / flyingUnit+1).
 */
class LaunchPayload {
  /** Java stacks (L230) — the item snapshot the payload carries away. */
  readonly stacks: { item: Item; amount: number }[] = [];
  /** Java Timedc time. */
  time = 0;
  /** Java Interval in — rocket smoke spawn timer. */
  private smokeTimer = 0;

  constructor(private readonly pad: LaunchPadBuild) {
    // Java L151: items.each((item, amount) -> entity.stacks.add(new ItemStack(...)))
    pad.items!.each((item, amount) => this.stacks.push({ item, amount }));
  }

  /** Timedc.fin(). */
  private fin(): number {
    return Math.min(this.time / PAYLOAD_LIFETIME, 1);
  }

  /** Timedc.fout(interp). */
  private fout(interp: (t: number) => number): number {
    return 1 - interp(this.fin());
  }

  /** Timedc.fslope() — 0→1→0 triangle. */
  private fslope(): number {
    return this.fin() <= 0.5 ? this.fin() / 0.5 : (1 - this.fin()) / 0.5;
  }

  // Java L273-279: cx/cy — the pod's curved ascent path.
  private cx(): number {
    return this.pad.x + Interp.pow2In(this.fin()) * (12 + randomSeedRange(this.pad.id + 3, 4));
  }
  private cy(): number {
    return this.pad.y + Interp.pow5In(this.fin()) * (100 + randomSeedRange(this.pad.id + 2, 30));
  }

  /**
   * Java LaunchPayloadComp.update (L281-287) + the Timedc lifetime advance.
   * Returns true when the lifetime expired (the caller then runs remove()).
   */
  update(): boolean {
    this.time += Time.delta;
    // Java: if(in.get(4f - fin()*2f)) Fx.rocketSmoke.at(cx + range(3), cy + range(3), fin())
    const interval = 4 - this.fin() * 2;
    this.smokeTimer += Time.delta;
    if (this.smokeTimer >= interval) {
      this.smokeTimer %= Math.max(interval, 0.001);
      Fx.rocketSmoke.at(this.cx() + randomRange(3), this.cy() + randomRange(3), this.fin());
    }
    return this.time >= PAYLOAD_LIFETIME;
  }

  /**
   * Java LaunchPayloadComp.remove (L289-311) — actually launches the items:
   * export stats for every stack (+ LaunchItemEvent). The legacy
   * `destsec.addItems(dest)` branch (L307-309) never runs on a fresh v159.7
   * install (campaignRules.legacyLaunchPads is false — module header).
   */
  remove(): void {
    if (!state.isCampaign) return;

    const key = parseSectorKey(state.rules.sector);
    if (key === null) return;
    const dest = sectorDestination(key.planet, key.id);

    // Java L296: team() == state.rules.defaultTeam && destsec != null && destsec != state.rules.sector
    if (this.pad.team === state.rules.defaultTeam && dest !== null
      && (dest.planet !== key.planet || dest.id !== key.id)) {
      for (const stack of this.stacks) {
        // update export statistics (Java L303)
        handleItemExport(stack.item, stack.amount);
        Events.fire(new LaunchItemEvent({ item: stack.item.name, amount: stack.amount }));
      }
    }
  }

  /** Java LaunchPayloadComp.draw (L233-271). Runs from the pad's draw. */
  draw(): void {
    const alpha = this.fout(Interp.pow5Out);
    const scale = (1 - alpha) * 1.3 + 1;
    const cx = this.cx(), cy = this.cy();
    const rotation = this.fin() * (130 + randomSeedRange(this.pad.id, 50));

    // Java L240-251: engine glow (Layer.effect + 0.001 = 110.001)
    drawZ(Layer.effect + 0.001, () => {
      Draw.color(Pal.engine);
      const rad = 0.2 + this.fslope();
      Fill.light(cx, cy, 10, 25 * (rad + scale - 1),
        TMP_C1.setc(Pal.engine).aof(alpha), TMP_C2.setc(Pal.engine).aof(0));
      Draw.alpha(alpha);
      for (let i = 0; i < 4; i++) {
        drawfTri(cx, cy, 6, 40 * (rad + scale - 1), i * 90 + rotation);
      }
      Draw.color();
    });

    // Java L253-268: the pod at Layer.weather - 1 (129) …
    const podDraw = (): void => {
      const blockOn = world.tileWorld(cx, cy)?.build?.block;
      const region = (blockOn === this.pad.block
        ? (findRegion(`${this.pad.block.name}-pod`) ?? findRegion('launchpod'))
        : findRegion('launchpod')) ?? findRegion(this.pad.block.name);
      if (region === null) return;
      // region.scl() == 1 on this port (atlas regions carry no scale; Scl.scl == 1)
      const rw = region.width * scale, rh = region.height * scale;

      Draw.alpha(alpha);
      Draw.rect(region, cx, cy, rw, rh, rotation);
    };
    drawZ(Layer.weather - 1, podDraw);

    // … and its ground shadow at Layer.flyingUnit + 1 (116) — UNDER the pod
    // (129) in Java's sorted batch. W21-B1: queued as a SIBLING, not nested
    // inside the 129 callback — entries appended during a flushZUpTo run
    // execute at the END of that same flush (past the ≥129 entries), which
    // painted the shadow OVER the pod (Java: under).
    drawZ(Layer.flyingUnit + 1, () => {
      const blockOn = world.tileWorld(cx, cy)?.build?.block;
      const region = (blockOn === this.pad.block
        ? (findRegion(`${this.pad.block.name}-pod`) ?? findRegion('launchpod'))
        : findRegion('launchpod')) ?? findRegion(this.pad.block.name);
      if (region === null) return;
      const rw = region.width * scale, rh = region.height * scale;
      const ox = trnsx(225, Interp.pow3In(this.fin()) * 250);
      const oy = trnsy(225, Interp.pow3In(this.fin()) * 250);
      Draw.color(0, 0, 0, 0.22 * alpha);
      Draw.rect(region, cx + ox, cy + oy, rw, rh, rotation);
      Draw.reset();
    });
  }
}

/** scratch colors (Java Tmp.c1/c2). */
const TMP_C1 = new Color();
const TMP_C2 = new Color();

// ===========================================================================
// LaunchPadBuild — Java LaunchPad.LaunchPadBuild (L83-223)
// ===========================================================================

export class LaunchPadBuild extends BehaviorBuild {
  /** Java L84: public float launchCounter. */
  launchCounter = 0;

  /** The in-flight payload (visual; delivers the export at remove()). */
  private payload: LaunchPayload | null = null;

  private get padStats(): LaunchPadStats {
    return st<LaunchPadStats>(this.block);
  }

  private get launchTime(): number {
    return this.padStats.launchTime ?? 1;
  }

  // Java L92-95 — shouldConsume(): launchCounter < launchTime (the pad keeps
  // drawing power while the counter is still filling).
  shouldConsume(): boolean {
    return this.launchCounter < this.launchTime;
  }

  // Java L138-140 — acceptItem.
  acceptItem(_source: Building, item: Item): boolean {
    return this.items!.total < this.block.itemCapacity
      && ((this.padStats.acceptMultipleItems ?? false) || this.items!.total === 0 || this.items!.first() === item);
  }

  // Java L143-161 — updateTile: increment launchCounter then launch when full.
  updateTile(): void {
    // Java L146: if((launchCounter += edelta()) >= launchTime && items.total() >= itemCapacity)
    this.launchCounter += this.edelta();
    if (this.launchCounter >= this.launchTime && this.items!.total >= this.block.itemCapacity) {
      // if there are item requirements, use those.
      this.consume();
      // Java L149: launchSound.at(x, y, 1f + Mathf.range(launchSoundPitchRand))
      playSound('padLaunch', this.x, this.y, 1, 1 + randomRange(this.padStats.launchSoundPitchRand ?? 0.1));
      // Java L150-155: LaunchPayload.create() + stacks + lifetime(120f)
      this.payload = new LaunchPayload(this);
      Fx.launchPod.at(this.x, this.y);
      this.items!.clear();
      Effect.shake(3, 3, this.x, this.y);
      this.launchCounter = 0;
    }

    // the payload's lifetime + remove() (Java entity update/remove)
    if (this.payload !== null) {
      if (this.payload.update()) {
        this.payload.remove();
        this.payload = null;
      }
    }
  }

  // Java L104-135 — draw: liquid bottom, light steps, pod + shadow.
  draw(): void {
    if (!canDraw()) return;
    const stats = this.padStats;

    // Java L105-110: hasLiquids && drawLiquid != null — liquid tile under the pad
    if (this.block.hasLiquids && stats.drawLiquid != null && this.liquids !== null) {
      Draw.color(Pal.darkerMetal);
      Fill.square(this.x, this.y, this.block.size * tilesize / 2 - LIQUID_PAD);
      Draw.color();
      // LiquidBlock.drawTiledFrames(size, x, y, pad, pad, pad, pad, liquid, fraction)
      drawTiledFrames(this.block.size, this.x, this.y, LIQUID_PAD, LIQUID_PAD, LIQUID_PAD, LIQUID_PAD,
        stats.drawLiquid, this.liquids.get(stats.drawLiquid) / Math.max(this.block.liquidCapacity, 1));
    }

    // Java L112: super.draw() — the base block region
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // Java L114-129: the light steps — progress = min(items/capacity, counter/launchTime)
    const lightRegion = findRegion(`${this.block.name}-light`);
    if (lightRegion !== null) {
      const progress = Math.min(this.items!.total / this.block.itemCapacity, this.launchCounter / this.launchTime);
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < LIGHT_STEPS; j++) {
          const alpha = Mathf.curve(progress, j / LIGHT_STEPS, (j + 1) / LIGHT_STEPS);
          const offset = -(j - 1) * LIGHT_STEP;
          const edge = Geometry.d8edge[i]!;
          // Java L123: Draw.color(Pal.metalGrayDark, lightColor, alpha)
          Draw.colorLerp(Pal.metalGrayDark, LAUNCH_PAD_LIGHT_COLOR, alpha);
          Draw.rect(lightRegion, this.x + edge.x * offset, this.y + edge.y * offset, i * 90);
        }
      }
      Draw.reset();
    }

    // Java L131-132: pod shadow + pod region
    const podRegion = findRegion(`${this.block.name}-pod`) ?? findRegion('launchpod');
    if (podRegion !== null) {
      drawfShadow(this.x, this.y, this.block.size * tilesize);
      Draw.rect(podRegion, this.x, this.y);
      Draw.reset();
    }

    // the in-flight payload (Java: a separate world entity)
    this.payload?.draw();
  }

  // Java L180-182 — shouldShowConfigure: state.isCampaign().
  shouldShowConfigure(): boolean {
    return state.isCampaign;
  }

  /**
   * Java L184-203 — buildConfiguration: the Icon.upOpen button opens
   * ui.planet.showSelect(sector, ...) to pick the export destination.
   * (Port: configTapped opens it directly — module header.)
   */
  configTapped(): boolean {
    // Java L201: deselect() — closing the block selection when the config
    // button is tapped (AcceleratorBuild.configTapped does the same).
    this.deselect();
    if (!state.isCampaign) return false;
    const key = parseSectorKey(state.rules.sector);
    if (key === null) return false;
    void (async () => {
      const mod = await import('@/game/mindustry/ui/dialogs-campaign');
      mod.showPlanetSectorSelect(key, (other) => {
        // Java L193-199: only same-planet destinations; re-point
        // info.destination and refresh the PREVIOUS destination's import rates
        if (!state.isCampaign || other.planet !== key.planet) return;
        const prev = sectorDestination(key.planet, key.id);
        setSectorDestination(key.planet, key.id, other);
        if (prev !== null) refreshImportRates(prev.planet, prev.id);
        refreshImportRates(other.planet, other.id);
      });
    })();
    return false;
  }

  // Java L205-208 — version 1 (launchCounter).
  version(): number {
    return 1;
  }

  // Java L210-214 — write: super + f(launchCounter).
  write(write: Writes): void {
    write.f(this.launchCounter);
  }

  // Java L216-222 — read: super + launchCounter (revision >= 1).
  read(read: Reads, revision: number): void {
    if (revision >= 1) {
      this.launchCounter = read.f();
    }
  }
}

// ===========================================================================
// LandingPadBuild — Java LandingPad.LandingPadBuild (L136-482)
// ===========================================================================

export class LandingPadBuild extends BehaviorBuild {
  /** Java L137: public @Nullable Item config. */
  configItem: Item | null = null;
  /** Java L139: priority (random int; collisions possible but extremely rare). */
  priority = (Math.random() * 0x7fffffff) | 0;
  /** Java L140: cooldown / landParticleTimer. */
  cooldown = 0;
  landParticleTimer = 0;
  /** Java L142-144: arriving state. */
  arrivingTimer = 0;
  arriving: Item | null = null;
  liquidRemoved = 0;

  private get padStats(): LandingPadStats {
    return st<LandingPadStats>(this.block);
  }

  private get arrivalDuration(): number {
    return this.padStats.arrivalDuration ?? 150;
  }

  private get cooldownTime(): number {
    return this.padStats.cooldownTime ?? 150;
  }

  private get consumeLiquidAmount(): number {
    return this.padStats.consumeLiquidAmount ?? 100;
  }

  private get consumeLiquid(): Liquid | null {
    return this.padStats.consumeLiquidType ?? null;
  }

  // Java L146-158 — handleLanding (Call.landingPadLanded target).
  handleLanding(): void {
    if (this.configItem === null) return;

    this.cooldown = 1;
    this.arriving = this.configItem;
    this.arrivingTimer = 0;
    this.liquidRemoved = 0;
    // Java L153: landSound.at(x, y, 1f, landSoundVolume=0.75f)
    playSound('padLand', this.x, this.y, 0.75, 1);

    if (state.isCampaign && !this.isFake()) {
      // Java L156: sector.info.importCooldownTimers.put(config, 0f)
      setImportCooldownTimer(this.configItem, 0);
    }
  }

  /** Java L160-163 — accessible(). */
  accessible(): boolean {
    // In custom games, this block can be configured by anyone except the
    // player team; this allows for enemy builder AI to use it
    return state.isEditor || state.rules.allowEditWorldProcessors || state.isCampaign
      || state.rules.infiniteResources
      || (this.team !== state.rules.defaultTeam && !state.rules.pvp && this.team !== Team.derelict);
  }

  /** Java L348-350 — isFake(): item source pads (enemy team / non-campaign). */
  isFake(): boolean {
    return this.team !== state.rules.defaultTeam || !state.isCampaign;
  }

  /**
   * Java L165-202 — updateTimers: once per state.updateId, advance the
   * CURRENT sector's importCooldownTimers from the import rates and land one
   * waiting pad per item (priority-sorted).
   */
  private updateTimers(): void {
    if (!state.isCampaign || lastUpdateId === state.updateId) return;
    lastUpdateId = state.updateId;

    const key = parseSectorKey(state.rules.sector);
    if (key === null) return;

    // Java L169-181: per-item cooldown timers from the import rates
    const imports = getImportRates(key.planet, key.id);
    for (const item of content.byType(ContentType.item) as Item[]) {
      const importedPerFrame = (imports[item.name] ?? 0) / 60;
      if (importedPerFrame > 0) {
        const framesBetweenArrival = this.block.itemCapacity / importedPerFrame;
        setImportCooldownTimer(item, getImportCooldownTimer(item) + (1 / framesBetweenArrival) * Time.delta);
      } else {
        // nothing is being imported, so reset the timer
        setImportCooldownTimer(item, 0);
      }
    }

    // Java L183-200: land the first waiting pad per item (priority order)
    for (const [item, pads] of waiting) {
      for (let i = pads.length - 1; i >= 0; i--) {
        if (pads[i]!.configItem !== item) pads.splice(i, 1);
      }
      if (pads.length > 0) {
        pads.sort((a, b) => a.priority - b.priority);

        const first = pads[0]!;
        const head = pads[pads.length - 1]!;

        // Call.landingPadLanded(first.tile)
        first.handleLanding();

        // swap priorities, moving this block to the end of the list
        const tmp = first.priority;
        first.priority = head.priority;
        head.priority = tmp;

        pads.length = 0;
      }
    }
  }

  // Java L273-345 — updateTile.
  updateTile(): void {
    this.updateTimers();

    if (this.arriving !== null) {
      // Java L277-291: pod landing dust particles
      const tsize = Interp.pow5Out(this.arrivingTimer);

      this.landParticleTimer += (tsize * Time.delta) / 2;
      if (this.landParticleTimer >= 1) {
        this.tile.getLinkedTiles((t) => {
          if (Math.random() < 0.1) {
            const ang = angleTo(this.x, this.y, t.worldx(), t.worldy()) + randomRange(30);
            const dustColor = t.floor.mapColor.cpy().mulFloat(1.5 + randomRange(0.15));
            Fx.podLandDust.at(t.worldx(), t.worldy(), ang, dustColor);
          }
        });
        this.landParticleTimer = 0;
      }

      // Java L293-298: arrivingTimer advance + per-tick liquid removal
      this.arrivingTimer += Time.delta / this.arrivalDuration;

      const toRemove = Math.min(
        (this.consumeLiquidAmount / this.arrivalDuration) * Time.delta,
        this.consumeLiquidAmount - this.liquidRemoved,
      );
      this.liquidRemoved += toRemove;
      if (this.consumeLiquid !== null && this.liquids !== null) {
        this.liquids.remove(this.consumeLiquid, toRemove);
      }

      // Java L300-302: cooling effect chance
      // (Blocks.java landing-pad: RadialEffect(steamCoolSmoke, 4, 90f, 9.5f, 180f))
      const cooling = this.padStats.coolingEffect ?? 'none';
      const chance = (this.padStats.coolingEffectChance ?? 0.2) * Interp.pow5Out(this.arrivingTimer);
      if (cooling !== 'none' && chance > 0 && Math.random() < Math.min(chance * Time.delta, 1)) {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * 360 + randomRange(180);
          Fx.steamCoolSmoke.at(this.x + trnsx(a, 9.5), this.y + trnsy(a, 9.5));
        }
      }

      if (this.arrivingTimer >= 1) {
        // Java L304-320: landing complete
        // remove any leftovers to make sure it's precise
        if (this.consumeLiquid !== null && this.liquids !== null) {
          this.liquids.remove(this.consumeLiquid, this.consumeLiquidAmount - this.liquidRemoved);
        }

        // Java L308: landEffect.at(this) — Fx.podLandShockwave
        Fx.podLandShockwave.at(this.x, this.y);
        Effect.shake(3, 3, this.x, this.y);

        // Java L311: items.set(arriving, itemCapacity)
        this.items!.set(this.arriving, this.block.itemCapacity);
        if (!this.isFake()) {
          // receiving items counts as "production" for now (Java L314).
          // The port's Building.produced is a stub; the campaign item-unlock
          // half runs here (Control.update L717-720).
          if (!state.gameOver) unlockContent(this.arriving);
          // Java L315: state.getSector().info.handleItemImport(arriving, itemCapacity)
          handleItemImport(this.arriving, this.block.itemCapacity);
        }

        this.arriving = null;
        this.arrivingTimer = 0;
      }
    }

    // Java L323-325: dump accumulated items
    if (this.items !== null && this.items.total > 0) {
      this.dumpAccumulate(this.configItem === null || this.items.get(this.configItem) !== this.items.total ? null : this.configItem);
    }

    // Java L327-330: cooldown decay while not arriving
    if (this.arriving === null) {
      this.cooldown -= this.delta() / this.cooldownTime;
      this.cooldown = Mathf.clamp(this.cooldown);
    }

    // Java L332-344: queue a landing
    // (v159.7 fresh install: campaignRules.legacyLaunchPads == false — module
    // header — so the `!legacyLaunchPads` term is always true here)
    if (this.configItem !== null && (this.isFake() || state.isCampaign)) {
      const key = parseSectorKey(state.rules.sector);
      const importOk = key !== null && getImportRate(key.planet, key.id, this.configItem) > 0
        && getImportCooldownTimer(this.configItem) >= 1;
      // the custom consumer's binary efficiency (Java LandingPad.init L96-98):
      // liquids.get(consumeLiquid) >= amount ? 1f : 0f
      const liquidOk = this.consumeLiquid === null || this.liquids === null
        || this.liquids.get(this.consumeLiquid) >= this.consumeLiquidAmount;

      // Java L334: cooldown <= 0f && efficiency > 0f && items.total() == 0 && (…)
      if (this.cooldown <= 0 && liquidOk && this.items !== null && this.items.total === 0
        && (this.isFake() || importOk)) {
        if (this.isFake()) {
          // there is no queue for enemy team blocks, it's all fake
          this.handleLanding();
        } else {
          // queue landing for next frame
          let pads = waiting.get(this.configItem);
          if (pads === undefined) {
            pads = [];
            waiting.set(this.configItem, pads);
          }
          pads.push(this);
        }
      }
    }
  }

  // Java L204-265 — draw: arriving pod animation / cooldown overlay.
  draw(): void {
    if (!canDraw()) return;

    // Java L206-211: consumeLiquid bottom tile
    if (this.consumeLiquid !== null && this.liquids !== null) {
      Draw.color(Pal.darkerMetal);
      Fill.square(this.x, this.y, this.block.size * tilesize / 2 - LIQUID_PAD);
      Draw.color();
      drawTiledFrames(this.block.size, this.x, this.y, LIQUID_PAD, LIQUID_PAD, LIQUID_PAD, LIQUID_PAD,
        this.consumeLiquid, this.liquids.get(this.consumeLiquid) / Math.max(this.block.liquidCapacity, 1));
    }

    // Java L213: super.draw()
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // Java L215-254: the arriving pod (mirror of LaunchPayload.draw). The
    // three z stops (effect+0.001 = 110.001 glow, weather-1 = 129 pod,
    // flyingUnit+1 = 116 shadow) sort ABOVE all units/bullets in Java's
    // batch — W21-B1: queued via drawZ (the old inline Draw.z calls were
    // no-ops, so the whole landing animation drew during the block pass,
    // under every unit/bullet/flying unit and under later blocks).
    if (this.arriving !== null) {
      const fin = Mathf.clamp(this.arrivingTimer), fout = 1 - fin;
      const alpha = Interp.pow5Out(fin);
      const scale = (1 - alpha) * 1.3 + 1;
      const cx = this.x;
      const cy = this.y + Interp.pow4In(fout) * (100 + randomSeedRange(this.id + 2, 30));
      const rotation = fout * (90 + randomSeedRange(this.id, 50));

      // Java L225-236: engine glow (Layer.effect + 0.001)
      drawZ(Layer.effect + 0.001, () => {
        Draw.color(Pal.engine);
        const rad = 0.15 + Interp.pow5Out(Mathf.slope(fin));

        Fill.light(cx, cy, 10, 25 * (rad + scale - 1),
          TMP_C1.setc(Pal.engine).aof(alpha), TMP_C2.setc(Pal.engine).aof(0));

        Draw.alpha(alpha);
        for (let i = 0; i < 4; i++) {
          drawfTri(cx, cy, 6, 40 * (rad + scale - 1), i * 90 + rotation);
        }

        Draw.color();
      });

      // Java L240-251: the pod + its drop shadow (Layer.weather - 1 / 116).
      // Shadow queued as a SIBLING (a nested drawZ would append to the tail
      // of the same flush and paint over the pod — see LaunchPayload.draw).
      const podRegion = findRegion(`${this.block.name}-pod`) ?? findRegion('advanced-launch-pad-pod');
      if (podRegion !== null) {
        const rw = podRegion.width * scale, rh = podRegion.height * scale;

        drawZ(Layer.weather - 1, () => {
          Draw.alpha(alpha);
          // Java L247: Drawf.shadow(cx, cy, size*tilesize, fin) — the SOFT
          // circle blob (not the pod silhouette) fading with fin
          drawfShadow(cx, cy, this.block.size * tilesize, fin);
          Draw.rect(podRegion, cx, cy, rw, rh, rotation);
        });

        const ox = trnsx(225, Interp.pow3In(fout) * 250);
        const oy = trnsy(225, Interp.pow3In(fout) * 250);
        drawZ(Layer.flyingUnit + 1, () => {
          Draw.color(0, 0, 0, 0.22 * alpha);
          Draw.rect(podRegion, cx + ox, cy + oy, rw, rh, rotation);
          Draw.reset();
        });
      }
    } else if (this.cooldown > 0) {
      // Java L256-262: cooldown pod overlay (block layer; soft shadow blob
      // with alpha=cooldown — Java L257 Drawf.shadow(x, y, size*tilesize, cooldown))
      const podRegion = findRegion(`${this.block.name}-pod`) ?? findRegion('advanced-launch-pad-pod');
      if (podRegion !== null) {
        drawfShadow(this.x, this.y, this.block.size * tilesize, this.cooldown);
        Draw.alpha(this.cooldown);
        Draw.mixcol(Pal.accent, 1 - this.cooldown);
        Draw.rect(podRegion, this.x, this.y);
      }
    }

    Draw.reset();
  }

  /** Java L268-270 — drawLight (no dynamic light renderer on this port). */
  drawLight(): void { /* no-op — port has no Drawf.light pass */ }

  /** Java L353-355 — drawSelect: drawItemSelection(config). */
  drawSelect(): void {
    if (this.configItem === null) return;
    const dx = this.x - (this.block.size * tilesize) / 2;
    const dy = this.y + (this.block.size * tilesize) / 2;
    const h = 24 / 4;
    const region = findRegion(this.configItem.icon());
    if (region === null) return;
    const s = h * (region.width / region.height);
    Draw.mixcol(Color.darkGray, 1);
    Draw.rect(region, dx, dy - 1, s, h);
    Draw.reset();
    Draw.rect(region, dx, dy, s, h);
  }

  /** Java L362-365 — shouldShowConfigure: accessible(). */
  shouldShowConfigure(): boolean {
    return this.accessible();
  }

  /**
   * Java L367-375 — onConfigureBuildTapped: tapping the same pad or while
   * inaccessible deselects.
   */
  onConfigureBuildTapped(other: Building): boolean {
    if (this === other || !this.accessible()) {
      this.deselect();
      return false;
    }
    return super.onConfigureBuildTapped(other);
  }

  /** Java L443-445 — acceptItem: always false. */
  acceptItem(_source: Building, _item: Item): boolean {
    return false;
  }

  /** Java L448-450 — config(). */
  config(): unknown {
    return this.configItem;
  }

  /**
   * Java L73-83 (config handlers) + L378-401 (buildConfiguration): the item
   * selection grid + the "@sectors.redirect" button. (Port: configTapped
   * opens a dialog with the same contents — module header.)
   */
  configTapped(): boolean {
    if (!this.accessible()) return false;
    buildLandingPadConfigDialog(this);
    return false;
  }

  // Java L452-481 — version 1 save state.
  version(): number {
    return 1;
  }

  write(write: Writes): void {
    write.s(this.configItem === null ? -1 : this.configItem.id);
    write.i(this.priority);
    write.f(this.cooldown);
    write.s(this.arriving === null ? -1 : this.arriving.id);
    write.f(this.arrivingTimer);
    write.f(this.liquidRemoved);
  }

  read(read: Reads, revision: number): void {
    // Java: config = TypeIO.readItem(read); priority = read.i(); cooldown = read.f();
    const configId = read.s();
    this.configItem = configId === -1 ? null : content.get<Item>(ContentType.item, configId) ?? null;
    this.priority = read.i();
    this.cooldown = read.f();
    if (revision >= 1) {
      const arrivingId = read.s();
      this.arriving = arrivingId === -1 ? null : content.get<Item>(ContentType.item, arrivingId) ?? null;
      this.arrivingTimer = read.f();
      this.liquidRemoved = read.f();
    }
  }
}

// ===========================================================================
// LandingPad config dialog — Java buildConfiguration (L378-401) + the
// config(Item.class) handler (L73-77)
// ===========================================================================

/**
 * Java LandingPad config(Item) handler (L73-77): `if(!build.accessible() ||
 * !item.isOnPlanet(state.getPlanet()) || !item.unlockedNow()) return;`
 */
function landingPadConfigure(build: LandingPadBuild, item: Item | null): void {
  if (!build.accessible()) return;
  if (item !== null) {
    if (!itemOnPlanet(item) || !contentUnlockedNow(item)) return;
  }
  build.configItem = item;
}

/** Java canRedirectExports (L403-405): sector.hasBase() && sector != current
 *  && sector.info.hasExport(config) && sector.info.destination != current. */
function sectorIdsWithExports(planet: string, item: Item): number[] {
  const out: number[] = [];
  const key = parseSectorKey(state.rules.sector);

  const ids = new Set<number>();
  for (const p of content.byType(ContentType.sector) as unknown as { planet: { name: string } | null; sector: number }[]) {
    if (p.planet !== null && p.planet.name === planet) ids.add(p.sector);
  }
  if (key !== null && key.planet === planet) ids.add(key.id);
  for (const probe of allKnownSectorIds(planet)) ids.add(probe);

  for (const id of ids) {
    if (key !== null && key.planet === planet && key.id === id) continue;
    if (!hasSectorBase(planet, id)) continue;
    if (!sectorHasExport(planet, id, item)) continue;
    const dest = sectorDestination(planet, id);
    if (dest !== null && key !== null && dest.planet === key.planet && dest.id === key.id) continue;
    out.push(id);
  }
  return out;
}

function buildLandingPadConfigDialog(build: LandingPadBuild): void {
  const dialog = new BaseDialog(bundleGet('block.landing-pad.name', 'Landing Pad'));

  // Java L380: ItemSelection.buildTable(LandingPad.this, table, content.items(),
  //   () -> config, this::configure, selectionRows, selectionColumns) — 5x4
  const group = new ButtonGroup<ImageButton>();
  group.setMinCheckCount(0);
  const cont = new Table().top();
  cont.defaults().size(40);

  const items = content.byType(ContentType.item) as Item[];
  let i = 0;
  for (const item of items) {
    if (item.hidden) continue;
    const cell = cont.button(Styles.whiteui, Styles.clearNoneTogglei, 24, () => {
      // Java L73-77 config handler (checked → configure(item), unchecked → clear)
      landingPadConfigure(build, cell.get()?.isChecked === true ? item : null);
    }).tooltip(item.localizedName);
    const button = cell.get();
    if (button != null) {
      group.add(button);
      const region = findRegion(item.icon());
      if (region != null && button.getStyle() != null) {
        button.getStyle()!.imageUp = new TextureRegionDrawable(region);
      }
      const sel = item;
      button.update(() => button.setChecked(build.configItem === sel));
    }
    if (i++ % 5 === 4) cont.row();
  }

  const pane = new ScrollPane(cont, Styles.smallPane);
  pane.setScrollingDisabled(true, false);
  dialog.cont.add(pane).maxHeight(40 * 5).growX();

  // Java L382-399: the redirect-exports row (non-fake pads only)
  if (!build.isFake()) {
    dialog.cont.row();
    dialog.cont.table((t) => {
      t.background(Styles.black6);
      const cell = t.button(Icon.downOpen, Styles.clearNonei, 40, () => {
        if (build.configItem === null || !state.isCampaign) return;
        const key = parseSectorKey(state.rules.sector);
        if (key === null) return;
        // Java L391-395: every sector exporting `config` elsewhere gets its
        // destination pointed at the CURRENT sector
        const planet = state.getPlanet();
        for (const sectorId of sectorIdsWithExports(planet, build.configItem!)) {
          setSectorDestination(planet, sectorId, { planet: key.planet, id: key.id });
        }
        // Java L396: state.getSector().info.refreshImportRates(...)
        refreshImportRates(key.planet, key.id);
      });
      cell.tooltip(bundleGet('sectors.redirect', 'Redirect exports'));
      cell.disabled(() => build.configItem === null || !state.isCampaign
        || sectorIdsWithExports(state.getPlanet(), build.configItem!) .length === 0);
    }).fillX().left();
  }

  dialog.addCloseButton();
  dialog.closeOnBack();
  dialog.show();
}

// ===========================================================================
// Accelerator — Java Accelerator.AcceleratorBuild (L119-645)
// ===========================================================================

/** Java Accelerator.init (L84-93): itemCapacity = Σ launchBlock requirements;
 *  consumeItems(launchBlock.requirements); capacities per item (L86-89). */
const acceleratorCapacities = new WeakMap<Block, Map<string, number>>();

export function initAccelerator(block: Block): void {
  const launchBlock = content.getByName<Block>(ContentType.block, st<AcceleratorStats>(block).launchBlock ?? 'core-nucleus');
  if (launchBlock === null) return;
  const capacities = new Map<string, number>();
  let capacity = 0;
  for (const stack of launchBlock.requirements) {
    capacities.set(stack.item.name, stack.amount);
    capacity += stack.amount;
  }
  block.itemCapacity = capacity;
  acceleratorCapacities.set(block, capacities);
  block.consumeItems(launchBlock.requirements.map((r) => new ItemStack(r.item, r.amount)));
}

export class AcceleratorBuild extends BehaviorBuild {
  // Java L120-126: animator state. (Java field `progress` — renamed
  // `coreProgress`: the port's Building base declares `progress()` as a METHOD
  // for the LAccess.progress logic sensor, which Java AcceleratorBuild
  // overrides at L149-151; the override below returns this field.)
  heat = 0;
  statusLerp = 0;
  coreProgress = 0;
  time = 0;
  launchHeat = 0;
  launching = false;
  launchTime = 0;

  private get accStats(): AcceleratorStats {
    return st<AcceleratorStats>(this.block);
  }

  /** Java Accelerator.launchBlock field (L51) — the core being constructed.
   *  (public: the launch animator reads it too.) */
  get launchBlock(): Block | null {
    return content.getByName<Block>(ContentType.block, this.accStats.launchBlock ?? 'core-nucleus');
  }

  private get buildDuration(): number {
    return this.accStats.buildDuration ?? 120;
  }

  private get powerBufferRequirement(): number {
    return this.accStats.powerBufferRequirement ?? 0;
  }

  // Java L129-146 — updateTile.
  updateTile(): void {
    // Java L131: heat = lerpDelta(heat, launching ? 1f : efficiency, 0.05f)
    this.heat = lerpDelta(this.heat, this.launching ? 1 : this.efficiency, 0.05);
    this.statusLerp = lerpDelta(this.statusLerp, this.power !== null ? this.power.status : 0, 0.05);

    if (!this.launching) {
      this.time += Time.delta * this.efficiency;
    } else {
      this.time = slerpDeltaLocal(this.time, 0, 0.4);
    }

    this.launchHeat = lerpDelta(this.launchHeat, this.launching ? 1 : 0, 0.1);

    // Java L142-145: if(efficiency >= 0f) progress += delta*efficiency/buildDuration
    this.coreProgress += (Time.delta * this.efficiency) / this.buildDuration;
    this.coreProgress = Math.min(this.coreProgress, 1);
  }

  /** Java L153-155 — isCoreBuilt(). */
  isCoreBuilt(): boolean {
    return this.coreProgress >= 1;
  }

  /** Java L149-151 — progress() override (logic sensor LAccess.progress). */
  progress(): number {
    return this.coreProgress;
  }

  /** Java L239-241 — canLaunch(). */
  canLaunch(): boolean {
    return this.isValid()
      && state.isCampaign
      && this.efficiency > 0
      && this.power !== null
      && this.power.graph.getBatteryStored() >= this.powerBufferRequirement - 0.00001
      && this.coreProgress >= 1
      && !this.launching;
  }

  // Java L258-290 — buildConfiguration (port: configTapped, module header).
  configTapped(): boolean {
    this.deselect();
    if (!this.canLaunch()) return false;

    // Java L289: Events.fire(Trigger.acceleratorUse) — fired when the planet
    // launch dialog opens (after the canLaunch gate passes). Counts as an
    // accelerator use for content-usage stats.
    Events.fireTrigger(Trigger.acceleratorUse);

    void (async () => {
      const mod = await import('@/game/mindustry/ui/dialogs-campaign');
      const key = parseSectorKey(state.rules.sector);
      if (key === null) return;
      mod.showPlanetLaunchDialog(key, (sector) => {
        if (!this.canLaunch() || !this.isValid()) return;
        // Java L265-271
        this.consume();
        const resources: Record<string, number> = {};
        this.items!.each((item, amount) => {
          if (amount > 0) resources[item.name] = amount;
        });
        this.items!.clear();

        if (this.power !== null) this.power.graph.useBatteries(this.powerBufferRequirement);
        this.coreProgress = 0;

        // Java L273: renderer.showLaunch(this)
        const animator = new AcceleratorLaunchAnimator(this);
        renderer.showLaunch(animator);

        // Java L275-285: Time.runTask(launchDuration() - 6f, ...) — the
        // destination loads just before the cutscene ends (game-time task:
        // Time.clear() on world reset drops it, like Java's entity task).
        Time.run(animator.launchDuration() - 6, () => {
          // unlock right before launch (Java L277-279)
          this.launching = false;
          const planet = content.getByName<Planet>(ContentType.planet, sector.planet);
          for (const name of planet?.unlockedOnLand ?? []) {
            const c = resolveContent(name);
            if (c !== null) unlockContent(c);
          }

          // Java L280-282: universe.clearLoadoutInfo() IS called before the
          // updates (clear → updateLaunchResources → updateLoadout, Universe.java
          // L99-127); the port's updateLaunchResources/updateLoadout overwrite
          // the same settings keys, so the clear is implicit — net state identical.
          updateLaunchResources(resources);
          updateLoadout(this.launchBlock?.name ?? 'core-nucleus');

          // Java L284: control.playSector(sector) — web equivalent
          void mod.playSectorFromAccelerator(sector);
        });
      });
    })();
    return false;
  }

  // Java L293-295 — getMaximumAccepted.
  getMaximumAccepted(item: Item): number {
    const capacities = acceleratorCapacities.get(this.block);
    const cap = capacities?.get(item.name) ?? 0;
    return cap + (this.isCoreBuilt() ? (this.launchBlock?.itemCapacity ?? 0) : 0);
  }

  // Java L298-300 — acceptItem.
  acceptItem(_source: Building, item: Item): boolean {
    return this.items!.get(item) < this.getMaximumAccepted(item);
  }

  // Java L158-232 — draw: corner arrows + rotating rings + the constructed core.
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    const arrowRegion = findRegion('launch-arrow');
    const chargeDuration = this.accStats.chargeDuration ?? 220;

    // Java L161-169: the 4×4 corner arrows (absin shade)
    for (let l = 0; l < 4; l++) {
      const length = 7 + l * 5;
      Draw.colorLerp(TMP_C1.setc(Pal.darkMetal).lerp(this.team.color, this.statusLerp), Pal.darkMetal,
        Mathf.absin(Time.time + l * 50, 10, 1));

      for (let i = 0; i < 4; i++) {
        const rot = i * 90 + 45;
        if (arrowRegion !== null) {
          Draw.rect(arrowRegion, this.x + trnsx(rot, length), this.y + trnsy(rot, length), rot + 180);
        }
      }
    }

    // Java L171-205: the core being constructed / launching
    const launchBlock = this.launchBlock;
    if (launchBlock !== null) {
      const coreRegion = findRegion(launchBlock.name);
      if (this.launching) {
        Draw.reset();
        // Java L176-184: additive light + the core under construction
        if (coreRegion !== null) {
          Fill.light(this.x, this.y, 15, launchBlock.size * tilesize,
            TMP_C1.setc(Pal.accent).aof(this.launchTime / chargeDuration),
            TMP_C2.setc(Pal.accent).aof(0));
          Draw.rect(coreRegion, this.x, this.y);
          // Java L182-185: Draw.z(Layer.bullet) + the accent-tinted second
          // core draw at z=100 — above every block/unit. W21-B1: queued via
          // drawZ (the old inline Draw.z was a no-op, so the launch flash
          // core drew during the block pass, under all units).
          const x = this.x, y = this.y;
          const launchT = Mathf.clamp(this.launchTime / chargeDuration);
          drawZ(Layer.bullet, () => {
            Draw.mixcol(Pal.accent, launchT);
            Draw.color(1, 1, 1, Interp.pow2In(Mathf.clamp(launchT * 0.7)));
            Draw.rect(coreRegion, x, y);
            Draw.reset();
          });
        }
      } else if (coreRegion !== null) {
        // Java L186-201: shadow + the blockbuild-shader construct ghost.
        // No blockbuild shader on this port: progress-reveal sprite draw with
        // an accent tint (visual approximation, documented).
        drawfShadow(this.x, this.y, launchBlock.size * tilesize * 2 * this.coreProgress);
        // Java L188-206: Draw.draw(Layer.blockBuilding, ...) — queueZDraw so
        // the ghost flushes at Layer.groundUnit (60), the exact Java sorted
        // position of 40 (W21-B1; was layer.ts drawZ → flyingUnit/115).
        const x = this.x, y = this.y;
        const heat = this.heat;
        const coreProgress = this.coreProgress;
        const coreRegionSnapshot = coreRegion;
        queueZDraw(Layer.blockBuilding, () => {
          Draw.color(Pal.accent, heat);
          const h = coreRegionSnapshot.height * coreProgress;
          const y0 = y - coreRegionSnapshot.height / 2;
          if (h > 0.001) Draw.rect(coreRegionSnapshot, x, y0 + h / 2, coreRegionSnapshot.width, h);
          Draw.color();
          Draw.alpha(1);
        });
      }
      Draw.reset();
    }

    // Java L207-231: the rotating charge rings
    if (this.heat < 0.0001) return;

    const rad = (this.block.size * tilesize) / 2 * 0.74 * Mathf.lerp(1, 1.3, this.launchHeat);
    const scl = 2;

    // Java L212-231: the rotating charge rings at Draw.z(Layer.bullet -
    // 0.0001f) = 99.9999 — above every block/turret/ground unit/darkness,
    // just under the bullets. W21-B1: queued via queueZDraw; the renderer's
    // flushStaticZ(Layer.bullet + 0.01) runs it right before the bullets
    // pass — the exact Java sorted position (was drawn inline during the
    // block pass, under all units).
    const x = this.x, y = this.y;
    const heat = this.heat;
    const launchHeat = this.launchHeat;
    const time = this.time;
    const teamColor = this.team.color;
    queueZDraw(Layer.bullet - 0.0001, () => {
      Draw.z(Layer.bullet - 0.0001);
      Lines.stroke(1.75 * heat, Pal.accent);
      Lines.squareRot(x, y, rad * 1.22, Mathf.lerp(45, 0, launchHeat));

      // TODO(Java): lock time when launching (Java L216 note)
      Lines.stroke(3 * heat, Pal.accent);
      Lines.squareRot(x, y, rad * Mathf.lerp(1, 1.3, launchHeat), 45 + time / scl);
      Lines.squareRot(x, y, rad * Mathf.lerp(1, 1.8, launchHeat), Mathf.lerp(45, 0, launchHeat) - time / scl);

      Draw.color(teamColor);
      Draw.alpha(Mathf.clamp(heat * 3));

      for (let i = 0; i < 4; i++) {
        const rot = i * 90 + 45 + (-time / 3) % 360;
        const length = 26 * heat * Mathf.lerp(1, 1.5, launchHeat);
        if (arrowRegion !== null) {
          Draw.rect(arrowRegion, x + trnsx(rot, length), y + trnsy(rot, length), rot + 180);
        }
      }

      Draw.reset();
    });
  }

  /** Java L235-237 — drawLight (no dynamic light renderer on this port). */
  drawLight(): void { /* no-op */ }

  // Java L302-320 — version 1 save state (progress).
  version(): number {
    return 1;
  }

  write(write: Writes): void {
    write.f(this.coreProgress);
  }

  read(read: Reads, revision: number): void {
    if (revision >= 1) {
      this.coreProgress = read.f();
    }
  }
}

/** Java Accelerator.launchDuration (L324-326): launchDuration + chargeDuration. */
function acceleratorLaunchDuration(stats: AcceleratorStats): number {
  return (stats.launchDuration ?? 120) + (stats.chargeDuration ?? 220);
}

// ===========================================================================
// AcceleratorLaunchAnimator — Java AcceleratorBuild launch methods (L322-643)
// ===========================================================================

/** Java CoreBlock constants reused by Accelerator.drawLanding (CoreBlock L39-64). */
const cloudScaling = 1700, cfinScl = -2, cfinOffset = 0.3, calphaFinOffset = 0.25, cloudAlpha = 0.81;
const cloudAlphas = [0, 0.5, 1, 0.1, 0, 0];
const thrusterSizes = [0, 0, 0, 0, 0.3, 1, 1, 1, 1, 1, 1, 1, 1, 0];
const accLandZoomFrom = 0.02, accLandZoomTo = 4, accChargeZoomTo = 5;

/** Java Accelerator fields (L50-66). */
const LAUNCH_LIGHTNING = 20, LIGHTNING_OFFSET = 24;
const RING_RAD_BASE = 60, RING_RAD_SPACING = 25, RING_RAD_POW = 1.6, CHARGE_RINGS = 4, CHARGE_RING_MERGE = 2, RING_SPEEDUP = 1.4;

/**
 * The Accelerator's LaunchAnimator implementation (Java AcceleratorBuild
 * implements LaunchAnimator — beginLaunch/endLaunch/updateLaunch/zoomLaunch/
 * drawLaunch). Java's drawLaunchGlobalZ rings (L496-517) are folded into
 * drawLaunch: the port renderer only calls drawLaunch (renderer.ts L766-771).
 */
class AcceleratorLaunchAnimator implements LaunchAnimator {
  private cloudSeed = 0;

  constructor(private readonly build: AcceleratorBuild) {}

  private get stats(): AcceleratorStats {
    return st<AcceleratorStats>(this.build.block);
  }

  private get chargeDuration(): number {
    return this.stats.chargeDuration ?? 220;
  }

  launchDuration(): number {
    return acceleratorLaunchDuration(this.stats);
  }

  // Java L334-389 — beginLaunch(true).
  beginLaunch(launching: boolean): void {
    if (!launching) return;

    this.build.launching = true;
    Fx.coreLaunchConstruct.at(this.build.x, this.build.y, this.build.launchBlock?.size ?? 5);

    // Java L340: cloudSeed = Mathf.random(1f)
    this.cloudSeed = Math.random();
    const margin = 30;

    // Java L343-355: the fade-IN foreground image (delay → fadeIn → remove)
    fadeOverlayIn((this.launchDuration() - margin) / 60, margin / 60, 6 / 60);

    playSound('acceleratorCharge', this.build.x, this.build.y, 1, 1);
    playSound('acceleratorConstruct', this.build.x, this.build.y, 1, 1);

    // Java L359-388: charge completion — launch fx, lightning, dust rings
    Time.run(this.chargeDuration, () => {
      if (!this.build.isValid()) return;
      Fx.coreLaunchConstruct.at(this.build.x, this.build.y, this.build.launchBlock?.size ?? 5);
      Fx.launchAccelerator.at(this.build.x, this.build.y);
      Effect.shake(10, 14, this.build.x, this.build.y);
      playSound('acceleratorLaunch', this.build.x, this.build.y, 1, 1);

      // Java L365-368: lightning bolts (visual-only on this port — documented)
      for (let i = 0; i < LAUNCH_LIGHTNING; i++) {
        createLightning(this.build.x, this.build.y, a2());
      }

      // Java L370-387: radial coreLandDust rings
      const spacing = 12;
      for (let i = 0; i < 13; i++) {
        const fi = i;
        Time.run(i * 2, () => {
          if (!this.build.isValid()) return;
          const radius = this.build.block.size / 2 + 1 + spacing * fi;
          const rays = Math.ceil((radius * Math.PI * 2) / 6);
          for (let r = 0; r < rays; r++) {
            if (Math.random() < 0.7 - fi * 0.02) {
              const angle = (r * 360) / rays;
              const ox = trnsx(angle, radius), oy = trnsy(angle, radius);
              const t = world.tileWorld(this.build.x + ox, this.build.y + oy);
              if (t != null) {
                Fx.coreLandDust.at(t.worldx(), t.worldy(), angle + randomRange(30),
                  t.floor.mapColor.cpy().mulFloat(1.7 + randomRange(0.15)));
              }
            }
          }
        });
      }
    });
  }

  // Java L391-395 — endLaunch.
  endLaunch(): void {
    this.build.launching = false;
    this.build.launchTime = 0;
  }

  // Java L397-414 — zoomLaunch.
  zoomLaunch(): number {
    const rawTime = this.launchDuration() - renderer.getLandTime();
    const shake = rawTime < this.chargeDuration ? Interp.pow10In(Mathf.clamp(rawTime / this.chargeDuration)) : 0;

    // Java L402: Core.camera.position.set(x, y).add(randomDirection * shake*2)
    renderer.camera.position.set(this.build.x + randomRange(1) * shake * 2, this.build.y + randomRange(1) * shake * 2);

    if (rawTime < this.chargeDuration) {
      const fin = rawTime / this.chargeDuration;
      return Interp.pow4In(Mathf.lerp(accLandZoomTo * Scl.scl, accChargeZoomTo * Scl.scl, fin));
    }
    const rawFin = renderer.getLandTimeIn();
    const fin = 1 - Mathf.clamp((1 - rawFin) - this.chargeDuration / this.launchDuration())
      / (1 - this.chargeDuration / this.launchDuration());
    return Interp.pow4In(Mathf.lerp(accLandZoomFrom * Scl.scl, accLandZoomTo * Scl.scl, fin));
  }

  // Java L416-433 — updateLaunch.
  updateLaunch(): void {
    const inTime = renderer.getLandTimeIn() * this.launchDuration();
    this.build.launchTime = this.launchDuration() - inTime;

    const rawFin = renderer.getLandTimeIn();
    const chargeFin = 1 - Mathf.clamp((1 - rawFin) / (this.chargeDuration / this.launchDuration()));
    const chargeFout = 1 - chargeFin;

    if (inTime > (this.stats.launchDuration ?? 120)) {
      // Java L426-431: random launch lightning (lightningLaunchChance = 0.8)
      const chance = 0.8 * Interp.pow3In(chargeFout);
      if (chance > 0 && Math.random() < Math.min(chance * Time.delta, 1)) {
        playSound(Math.random() < 0.5 ? 'acceleratorLightning1' : 'acceleratorLightning2',
          this.build.x, this.build.y, 0.85, 1 + randomRange(0.1));
        createLightning(this.build.x, this.build.y, a2());
      }
    }
  }

  // Java L436-517 — drawLaunch (+ drawLaunchGlobalZ L496-517 folded in).
  drawLaunch(): void {
    const launchBlock = this.build.launchBlock;
    if (launchBlock === null) return;

    const rawFin = renderer.getLandTimeIn();
    const rawTime = this.launchDuration() - renderer.getLandTime();
    const fin = 1 - Mathf.clamp((1 - rawFin) - this.chargeDuration / this.launchDuration())
      / (1 - this.chargeDuration / this.launchDuration());

    const chargeFin = 1 - Mathf.clamp((1 - rawFin) / (this.chargeDuration / this.launchDuration()));
    const chargeFout0 = 1 - chargeFin;

    const cameraScl = renderer.getDisplayScale();
    const fout = 1 - fin;
    const scl = (4 * Scl.scl) / cameraScl;
    const pfin = Interp.pow3Out(fin), pf = Interp.pow2In(fout);

    // Java L453-458: light trail particles
    Draw.color(Pal.lightTrail);
    drawTrailParticles(this.build.x, this.build.y, pfin, scl, pf);
    Draw.color();

    if (rawTime >= this.chargeDuration) {
      this.drawLanding(fin, scl);
    }

    Draw.color();
    Draw.mixcol(Color.white, Interp.pow5In(fout));

    // accent tint indicating that the core was just constructed
    if (renderer.isLaunching()) {
      const f = Mathf.clamp(1 - fout * 12);
      if (f > 0.001) {
        Draw.mixcol(Pal.accent, f);
      }
    }

    // Java L476-493: the cloud layer (rules.cloudColor)
    if (state.rules.cloudColor.a > 0.0001) {
      drawLaunchClouds(fin, cameraScl, this.cloudSeed);
    }

    // Java drawLaunchGlobalZ (L496-517): the charge rings
    const ringFout = Mathf.clamp(chargeFout0 - fout * 2);
    const spacing = 1 / (CHARGE_RINGS + CHARGE_RING_MERGE);
    const selectArrow = findRegion('select-arrow-small');
    for (let i = 0; i < CHARGE_RINGS; i++) {
      const cfin = Mathf.clamp((ringFout * RING_SPEEDUP - spacing * i) / (spacing * (1 + CHARGE_RING_MERGE)));
      if (cfin > 0) {
        this.drawRing(RING_RAD_BASE + RING_RAD_SPACING * Math.pow(i, RING_RAD_POW), cfin, selectArrow);
      }
    }
    Draw.reset();
  }

  /** Java drawRing (L519-556). */
  private drawRing(radius: number, fin: number, selectArrow: TextureRegion | null): void {
    Draw.z(Layer.effect);

    const fout = 1 - fin;
    const rotate = Interp.pow4In(fout) * 90;
    const rad = radius + 20 * Interp.pow4In(fout);

    Lines.stroke(3 * fin, Pal.accent);
    Draw.colorLerp(Pal.command, Pal.accent, fin);

    // handles (Java L531-539): 4 line hooks
    for (let i = 0; i < 4; i++) {
      const angle = i * 90 + 45 + rotate;
      const handleLen = 30, handleTilt = 0.8;
      Lines.beginLine();
      Lines.linePoint(this.build.x + trnsx(angle - handleLen, rad * handleTilt), this.build.y + trnsy(angle - handleLen, rad * handleTilt));
      Lines.linePoint(this.build.x + trnsx(angle, rad), this.build.y + trnsy(angle, rad));
      Lines.linePoint(this.build.x + trnsx(angle + handleLen, rad * handleTilt), this.build.y + trnsy(angle + handleLen, rad * handleTilt));
      Lines.endLineWrap(false);
    }

    // selection triangles (Java L544-549: select-arrow-small sprites)
    if (selectArrow !== null) {
      for (let i = 0; i < 4; i++) {
        const angle = i * 90 + rotate;
        Draw.rect(selectArrow, this.build.x + trnsx(angle, rad), this.build.y + trnsy(angle, rad), angle + 180 + 45);
      }
    }
    Draw.reset();
  }

  /** Java drawLanding (L558-616) — the flying core with thrusters. */
  private drawLanding(fin: number, scl: number): void {
    const launchBlock = this.build.launchBlock!;
    const rawTime = this.launchDuration() - renderer.getLandTime();
    const fout = 1 - fin;

    const useScl = rawTime < this.chargeDuration ? 1 : (4 * Scl.scl) / renderer.getDisplayScale();
    const region = findRegion(launchBlock.name);
    if (region === null) return;

    const x = this.build.x, y = this.build.y;
    const s = region.width * useScl * scl * 3.6 * Interp.pow2Out(fout);
    const rotation = Interp.pow2In(fout) * 135;
    const thrustOpen = 0.25;
    let thrusterFrame = fin >= thrustOpen ? 1 : fin / thrustOpen;
    let thrusterSize = sampleAlphas(thrusterSizes, fin);

    // when launching, thrusters stay out the entire time (Java L573-577)
    if (renderer.isLaunching()) {
      thrusterFrame = Interp.pow2Out(Mathf.clamp(fout * 13));
      thrusterSize = Interp.pow2Out(Mathf.clamp(fout * 9));
    }

    Draw.color(Pal.lightTrail);
    const circleShadow = findRegion('circle-shadow');
    if (circleShadow !== null) Draw.rect(circleShadow, x, y, s, s);

    // thruster flame (Java L586-599)
    const strength = (1 + (launchBlock.size - 3) / 2.5) * useScl * thrusterSize * (0.95 + Mathf.absin(2, 0.1));
    const offset = (launchBlock.size - 3) * 3 * useScl;

    for (let i = 0; i < 4; i++) {
      const ang = i * 90 + rotation;
      const len1 = (launchBlock.size * tilesize / 2 + 1) * useScl + strength * 2 + offset;
      Draw.color(this.build.team.color);
      Fill.circle(x + trnsx(ang, len1), y + trnsy(ang, len1), 6 * strength);

      const len2 = (launchBlock.size * tilesize / 2 + 1) * useScl + strength * 0.5 + offset;
      Draw.color(Color.white);
      Fill.circle(x + trnsx(ang, len2), y + trnsy(ang, len2), 3.5 * strength);
    }
    void thrusterFrame;

    Drawf.spinSprite(region, x, y, rotation);

    // (Java L605-607: thruster sprites at pow4In alpha — the port draws the
    // core thruster regions during the CORE landing cutscene only; the flame
    // circles above carry the visual, documented approximation)
    Draw.alpha(1);

    const teamRegion = findRegion(`${launchBlock.name}-team`);
    if (teamRegion !== null) {
      Draw.color(this.build.team.color);
      Drawf.spinSprite(teamRegion, x, y, rotation);
    }

    Draw.color();
    Draw.reset();
  }
}

/** random angle helper (Java Mathf.random(360f)). */
function a2(): number {
  return Math.random() * 360;
}

/** Java Lightning.create (Accelerator L367): visual bolt at the offset. */
function createLightning(x: number, y: number, angle: number): void {
  Fx.lightning.at(x + trnsx(angle, LIGHTNING_OFFSET), y + trnsy(angle, LIGHTNING_OFFSET), angle, Pal.accent);
}

/** Java Angles.randLenVectors(1, pfin, 100, 800*scl*pfin, cons) — trail lines. */
function drawTrailParticles(x: number, y: number, pfin: number, scl: number, pf: number): void {
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * 360 + randomSeedRange(i, 180);
    const len = (randomSeedRange(i + 50, 1) + 1) * 400 * scl * pfin;
    const ax = x + trnsx(a, len), ay = y + trnsy(a, len);
    Lines.stroke(scl * pfin * pf * 3);
    Lines.lineAngle(ax, ay, a, (pfin * 20 + 1) * scl);
  }
}

/** Java clouds draw (Accelerator L476-493, CoreBlock constants). */
function drawLaunchClouds(fin: number, cameraScl: number, cloudSeed: number): void {
  const clouds = findRegion('clouds');
  if (clouds === null) return;
  const scaling = cloudScaling;
  const sscl = Math.max(1 + Mathf.clamp(fin + cfinOffset) * cfinScl, 0) * cameraScl;
  const cam = renderer.camera;

  // Java scrolls the cloud UVs (Tmp.tr1.scroll(10*cloudSeed, 10*cloudSeed));
  // the port has no UV scroller — the same seed offsets the rect center.
  const w = cam.width * sscl, h = cam.height * sscl;
  Draw.alpha(sampleAlphas(cloudAlphas, fin + calphaFinOffset) * cloudAlpha);
  Draw.colorLerp(Color.white, state.rules.cloudColor, state.rules.cloudColor.a);
  Draw.rect(clouds, cam.position.x + cloudSeed * 10, cam.position.y + cloudSeed * 10, w, h);
  Draw.reset();
  void scaling;
}

/** arc Mathf.sample(float[], float) — windowed lerp. */
function sampleAlphas(values: number[], time: number): number {
  const t = Mathf.clamp(time);
  const pos = t * (values.length - 1);
  const cur = Math.min(Math.trunc(pos), values.length - 1);
  const next = Math.min(cur + 1, values.length - 1);
  return Mathf.lerp(values[cur]!, values[next]!, pos - cur);
}

// ===========================================================================
// fade overlay — Java Accelerator.beginLaunch L343-355 (arc Image + Actions;
// same inline-tween pattern as launchanim's FadeOverlay, whiteui tinted)
// ===========================================================================

class LaunchFadeOverlay extends Element {
  private elapsed = 0;
  private removed = false;

  constructor(
    /** seconds before the fade starts (Java Actions.delay). */
    private readonly delayS: number,
    /** fade duration in seconds (Java fadeIn, pow2In). */
    private readonly fadeS: number,
    /** seconds to hold after the fade (Java trailing delay). */
    private readonly holdS: number,
  ) {
    super();
    this.touchable = 'disabled';
    this.setFillParent(true);
    this.color.a = 0;
  }

  act(delta: number): void {
    super.act(delta);
    if (this.parent !== null) this.setSize(this.parent.width, this.parent.height);
    // Java image.update(): toFront() every frame; removed on state.isMenu()
    this.toFront();
    if (state.isMenu) {
      this.remove();
      return;
    }
    this.elapsed += delta;
    const t = this.elapsed;
    if (t < this.delayS) {
      this.color.a = 0;
    } else if (t < this.delayS + this.fadeS) {
      this.color.a = Interp.pow2In(Mathf.clamp((t - this.delayS) / this.fadeS));
    } else if (t < this.delayS + this.fadeS + this.holdS) {
      this.color.a = 1;
    } else if (!this.removed) {
      this.removed = true;
      this.remove();
    }
  }

  draw(): void {
    if (this.color.a <= 0.001) return;
    // Java `new Image()` → whiteui WHITE drawable tinted color(1,1,1,a)
    const c = Draw.getColor();
    Draw.color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
    Fill.crect(this.x, this.y, this.width, this.height);
    Draw.color(c);
  }
}

function fadeOverlayIn(delayS: number, fadeS: number, holdS: number): void {
  const scene = Core.scene;
  if (scene === null) return;
  scene.add(new LaunchFadeOverlay(delayS, fadeS, holdS));
}

// ===========================================================================
// Java LandingPad.init consumer (L88-104): ConsumeLiquid(consumeLiquid,
// consumeLiquidAmount) with update(false) and a BINARY efficiency check.
// ===========================================================================

export class ConsumeLiquidPad extends ConsumeLiquid {
  constructor(liquid: Liquid, amount: number) {
    super(liquid, amount);
    this.update = false;
  }

  /** Java L96-98: build.liquids.get(consumeLiquid) >= amount ? 1f : 0f. */
  efficiency(build: Building): number {
    return build.liquids !== null && build.liquids.get(this.liquid) >= this.amount ? 1 : 0;
  }
}

/** Attaches the pad's liquid consumer (called from content/blocks.ts). */
export function initLandingPad(block: Block): void {
  const stats = st<LandingPadStats>(block);
  const liquid = stats.consumeLiquidType ?? null;
  if (liquid === null) return;
  block.consume(new ConsumeLiquidPad(liquid, stats.consumeLiquidAmount ?? 100));
}

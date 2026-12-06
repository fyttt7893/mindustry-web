/**
 * FogControl — port of mindustry.game.FogControl.java (v159.7, 591 LOC).
 *
 * The fog-of-war DATA layer: per-team double-buffered visibility bit grids
 * (`FogData`, one bit per world tile), static (explored-ever) + dynamic
 * (currently visible) buffers, event-driven circle rasterization, and the
 * "static-fog-data" custom save chunk (RLE).
 *
 * THREADS → SYNCHRONOUS (W14-D4 G1): Java runs updateStatic/updateDynamic on
 * two daemon threads woken by notify(). The web port runs both synchronously
 * inside update() at the exact points Java notifies — the 25 FPS dynamic
 * throttle, the 1/5-per-frame building sweep and the +1-radius dynamic
 * raster quirk are all preserved (FogControl.java L23, L219-241, L420).
 *
 * Java sources:
 *   - game/FogControl.java (everything below; line cites per member)
 *   - entities/comp/UnitComp.java L61 (lastFogPos), L258 (tileX/tileY use)
 *   - core/World.java L174-175 (World.toTile = Math.round(coord / tilesize))
 *   - arc/math/Mathf.java L33-36 + L500-502 (Mathf.round)
 *   - arc/struct/Bits.java (via arc/util/struct.ts)
 *
 * Render integration (W14-FOG2, G3): FogRenderer registers itself on
 * `fogControl.fogEventHandler` (Java pushEvent forwards player-team static
 * events to renderer.fog.handleEvent, FogControl.java L168-175) and reads
 * `getDiscovered(team)` (FogRenderer.drawFog early-out + copyFromCpu).
 * First-reveal renderer work (updateShadow/minimap) goes through
 * `FogRenderHooks` (Building.updateFogVisibility, BuildingComp.java L2283-2287).
 *
 * Save integration (G6): `write`/`read`/`shouldWrite` implement the
 * SaveVersion CustomChunk contract for the "static-fog-data" chunk
 * (FogControl.java L440-512); io/saveio.ts wires them into
 * writeCustomChunks/readCustomChunks.
 */
import { Bits } from '@/game/arc/util/struct';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { state } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';
import { Events, ResetEvent, WorldLoadEvent, TileChangeEvent, TilePreChangeEvent, UnitDestroyEvent } from '@/game/mindustry/core/events';
import { world } from '@/game/mindustry/world/world';
import { BlockFlag } from '@/game/mindustry/world/block';
import type { Building } from '@/game/mindustry/world/building';
import type { Tile } from '@/game/mindustry/world/tile';

const tilesize = Vars.tilesize;

/** Java: FogControl.ww/wh (private static volatile; set on world load). */
let ww = 0;
let wh = 0;

// Java: FogControl.java L23 — `dynamicUpdateInterval = 1000 / 25` (25 FPS).
const dynamicUpdateInterval = 1000 / 25;

/**
 * arc Mathf.round(float) — (int)(value + BIG_ENOUGH_ROUND) - BIG_ENOUGH_INT
 * (arc/math/Mathf.java L33-36, L500-502); round-half-up for the positive
 * radii/coordinates used here. Local: arc/util/math.ts is lead-owned.
 */
function MathfRound(value: number): number {
  const BIG_ENOUGH_INT = 16 * 1024;
  const BIG_ENOUGH_ROUND = BIG_ENOUGH_INT + 0.5;
  return Math.trunc(value + BIG_ENOUGH_ROUND) - BIG_ENOUGH_INT;
}

// ---------------------------------------------------------------------------
// FogEvent — Java @Struct FogEventStruct (FogControl.java L580-590): four
// int fields (x/y/radius/team) packed into one long. Fields are packed at
// increasing bit offsets in declaration order (StructProcess.java L115).
//
// WEB-PORT LAYOUT DEVIATION (documented): Java's 16/16/16/8 = 56 bits
// exceeds the JS float64 integer mantissa (2^53), so the field POSITIONS are
// re-ordered/shrunk to stay exact for every possible value —
//   x:16 @0, y:16 @16, team:8 @32, radius:13 @40  (53 bits total)
// The get/x()/y()/radius()/team() contract is identical to Java's struct
// (lossless round-trip; events are transient, never serialized). Radius is
// capped at 8191 instead of 65535 — no vanilla content exceeds ~60 tiles.
// ---------------------------------------------------------------------------
export const FogEvent = {
  /** Java: FogEvent.get(x, y, radius, team). */
  get(x: number, y: number, radius: number, team: number): number {
    return x + y * 65536 + team * 4294967296 + radius * 1099511627776;
  },
  /** Java: FogEvent.x(event) — low 16 bits (ToInt32 keeps low bits of big values). */
  x(event: number): number {
    return event & 0xffff;
  },
  /** Java: FogEvent.y(event) — bits 16-31. */
  y(event: number): number {
    return Math.floor(event / 65536) & 0xffff;
  },
  /** Java: FogEvent.team(event) — bits 32-39. */
  team(event: number): number {
    return Math.floor(event / 4294967296) & 0xff;
  },
  /** Java: FogEvent.radius(event) — bits 40-52. */
  radius(event: number): number {
    return Math.floor(event / 1099511627776) & 0x1fff;
  },
};

// ---------------------------------------------------------------------------
// FogData — Java: FogControl.java L560-578
// ---------------------------------------------------------------------------

/** Per-team fog buffers (Java: FogControl.FogData, L560-578). */
export class FogData {
  /** dynamic double-buffered data for dynamic (live) coverage */
  read: Bits;
  write: Bits;
  /** static map exploration fog */
  readonly staticData: Bits;

  /** last dynamic update timestamp. */
  lastDynamicMs = 0;
  /** if true, a dynamic fog update must be scheduled. */
  dynamicUpdated = true;

  constructor() {
    // Java: FogData() L571-577 — len = ww * wh
    const len = ww * wh;

    this.read = new Bits(len);
    this.write = new Bits(len);
    this.staticData = new Bits(len);
  }
}

// ---------------------------------------------------------------------------
// Renderer hooks (wired by graphics/renderer.initGL — W14-FOG2 G3 / FOG3 G4)
// ---------------------------------------------------------------------------

/**
 * Render-side hooks the data layer needs. Java calls these directly
 * (renderer.fog.handleEvent / renderer.blocks.updateShadow +
 * renderer.minimap.update); the web port keeps fogcontrol.ts free of
 * graphics imports (module cycles) and lets the renderer side wire them
 * (graphics/renderer.ts initGL: handleEvent → fogRenderer.handleEvent;
 * buildingRevealed → blockrenderer.updateShadow + minimap.update).
 */
export const FogRenderHooks = {
  /**
   * Java: pushEvent → renderer.fog.handleEvent(event) (FogControl.java
   * L172-174) — a player-team static reveal event. The FogRenderer draws a
   * 20-gon into its staticFog buffer.
   */
  handleEvent(_event: number): void {
    /* wired by graphics/renderer.ts initGL (W14-FOG2 G3) */
  },
  /**
   * Java: BuildingComp.updateFogVisibility → renderer.blocks.updateShadow +
   * renderer.minimap.update(tile) (BuildingComp.java L2283-2287). Called when
   * a building is revealed outside of camera view range.
   */
  buildingRevealed(_build: Building): void {
    /* wired by graphics/renderer.ts initGL (W14-FOG3 G4) */
  },
};

// ---------------------------------------------------------------------------
// FogControl
// ---------------------------------------------------------------------------

/** Structural view of a unit for the team sweep (TeamData.units holds real Units). */
interface FogUnit {
  x: number;
  y: number;
  lastFogPos: number;
  type: { fogRadius: number };
}

/**
 * mindustry.game.FogControl — per-team fog visibility data. Singleton
 * `fogControl` at module bottom (same export pattern as graphics/renderer).
 */
export class FogControl {
  /** indexed by team (Java: volatile FogData[] fog, L27). */
  private fog: (FogData | null)[] | null = null;

  /** Java: LongSeq staticEvents (L29). */
  private staticEvents: number[] = [];
  /** Java: dynamicEventQueue + unitEventQueue (L30). */
  private dynamicEventQueue: number[] = [];
  private unitEventQueue: number[] = [];
  /** Java: dynamicEvents (L32). */
  private dynamicEvents: number[] = [];

  /** Java: DynamicFogThread.cleared — 256 team bits, reused (L363). */
  private readonly clearedBits = new Bits(256);

  private justLoaded = false;
  private loadedStatic = false;
  private lastEntityUpdateIndex = 0;

  constructor() {
    // Java: FogControl() L41-98 event subscriptions. SaveVersion.addCustomChunk
    // ("static-fog-data", this) is wired by io/saveio.ts (G6).
    Events.on(ResetEvent, () => {
      // Java: L42-44
      this.stop();
    });

    Events.on(WorldLoadEvent, () => {
      // Java: L46-62
      this.stop();

      this.loadedStatic = false;
      this.justLoaded = true;
      ww = world.width();
      wh = world.height();

      // all old buildings have static light scheduled around them
      if (state.rules.fog && state.rules.staticFog) {
        this.pushStaticBlocks(true);
        // force draw all static stuff immediately
        this.updateStatic();

        this.loadedStatic = true;
      }
    });

    Events.on(TileChangeEvent, (event) => {
      // Java: L64-78 — a fog-radius building placed → dynamic + static events.
      const tile = event.tile as Tile | null;
      if (tile === null) return;
      const build = tile.build;
      if (
        state.rules.fog && build !== null && tile.isCenter() && !build.team.isOnlyAI() &&
        tile.block.flags.has(BlockFlag.hasFogRadius)
      ) {
        const data = this.data(tile.team());
        if (data !== null) {
          data.dynamicUpdated = true;
        }

        if (state.rules.staticFog) {
          // Java TODO: event per team?
          this.pushEvent(FogEvent.get(tile.x, tile.y, MathfRound(build.fogRadius()), build.team.id), false);
        }
      }
    });

    // on tile removed, dynamic fog goes away (Java: L81-88)
    Events.on(TilePreChangeEvent, (e) => {
      const tile = e.tile as Tile | null;
      const build = tile === null ? null : tile.build;
      if (state.rules.fog && build !== null && !build.team.isOnlyAI() && tile!.block.flags.has(BlockFlag.hasFogRadius)) {
        const data = this.data(tile!.team());
        if (data !== null) {
          data.dynamicUpdated = true;
        }
      }
    });

    // unit dead -> fog updates (Java: L91-95)
    Events.on(UnitDestroyEvent, (e) => {
      if (state.rules.fog && this.fog !== null && this.fog[e.unit.team.id] != null) {
        this.fog[e.unit.team.id]!.dynamicUpdated = true;
      }
    });
  }

  // -------------------------------------------------------------------
  // queries (Java: L100-131)
  // -------------------------------------------------------------------

  /** Java: getDiscovered(team) L100-102 — the team's static (explored) bits. */
  getDiscovered(team: Team): Bits | null {
    return this.fog === null || this.fog[team.id] === null ? null : this.fog[team.id]!.staticData;
  }

  /** Java: isDiscovered(team, x, y) L104-111 — static-fog tile query. */
  isDiscovered(team: Team | null, x: number, y: number): boolean {
    // Java: L105 — !staticFog || !fog || team == null || team.isAI() → true
    if (!state.rules.staticFog || !state.rules.fog || team === null || team.isAI()) return true;

    const data = this.getDiscovered(team);
    if (data === null) return false;
    if (x < 0 || y < 0 || x >= ww || y >= wh) return false;
    return data.get(x + y * ww);
  }

  /** Java: isVisible(team, x, y) L113-115 — world-unit coords. */
  isVisible(team: Team | null, x: number, y: number): boolean {
    // Java: World.toTile (World.java L174-175) = Math.round(coord / tilesize)
    return this.isVisibleTile(team, Math.round(x / tilesize), Math.round(y / tilesize));
  }

  /** Java: isVisibleTile(team, x, y) L117-123 — currently-visible tile query. */
  isVisibleTile(team: Team | null, x: number, y: number): boolean {
    if (!state.rules.fog || team === null || team.isAI()) return true;

    const data = this.data(team);
    if (data === null) return false;
    return data.read.get(Mathf.clamp(x, 0, ww - 1) + Mathf.clamp(y, 0, wh - 1) * ww);
  }

  /** Java: resetFog() L125-127. */
  resetFog(): void {
    this.fog = null;
  }

  /** Web-port entry point (mission contract): full reset (Java stop(), L133-148). */
  reset(): void {
    this.stop();
  }

  /** Java: data(team) L129-131. */
  data(team: Team): FogData | null {
    return this.fog === null || this.fog[team.id] === null ? null : this.fog[team.id];
  }

  /** Java: stop() L133-148 (ResetEvent; threads dropped in the sync port). */
  stop(): void {
    this.lastEntityUpdateIndex = 0;
    this.fog = null;
    this.staticEvents.length = 0;
    this.dynamicEvents.length = 0;
  }

  // -------------------------------------------------------------------
  // static events (Java: L150-175)
  // -------------------------------------------------------------------

  /**
   * Java: pushStaticBlocks(initial) L151-165 — schedule static reveal for
   * every hasFogRadius building on the map.
   * @param initial whether this is the initial update; if true, does not update renderer
   */
  pushStaticBlocks(initial: boolean): void {
    // Java: L152
    if (this.fog === null) this.fog = new Array<FogData | null>(256).fill(null);

    for (const build of world.builds()) {
      if (build.block !== null && build.block.flags.has(BlockFlag.hasFogRadius)) {
        if (this.fog[build.team.id] === null) {
          this.fog[build.team.id] = new FogData();
        }

        this.pushEvent(FogEvent.get(build.tile!.x, build.tile!.y, MathfRound(build.fogRadius()), build.team.id), initial);
      }
    }
  }

  /**
   * Java: pushEvent(event, skipRender) L168-175.
   * @param skipRender whether the event is passed to the fog renderer
   */
  pushEvent(event: number, skipRender: boolean): void {
    if (!state.rules.staticFog) return;

    this.staticEvents.push(event);
    if (!skipRender && !Vars.headless && FogEvent.team(event) === Vars.player.team.id) {
      FogRenderHooks.handleEvent(event);
    }
  }

  // -------------------------------------------------------------------
  // force update (Java: L177-187) — Radar/Turret fogRadius changes
  // -------------------------------------------------------------------

  forceUpdate(team: Team, build: Building): void {
    if (state.rules.fog && this.fog !== null && this.fog[team.id] != null) {
      this.fog[team.id]!.dynamicUpdated = true;

      if (state.rules.staticFog) {
        this.pushEvent(FogEvent.get(build.tile!.x, build.tile!.y, MathfRound(build.fogRadius()), build.team.id), false);
      }
    }
  }

  // -------------------------------------------------------------------
  // main update (Java: L189-316; called from Logic.update, Logic.java L525-527)
  // -------------------------------------------------------------------

  update(): void {
    if (this.fog === null) {
      // Java: L190-192
      this.fog = new Array<FogData | null>(256).fill(null);
    }

    // force update static (Java: L194-199)
    if (state.rules.staticFog && !this.loadedStatic) {
      this.pushStaticBlocks(false);
      this.updateStatic();
      this.loadedStatic = true;
    }

    // Java: L201-213 — thread starts. Sync port: nothing to start.

    // clear to prepare for queuing fog radius from units and buildings
    // (Java: L216)
    this.dynamicEventQueue.length = 0;

    // update fog visibility manually (Java: L219-241) — 1/5 of the building
    // list per frame. Groups.build → world.builds().
    if (state.rules.fog && !Vars.headless && world.builds().length > 0) {
      const size = world.builds().length;
      const chunkSize = 5; // fraction of entity list to iterate each frame
      const chunks = Math.min(chunkSize, size);

      const iterated = Math.max(1, Math.trunc(size / chunks));
      let steps = 0;
      let i = this.lastEntityUpdateIndex % size;

      while (steps < iterated) {
        world.builds()[i]!.updateFogVisibility();

        steps++;

        i++;

        if (i >= size) {
          i = 0;
        }
      }

      this.lastEntityUpdateIndex = i;
    }

    for (const team of state.teams.present) {
      // AI teams do not have fog (Java: L244-245)
      if (!team.team.isOnlyAI()) {
        // separate for each team (Java: L247)
        this.unitEventQueue.length = 0;

        let data = this.fog[team.team.id];

        if (data === null || data === undefined) {
          data = this.fog[team.team.id] = new FogData();
        }

        // Java: L256-270 — unit events; lastFogPos change → static event +
        // dynamicUpdated. (TODO slow? — Java comment.)
        for (const unit of team.units as unknown as FogUnit[]) {
          // Java L258: unit.tileX()/tileY() = World.toTile
          const tx = Math.round(unit.x / tilesize);
          const ty = Math.round(unit.y / tilesize);
          const pos = tx + ty * ww;
          if (unit.type.fogRadius <= 0) continue;
          const event = FogEvent.get(tx, ty, Math.trunc(unit.type.fogRadius), team.team.id);

          // always update the dynamic events, but only *flush* the results
          // when necessary? (Java comment L262)
          this.unitEventQueue.push(event);

          if (unit.lastFogPos !== pos) {
            this.pushEvent(event, false);
            unit.lastFogPos = pos;
            data.dynamicUpdated = true;
          }
        }

        // if it's time for an update, flush *everything* onto the update
        // queue (Java: L273-285) — 25 FPS throttle.
        if (data.dynamicUpdated && Time.timeSinceMillis(data.lastDynamicMs) > dynamicUpdateInterval) {
          data.dynamicUpdated = false;
          data.lastDynamicMs = Time.millis();

          // add building updates — Java L279-281:
          // indexer.getFlagged(team, BlockFlag.hasFogRadius)
          for (const build of state.teams.get(team.team).buildings as Building[]) {
            if (build != null && build.block != null && build.block.flags.has(BlockFlag.hasFogRadius)) {
              this.dynamicEventQueue.push(FogEvent.get(build.tile!.x, build.tile!.y, MathfRound(build.fogRadius()), build.team.id));
            }
          }

          // add unit updates (Java: L283-284)
          for (const event of this.unitEventQueue) {
            this.dynamicEventQueue.push(event);
          }
        }
      }
    }

    if (this.dynamicEventQueue.length > 0) {
      // flush unit events over when something happens (Java: L289-295)
      this.dynamicEvents.length = 0;
      for (const event of this.dynamicEventQueue) {
        this.dynamicEvents.push(event);
      }
      this.dynamicEventQueue.length = 0;

      // force update so visibility doesn't have a pop-in (Java: L297-301)
      if (this.justLoaded) {
        this.updateDynamic(new Bits(256));
        this.justLoaded = false;
      }

      // Java: L303-308 — notify the dynamic thread; sync port runs it here.
      this.updateDynamic(this.clearedBits);
    }

    // wake up, it's time to draw some circles (Java: L310-315) — notify the
    // static thread; sync port runs updateStatic here.
    if (state.rules.staticFog && this.staticEvents.length > 0) {
      this.updateStatic();
    }
  }

  // -------------------------------------------------------------------
  // static raster (Java: updateStatic L345-360)
  // -------------------------------------------------------------------

  updateStatic(): void {
    // Java: L349-358 — apply every queued event into the team's staticData.
    const size = this.staticEvents.length;
    for (let i = 0; i < size; i++) {
      const event = this.staticEvents[i]!;
      const x = FogEvent.x(event), y = FogEvent.y(event), rad = FogEvent.radius(event), team = FogEvent.team(event);
      const data = this.fog !== null ? this.fog[team] : null;
      if (data != null) {
        FogControl.circle(data.staticData, x, y, rad);
      }
    }
    this.staticEvents.length = 0;
  }

  // -------------------------------------------------------------------
  // dynamic raster (Java: updateDynamic L395-437)
  // -------------------------------------------------------------------

  updateDynamic(cleared: Bits): void {
    cleared.clear();

    // draw step (Java: L399-424)
    const size = this.dynamicEvents.length;

    for (let i = 0; i < size; i++) {
      const event = this.dynamicEvents[i]!;
      const x = FogEvent.x(event), y = FogEvent.y(event), rad = FogEvent.radius(event), team = FogEvent.team(event);

      if (rad <= 0) continue;

      const data = this.fog !== null ? this.fog[team] : null;
      if (data != null) {
        // clear the buffer, since it is being re-drawn (Java: L413-418)
        if (!cleared.get(team)) {
          cleared.set(team);

          data.write.clear();
        }

        // radius is always +1 to keep up with visuals (Java: L420)
        FogControl.circle(data.write, x, y, rad + 1);
      }
    }
    this.dynamicEvents.length = 0;

    // swap step, no need for synchronization or anything (Java: L426-436)
    for (let i = 0; i < 256; i++) {
      if (cleared.get(i)) {
        const data = this.fog !== null ? this.fog[i] : null;

        // swap buffers, flushing the data that was just drawn
        if (data != null) {
          const temp = data.read;
          data.read = data.write;
          data.write = temp;
        }
      }
    }
  }

  // -------------------------------------------------------------------
  // save chunk (Java CustomChunk: write L440-473 / read L475-507 /
  // shouldWrite L509-512) — "static-fog-data" (wired by io/saveio.ts, G6)
  // -------------------------------------------------------------------

  write(stream: Writes): void {
    // Java: L441-472 — used-team count + dims + per-team RLE static bits.
    let used = 0;
    for (let i = 0; i < 256; i++) {
      if (this.fog !== null && this.fog[i] != null) used++;
    }

    stream.b(used);
    stream.s(world.width());
    stream.s(world.height());

    for (let i = 0; i < 256; i++) {
      if (this.fog !== null && this.fog[i] != null) {
        stream.b(i);
        const data = this.fog[i]!.staticData;
        const size = ww * wh;

        let pos = 0;
        while (pos < size) {
          let consecutives = 0;
          const cur = data.get(pos);
          while (consecutives < 127 && pos < size) {
            if (cur !== data.get(pos)) {
              break;
            }

            consecutives++;
            pos++;
          }
          const mask = cur ? 0b1000_0000 : 0;
          stream.b(mask | consecutives);
        }
      }
    }
  }

  read(stream: Reads): void {
    // Java: L476-506
    if (this.fog === null) this.fog = new Array<FogData | null>(256).fill(null);

    const teams = stream.b(); // Java readUnsignedByte (port readByte is uint8)
    const w = stream.s(), h = stream.s();
    const len = w * h;

    ww = w;
    wh = h;

    for (let ti = 0; ti < teams; ti++) {
      const team = stream.b();
      this.fog[team] = new FogData();

      let pos = 0;
      const bools = this.fog[team]!.staticData;

      while (pos < len) {
        const data = stream.b();
        const sign = (data & 0b1000_0000) !== 0;
        const consec = data & 0b0111_1111;

        if (sign) {
          bools.set(pos, pos + consec);
          pos += consec;
        } else {
          pos += consec;
        }
      }
    }
  }

  shouldWrite(): boolean {
    // Java: L510-512
    return state.rules.fog && state.rules.staticFog && this.fog !== null;
  }

  // -------------------------------------------------------------------
  // rasterization (Java: circle L514-537 / hline L539-558) — midpoint
  // circle → horizontal bit-runs. VERBATIM integer math.
  // -------------------------------------------------------------------

  static circle(arr: Bits, x: number, y: number, radius: number): void {
    // Java: L515-536
    let f = 1 - radius;
    let ddFx = 1, ddFy = -2 * radius;
    let px = 0, py = radius;

    FogControl.hline(arr, x, x, y + radius);
    FogControl.hline(arr, x, x, y - radius);
    FogControl.hline(arr, x - radius, x + radius, y);

    while (px < py) {
      if (f >= 0) {
        py--;
        ddFy += 2;
        f += ddFy;
      }
      px++;
      ddFx += 2;
      f += ddFx;
      FogControl.hline(arr, x - px, x + px, y + py);
      FogControl.hline(arr, x - px, x + px, y - py);
      FogControl.hline(arr, x - py, x + py, y + px);
      FogControl.hline(arr, x - py, x + py, y - px);
    }
  }

  static hline(arr: Bits, x1: number, x2: number, y: number): void {
    // Java: L540-558
    if (y < 0 || y >= wh) return;
    let a = x1, b = x2;

    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
    }

    if (a >= ww) return;
    if (b < 0) return;

    if (a < 0) a = 0;
    if (b >= ww) b = ww - 1;
    b++;
    const off = y * ww;

    arr.set(off + a, off + b);
  }
}

/**
 * The FogControl singleton (Java: Vars.fogControl). Exported directly from
 * this module — core/vars.ts cannot statically import it (the
 * vars → fogcontrol → world → vars cycle would evaluate world.ts while
 * vars.ts is mid-initialization; world.ts L35 reads Vars.tilesize at module
 * level). Same pattern as graphics/renderer.ts's `renderer` singleton.
 */
export const fogControl = new FogControl();

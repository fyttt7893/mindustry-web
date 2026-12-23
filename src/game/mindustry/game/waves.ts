/**
 * WaveSpawner + Waves — port of mindustry.ai.WaveSpawner (v159.7) and
 * mindustry.game.Waves (the spawn-group layouts).
 *
 * SOURCES:
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/ai/WaveSpawner.java
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/game/Waves.java
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/game/SpawnGroup.java
 *     (createUnit semantics are inlined in spawnUnit — the SpawnGroup class
 *      itself lives in core/state.ts)
 *
 * DEVIATIONS (documented):
 * - Java's wave trigger lives in Logic.runWave → spawner.spawnEnemies(); this
 *   port binds `state.waveRunner` (GameState hook) at module load, so any
 *   caller of state.runWave()/state.skipWave()/state.update() spawns enemies.
 * - `Call.spawnEffect` (a remote) is executed locally: Fx.unitSpawn + delayed
 *   Fx.spawn, exactly what the client-side handler does.
 * - Attack-mode core spawns skip `core.commandPos` (not ported).
 * - `spawning` uses a local countdown instead of Time.run(121f) so it cannot
 *   be cleared by Time.clear() during world resets.
 * - When `state.rules.spawns` is empty and waves are enabled, the default
 *   `Waves.get()` layout is installed (SaveVersion.java line 197 behavior:
 *   "if(state.rules.spawns.isEmpty()) state.rules.spawns = waves.get()").
 *   A generator-provided layout (setGeneratedSpawns, see gen/generators.ts)
 *   takes precedence, because the sibling startGame() replaces the rules
 *   object after generation and would otherwise wipe it.
 */
import { Rand, Mathf, Vec2 } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { getSound } from '@/game/arc/audio/audio';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state, SpawnGroup, ItemStack } from '@/game/mindustry/core/state';
import { Events, TileOverlayChangeEvent, WorldLoadEvent, UnitSpawnEvent, WaveEvent } from '@/game/mindustry/core/events';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { Geometry } from '@/game/mindustry/world/tile';
import type { Tile } from '@/game/mindustry/world/tile';
import type { Building } from '@/game/mindustry/world/building';
import { Blocks } from '@/game/mindustry/content/blocks';
import type { UnitType } from '@/game/mindustry/content/units';
import type { Item } from '@/game/mindustry/type/types';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Angles2 } from '@/game/mindustry/entities/groups';
import type { Unit } from '@/game/mindustry/entities/unit';
import type { StatusEffect } from '@/game/mindustry/type/types';
import { Fx } from '@/game/mindustry/entities/effects';
import { Damage } from '@/game/mindustry/entities/damage';
import { assignSpawnAI } from '@/game/mindustry/ai';

const tilesize = Vars.tilesize;

/** Java WaveSpawner constants. */
const margin = 0;
const coreMargin = tilesize * 2;
const maxSteps = 30;

// ---------------------------------------------------------------------------
// Waves (mindustry.game.Waves) — spawn layouts
// ---------------------------------------------------------------------------

function group(type: string, init: (g: SpawnGroup) => void): SpawnGroup {
  const g = new SpawnGroup(type);
  init(g);
  return g;
}

/**
 * Waves.get() — the default spawn layout (exact port): dagger → crawler →
 * flare progression, pulsars/maces mid-game, bosses (scepter/reign/vela...)
 * late.
 */
export function defaultSpawns(): SpawnGroup[] {
  return [
    group('dagger', (g) => { g.end = 10; g.unitScaling = 2; g.max = 30; }),
    group('crawler', (g) => { g.begin = 4; g.end = 13; g.unitAmount = 2; g.unitScaling = 1.5; }),
    group('flare', (g) => { g.begin = 12; g.end = 16; g.unitScaling = 1; }),
    group('dagger', (g) => { g.begin = 11; g.unitScaling = 1.7; g.spacing = 2; g.max = 4; g.shieldScaling = 25; }),
    group('pulsar', (g) => { g.begin = 13; g.spacing = 3; g.unitScaling = 0.5; g.max = 25; }),
    group('mace', (g) => { g.begin = 7; g.spacing = 3; g.unitScaling = 2; g.end = 30; }),
    group('dagger', (g) => { g.begin = 12; g.unitScaling = 1; g.unitAmount = 4; g.spacing = 2; g.shieldScaling = 20; g.max = 14; }),
    group('mace', (g) => { g.begin = 28; g.spacing = 3; g.unitScaling = 1; g.end = 40; g.shieldScaling = 20; }),
    group('spiroct', (g) => { g.begin = 45; g.spacing = 3; g.unitScaling = 1; g.max = 10; g.shieldScaling = 30; g.shields = 100; g.effect = 'overdrive'; }),
    group('pulsar', (g) => { g.begin = 120; g.spacing = 2; g.unitScaling = 3; g.unitAmount = 5; g.effect = 'overdrive'; }),
    group('flare', (g) => { g.begin = 16; g.unitScaling = 1; g.spacing = 2; g.shieldScaling = 20; g.max = 20; }),
    group('quasar', (g) => { g.begin = 82; g.spacing = 3; g.unitAmount = 4; g.unitScaling = 3; g.shieldScaling = 30; g.effect = 'overdrive'; }),
    group('pulsar', (g) => { g.begin = 41; g.spacing = 5; g.unitAmount = 1; g.unitScaling = 3; g.shields = 640; g.max = 25; }),
    group('fortress', (g) => { g.begin = 40; g.spacing = 5; g.unitAmount = 2; g.unitScaling = 2; g.max = 20; g.shieldScaling = 30; }),
    group('nova', (g) => { g.begin = 35; g.spacing = 3; g.unitAmount = 4; g.effect = 'overdrive'; g.end = 60; g.items = new ItemStack('blast-compound', 60); }),
    group('dagger', (g) => { g.begin = 42; g.spacing = 3; g.unitAmount = 4; g.effect = 'overdrive'; g.end = 130; g.max = 30; g.items = new ItemStack('pyratite', 100); }),
    group('horizon', (g) => { g.begin = 40; g.unitAmount = 2; g.spacing = 2; g.unitScaling = 2; g.shieldScaling = 20; }),
    group('flare', (g) => { g.begin = 50; g.unitAmount = 4; g.unitScaling = 3; g.spacing = 5; g.shields = 100; g.shieldScaling = 10; g.effect = 'overdrive'; g.max = 20; }),
    group('zenith', (g) => { g.begin = 50; g.unitAmount = 2; g.unitScaling = 3; g.spacing = 5; g.max = 16; g.shieldScaling = 30; }),
    group('nova', (g) => { g.begin = 53; g.unitAmount = 2; g.unitScaling = 3; g.spacing = 4; g.shieldScaling = 30; }),
    group('atrax', (g) => { g.begin = 31; g.unitAmount = 4; g.unitScaling = 1; g.spacing = 3; g.shieldScaling = 10; }),
    group('scepter', (g) => { g.begin = 41; g.unitAmount = 1; g.unitScaling = 1; g.spacing = 30; g.shieldScaling = 30; }),
    group('reign', (g) => { g.begin = 81; g.unitAmount = 1; g.unitScaling = 1; g.spacing = 40; g.shieldScaling = 30; }),
    group('antumbra', (g) => { g.begin = 120; g.unitAmount = 1; g.unitScaling = 1; g.spacing = 40; g.shieldScaling = 30; }),
    group('vela', (g) => { g.begin = 100; g.unitAmount = 1; g.unitScaling = 1; g.spacing = 30; g.shieldScaling = 30; }),
    group('corvus', (g) => { g.begin = 145; g.unitAmount = 1; g.unitScaling = 1; g.spacing = 35; g.shieldScaling = 30; g.shields = 100; }),
    group('horizon', (g) => { g.begin = 90; g.unitAmount = 2; g.unitScaling = 3; g.spacing = 4; g.shields = 40; g.shieldScaling = 30; }),
    group('toxopid', (g) => { g.begin = 210; g.unitAmount = 1; g.unitScaling = 1; g.spacing = 35; g.shields = 1000; g.shieldScaling = 35; }),
  ];
}

/** rand.chance (arc Rand). */
function chance(rand: Rand, p: number): boolean {
  return rand.nextFloat() < p;
}

/** Structs.random(rand, arr) — uniform random element. */
function randomOf(rand: Rand, arr: string[][]): string[] {
  return arr[rand.nextIntBound(arr.length)];
}

/**
 * Waves.generate — procedural spawn layout for a difficulty in [0, 1] (port
 * of the Java algorithm, driven by our seeded Rand so maps are reproducible
 * from the map seed).
 *
 * Overloads mirror Java (Waves.java):
 * - generateSpawns(difficulty) — the 1-param overload (Java L258-260): applies
 *   the pow(difficulty, 1.12) power curve "to make starting sectors easier"
 *   and uses a fresh Rand;
 * - generateSpawns(difficulty, rand, ...) — the 5-param chain (Java L263+):
 *   NO power curve. Planet generators (SerpuloPlanetGenerator.java L741) call
 *   this form with the sector's raw difficulty. W20R-F1 D6c: the curve used
 *   to be (incorrectly) applied inside this path as well, double-curving
 *   every planet-generator wave table.
 */
export function generateSpawns(difficulty: number): SpawnGroup[];
export function generateSpawns(difficulty: number, rand: Rand, attack?: boolean, airOnly?: boolean, naval?: boolean): SpawnGroup[];
export function generateSpawns(difficulty: number, rand?: Rand, attack = false, airOnly = false, naval = false): SpawnGroup[] {
  if (rand === undefined) {
    // Java Waves.generate(float) — 1-param overload (L258-260): curve + new Rand().
    // The port has no unseeded Rand (Java seeds from nanoTime) — random seed.
    return generateSpawns(Math.pow(difficulty, 1.12), new Rand(BigInt(Math.floor(Math.random() * 1e9))), attack, airOnly, naval);
  }
  // (W20R-F1 D6c: the power curve used to be re-applied here, double-curving
  // every planet-generator wave table — Java's 5-param overload has no pow.)

  const speciesAll: string[][] = [
    ['dagger', 'mace', 'fortress', 'scepter', 'reign'],
    ['nova', 'pulsar', 'quasar', 'vela', 'corvus'],
    ['crawler', 'atrax', 'spiroct', 'arkyid', 'toxopid'],
    ['risso', 'minke', 'bryde', 'sei', 'omura'],
    ['retusa', 'oxynoe', 'cyerce', 'aegires', 'navanax'],
    ['flare', 'horizon', 'zenith', chance(rand, 0.5) ? 'quad' : 'antumbra', chance(rand, 0.1) ? 'quad' : 'eclipse'],
  ];

  const unit = (name: string): UnitType | null => content.getByName<UnitType>(ContentType.unit, name);

  let species = airOnly
    ? speciesAll.filter((v) => unit(v[0])?.flying === true)
    : speciesAll.slice();

  if (naval) {
    species = species.filter((v) => {
      const t = unit(v[0]);
      return t?.flying === true || t?.naval === true;
    });
  } else {
    species = species.filter((v) => unit(v[0])?.naval !== true);
  }

  const fspec = species;

  const out: SpawnGroup[] = [];

  // max reasonable wave, after which everything gets boring
  const cap = 150;

  const shieldStart = 30;
  const shieldsPerWave = 20 + difficulty * 30;
  const scaling = [1, 2, 3, 4, 5];

  const createProgression = (start: number): void => {
    // main sequence
    let curSpecies = randomOf(rand, fspec);
    let curTier = 0;

    for (let i = start; i < cap;) {
      const f = i;
      // Java: rand.random(8, 16) + (int)Mathf.lerp(5f, 0f, difficulty) + curTier * 4
      const next = (rand.nextIntBound(9) + 8) + Math.trunc(5 + (0 - 5) * difficulty) + curTier * 4;

      const shieldAmount = Math.max((i - shieldStart) * shieldsPerWave, 0);
      const space = start === 0 ? 1 : rand.nextIntBound(2) + 1; // rand.random(1, 2)
      const ctier = curTier;

      // main progression
      out.push(group(curSpecies[Math.min(curTier, curSpecies.length - 1)], (g) => {
        g.unitAmount = f === start ? 1 : Math.max(1, Math.trunc(6 / scaling[ctier]));
        g.begin = f;
        g.end = f + next >= cap ? SpawnGroup.never : f + next;
        g.max = 13;
        g.unitScaling = (difficulty < 0.4 ? rand.range(2.5, 5) : rand.range(1, 4)) * scaling[ctier];
        g.shields = shieldAmount;
        g.shieldScaling = shieldsPerWave;
        g.spacing = space;
      }));

      // extra progression that tails out, blends in
      out.push(group(curSpecies[Math.min(curTier, curSpecies.length - 1)], (g) => {
        // Java L331: unitAmount = 3 / (int)scaling[ctier] — INTEGER division,
        // 0 at tier ≥ 4 (no Math.max clamp; W20R-F1 D6a).
        g.unitAmount = Math.trunc(3 / scaling[ctier]);
        g.begin = f + next - 1;
        g.end = f + next + (rand.nextIntBound(5) + 6); // rand.random(6, 10)
        g.max = 6;
        g.unitScaling = rand.range(2, 4);
        g.spacing = rand.nextIntBound(3) + 2; // rand.random(2, 4)
        g.shields = shieldAmount / 2;
        g.shieldScaling = shieldsPerWave;
      }));

      i += next + 1;
      if (curTier < 3 || (chance(rand, 0.05) && difficulty > 0.8)) {
        curTier++;
      }

      // do not spawn bosses
      curTier = Math.min(curTier, 3);

      // small chance to switch species
      if (chance(rand, 0.3)) {
        curSpecies = randomOf(rand, fspec);
      }
    }
  };

  createProgression(0);

  // Java L358: step = 5 + rand.random(5) — arc Rand.random(int) = nextInt(max+1)
  // (Rand.java L199-201), so the range is [5, 10] (W20R-F1 D6b).
  let step = 5 + rand.nextIntBound(6);

  while (step <= cap) {
    createProgression(step);
    // Java: step += (int)(rand.random(15, 30) * Mathf.lerp(1f, 0.5f, difficulty))
    step += Math.trunc(rand.range(15, 30) * (1 - 0.5 * difficulty));
  }

  const bossWave = Math.trunc(rand.range(50, 70) * (1 - 0.5 * difficulty));
  const bossSpacing = Math.max(1, Math.trunc(rand.range(25, 40) * (1 - 0.5 * difficulty)));

  const bossTier = difficulty < 0.6 ? 3 : 4;

  // main boss progression
  out.push(group(randomOf(rand, species)[bossTier], (g) => {
    g.unitAmount = 1;
    g.begin = bossWave;
    g.spacing = bossSpacing;
    g.end = SpawnGroup.never;
    g.max = 16;
    g.unitScaling = bossSpacing;
    g.shieldScaling = shieldsPerWave;
    g.effect = 'boss';
  }));

  // alt boss progression
  out.push(group(randomOf(rand, species)[bossTier], (g) => {
    g.unitAmount = 1;
    g.begin = bossWave + (rand.nextIntBound(3) + 3) * bossSpacing; // rand.random(3, 5)
    g.spacing = bossSpacing;
    g.end = SpawnGroup.never;
    g.max = 16;
    g.unitScaling = bossSpacing;
    g.shieldScaling = shieldsPerWave;
    g.effect = 'boss';
  }));

  const finalBossStart = 120 + rand.nextIntBound(30);

  // final boss waves
  out.push(group(randomOf(rand, species)[bossTier], (g) => {
    g.unitAmount = 1;
    g.begin = finalBossStart;
    g.spacing = Math.max(1, Math.trunc(bossSpacing / 2));
    g.end = SpawnGroup.never;
    g.unitScaling = bossSpacing;
    g.shields = 500;
    g.shieldScaling = shieldsPerWave * 4;
    g.effect = 'boss';
  }));

  // final boss waves (alt)
  out.push(group(randomOf(rand, species)[bossTier], (g) => {
    g.unitAmount = 1;
    g.begin = finalBossStart + 15;
    g.spacing = Math.max(1, Math.trunc(bossSpacing / 2));
    g.end = SpawnGroup.never;
    g.unitScaling = bossSpacing;
    g.shields = 500;
    g.shieldScaling = shieldsPerWave * 4;
    g.effect = 'boss';
  }));

  // add megas to heal the base
  if (attack && difficulty >= 0.5) {
    // Java: rand.random(1, 3 + (int)(difficulty*2))
    const amount = rand.nextIntBound(Math.max(1, 3 + Math.trunc(difficulty * 2))) + 1;

    for (let i = 0; i < amount; i++) {
      const wave = rand.nextIntBound(18) + 3; // rand.random(3, 20)
      out.push(group('mega', (g) => {
        g.unitAmount = 1;
        g.begin = wave;
        g.end = wave;
        g.max = 16;
      }));
    }
  }

  // shift back waves on higher difficulty for a harder start
  const shift = Math.max(Math.trunc(difficulty * 14 - 5), 0);

  for (const g of out) {
    g.begin -= shift;
    g.end -= shift;
  }

  return out;
}

// ---------------------------------------------------------------------------
// generated-spawn stash (see module header note)
// ---------------------------------------------------------------------------

let generatedSpawns: SpawnGroup[] | null = null;

/**
 * Registers a generator-produced spawn layout (gen/generators.ts). Used when a
 * fresh rules object would otherwise wipe `rules.spawns` (sibling startGame
 * replaces state.rules after world generation).
 */
export function setGeneratedSpawns(groups: SpawnGroup[] | null): void {
  generatedSpawns = groups;
}

/** Installs default/generated spawns when the rules have none (SaveVersion behavior). */
function ensureSpawns(): void {
  if (!state.rules.waves) return;
  if (state.rules.spawns.length > 0) return;
  state.rules.spawns = generatedSpawns !== null ? generatedSpawns.slice() : defaultSpawns();
}

// ---------------------------------------------------------------------------
// WaveSpawner
// ---------------------------------------------------------------------------

interface GroundSpawnCons {
  (x: number, y: number, shockwave: boolean): void;
}

interface FlyerSpawnCons {
  (x: number, y: number): void;
}

class WaveSpawnerImpl {
  /** Java private members (kept public here for introspection/tests). */
  readonly tmp = new Vec2();
  spawns: Tile[] = [];
  spawning = false;
  any = false;
  firstSpawn: Tile | null = null;

  /** countdown for the `spawning` window (Java Time.run(121f)). */
  private spawnTimer = 0;

  constructor() {
    Events.on(WorldLoadEvent, () => this.reset());

    Events.on(TileOverlayChangeEvent, (e) => {
      if (e.previous === Blocks.spawn) {
        const idx = this.spawns.indexOf(e.tile as Tile);
        if (idx !== -1) this.spawns.splice(idx, 1);
      }
      if (e.overlay === Blocks.spawn) {
        this.spawns.push(e.tile as Tile);
      }
    });
  }

  /** Java getFirstSpawn. */
  getFirstSpawn(): Tile | null {
    this.firstSpawn = null;
    this.eachGroundSpawn2((cx, cy) => {
      this.firstSpawn = world.tile(cx, cy);
    });
    return this.firstSpawn;
  }

  countSpawns(): number {
    return this.spawns.length;
  }

  getSpawns(): Tile[] {
    return this.spawns;
  }

  /** @return true if the given position of a non-wave-team unit is near a ground spawn point. */
  playerNear(x: number, y: number, team: { id: number }): boolean {
    return state.hasSpawns() && this.spawns.some((g) =>
      Mathf.dst(g.x * tilesize, g.y * tilesize, x, y) < state.rules.dropZoneRadius &&
      team.id !== state.rules.waveTeam.id);
  }

  // -- spawning (Logic.runWave target) --------------------------------------

  /** Logic.runWave → spawner.spawnEnemies(). */
  spawnEnemies(): void {
    this.spawning = true;
    this.spawnTimer = 121;

    ensureSpawns();

    this.eachGroundSpawn(-1, (spawnX, spawnY, doShockwave) => {
      if (doShockwave) {
        this.doShockwave(spawnX, spawnY);
      }
    });

    for (const g of state.rules.spawns) {
      if (g.type == null) continue;

      let spawned = g.getSpawned(state.wave - 1);
      if (spawned === 0) continue;

      // Java WaveSpawner.java L76-82: campaign waves scale by the planet
      // difficulty enemySpawn multiplier (boss squads floor, others round)
      // — W12-A7c D7a.
      if (state.isCampaign) {
        const mult = state.campaignEnemySpawnMultiplier;
        const boss = g.effect != null && g.effect === 'boss';
        spawned = Math.max(1, boss ? Math.trunc(spawned * mult) : Math.round(spawned * mult)); // Java Mathf.round
      }

      const type = content.getByName<UnitType>(ContentType.unit, g.type);
      if (type == null) continue;

      if (type.flying) {
        const spread = margin / 1.5;

        this.eachFlyerSpawn(g.spawn, (spawnX, spawnY) => {
          for (let i = 0; i < spawned; i++) {
            // Java Mathf.range(x) = random(-x, x) — the arc port has no range()
            this.spawnUnit(g, spawnX + Mathf.random(-spread, spread), spawnY + Mathf.random(-spread, spread));
          }
        });
      } else {
        const spread = tilesize * 2;

        this.eachGroundSpawn(g.spawn, (spawnX, spawnY, _shockwave) => {
          for (let i = 0; i < spawned; i++) {
            // Tmp.v1.rnd(spread) (Vec2.java L408-411): random angle,
            // CONSTANT radius — a RING, not a disc (W12-A7c D7b).
            const ang = Math.random() * Math.PI * 2;
            this.spawnUnit(g, spawnX + Math.cos(ang) * spread, spawnY + Math.sin(ang) * spread);
          }
        });
      }
    }
  }

  /** Task contract alias. */
  spawn(): void {
    this.spawnEnemies();
  }

  /** WaveSpawner.spawnUnit + SpawnGroup.createUnit. */
  spawnUnit(g: SpawnGroup, x: number, y: number): void {
    const type = content.getByName<UnitType>(ContentType.unit, g.type);
    if (type == null) return;

    const team = g.team == null ? state.rules.waveTeam : Team.get(g.team);
    const rotation = Angles2.angle(x, y, (world.width() / 2) * tilesize, (world.height() / 2) * tilesize);

    // SpawnGroup.createUnit
    const spawned = type.spawn(team, x, y, rotation);

    if (g.effect != null) {
      const effect = content.getByName<StatusEffect>(ContentType.status, g.effect);
      if (effect != null && effect.name !== 'none') spawned.apply(effect, 999999);
    }

    if (g.items != null) {
      const it = content.getByName<Item>(ContentType.item, g.items.item);
      if (it != null) spawned.addItem(it, g.items.amount);
    }

    spawned.shield = g.getShield(state.wave - 1);

    this.spawnEffect(spawned);
  }

  /** WaveSpawner.doShockwave. */
  doShockwave(x: number, y: number): void {
    Fx.spawnShockwave.at(x, y, state.rules.dropZoneRadius);
    Damage.damage(state.rules.waveTeam, x, y, state.rules.dropZoneRadius, 99999999, true);
  }

  // -- spawn point iteration (exact Java ports) -------------------------------

  eachGroundSpawn2(cons: (x: number, y: number) => void): void {
    this.eachGroundSpawn(-1, (x, y, _shock) => cons(Math.round(x / tilesize), Math.round(y / tilesize)));
  }

  private eachGroundSpawn(filterPos: number, cons: GroundSpawnCons): void {
    if (state.hasSpawns()) {
      for (const spawn of this.spawns) {
        if (filterPos !== -1 && filterPos !== spawn.pos()) continue;

        cons(spawn.worldx(), spawn.worldy(), true);
      }
    }

    if (state.rules.wavesSpawnAtCores && state.rules.attackMode && state.teams.isActive(state.rules.waveTeam) &&
      state.teams.playerCores().length > 0) {
      const firstCore = state.teams.playerCores()[0] as Building;
      for (const core of state.rules.waveTeam.cores() as Building[]) {
        if (filterPos !== -1 && filterPos !== core.pos()) continue;
        // core.commandPos not ported — walk toward the player core instead

        this.tmp.set(firstCore.x - core.x, firstCore.y - core.y);
        const limit = coreMargin + core.block!.size * tilesize / 2 * Math.SQRT2;
        const l0 = this.tmp.len();
        if (l0 > 0) {
          this.tmp.scl(limit / l0);
        }

        let steps = 0;
        let valid = false;

        // keep moving forward until the max step amount is reached
        while (steps++ < maxSteps) {
          const tx = Math.round((core.x + this.tmp.x) / tilesize);
          const ty = Math.round((core.y + this.tmp.y) / tilesize);
          this.any = false;
          Geometry.circle(tx, ty, world.width(), world.height(), 3, (x, y) => {
            if (world.solid(x, y)) this.any = true;
          });

          // nothing is in the way, spawn it
          if (!this.any) {
            valid = true;
            break;
          }

          // make the vector longer
          const len = this.tmp.len();
          if (len === 0) break;
          this.tmp.scl((len + tilesize * 1.1) / len);
        }

        if (valid) {
          cons(core.x + this.tmp.x, core.y + this.tmp.y, false);
        }
      }
    }
  }

  private eachFlyerSpawn(filterPos: number, cons: FlyerSpawnCons): void {
    for (const tile of this.spawns) {
      if (filterPos !== -1 && filterPos !== tile.pos()) continue;

      if (!state.rules.airUseSpawns) {
        const angle = Angles2.angle(world.width() / 2, world.height() / 2, tile.x, tile.y);
        const trns = Math.max(world.width(), world.height()) * Math.SQRT2 * tilesize;
        const spawnX = Mathf.clamp((world.width() * tilesize) / 2 + Angles2.trnsx(angle, trns), -margin, world.width() * tilesize + margin);
        const spawnY = Mathf.clamp((world.height() * tilesize) / 2 + Angles2.trnsy(angle, trns), -margin, world.height() * tilesize + margin);
        cons(spawnX, spawnY);
      } else {
        cons(tile.worldx(), tile.worldy());
      }
    }

    if (state.rules.wavesSpawnAtCores && state.rules.attackMode && state.teams.isActive(state.rules.waveTeam)) {
      for (const core of state.rules.waveTeam.cores() as Building[]) {
        if (filterPos !== -1 && filterPos !== core.pos()) continue;

        cons(core.x, core.y);
      }
    }
  }

  countGroundSpawns(): number {
    let count = 0;
    this.eachGroundSpawn2(() => count++);
    return count;
  }

  countFlyerSpawns(): number {
    let count = 0;
    this.eachFlyerSpawn(-1, () => count++);
    return count;
  }

  isSpawning(): boolean {
    return this.spawning;
  }

  reset(): void {
    this.spawning = false;
    this.spawns.length = 0;

    for (const tile of world.tiles) {
      if (tile.overlay === Blocks.spawn) {
        this.spawns.push(tile);
      }
    }
  }

  /** Applies the standard wave spawn effects to a unit - invincibility, unmoving. */
  spawnEffect(unit: Unit): void {
    unit.apply(StatusEffects.unmoving, 30);
    unit.apply(StatusEffects.invincible, 60);
    // Java WaveSpawner.spawnEffect: unit.unloaded() — an EMPTY hook in v159.7
    // (UnitComp.java L110-113; W21-B2 note: the old port-only
    // `spawnedByCore = false` line was removed — wave units are never
    // core-spawned, and Unit.add's cap check exempts them anyway).
    // Java: UnitType.create → controller prov (per-type aiController; default
    // GroundAI/FlyingAI). Types with a dedicated AI (crawler/oct/quell/disrupt/
    // renale/latum/manifold — see ai/index.ts) get it; AI-team unlisted types
    // get the real GroundAI/FlyingAI via assignSpawnAI's default-prov fallback
    // (W21-B2); player-team unlisted units keep 'attack' (lazy-CommandAI).
    unit.controller = assignSpawnAI(unit) ? 'ai' : 'attack';

    Events.fire(new UnitSpawnEvent(unit));
    // Call.spawnEffect (client side)
    Fx.unitSpawn.at(unit.x, unit.y, unit.rotation);
    Time.run(30, () => Fx.spawn.at(unit.x, unit.y));
  }

  // -- per-frame (logic driver hook) -----------------------------------------

  /**
   * Called by logic.update() every tick. Handles:
   * - lazily binding the state.runWave hook (waveRunner),
   * - the `spawning` window countdown,
   * - installing default spawn layouts.
   */
  update(): void {
    // bind the runWave hook once (state.reset() does not clear it)
    if (state.waveRunner == null) {
      state.waveRunner = () => this.spawnEnemies();
    }

    if (this.spawning) {
      this.spawnTimer -= Time.delta;
      if (this.spawnTimer <= 0) this.spawning = false;
    }

    if (state.rules.waves && state.rules.spawns.length === 0) {
      ensureSpawns();
    }
  }
}

/** The WaveSpawner singleton (`Vars.spawner`). */
export const waves = new WaveSpawnerImpl();

// bind immediately so any state.runWave() call spawns enemies (module side effect)
state.waveRunner = () => waves.spawnEnemies();

/** Fires the waveSpawn announcement sound (Java: Control's WaveEvent listener). */
export function playWaveSpawnSound(): void {
  getSound('waveSpawn').play();
}

// Java Control: Events.on(WaveEvent.class, e -> Sounds.waveSpawn.play())
Events.on(WaveEvent, () => {
  playWaveSpawnSound();
});

/**
 * Java Teams.updateTeamStats L238-240 — the Groups.player pass: every player
 * is re-added to its team's TeamData.players each frame (the list was cleared
 * by Teams.updateTeamStats just before). Lives here instead of teams.ts
 * because teams.ts cannot import Vars (vars.ts imports teams.ts — cycle);
 * logic.update calls this immediately after state.teams.updateTeamStats().
 * (W20R-F1 D1: the old updateTeamUnitStats unit/boss rebuild moved into
 * Teams.updateTeamStats itself — Java's single-function structure.)
 */
export function updateTeamPlayerStats(): void {
  // Java Groups.player — singleplayer: the one local player.
  const player = Vars.player;
  if (player != null) {
    state.teams.get(player.team).players.push(player);
  }
}

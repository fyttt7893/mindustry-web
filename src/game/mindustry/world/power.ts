/**
 * Power — port of mindustry.world.modules.PowerModule +
 * mindustry.world.blocks.power.PowerGraph (v159.7), plus the small
 * arc.math.WindowedMean the graph uses.
 *
 * Production/consumption/satisfaction math is ported 1:1, including battery
 * buffering and brownout scaling. In Java each graph is updated by a
 * PowerGraphUpdater entity once per frame; here `update()` must be called by
 * the game loop (Logic wave) for each distinct graph.
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import type { Building } from './building';

// ===========================================================================
// arc.math.WindowedMean (port)
// ===========================================================================

export class WindowedMean {
  private values: number[];
  private addedValues = 0;
  private lastValue = 0;
  private meanValue = 0;
  private dirty = true;

  constructor(windowSize: number) {
    this.values = new Array<number>(windowSize).fill(0);
  }

  reset(): void {
    this.addedValues = 0;
    this.lastValue = 0;
    this.meanValue = 0;
  }

  get(index: number): number {
    return this.values[Mathf.mod(index + this.lastValue, this.values.length)];
  }

  /** @return whether the value returned will be meaningful. */
  hasEnoughData(): boolean {
    return this.addedValues >= this.values.length;
  }

  clear(): void {
    this.addedValues = 0;
    this.lastValue = 0;
    this.values.fill(0);
    this.dirty = true;
  }

  fill(value: number): void {
    this.dirty = true;
    this.values.fill(value);
    this.addedValues = this.values.length;
  }

  /** adds a new sample to this mean; the oldest value is replaced when the window is full. */
  add(value: number): void {
    if (this.addedValues < this.values.length) this.addedValues++;
    this.values[this.lastValue++] = value;
    if (this.lastValue > this.values.length - 1) this.lastValue = 0;
    this.dirty = true;
  }

  mean(): number {
    if (this.hasEnoughData()) {
      if (this.dirty) {
        let mean = 0;
        for (let i = 0; i < this.values.length; i++) mean += this.values[i];

        this.meanValue = mean / this.values.length;
        this.dirty = false;
      }
      return this.meanValue;
    }
    return 0;
  }

  /** raw mean; can be used before this window has enough data. */
  rawMean(): number {
    if (this.hasEnoughData()) {
      return this.mean();
    } else if (this.addedValues === 0) {
      return 0;
    } else {
      let sum = 0;
      for (let i = 0; i < this.lastValue; i++) {
        sum += this.values[i];
      }
      return sum / this.addedValues;
    }
  }

  oldest(): number {
    return this.addedValues < this.values.length ? this.values[0] : this.values[this.lastValue];
  }

  latest(): number {
    return this.values[this.lastValue - 1 === -1 ? this.values.length - 1 : this.lastValue - 1];
  }
}

// ===========================================================================
// world/modules/PowerModule
// ===========================================================================

export class PowerModule {
  /**
   * In case of unbuffered consumers, this is the percentage (1.0 = 100%) of
   * the demanded power which can be supplied. Blocks will work at a reduced
   * efficiency if this is not equal to 1.0.
   * In case of buffered consumers, this is the percentage of power stored in
   * relation to the maximum capacity.
   */
  public status = 0.0;
  public init = false;
  public graph: PowerGraph = new PowerGraph();
  /** linked node positions (packed Point2; Java IntSeq). */
  public links: number[] = [];

  write(write: Writes): void {
    write.s(this.links.length);
    for (let i = 0; i < this.links.length; i++) {
      write.i(this.links[i]);
    }
    write.f(this.status);
  }

  read(read: Reads): void {
    this.links.length = 0;
    const amount = read.s();
    for (let i = 0; i < amount; i++) {
      this.links.push(read.i());
    }
    this.status = read.f();
    if (Number.isNaN(this.status) || !Number.isFinite(this.status)) this.status = 0;
  }
}

// ===========================================================================
// world/blocks/power/PowerGraph
// ===========================================================================

let lastGraphID = 0;

export class PowerGraph {
  // do not modify any of these unless you know what you're doing!
  public readonly producers: Building[] = [];
  public readonly consumers: Building[] = [];
  public readonly batteries: Building[] = [];
  public readonly all: Building[] = [];

  private readonly powerBalance = new WindowedMean(60);
  private lastPowerProduced = 0;
  private lastPowerNeeded = 0;
  private lastPowerStored = 0;
  private lastScaledPowerIn = 0;
  private lastScaledPowerOut = 0;
  private lastCapacity = 0;
  /** diodes workaround for correct energy production info */
  private energyDelta = 0;

  private readonly graphID: number;

  constructor() {
    this.graphID = lastGraphID++;
    // Java creates a PowerGraphUpdater entity here; in this port the game
    // loop (Logic wave) drives update() for each distinct graph.
  }

  getID(): number {
    return this.graphID;
  }

  getLastScaledPowerIn(): number {
    return this.lastScaledPowerIn;
  }

  getLastScaledPowerOut(): number {
    return this.lastScaledPowerOut;
  }

  getLastCapacity(): number {
    return this.lastCapacity;
  }

  getPowerBalance(): number {
    return this.powerBalance.rawMean();
  }

  hasPowerBalanceSamples(): boolean {
    return this.powerBalance.hasEnoughData();
  }

  getLastPowerNeeded(): number {
    return this.lastPowerNeeded;
  }

  getLastPowerProduced(): number {
    return this.lastPowerProduced;
  }

  getLastPowerStored(): number {
    return this.lastPowerStored;
  }

  transferPower(amount: number): void {
    if (amount > 0) {
      this.chargeBatteries(amount);
    } else {
      this.useBatteries(-amount);
    }
    this.energyDelta += amount;
  }

  getSatisfaction(): number {
    if (Mathf.zero(this.lastPowerProduced)) {
      return 0;
    } else if (Mathf.zero(this.lastPowerNeeded)) {
      return 1;
    }
    return Mathf.clamp(this.lastPowerProduced / this.lastPowerNeeded, 0, 1);
  }

  getPowerProduced(): number {
    let powerProduced = 0;
    for (const producer of this.producers) {
      powerProduced += producer.getPowerProduction() * producer.delta();
    }
    return powerProduced;
  }

  getPowerNeeded(): number {
    let powerNeeded = 0;
    for (const consumer of this.consumers) {
      const consumePower = consumer.block!.consPower!;
      if (consumer.shouldConsumePower) {
        powerNeeded += consumePower.requestedPower(consumer) * consumer.delta();
      }
    }
    return powerNeeded;
  }

  getBatteryStored(): number {
    let totalAccumulator = 0;
    for (const battery of this.batteries) {
      if (battery.enabled) {
        totalAccumulator += battery.power!.status * battery.block!.consPower!.capacity;
      }
    }
    return totalAccumulator;
  }

  getBatteryCapacity(): number {
    let totalCapacity = 0;
    for (const battery of this.batteries) {
      if (battery.enabled) {
        totalCapacity += (1 - battery.power!.status) * battery.block!.consPower!.capacity;
      }
    }
    return totalCapacity;
  }

  getTotalBatteryCapacity(): number {
    let totalCapacity = 0;
    for (const battery of this.batteries) {
      if (battery.enabled) {
        totalCapacity += battery.block!.consPower!.capacity;
      }
    }
    return totalCapacity;
  }

  useBatteries(needed: number): number {
    const stored = this.getBatteryStored();
    if (Mathf.equal(stored, 0)) return 0;

    const used = Math.min(stored, needed);
    const consumedPowerPercentage = Math.min(1.0, needed / stored);
    for (const battery of this.batteries) {
      if (battery.enabled) {
        battery.power!.status *= 1 - consumedPowerPercentage;
      }
    }
    return used;
  }

  chargeBatteries(excess: number): number {
    const capacity = this.getBatteryCapacity();
    // how much of the missing in each battery % is charged
    const chargedPercent = Math.min(excess / capacity, 1);
    if (Mathf.equal(capacity, 0)) return 0;

    for (const battery of this.batteries) {
      if (battery.enabled && battery.block!.consPower!.capacity > 0) {
        battery.power!.status += (1 - battery.power!.status) * chargedPercent;
      }
    }
    return Math.min(excess, capacity);
  }

  distributePower(needed: number, produced: number, charged: boolean): void {
    // distribute even if not needed; some might require power but not use it,
    // this updates consumers
    const coverage =
      Mathf.zero(needed) && Mathf.zero(produced) && !charged && Mathf.zero(this.lastPowerStored)
        ? 0
        : Mathf.zero(needed)
          ? 1
          : Math.min(1, produced / needed);
    for (const consumer of this.consumers) {
      const cons = consumer.block!.consPower!;
      if (cons.buffered) {
        if (!Mathf.zero(cons.capacity)) {
          // add an equal percentage of power to all buffers, based on the global power coverage in this graph
          const maximumRate = cons.requestedPower(consumer) * coverage * consumer.delta();
          consumer.power!.status = Mathf.clamp(consumer.power!.status + maximumRate / cons.capacity, 0, 1);
        }
      } else {
        // valid consumers get power as usual
        if (consumer.shouldConsumePower) {
          consumer.power!.status = coverage;
        } else {
          // invalid consumers get an estimate, if they were to activate
          consumer.power!.status = Math.min(1, produced / (needed + cons.usage * consumer.delta()));
          // just in case
          if (Number.isNaN(consumer.power!.status)) {
            consumer.power!.status = 0;
          }
        }
      }
    }
  }

  update(): void {
    if (this.consumers.length > 0 && this.consumers[0].cheating()) {
      // when cheating, just set status to 1
      for (const tile of this.consumers) {
        tile.power!.status = 1;
      }

      this.lastPowerNeeded = this.lastPowerProduced = 1;
      return;
    }

    const powerNeeded = this.getPowerNeeded();
    let powerProduced = this.getPowerProduced();

    this.lastPowerNeeded = powerNeeded;
    this.lastPowerProduced = powerProduced;

    this.lastScaledPowerIn = (powerProduced + this.energyDelta) / Time.delta;
    this.lastScaledPowerOut = powerNeeded / Time.delta;
    this.lastCapacity = this.getTotalBatteryCapacity();
    this.lastPowerStored = this.getBatteryStored();

    this.powerBalance.add((this.lastPowerProduced - this.lastPowerNeeded + this.energyDelta) / Time.delta);
    this.energyDelta = 0;

    if (!(this.consumers.length === 0 && this.producers.length === 0 && this.batteries.length === 0)) {
      let charged = false;

      if (!Mathf.equal(powerNeeded, powerProduced)) {
        if (powerNeeded > powerProduced) {
          const powerBatteryUsed = this.useBatteries(powerNeeded - powerProduced);
          powerProduced += powerBatteryUsed;
          this.lastPowerProduced += powerBatteryUsed;
        } else if (powerProduced > powerNeeded) {
          charged = true;
          powerProduced -= this.chargeBatteries(powerProduced - powerNeeded);
        }
      }

      this.distributePower(powerNeeded, powerProduced, charged);
    }
  }

  addGraph(graph: PowerGraph): void {
    if (graph === this) return;

    // merge into the other graph instead.
    if (graph.all.length > this.all.length) {
      graph.addGraph(this);
      return;
    }

    // (Java removes the other graph's updater entity here.)

    for (const tile of graph.all) {
      this.add(tile);
    }
    this.checkAdd();
  }

  add(build: Building): void {
    if (build === null || build.power === null) return;

    if (build.power.graph !== this || !build.power.init) {
      // any old graph that is added here MUST be invalid
      if (build.power.graph !== null && build.power.graph !== this) {
        // (Java removes the old graph's updater entity.)
      }

      build.power.graph = this;
      build.power.init = true;
      this.all.push(build);

      if (build.block!.outputsPower && build.block!.consumesPower && !build.block!.consPower!.buffered) {
        this.producers.push(build);
        this.consumers.push(build);
      } else if (build.block!.outputsPower && build.block!.consumesPower) {
        this.batteries.push(build);
      } else if (build.block!.outputsPower) {
        this.producers.push(build);
      } else if (build.block!.consumesPower && build.block!.consPower !== null) {
        this.consumers.push(build);
      }
    }
  }

  checkAdd(): void {
    // Java: registers the PowerGraphUpdater entity — no-op here.
  }

  clear(): void {
    this.all.length = 0;
    this.producers.length = 0;
    this.consumers.length = 0;
    this.batteries.length = 0;
  }

  reflow(tile: Building): void {
    const queue: Building[] = [];
    const closedSet = new Set<number>();
    queue.push(tile);
    while (queue.length > 0) {
      const child = queue.shift()!;
      this.add(child);
      this.checkAdd();
      const out: Building[] = [];
      for (const next of child.getPowerConnections(out)) {
        if (!closedSet.has(next.pos())) {
          closedSet.add(next.pos());
          queue.push(next);
        }
      }
    }
  }

  /** Used for unit tests only. */
  removeList(build: Building): void {
    removeFromArr(this.all, build);
    removeFromArr(this.producers, build);
    removeFromArr(this.consumers, build);
    removeFromArr(this.batteries, build);
  }

  /**
   * Note that this does not actually remove the building from the graph; it
   * creates *new* graphs that contain the correct buildings. Doing this
   * invalidates the graph.
   */
  remove(tile: Building): void {
    const out1: Building[] = [];
    const out2: Building[] = [];

    // go through all the connections of this tile
    for (const other of tile.getPowerConnections(out1)) {
      // a graph has already been assigned to this tile from a previous call, skip it
      if (other.power!.graph !== this) continue;

      // create graph for this branch
      const graph = new PowerGraph();
      graph.checkAdd();
      graph.add(other);
      // add to queue for BFS
      const queue: Building[] = [];
      queue.push(other);
      while (queue.length > 0) {
        // get child from queue
        const child = queue.shift()!;
        // add it to the new branch graph
        graph.add(child);
        // go through connections
        for (const next of child.getPowerConnections(out2)) {
          // make sure it hasn't looped back, and that the new graph being
          // assigned hasn't already been assigned; also skip closed tiles
          if (next !== tile && next.power!.graph !== graph) {
            graph.add(next);
            queue.push(next);
          }
        }
      }
      // update the graph once so direct consumers without any connected producer lose their power
      graph.update();
    }

    // implied empty graph here (Java removes the updater entity)
  }

  toString(): string {
    return `PowerGraph{producers=${this.producers.length}, consumers=${this.consumers.length}, batteries=${this.batteries.length}, all=${this.all.length}, graphID=${this.graphID}}`;
  }
}

function removeFromArr(arr: Building[], build: Building): void {
  const idx = arr.indexOf(build);
  if (idx !== -1) arr.splice(idx, 1);
}

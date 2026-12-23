/**
 * Content type classes — port of mindustry.type.* for the small content lists:
 * Item, ItemStack, ItemModule, ItemSeq, Liquid (+CellLiquid), StatusEffect,
 * Weather (+ParticleWeather, RainWeather), Planet, SectorPreset.
 * Sources: mindustry/type/{Item,ItemSeq,Liquid,CellLiquid,StatusEffect,Weather,Planet,SectorPreset}.java,
 *          mindustry/type/weather/{ParticleWeather,RainWeather}.java,
 *          mindustry/world/modules/ItemModule.java, mindustry/type/ItemStack.java,
 *          mindustry/world/meta/{Attribute,Attributes,Env}.java.
 *
 * NOTE (deviation): Java's `alwaysUnlocked` lives on UnlockableContent. Our
 * core/content.ts (lead-owned) does not declare it yet, so each subclass here
 * re-declares it with the Java default `false`. If the lead hoists the field to
 * UnlockableContent these declarations become harmless duplicates.
 *
 * NOTE (deviation): Java Liquid has BOTH a nullable field `barColor` and a
 * method `barColor()`. TS cannot mix a field and method of the same name, so
 * the field keeps the name (it is save/JSON data) and the accessor is
 * `barColorOr()`.
 *
 * NOTE (icon names): icon() returns the atlas region that Java's
 * UnlockableContent.loadIcon() fallback chain resolves to for each type
 * (verified against the real sprites.aatls):
 *   item -> 'item-<name>'   liquid -> 'liquid-<name>'   status -> 'status-<name>'
 *   sector preset -> 'sector-<name>' (regions exist for all 46)
 * Weathers have no icon regions (hidden content); planets render via 3D meshes
 * (icon() keeps the contract's 'planet-<name>' key; the planet-selection dialog
 * uses the `iconName` field against the Icon registry + iconColor tint).
 */
import { Color } from '../../arc/graphics/color';
import { Rand } from '../../arc/util/math';
import { Reads, Writes } from '../../arc/util/io';
import { ContentType, UnlockableContent, content } from '../core/content';
import { Attributes, Env } from '../core/state';
import type { GameRules } from '../core/state';
import type { TechNode } from '../content/techtree';

// NOTE: Env / Attributes (mindustry.world.meta.Env, world.blocks.Attributes)
// are owned by core/state.ts (string-keyed, JSON-serializable — the shape Rules
// uses). They are re-exported here so content code can import them from one
// place. Attribute keys are plain strings ('heat', 'light', ...); the vanilla
// order is state.AttributeNames.
export { Attributes, Env };

// ---------------------------------------------------------------------------
// Item — mindustry.type.Item
// ---------------------------------------------------------------------------
export class Item extends UnlockableContent {
  color: Color;

  /** how explosive this item is. */
  explosiveness = 0;
  /** flammability above 0.3 makes this eligible for item burners. */
  flammability = 0;
  /** how radioactive this item is. */
  radioactivity = 0;
  /** how electrically potent this item is. */
  charge = 0;
  /** drill hardness of the item */
  hardness = 0;
  /** base material cost of this item, used for calculating place times. 1 cost = 1 tick of build time. */
  cost = 1;
  /** When present in build cost, a block's default health is multiplied by 1 + scaling (summed per item type). */
  healthScaling = 0;
  /** if true, this item is of the lowest priority to drills. */
  lowPriority = false;
  /** If >0, this item is animated. */
  frames = 0;
  /** Number of generated transition frames between each frame */
  transitionFrames = 0;
  /** Ticks in-between animation frames. */
  frameTime = 5;
  /** If true, this material is used by buildings. If false, incinerated in certain cores. */
  buildable = true;
  hidden = false;
  /** UnlockableContent.alwaysUnlocked (see header note). */
  alwaysUnlocked = false;

  constructor(name: string, color?: Color) {
    super(ContentType.item, name);
    this.color = color ?? new Color().setc(Color.black);
  }

  /** atlas region (loadIcon chain resolves to 'item-<name>') */
  icon(): string { return 'item-' + this.name; }

  get contentType(): ContentType { return ContentType.item; }
}

// ---------------------------------------------------------------------------
// ItemStack — mindustry.type.ItemStack
// ---------------------------------------------------------------------------
export class ItemStack {
  static readonly empty: ItemStack[] = [];

  item: Item;
  amount = 0;

  constructor(item: Item, amount = 0) {
    // Java prevents nulls by defaulting to copper; here items must be loaded already.
    this.item = item;
    this.amount = amount;
  }

  set(item: Item, amount: number): this {
    this.item = item;
    this.amount = amount;
    return this;
  }

  copy(): ItemStack { return new ItemStack(this.item, this.amount); }

  equals(other: ItemStack | null): boolean {
    return other != null && other.item === this.item && other.amount === this.amount;
  }

  compareTo(o: ItemStack): number { return this.item.id - o.item.id; }

  static mult(stacks: ItemStack[], amount: number): ItemStack[] {
    const copy = new Array<ItemStack>(stacks.length);
    for (let i = 0; i < copy.length; i++) copy[i] = new ItemStack(stacks[i].item, Math.round(stacks[i].amount * amount));
    return copy;
  }

  /** ItemStack.with(item1, amount1, item2, amount2, ...) — Java varargs (Object...). */
  static with(...items: (Item | number)[]): ItemStack[] {
    const stacks = new Array<ItemStack>(Math.floor(items.length / 2));
    for (let i = 0; i < items.length; i += 2) stacks[i / 2] = new ItemStack(items[i] as Item, items[i + 1] as number);
    return stacks;
  }

  static list(...items: (Item | number)[]): ItemStack[] { return ItemStack.with(...items); }

  static copy(stacks: ItemStack[]): ItemStack[] {
    const out = new Array<ItemStack>(stacks.length);
    for (let i = 0; i < out.length; i++) out[i] = stacks[i].copy();
    return out;
  }

  toString(): string { return `${this.item.name}: ${this.amount}`; }
}

// ---------------------------------------------------------------------------
// ItemModule — mindustry.world.modules.ItemModule
// int[] indexed by item id (content registration order). Save format:
// short count, then per entry: short itemId, int amount.
// ---------------------------------------------------------------------------
export class ItemModule {
  static readonly empty = new ItemModule();

  protected items: number[];
  total = 0;
  protected takeRotation = 0;
  /** When >= 0, add() is capped so total never exceeds it (buildings otherwise enforce caps themselves; -1 = unlimited, Java behavior). */
  capacity = -1;

  constructor() {
    this.items = new Array(content.count(ContentType.item)).fill(0);
  }

  copy(): ItemModule {
    const out = new ItemModule();
    out.setModule(this);
    return out;
  }

  /** Java set(ItemModule): copies counts + rotation from another module. */
  setModule(other: ItemModule): void {
    this.total = other.total;
    this.takeRotation = other.takeRotation;
    this.items = other.items.slice();
  }

  length(): number { return this.items.length; }

  each(cons: (item: Item, amount: number) => void): void {
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i] !== 0) cons(content.get<Item>(ContentType.item, i), this.items[i]);
    }
  }

  sum(calc: (item: Item, amount: number) => number): number {
    let sum = 0;
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i] > 0) sum += calc(content.get<Item>(ContentType.item, i), this.items[i]);
    }
    return sum;
  }

  has(item: Item): boolean;
  has(item: Item, amount: number): boolean;
  has(item: Item, amount = 1): boolean { return this.get(item) >= amount; }

  hasId(id: number): boolean { return this.items[id] > 0; }

  hasStacks(stacks: ItemStack[]): boolean {
    for (const s of stacks) if (!this.has(s.item, s.amount)) return false;
    return true;
  }

  /** True if this entity has at least one of each item in each stack. */
  hasOne(stacks: ItemStack[]): boolean {
    for (const s of stacks) if (!this.has(s.item, 1)) return false;
    return true;
  }

  hasStacksScaled(stacks: ItemStack[], multiplier: number): boolean {
    for (const s of stacks) {
      if (s.item.id >= this.items.length || !this.has(s.item, Math.round(s.amount * multiplier))) return false;
    }
    return true;
  }

  empty(): boolean { return this.total === 0; }
  any(): boolean { return this.total > 0; }

  first(): Item | null {
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i] > 0) return content.get<Item>(ContentType.item, i);
    }
    return null;
  }

  /** Takes one item in round-robin order, or null if empty. */
  take(): Item | null {
    for (let i = 0; i < this.items.length; i++) {
      let index = i + this.takeRotation;
      if (index >= this.items.length) index -= this.items.length;
      if (this.items[index] > 0) {
        this.items[index]--;
        this.total--;
        this.takeRotation = index + 1;
        return content.get<Item>(ContentType.item, index);
      }
    }
    return null;
  }

  get(item: Item): number { return this.items[item.id]; }
  getId(id: number): number { return this.items[id]; }

  set(item: Item, amount: number): void {
    this.total += amount - this.items[item.id];
    this.items[item.id] = amount;
  }

  addStacks(stacks: Iterable<ItemStack>): number {
    let remainder = 0;
    for (const s of stacks) remainder += this.add(s.item, s.amount);
    return remainder;
  }

  addModule(mod: ItemModule): number {
    let remainder = 0;
    for (let i = 0; i < mod.items.length; i++) remainder += this.addId(i, mod.items[i]);
    return remainder;
  }

  /** Adds an amount; returns the remainder NOT added (nonzero only when capacity >= 0 and full). */
  add(item: Item, amount: number): number { return this.addId(item.id, amount); }

  protected addId(id: number, amount: number): number {
    if (this.capacity >= 0 && amount > 0) {
      const room = this.capacity - this.total;
      if (room <= 0) return amount;
      const added = Math.min(amount, room);
      this.items[id] += added;
      this.total += added;
      return amount - added;
    }
    this.items[id] += amount;
    this.total += amount;
    return 0;
  }

  /** Removes up to `amount` (clamped like Java). Returns true if the FULL amount was available. */
  remove(item: Item, amount: number): boolean {
    const had = this.items[item.id];
    const taken = Math.min(amount, had);
    this.items[item.id] -= taken;
    this.total -= taken;
    return had >= amount;
  }

  removeStacks(stacks: Iterable<ItemStack>): void {
    for (const s of stacks) this.remove(s.item, s.amount);
  }

  removeStack(stack: ItemStack): void { this.remove(stack.item, stack.amount); }

  clear(): void {
    this.items.fill(0);
    this.total = 0;
  }

  checkArrayCapacity(size: number): void {
    if (this.items.length < size) {
      const next = this.items.slice();
      while (next.length < size) next.push(0);
      this.items = next;
    }
  }

  /** SaveIO chunk format (ItemModule.write). */
  write(write: Writes): void {
    let amount = 0;
    for (const v of this.items) if (v > 0) amount++;
    write.s(amount);
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i] > 0) {
        write.s(i); // item ID
        write.i(this.items[i]); // item amount
      }
    }
  }

  read(read: Reads, legacy = false): void {
    this.items.fill(0);
    // Java ItemModule.java L322/L326: `legacy ? read.ub() : read.s()` —
    // unsigned legacy ids (W26 b/ub split).
    const count = legacy ? read.ub() : read.s();
    this.total = 0;
    for (let j = 0; j < count; j++) {
      const itemid = legacy ? read.ub() : read.s();
      const itemamount = read.i();
      const item = content.get<Item>(ContentType.item, itemid);
      if (item) {
        this.items[item.id] = itemamount;
        this.total += itemamount;
      }
    }
  }

  toString(): string {
    const parts: string[] = [];
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i] !== 0) parts.push(`${content.get<Item>(ContentType.item, i).name}:${this.items[i]}`);
    }
    return `ItemModule{${parts.join(',')}}`;
  }
}

// ---------------------------------------------------------------------------
// ItemSeq — mindustry.type.ItemSeq (campaign resource totals)
// ---------------------------------------------------------------------------
export class ItemSeq {
  protected values: number[];
  total = 0;

  constructor(stacks?: ItemStack[]) {
    this.values = new Array(content.count(ContentType.item)).fill(0);
    if (stacks) for (const s of stacks) this.add(s.item, s.amount);
  }

  checkNegative(): void {
    for (let i = 0; i < this.values.length; i++) if (this.values[i] < 0) this.values[i] = 0;
  }

  copy(): ItemSeq {
    const out = new ItemSeq();
    out.total = this.total;
    out.values = this.values.slice();
    return out;
  }

  each(cons: (item: Item, amount: number) => void): void {
    for (let i = 0; i < this.values.length; i++) {
      if (this.values[i] !== 0) cons(content.get<Item>(ContentType.item, i), this.values[i]);
    }
  }

  clear(): void {
    this.total = 0;
    this.values.fill(0);
  }

  toSeq(): ItemStack[] {
    const out: ItemStack[] = [];
    for (let i = 0; i < this.values.length; i++) {
      if (this.values[i] !== 0) out.push(new ItemStack(content.get<Item>(ContentType.item, i), this.values[i]));
    }
    return out;
  }

  toArray(): ItemStack[] { return this.toSeq(); }

  min(number: number): void {
    for (const item of content.byType(ContentType.item) as Item[]) {
      this.set(item, Math.min(this.get(item), number));
    }
  }

  has(item: Item): boolean;
  has(item: Item, amount: number): boolean;
  has(itemOrSeq: Item | ItemSeq, amount?: number): boolean {
    if (itemOrSeq instanceof ItemSeq) {
      const seq = itemOrSeq;
      for (let i = 0; i < this.values.length; i++) if (seq.values[i] > this.values[i]) return false;
      return true;
    }
    return amount === undefined ? this.values[itemOrSeq.id] > 0 : this.values[itemOrSeq.id] >= amount;
  }

  get(item: Item): number { return this.values[item.id]; }

  set(item: Item, amount: number): void { this.add(item, amount - this.values[item.id]); }

  addModule(mod: ItemModule): void { mod.each((item, amount) => this.add(item, amount)); }
  addStacks(stacks: ItemStack[]): void { for (const s of stacks) this.add(s.item, s.amount); }
  addSeq(seq: ItemSeq): void { seq.each((item, amount) => this.add(item, amount)); }
  addStack(stack: ItemStack): void { this.add(stack.item, stack.amount); }
  add(item: Item): void;
  add(item: Item, amount: number): void;
  add(item: Item, amount = 1): void {
    this.values[item.id] += amount;
    this.total += amount;
  }

  removeStack(stack: ItemStack): void { this.add(stack.item, -stack.amount); }
  remove(item: Item): void;
  remove(item: Item, amount: number): void;
  remove(item: Item, amount = 1): void { this.add(item, -amount); }

  /** JSON-style map of itemName -> amount (nonzero only; Java ItemSeq.write). */
  toJson(): Record<string, number> {
    const out: Record<string, number> = {};
    this.each((item, amount) => { if (amount !== 0) out[item.name] = amount; });
    return out;
  }

  toString(): string {
    return JSON.stringify(this.toJson());
  }
}

// ---------------------------------------------------------------------------
// Liquid — mindustry.type.Liquid (+ CellLiquid)
// ---------------------------------------------------------------------------
export class Liquid extends UnlockableContent {
  static readonly animationFrames = 50;
  static animationScaleGas = 190;
  static animationScaleLiquid = 230;

  /** If true, this fluid is treated as a gas (and does not create puddles) */
  gas = false;
  /** Color used in pipes and on the ground. */
  color: Color;
  /** Color of this liquid in gas form. */
  gasColor: Color = Color.lightGray.cpy();
  /** Color used in bars. (Java also has a barColor() accessor; here: barColorOr()) */
  barColor: Color | null = null;
  /** Color used to draw lights (alpha = brightness). */
  lightColor: Color = Color.clear.cpy();
  /** 0-1, 0 is completely not flammable, 0.5+ is very flammable. */
  flammability = 0;
  /** temperature: 0.5 is 'room', 0 very cold, 1 molten hot */
  temperature = 0.5;
  /** how much heat this liquid can store. 0.4=water. */
  heatCapacity = 0.5;
  /** how thick this liquid is. 0.5=water, 1=tar. */
  viscosity = 0.5;
  /** how prone to exploding when heated. 0 = nothing, 1 = nuke */
  explosiveness = 0;
  /** whether this fluid reacts in blocks at all (e.g. slag with water) */
  blockReactive = true;
  /** if false, this liquid cannot be a coolant */
  coolant = true;
  /** if true, this liquid can move through blocks as a puddle. */
  moveThroughBlocks = false;
  /** if true, this liquid can be incinerated in the incinerator block. */
  incinerable = true;
  /** The associated status effect. */
  effect: StatusEffect | null = null;
  /** Effect shown in puddles (Fx name — entities module wires the real Effect). */
  particleEffect = 'none';
  /** Particle effect rate spacing in ticks. */
  particleSpacing = 60;
  /** Temperature at which this liquid vaporizes. */
  boilPoint = 2;
  /** If true, puddle size is capped. */
  capPuddles = true;
  /** Effect when this liquid vaporizes (Fx name). */
  vaporEffect = 'vapor';
  /** If true, this liquid is hidden in most UI. */
  hidden = false;
  /** Liquids this puddle can stay on, e.g. oil on water. */
  canStayOn = new Set<Liquid>();
  /** UnlockableContent.alwaysUnlocked (see header note). */
  alwaysUnlocked = false;

  constructor(name: string, color?: Color) {
    super(ContentType.liquid, name);
    this.color = (color ?? new Color().setc(Color.black)).cpy();
  }

  /** Java init(): gas post-processing. Idempotent — called by content boot. */
  init(): void {
    if (this.gas) {
      this.boilPoint = -1;
      this.color = this.color.cpy();
      this.color.a = 0.6;
      this.gasColor = this.color;
      if (this.barColor == null) {
        this.barColor = this.color.cpy().aof(1);
      }
    }
  }

  icon(): string { return 'liquid-' + this.name; }

  /** Rendering clock source — patched to arc Time by the boot (kept static to mirror Java Time.time). */
  static timeNow = 0;

  getAnimationFrame(): number {
    const scl = this.gas ? Liquid.animationScaleGas : Liquid.animationScaleLiquid;
    return (Math.floor(Liquid.timeNow / scl * Liquid.animationFrames) + this.id * 5) % Liquid.animationFrames;
  }

  /** Java: Attribute.heat.env() >= boilPoint — env heat passed in (rules attributes resolve it later). */
  willBoil(envHeat = 0): boolean { return envHeat >= this.boilPoint; }

  canExtinguish(): boolean { return this.flammability < 0.1 && this.temperature <= 0.5; }

  /** Java Liquid.barColor() accessor. */
  barColorOr(): Color { return this.barColor == null ? this.color : this.barColor; }

  get contentType(): ContentType { return ContentType.liquid; }
}

/** Liquid that draws cells in its puddle (mindustry.type.CellLiquid). */
export class CellLiquid extends Liquid {
  colorFrom: Color = Color.white.cpy();
  colorTo: Color = Color.white.cpy();
  cells = 6;
  spreadTarget: Liquid | null = null;
  maxSpread = 0.75;
  spreadConversion = 1.2;
  spreadDamage = 0.11;
  removeScaling = 0.25;
}

// ---------------------------------------------------------------------------
// StatusEffect — mindustry.type.StatusEffect (data + transitions)
// ---------------------------------------------------------------------------

/** Minimal unit surface used by transition handlers (the real Unit satisfies this). */
export interface TransUnit {
  x: number;
  y: number;
  team: number;
  bounds(): number;
  damage(amount: number): void;
  damagePierce(amount: number): void;
}

/** mindustry.entities.units.StatusEntry (data view used by transitions). */
export interface StatusEntryData {
  effect: StatusEffect;
  time: number;
  damageTime: number;
  set(effect: StatusEffect, time: number): void;
}

export type TransitionHandler = (unit: TransUnit, result: StatusEntryData, time: number) => void;

export class StatusEffect extends UnlockableContent {
  /** UnlockableContent.allDatabaseTabs (kept locally; see header note). */
  allDatabaseTabs = false;

  /** Damage dealt by the unit with the effect. */
  damageMultiplier = 1;
  /** Unit health multiplier. */
  healthMultiplier = 1;
  /** Unit speed multiplier. */
  speedMultiplier = 1;
  /** Unit reload multiplier. */
  reloadMultiplier = 1;
  /** Unit build speed multiplier. */
  buildSpeedMultiplier = 1;
  /** Unit drag multiplier. */
  dragMultiplier = 1;
  /** Damage dealt upon transition to an affinity. */
  transitionDamage = 0;
  /** Unit weapon(s) disabled. */
  disarm = false;
  /** Damage per frame. */
  damage = 0;
  /** Spacing (in ticks) between interval damage. <=0 to disable. */
  intervalDamageTime = 0;
  /** Damage dealt by interval damage. */
  intervalDamage = 0;
  /** If true, interval damage is armor piercing. */
  intervalDamagePierce = false;
  /** Chance of effect appearing. */
  effectChance = 0.15;
  /** Should the effect be given a parent. */
  parentizeEffect = false;
  /** If true, the effect never disappears. */
  permanent = false;
  /** If true, this effect only reacts with other effects and cannot be applied. */
  reactive = false;
  /** Special flag for the dynamic effect type with custom stats. */
  dynamic = false;
  /** Whether to show this effect in the database. */
  show = true;
  /** Tint color of effect. */
  color: Color = Color.white.cpy();
  /** Effect that happens randomly on top of the affected unit (Fx name). */
  effect = 'none';
  /** Effect displayed once when applied to a unit (Fx name). */
  applyEffect = 'none';
  /** Whether the apply effect should display even if effect is already on the unit. */
  applyExtend = false;
  /** Tint color of apply effect. */
  applyColor: Color = Color.white.cpy();
  /** Should the apply effect be given a parent. */
  parentizeApplyEffect = false;
  /** Affinity & opposite values. */
  affinities = new Set<StatusEffect>();
  opposites = new Set<StatusEffect>();
  /** Set to false to disable outline generation. */
  outline = true;

  /** Transition handler map. */
  protected transitions = new Map<StatusEffect, TransitionHandler>();
  /** Called on init (Java init(Runnable)). */
  protected initblock: (() => void) | null = null;

  constructor(name: string) {
    super(ContentType.status, name);
    this.allDatabaseTabs = true;
  }

  init(): void {
    if (this.initblock != null) this.initblock();
  }

  /** Java StatusEffect.init(Runnable). */
  setInitBlock(run: (() => void) | null): void { this.initblock = run; }

  /** atlas region (loadIcon chain resolves to 'status-<name>') */
  icon(): string { return 'status-' + this.name; }

  trans(effect: StatusEffect, handler: TransitionHandler): void {
    this.transitions.set(effect, handler);
  }

  affinity(effect: StatusEffect, handler?: TransitionHandler): void {
    this.affinities.add(effect);
    effect.affinities.add(this);
    if (handler) this.trans(effect, handler);
  }

  opposite(...effects: StatusEffect[]): void {
    for (const other of effects) {
      this.handleOpposite(other);
      other.handleOpposite(this);
    }
  }

  protected handleOpposite(other: StatusEffect): void {
    this.opposites.add(other);
    this.trans(other, (unit, result, time) => {
      result.time -= time * 0.5;
      if (result.time <= 0) {
        result.time = time;
        result.effect = other;
      }
    });
  }

  reactsWith(effect: StatusEffect): boolean { return this.transitions.has(effect); }

  /** Called when transitioning between two status effects; true if a reaction occurred. */
  applyTransition(unit: TransUnit, to: StatusEffect, entry: StatusEntryData, time: number): boolean {
    const trans = this.transitions.get(to);
    if (trans) {
      trans(unit, entry, time);
      return true;
    }
    return false;
  }

  get contentType(): ContentType { return ContentType.status; }
}

// ---------------------------------------------------------------------------
// Weather — mindustry.type.Weather (+ ParticleWeather, RainWeather)
// ---------------------------------------------------------------------------
export class Weather extends UnlockableContent {
  /** Default duration of this weather event in ticks (10f * Time.toMinutes). */
  duration = 10 * 60 * 60;
  opacityMultiplier = 1;
  attrs = new Attributes();
  /** Sound name (Sounds.* registry key), 'none' for no sound. */
  sound = 'none';
  soundVol = 0.1;
  soundVolMin = 0;
  soundVolOscMag = 0;
  soundVolOscScl = 20;
  hidden = false;

  status: StatusEffect | null = null;
  statusDuration = 60 * 2;
  statusAir = true;
  statusGround = true;

  constructor(name: string) {
    super(ContentType.weather, name);
  }

  icon(): string { return this.name; }

  get contentType(): ContentType { return ContentType.weather; }
}

/** mindustry.type.weather.ParticleWeather */
export class ParticleWeather extends Weather {
  particleRegion = 'circle-shadow';
  color: Color = Color.white.cpy();
  yspeed = -2;
  xspeed = 0.25;
  padding = 16;
  sizeMin = 2.4;
  sizeMax = 12;
  density = 1200;
  minAlpha = 1;
  maxAlpha = 1;
  force = 0;
  noiseScale = 2000;
  baseSpeed = 6.1;
  sinSclMin = 30;
  sinSclMax = 80;
  sinMagMin = 1;
  sinMagMax = 7;
  noiseColor: Color = this.color.cpy();
  drawNoise = false;
  drawParticles = true;
  useWindVector = false;
  randomParticleRotation = false;
  noiseLayers = 1;
  noiseLayerSpeedM = 1.1;
  noiseLayerAlphaM = 0.8;
  noiseLayerSclM = 0.99;
  noiseLayerColorM = 1;
  noisePath = 'noiseAlpha';
}

/** mindustry.type.weather.RainWeather */
export class RainWeather extends Weather {
  yspeed = 5;
  xspeed = 1.5;
  padding = 16;
  density = 1200;
  stroke = 0.75;
  sizeMin = 8;
  sizeMax = 40;
  splashTimeScale = 22;
  /** Splash liquid (Java default: Liquids.water). */
  liquid: Liquid | null = null;
  color: Color = new Color().setHex('7a95eaff');
}

// ---------------------------------------------------------------------------
// Vec3 (minimal — arc.math.geom.Vec3 subset used by Planet positions)
// ---------------------------------------------------------------------------
export class Vec3 {
  constructor(public x = 0, public y = 0, public z = 0) {}
  set(x: number, y: number, z: number): this { this.x = x; this.y = y; this.z = z; return this; }
  cpy(): Vec3 { return new Vec3(this.x, this.y, this.z); }
  len(): number { return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z); }
  dst(o: Vec3): number {
    const dx = o.x - this.x, dy = o.y - this.y, dz = o.z - this.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
}

/** arc.util.Mathf.randomSeed — seeded random in [min, max) using Java Rand. */
export function randomSeed(seed: number, min: number, max: number): number {
  const rand = new Rand(BigInt(Math.trunc(seed)));
  return rand.random(min, max);
}

/** CampaignRules defaults applied per planet (mindustry.type.Planet.CampaignRules subset). */
export interface CampaignRuleDefaults {
  fog?: boolean;
  hideSpawns?: boolean;
  rtsAI?: boolean;
}

/** Asteroid generator configuration (mindustry.maps.planet.AsteroidGenerator data). */
export interface AsteroidGenConfig {
  base: string;
  tint: string;
  seed: number;
  tintThresh: number;
  pieces: number;
  scale: number;
  min: number;
  max: number;
  stoneChance: number;
  iceChance: number;
  carbonChance: number;
  berylChance: number;
  ferricChance: number;
}

// ---------------------------------------------------------------------------
// Planet — mindustry.type.Planet (data subset; meshes/grids belong to render/campaign)
// ---------------------------------------------------------------------------
export class Planet extends UnlockableContent {
  /** Position in global coordinates. Updated by the Universe. */
  position = new Vec3();
  /** Default spacing between planet orbits in world units (per-parent). */
  orbitSpacing = 12;
  /** Radius of this planet's sphere (not counting satellites). */
  radius: number;
  /** Camera radius offset. */
  camRadius = 0;
  /** Minimum camera zoom value. */
  minZoom = 0.5;
  /** Maximum camera zoom value. */
  maxZoom = 2;
  /** Whether to draw the orbital circle. */
  drawOrbit = true;
  /** Atmosphere radius adjustment parameters. */
  atmosphereRadIn = 0;
  atmosphereRadOut = 0.3;
  /** Frustum sphere clip radius. */
  clipRadius = -1;
  /** Orbital radius around the sun. */
  orbitRadius: number;
  /** Total radius of this planet and all its children. */
  totalRadius: number;
  /** Time for the planet to orbit the sun once, in seconds. One year. */
  orbitTime: number;
  /** Time for a full revolution, in seconds. One day. */
  rotateTime = 24 * 60;
  /** Random orbit angle offset (id-dependent; see updateOrbitOffset). */
  orbitOffset = 0;
  /** Approx. radius of one sector. */
  sectorApproxRadius = 0;
  /** Sector grid resolution (Java ctor arg; 0 = no landable grid). The campaign module builds the grid from this. */
  sectorSize = 0;
  /** Whether this planet is tidally locked relative to its parent. */
  tidalLock = false;
  /** Whether this planet is listed in the planet access UI. */
  accessible = true;
  /** Environment flags for sectors on this planet. */
  defaultEnv: number = Env.terrestrial | Env.spores | Env.groundOil | Env.groundWater | Env.oxygen;
  /** Environment attributes. */
  defaultAttributes = new Attributes();
  /** If true, a day/night cycle is simulated. */
  updateLighting = true;
  /** Day/night cycle parameters. */
  lightSrcFrom = 0;
  lightSrcTo = 0.8;
  lightDstFrom = 0.2;
  lightDstTo = 1;
  /** The default starting sector displayed to the map dialog. */
  startSector = 0;
  /** Seed for sector base generation. -1 = random based on ID. */
  sectorSeed = -1;
  /** Multiplier for core item capacity when launching. */
  launchCapacityMultiplier = 0.25;
  /** Whether the bloom render effect is enabled. */
  bloom = false;
  /** Whether this planet is displayed. */
  visible = true;
  /** Tint of clouds displayed when landing. */
  landCloudColor = new Color(1, 1, 1, 0.5);
  /** For suns, the color that shines on other planets. */
  lightColor = Color.white.cpy();
  /** Atmosphere tint for landable planets. */
  atmosphereColor = new Color(0.3, 0.7, 1.0, 1);
  /** Icon tint for appearance in planet list. */
  iconColor = Color.white.cpy();
  /** Whether this planet has an atmosphere. */
  hasAtmosphere = true;
  /** Whether to allow users to specify a custom launch schematic for this map. */
  allowLaunchSchematics = false;
  /** Whether to allow users to specify the resources they take to this map. */
  allowLaunchLoadout = false;
  /** Whether to simulate sector invasions from enemy bases. */
  allowSectorInvasion = false;
  /** If true, legacy launch pads can be enabled. */
  allowLegacyLaunchPads = false;
  /** If true, sector saves are cleared when lost. */
  clearSectorOnLose = false;
  /** Multiplier for enemy rebuild speeds (campaign only). */
  enemyBuildSpeedMultiplier = 1;
  /** Default activation delay for enemy factories. */
  enemyFactoryActivationDelay = 0;
  /** If true, the enemy team always has infinite items. */
  enemyInfiniteItems = true;
  /** If true, enemy cores are replaced with spawnpoints (invasions). */
  enemyCoreSpawnReplace = false;
  /** If true, blocks near the core are removed/built up in a shockwave on landing. */
  prebuildBase = true;
  /** If true, waves are created on sector loss. */
  allowWaves = false;
  /** If false, players cannot land on numbered sectors. */
  allowLaunchToNumbered = true;
  /** If true, the player can change difficulty/rules in the planet UI. */
  allowCampaignRules = false;
  /** Icon region name for the planet selection dialog (Java field `icon`; renamed — the
   *  `icon()` method is inherited from UnlockableContent). Java default "planet". */
  iconName = 'planet';
  /** Default core block for launching (Block content name). */
  defaultCore = 'core-shard';
  /** Parent body this planet orbits (null = center of the solar system). */
  parent: Planet | null;
  /** The root parent of the whole solar system. */
  solarSystem: Planet;
  /** All planets orbiting this one. */
  children: Planet[] = [];
  /** Default root node shown when the tech tree is opened here. */
  techTree: TechNode | null = null;
  /** Planets that can be launched to from this one. */
  launchCandidates: Planet[] = [];
  /** Whether interplanetary accelerators can launch to any procedural sector here. */
  allowSelfSectorLaunch = false;
  /** If true, all content in this planet's tech tree gets this planet in shownPlanets. */
  autoAssignPlanet = true;
  /** Content names unlocked upon landing here. */
  unlockedOnLand: string[] = [];
  /** Planet generator id ('serpulo' | 'erekir' | 'tantros' | 'asteroid' | null) — campaign module resolves. */
  generator: string | null = null;
  /** Asteroid generator data (gier/notva/verilus). */
  asteroidGen: AsteroidGenConfig | null = null;
  /** If true, planet data is loaded as 'planets/{name}.json'. */
  loadPlanetData = false;
  /** If true, RTS AI can be customized. */
  showRtsAIRule = false;
  /** Replaces specific blocks on the map upon sector capture (blockName -> blockName). */
  sectorCaptureReplacements: Record<string, string> = {};
  /** Sets up rules on game load for any sector on this planet (Java ruleSetter). */
  ruleSetter: (rules: GameRules) => void = () => { /* Java default: r -> {} */ };
  /** Global difficulty/modifier defaults for this planet's campaign. */
  campaignRuleDefaults: CampaignRuleDefaults = {};
  /** UnlockableContent.alwaysUnlocked (see header note). */
  alwaysUnlocked = false;

  constructor(name: string, parent: Planet | null, radius: number, sectorSize = 0) {
    super(ContentType.planet, name);

    this.radius = radius;
    this.parent = parent;
    this.sectorSize = sectorSize;

    // total radius is initially just the radius
    this.totalRadius = radius;
    // orbit radius extends past the parent's total radius
    this.orbitRadius = parent == null ? 0 : parent.totalRadius + parent.orbitSpacing + radius;
    // orbit time based on radius [kepler's third law]
    this.orbitTime = Math.pow(this.orbitRadius, 1.5) * 1000;

    // add this planet to parent's children and update its radius
    if (parent != null) {
      parent.children.push(this);
      parent.updateTotalRadius();
    }

    // calculate solar system root
    this.solarSystem = this;
    while (this.solarSystem.parent != null) this.solarSystem = this.solarSystem.parent;
  }

  /** orbitOffset depends on the registered content id (assigned inside Java's Content ctor); call after content.handle(). */
  updateOrbitOffset(): void {
    this.orbitOffset = randomSeed(this.id + 1, 0, 360);
  }

  updateTotalRadius(): void {
    this.totalRadius = this.radius;
    for (const planet of this.children) {
      // max with highest outer bound planet
      this.totalRadius = Math.max(this.totalRadius, planet.orbitRadius + planet.totalRadius);
    }
  }

  icon(): string { return 'planet-' + this.name; }

  get contentType(): ContentType { return ContentType.planet; }
}

// ---------------------------------------------------------------------------
// SectorPreset — mindustry.type.SectorPreset
// ---------------------------------------------------------------------------
export class SectorPreset extends UnlockableContent {
  planet: Planet | null = null;
  /** Sector index on the planet grid (Java stores a resolved Sector; the campaign grid comes later). */
  sector = 0;

  captureWave = 0;
  /** Difficulty, 0-10. */
  difficulty = 0;
  startWaveTimeMultiplier = 2;
  addStartingItems = false;
  noLighting = false;
  /** If true, this is the last sector in its planetary campaign. */
  isLastSector = false;
  /** If true, this sector must be unlocked before landing is permitted. */
  requireUnlock = true;
  /** If true, the icon and name is shown even when hidden/always-unlocked. */
  showHidden = false;
  showSectorLandInfo = true;
  /** If true, uses this sector's launch fields instead. */
  overrideLaunchDefaults = false;
  /** Whether to allow users to specify a custom launch schematic for this map. */
  allowLaunchSchematics = false;
  /** Whether to allow users to specify the resources they take to this map. */
  allowLaunchLoadout = false;
  /** If true, switches to attack mode after waves end. */
  attackAfterWaves = false;
  /** The original position of this sector; used for migration. */
  originalPosition = 0;
  /** Sector content names that prevent landing until completed. */
  shieldSectors: string[] = [];
  outline = true;
  outlineRadius = 5;
  outlineColor: Color = new Color().setHex('454545'); // Pal.gray
  /** UnlockableContent.alwaysUnlocked (see header note). */
  alwaysUnlocked = false;
  /** Map file name (defaults to the content name). */
  fileName: string;

  constructor(name: string, planet: Planet | null = null, sector = 0) {
    super(ContentType.sector, name);
    this.fileName = name;
    this.initialize(planet, sector);
  }

  initialize(planet: Planet | null, sector: number): void {
    this.planet = planet;
    this.originalPosition = sector;
    this.sector = sector;
  }

  icon(): string { return 'sector-' + this.name; }

  get contentType(): ContentType { return ContentType.sector; }
}

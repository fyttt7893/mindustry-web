/**
 * GameState + GameRules — port of mindustry.core.GameState and
 * mindustry.game.Rules (v159.7), including the arc-Json serialization shape
 * used by save files ("rules" tag in the save meta region).
 *
 * Serialization notes (verified against a real v159.7 .msav map):
 * - arc Json emits *minimal* JSON: keys and string values are unquoted when
 *   they match arc's minimal patterns; numbers with integral value are written
 *   as integers (JsonWriter.value). `parseArcJson` below reads both this
 *   format and standard quoted JSON.
 * - `Json.writeFields` skips any field that deep-equals a freshly constructed
 *   prototype (arc collections implement deep equals), so e.g. an empty
 *   `bannedBlocks` is omitted but `attributes` (no equals) is always written.
 * - Field order follows the Java declaration order (reflection order).
 * - Mindustry JsonIO serializers used here: Team -> int id, Color -> 8-digit
 *   RRGGBBAA hex string, content refs -> name strings, ItemStack ->
 *   {item, amount}, ObjectSet -> {"values":[...]}, ObjectIntMap/StringMap ->
 *   plain objects, Sector -> "planet-id" string (kept as string here),
 *   SpawnGroup/TeamRules/Attributes write custom shapes.
 */
import { Color } from '@/game/arc/graphics/color';
import { Time } from '@/game/arc/util/time';
import { Core } from '@/game/core';
import { Events, ResetEvent, StateChangeEvent, WaveEvent } from './events';
import { Team, Teams, bindGameState, colorHex, rgbaPacked, setTeamsInstance } from './teams';

// ===========================================================================
// minimal-JSON codec (arc.util.serialization.Json / JsonWriter, OutputType.minimal)
// ===========================================================================

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/**
 * Registered by logic/mapobjectives.ts (avoids a state→logic import cycle):
 * writes runtime objective state (completed flags, Timer countups) back into
 * the raw `rules.objectives` JSON before serialization — mirrors Java arc
 * Json.writeFields, which serializes private non-transient fields when they
 * differ from a fresh instance's defaults. Called from GameRules.write.
 */
let objectivesWriteSync: ((rules: GameRules) => void) | null = null;
export function setObjectivesWriteSync(fn: ((rules: GameRules) => void) | null): void {
  objectivesWriteSync = fn;
}

/** Java Number output: integral values collapse to their long form (JsonWriter.value). */
export function arcNumber(v: number): string {
  if (Number.isInteger(v) && Math.abs(v) <= 9_007_199_254_740_991) return String(v);
  // non-integral: Java uses Float.toString; JS String() is the shortest
  // round-trip form and matches for all values in the rules domain
  // (exponent notation differs only outside 1e-3..1e7, unused by rules).
  return String(v);
}

/** arc OutputType.minimal name quoting (minimalNamePattern + // and /* checks). */
export function quoteArcName(name: string): string {
  const escaped = name.replace(/\\/g, '\\\\').replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
  if (!name.includes('//') && !name.includes('/*') && /^[^":,}/ ][^:]*$/.test(escaped)) return escaped;
  return `"${escaped.replace(/"/g, '\\"')}"`;
}

/** arc OutputType.minimal value quoting (minimalValuePattern). */
export function quoteArcValue(value: string): string {
  if (value === 'true' || value === 'false' || value === 'null') return `"${value}"`;
  const escaped = value.replace(/\\/g, '\\\\').replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
  if (
    !value.includes('//') &&
    !value.includes('/*') &&
    escaped.length > 0 &&
    escaped[escaped.length - 1] !== ' ' &&
    /^[^":,{[\]/ ][^}\],]*$/.test(escaped)
  ) {
    return escaped;
  }
  return `"${escaped.replace(/"/g, '\\"')}"`;
}

/** Writes a JsonValue in arc minimal-JSON form. */
export function arcWrite(v: JsonValue): string {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return arcNumber(v);
  if (typeof v === 'string') return quoteArcValue(v);
  if (Array.isArray(v)) return `[${v.map(arcWrite).join(',')}]`;
  const keys = Object.keys(v);
  return `{${keys.map((k) => `${quoteArcName(k)}:${arcWrite(v[k])}`).join(',')}}`;
}

/**
 * Parses arc minimal JSON (unquoted keys/values, no whitespace) and standard
 * JSON. Throws a descriptive Error on malformed input.
 */
export function parseArcJson(text: string): JsonValue {
  let pos = 0;
  const len = text.length;

  function err(msg: string): never {
    throw new Error(`parseArcJson: ${msg} at offset ${pos} (near "${text.slice(Math.max(0, pos - 12), pos + 12)}")`);
  }

  function skipWs(): void {
    while (pos < len) {
      const c = text.charCodeAt(pos);
      if (c === 0x20 || (c >= 0x09 && c <= 0x0d)) pos++;
      else break;
    }
  }

  function parseString(): string {
    // assumes text[pos] === '"'
    pos++;
    let out = '';
    while (pos < len) {
      const c = text[pos];
      if (c === '"') {
        pos++;
        return out;
      }
      if (c === '\\') {
        pos++;
        const e = text[pos];
        switch (e) {
          case '"': out += '"'; break;
          case '\\': out += '\\'; break;
          case '/': out += '/'; break;
          case 'b': out += '\b'; break;
          case 'f': out += '\f'; break;
          case 'n': out += '\n'; break;
          case 'r': out += '\r'; break;
          case 't': out += '\t'; break;
          case 'u':
            out += String.fromCharCode(parseInt(text.slice(pos + 1, pos + 5), 16));
            pos += 4;
            break;
          case undefined: err('unterminated escape');
            break;
          default: err(`invalid escape "\\${e}"`);
        }
        pos++;
        continue;
      }
      out += c;
      pos++;
    }
    err('unterminated string');
  }

  function parseName(): string {
    skipWs();
    if (text[pos] === '"') return parseString();
    const start = pos;
    while (pos < len && text[pos] !== ':' && text[pos] !== '{' && text[pos] !== '}') pos++;
    return text.slice(start, pos).trim();
  }

  function parseValue(depth: number): JsonValue {
    if (depth > 128) err('nesting too deep');
    skipWs();
    const c = text[pos];
    if (c === '{') {
      pos++;
      const out: { [key: string]: JsonValue } = {};
      skipWs();
      if (text[pos] === '}') {
        pos++;
        return out;
      }
      for (;;) {
        const name = parseName();
        skipWs();
        if (text[pos] !== ':') err(`expected ':' after name "${name}"`);
        pos++;
        out[name] = parseValue(depth + 1);
        skipWs();
        if (text[pos] === ',') {
          pos++;
          skipWs();
          continue;
        }
        if (text[pos] === '}') {
          pos++;
          return out;
        }
        err("expected ',' or '}' in object");
      }
    }
    if (c === '[') {
      pos++;
      const out: JsonValue[] = [];
      skipWs();
      if (text[pos] === ']') {
        pos++;
        return out;
      }
      for (;;) {
        out.push(parseValue(depth + 1));
        skipWs();
        if (text[pos] === ',') {
          pos++;
          skipWs();
          continue;
        }
        if (text[pos] === ']') {
          pos++;
          return out;
        }
        err("expected ',' or ']' in array");
      }
    }
    if (c === '"') return parseString();
    // unquoted literal: number | true | false | null | bare string
    const start = pos;
    while (pos < len && text[pos] !== ',' && text[pos] !== '}' && text[pos] !== ']') pos++;
    const raw = text.slice(start, pos).trim();
    if (raw.length === 0) err('expected a value');
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    if (raw === 'null') return null;
    if (/^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(raw)) {
      const n = Number(raw);
      if (Number.isFinite(n)) return n;
    }
    return raw;
  }

  const result = parseValue(0);
  skipWs();
  if (pos !== len) err('trailing content after JSON value');
  return result;
}

// typed accessors over JsonValue
export function jobj(v: JsonValue | undefined): { [key: string]: JsonValue } | null {
  return v !== undefined && v !== null && !Array.isArray(v) && typeof v === 'object' ? v : null;
}
export function jarr(v: JsonValue | undefined): JsonValue[] | null {
  return Array.isArray(v) ? v : null;
}
export function jstr(v: JsonValue | undefined): string | null {
  return typeof v === 'string' ? v : null;
}
export function jnum(v: JsonValue | undefined, def: number): number {
  return typeof v === 'number' ? v : def;
}
export function jbool(v: JsonValue | undefined, def: boolean): boolean {
  return typeof v === 'boolean' ? v : def;
}

/** Deep structural equality (mirrors arc collection equals + Color.abgr equality). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Color && b instanceof Color) return rgbaPacked(a) === rgbaPacked(b);
  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const e of a) if (!b.has(e)) return false;
    return true;
  }
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) {
      if (!b.has(k) || !deepEqual(v, b.get(k))) return false;
    }
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as Record<string, unknown>);
    const kb = Object.keys(b as Record<string, unknown>);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
    }
    return true;
  }
  return false;
}

function colorFromJson(v: JsonValue | undefined, def: Color): Color {
  const out = def.cpy();
  const s = jstr(v);
  if (s !== null) {
    out.setHex(s);
    return out;
  }
  const o = jobj(v);
  if (o !== null) {
    out.set(jnum(o.r, out.r), jnum(o.g, out.g), jnum(o.b, out.b), jnum(o.a, out.a));
  }
  return out;
}

/** {"values": [...]} (arc ObjectSet) or a plain array -> Set. */
function setFromJson(v: JsonValue | undefined): Set<string> {
  const out = new Set<string>();
  const o = jobj(v);
  const arr = o !== null ? jarr(o.values) : jarr(v);
  if (arr !== null) {
    for (const e of arr) {
      const s = jstr(e);
      if (s !== null) out.add(s);
    }
  }
  return out;
}

function setToJson(s: Set<string>): string {
  return `{"values":[${Array.from(s, (e) => quoteArcValue(e)).join(',')}]}`;
}

function recordFromJson(v: JsonValue | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  const o = jobj(v);
  if (o !== null) {
    for (const k of Object.keys(o)) out[k] = jnum(o[k], 0);
  }
  return out;
}

function recordToJson(r: Record<string, number>): string {
  return `{${Object.keys(r).map((k) => `${quoteArcName(k)}:${arcNumber(r[k])}`).join(',')}}`;
}

// ===========================================================================
// mindustry.world.meta.Env + Vars.defaultEnv
// ===========================================================================

/** Environmental flags for different types of locations (mindustry.world.meta.Env). */
export const Env = {
  /** is on a planet */
  terrestrial: 1,
  /** is in space, no atmosphere */
  space: 1 << 1,
  /** is underwater, on a planet */
  underwater: 1 << 2,
  /** has spores */
  spores: 1 << 3,
  /** has a scorching env effect */
  scorching: 1 << 4,
  /** has oil reservoirs */
  groundOil: 1 << 5,
  /** has water reservoirs */
  groundWater: 1 << 6,
  /** has oxygen in the atmosphere */
  oxygen: 1 << 7,
  /** all attributes combined, only used for bitmasking purposes */
  any: 0xffffffff,
  /** no attributes (0) */
  none: 0,
} as const;

/** Vars.defaultEnv = Env.terrestrial | Env.spores | Env.groundOil | Env.groundWater | Env.oxygen = 233. */
export const defaultEnv: number = Env.terrestrial | Env.spores | Env.groundOil | Env.groundWater | Env.oxygen;

// ===========================================================================
// Attributes (mindustry.world.blocks.Attributes)
// ===========================================================================

/** Registration order of mindustry.world.meta.Attribute (JSON iteration order). */
export const AttributeNames: readonly string[] = ['heat', 'spores', 'water', 'oil', 'light', 'sand', 'steam'];

/** Environmental/global attributes (mindustry.world.blocks.Attributes). */
export class Attributes {
  private values: Map<string, number> = new Map();

  clear(): void {
    this.values.clear();
  }

  get(attr: string): number {
    return this.values.get(attr) ?? 0;
  }

  set(attr: string, value: number): void {
    this.values.set(attr, value);
  }

  add(other: Attributes, scl = 1): void {
    for (const [k, v] of other.values) {
      this.values.set(k, (this.values.get(k) ?? 0) + v * scl);
    }
  }

  /** attribute names in write order (known registration order first, then extras). */
  private orderedNames(): string[] {
    const names: string[] = [];
    for (const n of AttributeNames) if (this.values.has(n)) names.push(n);
    const extras = Array.from(this.values.keys())
      .filter((n) => !AttributeNames.includes(n))
      .sort();
    return names.concat(extras);
  }

  toJson(): string {
    const parts: string[] = [];
    for (const name of this.orderedNames()) {
      const v = this.values.get(name);
      if (v !== undefined && v !== 0) parts.push(`${quoteArcName(name)}:${arcNumber(v)}`);
    }
    return `{${parts.join(',')}}`;
  }

  static fromJson(v: JsonValue | undefined): Attributes {
    const out = new Attributes();
    const o = jobj(v);
    if (o !== null) {
      for (const k of Object.keys(o)) out.values.set(k, jnum(o[k], 0));
    }
    return out;
  }

  equals(o: Attributes): boolean {
    return deepEqual(this.values, o.values);
  }
}

// ===========================================================================
// ItemStack (item names as strings until the content wave replaces the refs)
// ===========================================================================

export class ItemStack {
  constructor(public item: string, public amount: number) {}

  /** Java ItemStack.list(item, amount). */
  static list(item: string, amount: number): ItemStack[] {
    return [new ItemStack(item, amount)];
  }

  /** JsonIO ItemStack serializer: {"item": name, "amount": n}. */
  toJson(): string {
    return `{${quoteArcName('item')}:${quoteArcValue(this.item)},${quoteArcName('amount')}:${arcNumber(this.amount)}}`;
  }

  static fromJson(v: JsonValue | undefined): ItemStack {
    const o = jobj(v);
    if (o === null) return new ItemStack('copper', 0);
    return new ItemStack(jstr(o.item) ?? 'copper', jnum(o.amount, 0));
  }
}

// ===========================================================================
// SpawnGroup (mindustry.game.SpawnGroup) — custom JsonSerializable write/read
// ===========================================================================

export class SpawnGroup {
  public static readonly never = 2147483647;

  /** The unit type spawned (unit name). */
  public type = 'dagger';
  /** When this spawn should end. */
  public end = SpawnGroup.never;
  /** When this spawn should start. */
  public begin = 0;
  /** The spacing, in waves, of spawns. For example, 2 = spawns every other wave. */
  public spacing = 1;
  /** Maximum amount of units that spawn. */
  public max = 40;
  /** How many waves need to pass before the amount of units spawned increases by 1 (JSON name "scaling"). */
  public unitScaling = SpawnGroup.never;
  /** Shield points that this unit has. */
  public shields = 0;
  /** How much shields get increased by per wave. */
  public shieldScaling = 0;
  /** Amount of enemies spawned initially, with no scaling (JSON name "amount"). */
  public unitAmount = 1;
  /** If not -1, the unit will only spawn in spawnpoints with these packed coordinates. */
  public spawn = -1;
  /** Seq of payloads that this unit will spawn with (unit names). */
  public payloads: string[] | null = null;
  /** Status effect applied to the spawned unit (status name). Null to disable. */
  public effect: string | null = null;
  /** Items this unit spawns with. Null to disable. */
  public items: ItemStack | null = null;
  /** Team that units spawned use (team id). Null for default wave team. */
  public team: number | null = null;

  constructor(type?: string) {
    if (type !== undefined) this.type = type;
  }

  canSpawn(position: number): boolean {
    return this.spawn === -1 || this.spawn === position;
  }

  /** @return amount of units spawned on a specific wave. */
  getSpawned(wave: number): number {
    if (this.spacing === 0) this.spacing = 1;
    if (wave < this.begin || wave > this.end || (wave - this.begin) % this.spacing !== 0) {
      return 0;
    }
    return Math.min(this.unitAmount + Math.trunc((wave - this.begin) / this.spacing / this.unitScaling), this.max);
  }

  /** @return amount of shields each unit has at a specific wave. */
  getShield(wave: number): number {
    return Math.max(this.shields + this.shieldScaling * (wave - this.begin), 0);
  }

  copy(): SpawnGroup {
    const out = new SpawnGroup(this.type);
    out.end = this.end;
    out.begin = this.begin;
    out.spacing = this.spacing;
    out.max = this.max;
    out.unitScaling = this.unitScaling;
    out.shields = this.shields;
    out.shieldScaling = this.shieldScaling;
    out.unitAmount = this.unitAmount;
    out.spawn = this.spawn;
    out.payloads = this.payloads === null ? null : this.payloads.slice();
    out.effect = this.effect;
    out.items = this.items === null ? null : new ItemStack(this.items.item, this.items.amount);
    out.team = this.team;
    return out;
  }

  /** Java SpawnGroup.write(Json). */
  toJson(): string {
    const w: string[] = [];
    w.push(`${quoteArcName('type')}:${quoteArcValue(this.type)}`);
    if (this.begin !== 0) w.push(`${quoteArcName('begin')}:${arcNumber(this.begin)}`);
    if (this.end !== SpawnGroup.never) w.push(`${quoteArcName('end')}:${arcNumber(this.end)}`);
    if (this.spacing !== 1) w.push(`${quoteArcName('spacing')}:${arcNumber(this.spacing)}`);
    if (this.max !== 40) w.push(`${quoteArcName('max')}:${arcNumber(this.max)}`);
    if (this.unitScaling !== SpawnGroup.never) w.push(`${quoteArcName('scaling')}:${arcNumber(this.unitScaling)}`);
    if (this.shields !== 0) w.push(`${quoteArcName('shields')}:${arcNumber(this.shields)}`);
    if (this.shieldScaling !== 0) w.push(`${quoteArcName('shieldScaling')}:${arcNumber(this.shieldScaling)}`);
    if (this.unitAmount !== 1) w.push(`${quoteArcName('amount')}:${arcNumber(this.unitAmount)}`);
    if (this.effect !== null) w.push(`${quoteArcName('effect')}:${quoteArcValue(this.effect)}`);
    if (this.spawn !== -1) w.push(`${quoteArcName('spawn')}:${arcNumber(this.spawn)}`);
    if (this.payloads !== null && this.payloads.length > 0) {
      w.push(`${quoteArcName('payloads')}:[${this.payloads.map((u) => quoteArcValue(u)).join(',')}]`);
    }
    if (this.items !== null && this.items.amount > 0) {
      w.push(`${quoteArcName('items')}:${this.items.toJson()}`);
    }
    if (this.team !== null) w.push(`${quoteArcName('team')}:${arcNumber(this.team)}`);
    return `{${w.join(',')}}`;
  }

  /** Java SpawnGroup.read(Json, JsonValue). Legacy unit-name remapping (LegacyIO.unitMap) is handled by the content/save wave. */
  static fromJson(v: JsonValue | undefined): SpawnGroup {
    const o = jobj(v);
    const out = new SpawnGroup();
    if (o === null) return out;
    out.type = jstr(o.type) ?? 'dagger';
    out.begin = jnum(o.begin, 0);
    out.end = jnum(o.end, SpawnGroup.never);
    out.spacing = jnum(o.spacing, 1);
    out.max = jnum(o.max, 40);
    out.unitScaling = jnum(o.scaling, SpawnGroup.never);
    out.shields = jnum(o.shields, 0);
    out.shieldScaling = jnum(o.shieldScaling, 0);
    out.unitAmount = jnum(o.amount, 1);
    out.spawn = jnum(o.spawn, -1);
    const payloads = jarr(o.payloads);
    if (payloads !== null) {
      out.payloads = payloads.map((u) => jstr(u) ?? '').filter((u) => u.length > 0);
      if (out.payloads.length === 0) out.payloads = null;
    }
    if (o.items !== undefined) out.items = ItemStack.fromJson(o.items);
    if (o.team !== undefined) out.team = jnum(o.team, 0);
    // missing effect resolves to the "none" status effect (Java quirk; it is then written back out)
    out.effect = jstr(o.effect) ?? 'none';
    return out;
  }
}

// ===========================================================================
// WeatherEntry (mindustry.type.Weather.WeatherEntry)
// ===========================================================================

export class WeatherEntry {
  /** The type of weather used (weather name). */
  public weather = 'rain';
  /** Minimum and maximum spacing between weather events. Does not include the time of the event itself. */
  public minFrequency = 0;
  public maxFrequency = 0;
  public minDuration = 0;
  public maxDuration = 0;
  /** Cooldown time before the next weather event takes place. This is *state*, not configuration. */
  public cooldown = 0;
  /** Intensity of the weather produced. */
  public intensity = 1;
  /** If true, this weather is always active. */
  public always = false;

  constructor(weather?: string, minFrequency?: number, maxFrequency?: number, minDuration?: number, maxDuration?: number) {
    if (weather !== undefined) {
      this.weather = weather;
      this.minFrequency = minFrequency ?? 0;
      this.maxFrequency = maxFrequency ?? 0;
      this.minDuration = minDuration ?? 0;
      this.maxDuration = maxDuration ?? 0;
      // specifies cooldown to something random (Java: Mathf.random(minFrequency, maxFrequency))
      this.cooldown = this.minFrequency + Math.random() * Math.max(0, this.maxFrequency - this.minFrequency);
    }
  }

  toJson(): string {
    const d = new WeatherEntry();
    const w: string[] = [];
    if (this.weather !== d.weather) w.push(`${quoteArcName('weather')}:${quoteArcValue(this.weather)}`);
    if (this.minFrequency !== d.minFrequency) w.push(`${quoteArcName('minFrequency')}:${arcNumber(this.minFrequency)}`);
    if (this.maxFrequency !== d.maxFrequency) w.push(`${quoteArcName('maxFrequency')}:${arcNumber(this.maxFrequency)}`);
    if (this.minDuration !== d.minDuration) w.push(`${quoteArcName('minDuration')}:${arcNumber(this.minDuration)}`);
    if (this.maxDuration !== d.maxDuration) w.push(`${quoteArcName('maxDuration')}:${arcNumber(this.maxDuration)}`);
    if (this.cooldown !== d.cooldown) w.push(`${quoteArcName('cooldown')}:${arcNumber(this.cooldown)}`);
    if (this.intensity !== d.intensity) w.push(`${quoteArcName('intensity')}:${arcNumber(this.intensity)}`);
    if (this.always !== d.always) w.push(`${quoteArcName('always')}:${this.always ? 'true' : 'false'}`);
    return `{${w.join(',')}}`;
  }

  static fromJson(v: JsonValue | undefined): WeatherEntry {
    const o = jobj(v);
    const out = new WeatherEntry();
    if (o === null) return out;
    out.weather = jstr(o.weather) ?? out.weather;
    out.minFrequency = jnum(o.minFrequency, 0);
    out.maxFrequency = jnum(o.maxFrequency, 0);
    out.minDuration = jnum(o.minDuration, 0);
    out.maxDuration = jnum(o.maxDuration, 0);
    out.cooldown = jnum(o.cooldown, 0);
    out.intensity = jnum(o.intensity, 1);
    out.always = jbool(o.always, false);
    return out;
  }
}

// ===========================================================================
// Rules.TeamRule / Rules.TeamRules
// ===========================================================================

/** A team-specific ruleset (Rules.TeamRule). */
export class TeamRule {
  /** Whether, when AI is enabled, ships should be spawned from the core. TODO remove / unnecessary? */
  public aiCoreSpawn = true;
  /** Whether the core no-build radius/polygonal protection applies to this team, unprotected teams are ignored by team assigner. */
  public protectCores = true;
  /** Whether the placeRangeCheck applies to this team. */
  public checkPlacement = true;
  /** If true, blocks don't require power or resources. */
  public cheat = false;
  /** If true, the core is always filled to capacity with all items. */
  public fillItems = false;
  /** If true, resources are not consumed when building. */
  public infiniteResources = false;
  /** EXPERIMENTAL, DO NOT USE: Pre-built base AI. */
  public prebuildAi = false;
  /** AI that builds random schematics. */
  public buildAi = false;
  /** Tier of builder AI. [0, 1] */
  public buildAiTier = 1;
  /** Enables "RTS" unit AI. */
  public rtsAi = false;
  /** Minimum size of attack squads. */
  public rtsMinSquad = 4;
  /** Maximum size of attack squads. */
  public rtsMaxSquad = 50;
  /** Minimum "advantage" needed for a squad to attack. Higher -> more cautious. */
  public rtsMinWeight = 1.2;
  /** Time until unit factories activate. Used for enemy teams in attack maps. */
  public unitFactoryActivationDelay = 0;
  /** How fast unit factories build units. */
  public unitBuildSpeedMultiplier = 1;
  /** How much damage units deal. */
  public unitDamageMultiplier = 1;
  /** How much damage unit crash damage deals. (Compounds with unitDamageMultiplier) */
  public unitCrashDamageMultiplier = 1;
  /** How fast units can mine. */
  public unitMineSpeedMultiplier = 1;
  /** Multiplier of resources that units take to build. */
  public unitCostMultiplier = 1;
  /** How much health units start with. */
  public unitHealthMultiplier = 1;
  /** How much health blocks start with. */
  public blockHealthMultiplier = 1;
  /** How much damage blocks (turrets) deal. */
  public blockDamageMultiplier = 1;
  /** Multiplier for building speed. */
  public buildSpeedMultiplier = 1;
  /** Extra spacing added to the no-build zone around the core. */
  public extraCoreBuildRadius = 0;

  /** For JSON, the no-arg constructor defaults apply (Java quirk: derelict special-casing only happens on get()). */
  constructor(team?: Team) {
    if (team !== undefined && team === Team.derelict) {
      this.protectCores = false;
      this.checkPlacement = false;
    }
  }

  toJson(): string {
    const d = new TeamRule();
    const w: string[] = [];
    const bool = (name: string, v: boolean, dv: boolean): void => {
      if (v !== dv) w.push(`${quoteArcName(name)}:${v ? 'true' : 'false'}`);
    };
    const num = (name: string, v: number, dv: number): void => {
      if (v !== dv) w.push(`${quoteArcName(name)}:${arcNumber(v)}`);
    };
    bool('aiCoreSpawn', this.aiCoreSpawn, d.aiCoreSpawn);
    bool('protectCores', this.protectCores, d.protectCores);
    bool('checkPlacement', this.checkPlacement, d.checkPlacement);
    bool('cheat', this.cheat, d.cheat);
    bool('fillItems', this.fillItems, d.fillItems);
    bool('infiniteResources', this.infiniteResources, d.infiniteResources);
    bool('prebuildAi', this.prebuildAi, d.prebuildAi);
    bool('buildAi', this.buildAi, d.buildAi);
    num('buildAiTier', this.buildAiTier, d.buildAiTier);
    bool('rtsAi', this.rtsAi, d.rtsAi);
    num('rtsMinSquad', this.rtsMinSquad, d.rtsMinSquad);
    num('rtsMaxSquad', this.rtsMaxSquad, d.rtsMaxSquad);
    num('rtsMinWeight', this.rtsMinWeight, d.rtsMinWeight);
    num('unitFactoryActivationDelay', this.unitFactoryActivationDelay, d.unitFactoryActivationDelay);
    num('unitBuildSpeedMultiplier', this.unitBuildSpeedMultiplier, d.unitBuildSpeedMultiplier);
    num('unitDamageMultiplier', this.unitDamageMultiplier, d.unitDamageMultiplier);
    num('unitCrashDamageMultiplier', this.unitCrashDamageMultiplier, d.unitCrashDamageMultiplier);
    num('unitMineSpeedMultiplier', this.unitMineSpeedMultiplier, d.unitMineSpeedMultiplier);
    num('unitCostMultiplier', this.unitCostMultiplier, d.unitCostMultiplier);
    num('unitHealthMultiplier', this.unitHealthMultiplier, d.unitHealthMultiplier);
    num('blockHealthMultiplier', this.blockHealthMultiplier, d.blockHealthMultiplier);
    num('blockDamageMultiplier', this.blockDamageMultiplier, d.blockDamageMultiplier);
    num('buildSpeedMultiplier', this.buildSpeedMultiplier, d.buildSpeedMultiplier);
    num('extraCoreBuildRadius', this.extraCoreBuildRadius, d.extraCoreBuildRadius);
    return `{${w.join(',')}}`;
  }

  static fromJson(v: JsonValue | undefined): TeamRule {
    const o = jobj(v);
    const out = new TeamRule();
    if (o === null) return out;
    out.aiCoreSpawn = jbool(o.aiCoreSpawn, out.aiCoreSpawn);
    out.protectCores = jbool(o.protectCores, out.protectCores);
    out.checkPlacement = jbool(o.checkPlacement, out.checkPlacement);
    out.cheat = jbool(o.cheat, out.cheat);
    out.fillItems = jbool(o.fillItems, out.fillItems);
    out.infiniteResources = jbool(o.infiniteResources, out.infiniteResources);
    out.prebuildAi = jbool(o.prebuildAi, out.prebuildAi);
    out.buildAi = jbool(o.buildAi, out.buildAi);
    out.buildAiTier = jnum(o.buildAiTier, out.buildAiTier);
    out.rtsAi = jbool(o.rtsAi, out.rtsAi);
    out.rtsMinSquad = jnum(o.rtsMinSquad, out.rtsMinSquad);
    out.rtsMaxSquad = jnum(o.rtsMaxSquad, out.rtsMaxSquad);
    out.rtsMinWeight = jnum(o.rtsMinWeight, out.rtsMinWeight);
    out.unitFactoryActivationDelay = jnum(o.unitFactoryActivationDelay, out.unitFactoryActivationDelay);
    out.unitBuildSpeedMultiplier = jnum(o.unitBuildSpeedMultiplier, out.unitBuildSpeedMultiplier);
    out.unitDamageMultiplier = jnum(o.unitDamageMultiplier, out.unitDamageMultiplier);
    out.unitCrashDamageMultiplier = jnum(o.unitCrashDamageMultiplier, out.unitCrashDamageMultiplier);
    out.unitMineSpeedMultiplier = jnum(o.unitMineSpeedMultiplier, out.unitMineSpeedMultiplier);
    out.unitCostMultiplier = jnum(o.unitCostMultiplier, out.unitCostMultiplier);
    out.unitHealthMultiplier = jnum(o.unitHealthMultiplier, out.unitHealthMultiplier);
    out.blockHealthMultiplier = jnum(o.blockHealthMultiplier, out.blockHealthMultiplier);
    out.blockDamageMultiplier = jnum(o.blockDamageMultiplier, out.blockDamageMultiplier);
    out.buildSpeedMultiplier = jnum(o.buildSpeedMultiplier, out.buildSpeedMultiplier);
    out.extraCoreBuildRadius = jnum(o.extraCoreBuildRadius, out.extraCoreBuildRadius);
    return out;
  }
}

/** A simple map for storing TeamRules (Rules.TeamRules). */
export class TeamRules {
  public values: (TeamRule | null)[] = new Array<TeamRule | null>(256).fill(null);

  public get(team: Team): TeamRule {
    const out = this.values[team.id];
    if (out === null || out === undefined) {
      const created = new TeamRule(team);
      this.values[team.id] = created;
      return created;
    }
    return out;
  }

  /** Java TeamRules.write(Json): {"id": {...}} for every non-null entry, in id order. */
  toJson(): string {
    const parts: string[] = [];
    for (let id = 0; id < this.values.length; id++) {
      const rule = this.values[id];
      if (rule !== null && rule !== undefined) {
        parts.push(`${quoteArcName(String(id))}:${rule.toJson()}`);
      }
    }
    return `{${parts.join(',')}}`;
  }

  static fromJson(v: JsonValue | undefined): TeamRules {
    const out = new TeamRules();
    const o = jobj(v);
    if (o === null) return out;
    for (const key of Object.keys(o)) {
      const id = parseInt(key, 10);
      if (Number.isInteger(id) && id >= 0 && id < 256) {
        out.values[id] = TeamRule.fromJson(o[key]);
      }
    }
    return out;
  }

  equals(o: TeamRules): boolean {
    if (this.values.length !== o.values.length) return false;
    for (let i = 0; i < this.values.length; i++) {
      const a = this.values[i];
      const b = o.values[i];
      if ((a === null || a === undefined) !== (b === null || b === undefined)) return false;
      if (a != null && b != null && !deepEqual(a, b)) return false;
    }
    return true;
  }
}

// ===========================================================================
// Gamemode (mindustry.game.Gamemode)
// ===========================================================================

/** Defines preset rule sets (mindustry.game.Gamemode). */
export enum Gamemode {
  survival,
  sandbox,
  attack,
  pvp,
  editor,
}


export const GamemodeAll: Gamemode[] = [Gamemode.survival, Gamemode.sandbox, Gamemode.attack, Gamemode.pvp, Gamemode.editor];

/** Applies this preset to this ruleset (Gamemode.apply). */
export function apply(mode: Gamemode, rules: GameRules): GameRules {
  switch (mode) {
    case Gamemode.survival:
      rules.waveTimer = true;
      rules.waves = true;
      break;
    case Gamemode.sandbox:
      rules.infiniteResources = true;
      rules.allowEditRules = true;
      rules.waves = true;
      rules.waveTimer = false;
      break;
    case Gamemode.attack:
      rules.attackMode = true;
      rules.waveTimer = true;
      rules.waveSpacing = 2 * Time.toMinutes;
      rules.teams.get(rules.waveTeam).infiniteResources = true;
      break;
    case Gamemode.pvp:
      rules.pvp = true;
      rules.enemyCoreBuildRadius = 600;
      rules.buildCostMultiplier = 1;
      rules.buildSpeedMultiplier = 1;
      rules.unitBuildSpeedMultiplier = 2;
      rules.attackMode = true;
      break;
    case Gamemode.editor:
      rules.infiniteResources = true;
      rules.instantBuild = true;
      rules.editor = true;
      rules.waves = false;
      rules.waveTimer = false;
      break;
  }
  return rules;
}

/** @return whether this mode can be played on the specified map. */
export function valid(mode: Gamemode, map: { spawns?: number; teams?: number }): boolean {
  switch (mode) {
    case Gamemode.survival:
      return (map.spawns ?? 0) > 0;
    case Gamemode.attack:
    case Gamemode.pvp:
      return (map.teams ?? 0) > 1;
    default:
      return true;
  }
}

/** Gamemode is hidden from selection menus. */
export function hidden(mode: Gamemode): boolean {
  return mode === Gamemode.editor;
}
// ===========================================================================
// GameRules (mindustry.game.Rules)
// ===========================================================================

/** Defines current rules on how the game should function. Does not store game state, just configuration. */
export class GameRules {
  /** Allows editing the rules in-game. Essentially a cheat mode toggle. */
  public allowEditRules = false;
  /** Sandbox mode: Enables infinite resources, build range and build speed. */
  public infiniteResources = false;
  /** Team-specific rules. */
  public teams = new TeamRules();
  /** Whether the waves come automatically on a timer. If not, waves come when the play button is pressed. */
  public waveTimer = true;
  /** Whether the waves can be manually summoned with the play button. */
  public waveSending = true;
  /** Whether waves are spawnable at all. */
  public waves = false;
  /** Whether air units spawn at spawns instead of the edge of the map. */
  public airUseSpawns = false;
  /** If true, units spawn at enemy cores in attack maps with waves enabled. */
  public wavesSpawnAtCores = true;
  /** Whether the game objective is PvP. Note that this enables automatic hosting. */
  public pvp = false;
  /** Whether is waiting for players enabled in PvP. */
  public pvpAutoPause = true;
  /** Whether pause is enabled or not in singleplayer. */
  public pauseDisabled = false;
  /** Whether to pause the wave timer until all enemies are destroyed. */
  public waitEnemies = false;
  /** Determines if gamemode is attack mode. */
  public attackMode = false;
  /** Whether this is the editor gamemode. */
  public editor = false;
  /** Whether blocks can be repaired by clicking them. */
  public derelictRepair = true;
  /** Whether a gameover can happen at all. Set this to false to implement custom gameover conditions. */
  public canGameOver = true;
  /** Whether cores change teams when they are destroyed. */
  public coreCapture = false;
  /** Whether reactors can explode and damage other blocks. */
  public reactorExplosions = true;
  /** Whether to allow manual unit control. */
  public possessionAllowed = true;
  /** Whether schematics are allowed. */
  public schematicsAllowed = true;
  /** Whether friendly explosions can occur and set fire/damage other blocks. */
  public damageExplosions = true;
  /** Whether fire (and neoplasm spread) is enabled. */
  public fire = true;
  /** If true, air and ground units target random things each wave instead of only the core/generators. */
  public randomWaveAI = false;
  /** EXPERIMENTAL! If true, blocks will update in units and share power. */
  public unitPayloadUpdate = false;
  /** If true, units' payloads are destroy()ed when the unit is destroyed. */
  public unitPayloadsExplode = false;
  /** Whether cores add to unit limit. */
  public unitCapVariable = true;
  /** If true, unit spawn points are hidden. */
  public hideSpawns = true;
  /** Multiplies power output of solar panels. */
  public solarMultiplier = 1;
  /** How fast unit factories build units. */
  public unitBuildSpeedMultiplier = 1;
  /** Multiplier of resources that units take to build. */
  public unitCostMultiplier = 1;
  /** How much damage units deal. */
  public unitDamageMultiplier = 1;
  /** How much health units start with. */
  public unitHealthMultiplier = 1;
  /** How much damage unit crash damage deals. (Compounds with unitDamageMultiplier) */
  public unitCrashDamageMultiplier = 1;
  /** How fast units can mine. */
  public unitMineSpeedMultiplier = 1;
  /** Time until unit factories activate (global). */
  public unitFactoryActivationDelay = 0;
  /** If true, ghost blocks will appear upon destruction, letting builder blocks/units rebuild them. */
  public ghostBlocks = true;
  /** If true, pings of players from other teams will be shown. */
  public showOtherTeamPings = false;
  /** Whether to allow logic to control units. */
  public logicUnitControl = true;
  /** Whether to allow units to build with logic. */
  public logicUnitBuild = true;
  /** Whether to allow units to deconstruct blocks with logic. */
  public logicUnitDeconstruct = false;
  /** If false, world processors can't link to player structures. This is used in the campaign; see issue #12091. */
  public worldProcessorPlayerLink = true;
  /** If true, world processors can be edited and placed on this map. */
  public allowEditWorldProcessors = false;
  /** If true, world processors no longer update. Used for testing. */
  public disableWorldProcessors = false;
  /** How much health blocks start with. */
  public blockHealthMultiplier = 1;
  /** How much damage blocks (turrets) deal. */
  public blockDamageMultiplier = 1;
  /** Multiplier for buildings resource cost. */
  public buildCostMultiplier = 1;
  /** Multiplier for building speed. */
  public buildSpeedMultiplier = 1;
  /** Multiplier for percentage of materials refunded when deconstructing. */
  public deconstructRefundMultiplier = 0.5;
  /** Multiplier for time in timer objectives. */
  public objectiveTimerMultiplier = 1;
  /** No-build zone around enemy core radius. */
  public enemyCoreBuildRadius = 400;
  /** If true, no-build zones are calculated based on the closest core. */
  public polygonCoreProtection = false;
  /** If true, blocks cannot be placed near blocks that are near the enemy team. */
  public placeRangeCheck = false;
  /** If true, dead teams in PvP automatically have their blocks & units converted to derelict upon death. */
  public cleanupDeadTeams = true;
  /** If true, items can only be deposited in the core. */
  public onlyDepositCore = false;
  /** If true, Serpulo unloaders can take items from the core. */
  public allowCoreUnloaders = true;
  /** Cooldown, in seconds, of item depositing for players. */
  public itemDepositCooldown = 0.5;
  /** If true, every enemy block in the radius of the (enemy) core is destroyed upon death. Used for campaign maps. */
  public coreDestroyClear = false;
  /** If true, banned blocks are hidden from the build menu. */
  public hideBannedBlocks = false;
  /** If true, most blocks (including environmental walls) can be deconstructed. Only meant for sandbox/test maps. */
  public allowEnvironmentDeconstruct = false;
  /** If true, buildings will be constructed instantly. Highly experimental! */
  public instantBuild = false;
  /** If true, bannedBlocks becomes a whitelist. */
  public blockWhitelist = false;
  /** If true, bannedUnits becomes a whitelist. */
  public unitWhitelist = false;
  /** Radius around enemy wave drop zones. */
  public dropZoneRadius = 300;
  /** Time between waves in ticks. */
  public waveSpacing = 2 * Time.toMinutes;
  /** Starting wave spacing; if <=0, uses waveSpacing * 2. */
  public initialWaveSpacing = 0;
  /** Wave after which the player 'wins'. Use a value <= 0 to disable. */
  public winWave = 0;
  /** Base unit cap. Can still be increased by blocks. */
  public unitCap = 0;
  /** If true, the unit cap is disabled. */
  public disableUnitCap = false;
  /** Environment drag multiplier. */
  public dragMultiplier = 1;
  /** Environmental flags that dictate visuals & how blocks function. */
  public env = defaultEnv;
  /** Attributes of the environment. */
  public attributes = new Attributes();
  /**
   * Sector for saves that have them. Java stores a Sector object serialized as
   * "planetName-sectorId"; this port keeps that exact string (see getPlanet()).
   */
  public sector: string | null = null;
  /** Overrides random ambient music to be played (music names; Java Seq<MusicContainer>). */
  public ambientMusic: string[] | null = null;
  /** Overrides music that is played in certain situations (music names). */
  public darkMusic: string[] | null = null;
  /** If true, this overrides the game setting to always play ambient music. */
  public alwaysPlayMusic = false;
  /** If true, automatic music is disabled. */
  public disableMusic = false;
  /** Multiplier for music volume (max value is 1). */
  public musicVolume = 1;
  /** Spawn layout. */
  public spawns: SpawnGroup[] = [];
  /** Starting items put in cores. */
  public loadout: ItemStack[] = ItemStack.list('copper', 100);
  /** Weather events that occur here. */
  public weather: WeatherEntry[] = [];
  /** Block placement limits by type (block name -> limit). */
  public blockLimits: Record<string, number> = {};
  /** Blocks that cannot be placed (names). */
  public bannedBlocks: Set<string> = new Set();
  /** Units that cannot be built (names). */
  public bannedUnits: Set<string> = new Set();
  /** Reveals blocks normally hidden by build visibility (names). */
  public revealedBlocks: Set<string> = new Set();
  /** Unlocked content names. Only used in multiplayer when the campaign is enabled. */
  public researched: Set<string> = new Set();
  /** In-map objective executor (raw JSON values; MapObjectives is ported in the objectives wave). */
  public objectives: JsonValue[] = [];
  /** Flags set by objectives. Used in world processors. */
  public objectiveFlags: Set<string> = new Set();
  /** If true, fog of war is enabled. */
  public fog = false;
  /** If fog = true, this is whether static (black) fog is enabled. */
  public staticFog = true;
  /** Color for static, undiscovered fog of war areas. */
  public staticColor = new Color(0, 0, 0, 1);
  /** Color for discovered but un-monitored fog of war areas. */
  public dynamicColor = new Color(0, 0, 0, 0.5);
  /** Whether ambient lighting is enabled. */
  public lighting = false;
  /** Ambient light color, used when lighting is enabled. */
  public ambientLight = new Color(0.01, 0.01, 0.04, 0.99);
  /** team of the player by default. */
  public defaultTeam: Team = Team.sharded;
  /** team of the enemy in waves/sectors. */
  public waveTeam: Team = Team.crux;
  /** color of clouds that is displayed when the player is landing. */
  public cloudColor = new Color(0, 0, 0, 0);
  /** name of the custom mode that this ruleset describes, or null. */
  public modeName: string | null = null;
  /** Mission string displayed instead of wave/core counter. Null to disable. */
  public mission: string | null = null;
  /** Whether cores incinerate items when full, just like in the campaign. */
  public coreIncinerates = true;
  /** If false, borders fade out into darkness. Only use with custom backgrounds! */
  public borderDarkness = true;
  /** If true, the map play area is cropped based on the rectangle below. */
  public limitMapArea = false;
  /** Map area limit rectangle. */
  public limitX = 0;
  public limitY = 0;
  public limitWidth = 1;
  public limitHeight = 1;
  /** If true, blocks outside the map area are disabled. */
  public disableOutsideArea = true;
  /** special tags for additional info. */
  public tags: Record<string, string> = {};
  /** Name of callback to call for background rendering in mods; see Renderer#addCustomBackground. */
  public customBackgroundCallback: string | null = null;
  /** path to background texture with extension (e.g. "sprites/space.png"). */
  public backgroundTexture: string | null = null;
  /** background texture move speed scaling - bigger numbers mean slower movement. 0 to disable. */
  public backgroundSpeed = 27000;
  /** background texture scaling factor. */
  public backgroundScl = 1;
  /** background UV offsets. */
  public backgroundOffsetX = 0.1;
  public backgroundOffsetY = 0.1;
  /** Parameters for planet rendered in the background (raw JSON; PlanetParams in Java). */
  public planetBackground: JsonValue | null = null;
  /** Rules from this planet are applied. If it's `sun`, mixed tech is enabled. */
  public planet = 'serpulo';
  /** If the `data` instruction is allowed for world processors. */
  public allowLogicData = false;

  /** A fresh ruleset with every default applied. */
  static defaults(): GameRules {
    return new GameRules();
  }

  /** Copies this ruleset exactly (Java JsonIO.copy: read(write(object))). */
  copy(): GameRules {
    return GameRules.fromJson(this.toJson());
  }

  /** Copies original map rule data from `source` that may contain new (patched) content. */
  retainContentFields(source: GameRules, isPatchContent: (name: string) => boolean = () => false): void {
    // these fields can't be modified in the custom rules anyway, so force-overwriting them is fine
    this.spawns = source.spawns;
    this.objectives = source.objectives;
    this.weather = source.weather;

    if (source.bannedBlocks.size > 0 && Array.from(source.bannedBlocks).some(isPatchContent)) {
      this.bannedBlocks = new Set(source.bannedBlocks);
    }
    if (source.bannedUnits.size > 0 && Array.from(source.bannedUnits).some(isPatchContent)) {
      this.bannedUnits = new Set(source.bannedUnits);
    }
    if (source.loadout.some((i) => isPatchContent(i.item))) {
      this.loadout = source.loadout.map((i) => new ItemStack(i.item, i.amount));
    }
  }

  /** Returns the gamemode that best fits these rules. */
  mode(): Gamemode {
    if (this.pvp) {
      return Gamemode.pvp;
    } else if (this.editor) {
      return Gamemode.editor;
    } else if (this.attackMode) {
      return Gamemode.attack;
    } else if (this.infiniteResources) {
      return Gamemode.sandbox;
    } else {
      return Gamemode.survival;
    }
  }

  hasEnv(env: number): boolean {
    return (this.env & env) !== 0;
  }

  buildRadius(team: Team): number {
    return !this.teams.get(team).protectCores ? 0 : this.enemyCoreBuildRadius + this.teams.get(team).extraCoreBuildRadius;
  }

  unitBuildSpeed(team: Team): number {
    return this.unitBuildSpeedMultiplier * this.teams.get(team).unitBuildSpeedMultiplier;
  }

  unitCost(team: Team): number {
    return this.unitCostMultiplier * this.teams.get(team).unitCostMultiplier;
  }

  unitDamage(team: Team): number {
    return this.unitDamageMultiplier * this.teams.get(team).unitDamageMultiplier;
  }

  unitHealth(team: Team): number {
    // a 0 here would be a very bad idea.
    return Math.max(this.unitHealthMultiplier * this.teams.get(team).unitHealthMultiplier, 0.000001);
  }

  unitCrashDamage(team: Team): number {
    return this.unitDamage(team) * this.unitCrashDamageMultiplier * this.teams.get(team).unitCrashDamageMultiplier;
  }

  unitMineSpeed(team: Team): number {
    return this.unitMineSpeedMultiplier * this.teams.get(team).unitMineSpeedMultiplier;
  }

  blockHealth(team: Team): number {
    return this.blockHealthMultiplier * this.teams.get(team).blockHealthMultiplier;
  }

  blockDamage(team: Team): number {
    return this.blockDamageMultiplier * this.teams.get(team).blockDamageMultiplier;
  }

  buildSpeed(team: Team): number {
    return this.buildSpeedMultiplier * this.teams.get(team).buildSpeedMultiplier;
  }

  isBannedBlock(block: string): boolean {
    return this.blockWhitelist !== this.bannedBlocks.has(block);
  }

  isBannedUnit(unit: string): boolean {
    return this.unitWhitelist !== this.bannedUnits.has(unit);
  }

  unitActivationDelay(team: Team): number {
    return this.unitFactoryActivationDelay + this.teams.get(team).unitFactoryActivationDelay;
  }

  equals(o: GameRules): boolean {
    const a = this as unknown as Record<string, unknown>;
    const b = o as unknown as Record<string, unknown>;
    for (const k of Object.keys(a)) {
      if (!deepEqual(a[k], b[k])) return false;
    }
    return true;
  }

  /**
   * Serializes to the exact arc-Json shape Mindustry writes into save meta
   * ('rules' tag): Java field names, declaration order, prototype
   * default-skip, arc minimal quoting.
   */
  toJson(): string {
    const d = GameRules.defaults();
    const w: string[] = [];
    const bool = (name: string, v: boolean, dv: boolean): void => {
      if (v !== dv) w.push(`${quoteArcName(name)}:${v ? 'true' : 'false'}`);
    };
    const num = (name: string, v: number, dv: number): void => {
      if (v !== dv) w.push(`${quoteArcName(name)}:${arcNumber(v)}`);
    };

    bool('allowEditRules', this.allowEditRules, d.allowEditRules);
    bool('infiniteResources', this.infiniteResources, d.infiniteResources);
    // teams: never deep-equals the prototype (no equals in Java) -> always written
    w.push(`${quoteArcName('teams')}:${this.teams.toJson()}`);
    bool('waveTimer', this.waveTimer, d.waveTimer);
    bool('waveSending', this.waveSending, d.waveSending);
    bool('waves', this.waves, d.waves);
    bool('airUseSpawns', this.airUseSpawns, d.airUseSpawns);
    bool('wavesSpawnAtCores', this.wavesSpawnAtCores, d.wavesSpawnAtCores);
    bool('pvp', this.pvp, d.pvp);
    bool('pvpAutoPause', this.pvpAutoPause, d.pvpAutoPause);
    bool('pauseDisabled', this.pauseDisabled, d.pauseDisabled);
    bool('waitEnemies', this.waitEnemies, d.waitEnemies);
    bool('attackMode', this.attackMode, d.attackMode);
    bool('editor', this.editor, d.editor);
    bool('derelictRepair', this.derelictRepair, d.derelictRepair);
    bool('canGameOver', this.canGameOver, d.canGameOver);
    bool('coreCapture', this.coreCapture, d.coreCapture);
    bool('reactorExplosions', this.reactorExplosions, d.reactorExplosions);
    bool('possessionAllowed', this.possessionAllowed, d.possessionAllowed);
    bool('schematicsAllowed', this.schematicsAllowed, d.schematicsAllowed);
    bool('damageExplosions', this.damageExplosions, d.damageExplosions);
    bool('fire', this.fire, d.fire);
    bool('randomWaveAI', this.randomWaveAI, d.randomWaveAI);
    bool('unitPayloadUpdate', this.unitPayloadUpdate, d.unitPayloadUpdate);
    bool('unitPayloadsExplode', this.unitPayloadsExplode, d.unitPayloadsExplode);
    bool('unitCapVariable', this.unitCapVariable, d.unitCapVariable);
    bool('hideSpawns', this.hideSpawns, d.hideSpawns);
    num('solarMultiplier', this.solarMultiplier, d.solarMultiplier);
    num('unitBuildSpeedMultiplier', this.unitBuildSpeedMultiplier, d.unitBuildSpeedMultiplier);
    num('unitCostMultiplier', this.unitCostMultiplier, d.unitCostMultiplier);
    num('unitDamageMultiplier', this.unitDamageMultiplier, d.unitDamageMultiplier);
    num('unitHealthMultiplier', this.unitHealthMultiplier, d.unitHealthMultiplier);
    num('unitCrashDamageMultiplier', this.unitCrashDamageMultiplier, d.unitCrashDamageMultiplier);
    num('unitMineSpeedMultiplier', this.unitMineSpeedMultiplier, d.unitMineSpeedMultiplier);
    num('unitFactoryActivationDelay', this.unitFactoryActivationDelay, d.unitFactoryActivationDelay);
    bool('ghostBlocks', this.ghostBlocks, d.ghostBlocks);
    bool('showOtherTeamPings', this.showOtherTeamPings, d.showOtherTeamPings);
    bool('logicUnitControl', this.logicUnitControl, d.logicUnitControl);
    bool('logicUnitBuild', this.logicUnitBuild, d.logicUnitBuild);
    bool('logicUnitDeconstruct', this.logicUnitDeconstruct, d.logicUnitDeconstruct);
    bool('worldProcessorPlayerLink', this.worldProcessorPlayerLink, d.worldProcessorPlayerLink);
    bool('allowEditWorldProcessors', this.allowEditWorldProcessors, d.allowEditWorldProcessors);
    bool('disableWorldProcessors', this.disableWorldProcessors, d.disableWorldProcessors);
    num('blockHealthMultiplier', this.blockHealthMultiplier, d.blockHealthMultiplier);
    num('blockDamageMultiplier', this.blockDamageMultiplier, d.blockDamageMultiplier);
    num('buildCostMultiplier', this.buildCostMultiplier, d.buildCostMultiplier);
    num('buildSpeedMultiplier', this.buildSpeedMultiplier, d.buildSpeedMultiplier);
    num('deconstructRefundMultiplier', this.deconstructRefundMultiplier, d.deconstructRefundMultiplier);
    num('objectiveTimerMultiplier', this.objectiveTimerMultiplier, d.objectiveTimerMultiplier);
    num('enemyCoreBuildRadius', this.enemyCoreBuildRadius, d.enemyCoreBuildRadius);
    bool('polygonCoreProtection', this.polygonCoreProtection, d.polygonCoreProtection);
    bool('placeRangeCheck', this.placeRangeCheck, d.placeRangeCheck);
    bool('cleanupDeadTeams', this.cleanupDeadTeams, d.cleanupDeadTeams);
    bool('onlyDepositCore', this.onlyDepositCore, d.onlyDepositCore);
    bool('allowCoreUnloaders', this.allowCoreUnloaders, d.allowCoreUnloaders);
    num('itemDepositCooldown', this.itemDepositCooldown, d.itemDepositCooldown);
    bool('coreDestroyClear', this.coreDestroyClear, d.coreDestroyClear);
    bool('hideBannedBlocks', this.hideBannedBlocks, d.hideBannedBlocks);
    bool('allowEnvironmentDeconstruct', this.allowEnvironmentDeconstruct, d.allowEnvironmentDeconstruct);
    bool('instantBuild', this.instantBuild, d.instantBuild);
    bool('blockWhitelist', this.blockWhitelist, d.blockWhitelist);
    bool('unitWhitelist', this.unitWhitelist, d.unitWhitelist);
    num('dropZoneRadius', this.dropZoneRadius, d.dropZoneRadius);
    num('waveSpacing', this.waveSpacing, d.waveSpacing);
    num('initialWaveSpacing', this.initialWaveSpacing, d.initialWaveSpacing);
    num('winWave', this.winWave, d.winWave);
    num('unitCap', this.unitCap, d.unitCap);
    bool('disableUnitCap', this.disableUnitCap, d.disableUnitCap);
    num('dragMultiplier', this.dragMultiplier, d.dragMultiplier);
    num('env', this.env, d.env);
    // attributes: no equals in Java -> always written
    w.push(`${quoteArcName('attributes')}:${this.attributes.toJson()}`);
    if (this.sector !== d.sector) w.push(`${quoteArcName('sector')}:${this.sector === null ? 'null' : quoteArcValue(this.sector)}`);
    if (!deepEqual(this.ambientMusic, d.ambientMusic)) {
      w.push(`${quoteArcName('ambientMusic')}:[${(this.ambientMusic ?? []).map((m) => quoteArcValue(m)).join(',')}]`);
    }
    if (!deepEqual(this.darkMusic, d.darkMusic)) {
      w.push(`${quoteArcName('darkMusic')}:[${(this.darkMusic ?? []).map((m) => quoteArcValue(m)).join(',')}]`);
    }
    bool('alwaysPlayMusic', this.alwaysPlayMusic, d.alwaysPlayMusic);
    bool('disableMusic', this.disableMusic, d.disableMusic);
    num('musicVolume', this.musicVolume, d.musicVolume);
    if (!deepEqual(this.spawns, d.spawns)) {
      w.push(`${quoteArcName('spawns')}:[${this.spawns.map((s) => s.toJson()).join(',')}]`);
    }
    if (!deepEqual(this.loadout, d.loadout)) {
      w.push(`${quoteArcName('loadout')}:[${this.loadout.map((s) => s.toJson()).join(',')}]`);
    }
    if (!deepEqual(this.weather, d.weather)) {
      w.push(`${quoteArcName('weather')}:[${this.weather.map((s) => s.toJson()).join(',')}]`);
    }
    if (!deepEqual(this.blockLimits, d.blockLimits)) {
      w.push(`${quoteArcName('blockLimits')}:${recordToJson(this.blockLimits)}`);
    }
    if (!deepEqual(this.bannedBlocks, d.bannedBlocks)) {
      w.push(`${quoteArcName('bannedBlocks')}:${setToJson(this.bannedBlocks)}`);
    }
    if (!deepEqual(this.bannedUnits, d.bannedUnits)) {
      w.push(`${quoteArcName('bannedUnits')}:${setToJson(this.bannedUnits)}`);
    }
    if (!deepEqual(this.revealedBlocks, d.revealedBlocks)) {
      w.push(`${quoteArcName('revealedBlocks')}:${setToJson(this.revealedBlocks)}`);
    }
    if (!deepEqual(this.researched, d.researched)) {
      w.push(`${quoteArcName('researched')}:${setToJson(this.researched)}`);
    }
    // objectives: MapObjectives has a custom serializer -> always written.
    // Runtime state (completed/countup) is merged back first (see
    // setObjectivesWriteSync) so saves match Java field-for-field.
    objectivesWriteSync?.(this);
    w.push(`${quoteArcName('objectives')}:[${this.objectives.map((o) => arcWrite(o)).join(',')}]`);
    if (!deepEqual(this.objectiveFlags, d.objectiveFlags)) {
      w.push(`${quoteArcName('objectiveFlags')}:${setToJson(this.objectiveFlags)}`);
    }
    bool('fog', this.fog, d.fog);
    bool('staticFog', this.staticFog, d.staticFog);
    if (!deepEqual(this.staticColor, d.staticColor)) {
      w.push(`${quoteArcName('staticColor')}:${quoteArcValue(colorHex(this.staticColor))}`);
    }
    if (!deepEqual(this.dynamicColor, d.dynamicColor)) {
      w.push(`${quoteArcName('dynamicColor')}:${quoteArcValue(colorHex(this.dynamicColor))}`);
    }
    bool('lighting', this.lighting, d.lighting);
    if (!deepEqual(this.ambientLight, d.ambientLight)) {
      w.push(`${quoteArcName('ambientLight')}:${quoteArcValue(colorHex(this.ambientLight))}`);
    }
    if (this.defaultTeam !== d.defaultTeam) {
      w.push(`${quoteArcName('defaultTeam')}:${arcNumber(this.defaultTeam.id)}`);
    }
    if (this.waveTeam !== d.waveTeam) {
      w.push(`${quoteArcName('waveTeam')}:${arcNumber(this.waveTeam.id)}`);
    }
    if (!deepEqual(this.cloudColor, d.cloudColor)) {
      w.push(`${quoteArcName('cloudColor')}:${quoteArcValue(colorHex(this.cloudColor))}`);
    }
    if (this.modeName !== d.modeName) {
      w.push(`${quoteArcName('modeName')}:${this.modeName === null ? 'null' : quoteArcValue(this.modeName)}`);
    }
    if (this.mission !== d.mission) {
      w.push(`${quoteArcName('mission')}:${this.mission === null ? 'null' : quoteArcValue(this.mission)}`);
    }
    bool('coreIncinerates', this.coreIncinerates, d.coreIncinerates);
    bool('borderDarkness', this.borderDarkness, d.borderDarkness);
    bool('limitMapArea', this.limitMapArea, d.limitMapArea);
    num('limitX', this.limitX, d.limitX);
    num('limitY', this.limitY, d.limitY);
    num('limitWidth', this.limitWidth, d.limitWidth);
    num('limitHeight', this.limitHeight, d.limitHeight);
    bool('disableOutsideArea', this.disableOutsideArea, d.disableOutsideArea);
    if (!deepEqual(this.tags, d.tags)) {
      const parts = Object.keys(this.tags).map((k) => `${quoteArcName(k)}:${quoteArcValue(this.tags[k])}`);
      w.push(`${quoteArcName('tags')}:{${parts.join(',')}}`);
    }
    if (this.customBackgroundCallback !== d.customBackgroundCallback) {
      w.push(
        `${quoteArcName('customBackgroundCallback')}:${this.customBackgroundCallback === null ? 'null' : quoteArcValue(this.customBackgroundCallback)}`
      );
    }
    if (this.backgroundTexture !== d.backgroundTexture) {
      w.push(
        `${quoteArcName('backgroundTexture')}:${this.backgroundTexture === null ? 'null' : quoteArcValue(this.backgroundTexture)}`
      );
    }
    num('backgroundSpeed', this.backgroundSpeed, d.backgroundSpeed);
    num('backgroundScl', this.backgroundScl, d.backgroundScl);
    num('backgroundOffsetX', this.backgroundOffsetX, d.backgroundOffsetX);
    num('backgroundOffsetY', this.backgroundOffsetY, d.backgroundOffsetY);
    if (!deepEqual(this.planetBackground, d.planetBackground)) {
      w.push(`${quoteArcName('planetBackground')}:${arcWrite(this.planetBackground ?? null)}`);
    }
    if (this.planet !== d.planet) w.push(`${quoteArcName('planet')}:${quoteArcValue(this.planet)}`);
    bool('allowLogicData', this.allowLogicData, d.allowLogicData);

    return `{${w.join(',')}}`;
  }

  /** Parses a rules JSON (arc minimal form or standard JSON); missing fields keep their defaults. */
  static fromJson(json: string | JsonValue): GameRules {
    const data: JsonValue = typeof json === 'string' ? parseArcJson(json) : json;
    const o = jobj(data);
    const r = new GameRules();
    if (o === null) return r;

    r.allowEditRules = jbool(o.allowEditRules, r.allowEditRules);
    r.infiniteResources = jbool(o.infiniteResources, r.infiniteResources);
    if (o.teams !== undefined) r.teams = TeamRules.fromJson(o.teams);
    r.waveTimer = jbool(o.waveTimer, r.waveTimer);
    r.waveSending = jbool(o.waveSending, r.waveSending);
    r.waves = jbool(o.waves, r.waves);
    r.airUseSpawns = jbool(o.airUseSpawns, r.airUseSpawns);
    r.wavesSpawnAtCores = jbool(o.wavesSpawnAtCores, r.wavesSpawnAtCores);
    r.pvp = jbool(o.pvp, r.pvp);
    r.pvpAutoPause = jbool(o.pvpAutoPause, r.pvpAutoPause);
    r.pauseDisabled = jbool(o.pauseDisabled, r.pauseDisabled);
    r.waitEnemies = jbool(o.waitEnemies, r.waitEnemies);
    r.attackMode = jbool(o.attackMode, r.attackMode);
    r.editor = jbool(o.editor, r.editor);
    r.derelictRepair = jbool(o.derelictRepair, r.derelictRepair);
    r.canGameOver = jbool(o.canGameOver, r.canGameOver);
    r.coreCapture = jbool(o.coreCapture, r.coreCapture);
    r.reactorExplosions = jbool(o.reactorExplosions, r.reactorExplosions);
    r.possessionAllowed = jbool(o.possessionAllowed, r.possessionAllowed);
    r.schematicsAllowed = jbool(o.schematicsAllowed, r.schematicsAllowed);
    r.damageExplosions = jbool(o.damageExplosions, r.damageExplosions);
    r.fire = jbool(o.fire, r.fire);
    r.randomWaveAI = jbool(o.randomWaveAI, r.randomWaveAI);
    r.unitPayloadUpdate = jbool(o.unitPayloadUpdate, r.unitPayloadUpdate);
    r.unitPayloadsExplode = jbool(o.unitPayloadsExplode, r.unitPayloadsExplode);
    r.unitCapVariable = jbool(o.unitCapVariable, r.unitCapVariable);
    r.hideSpawns = jbool(o.hideSpawns, r.hideSpawns);
    r.solarMultiplier = jnum(o.solarMultiplier, r.solarMultiplier);
    r.unitBuildSpeedMultiplier = jnum(o.unitBuildSpeedMultiplier, r.unitBuildSpeedMultiplier);
    r.unitCostMultiplier = jnum(o.unitCostMultiplier, r.unitCostMultiplier);
    r.unitDamageMultiplier = jnum(o.unitDamageMultiplier, r.unitDamageMultiplier);
    r.unitHealthMultiplier = jnum(o.unitHealthMultiplier, r.unitHealthMultiplier);
    r.unitCrashDamageMultiplier = jnum(o.unitCrashDamageMultiplier, r.unitCrashDamageMultiplier);
    r.unitMineSpeedMultiplier = jnum(o.unitMineSpeedMultiplier, r.unitMineSpeedMultiplier);
    r.unitFactoryActivationDelay = jnum(o.unitFactoryActivationDelay, r.unitFactoryActivationDelay);
    r.ghostBlocks = jbool(o.ghostBlocks, r.ghostBlocks);
    r.showOtherTeamPings = jbool(o.showOtherTeamPings, r.showOtherTeamPings);
    r.logicUnitControl = jbool(o.logicUnitControl, r.logicUnitControl);
    r.logicUnitBuild = jbool(o.logicUnitBuild, r.logicUnitBuild);
    r.logicUnitDeconstruct = jbool(o.logicUnitDeconstruct, r.logicUnitDeconstruct);
    r.worldProcessorPlayerLink = jbool(o.worldProcessorPlayerLink, r.worldProcessorPlayerLink);
    r.allowEditWorldProcessors = jbool(o.allowEditWorldProcessors, r.allowEditWorldProcessors);
    r.disableWorldProcessors = jbool(o.disableWorldProcessors, r.disableWorldProcessors);
    r.blockHealthMultiplier = jnum(o.blockHealthMultiplier, r.blockHealthMultiplier);
    r.blockDamageMultiplier = jnum(o.blockDamageMultiplier, r.blockDamageMultiplier);
    r.buildCostMultiplier = jnum(o.buildCostMultiplier, r.buildCostMultiplier);
    r.buildSpeedMultiplier = jnum(o.buildSpeedMultiplier, r.buildSpeedMultiplier);
    r.deconstructRefundMultiplier = jnum(o.deconstructRefundMultiplier, r.deconstructRefundMultiplier);
    r.objectiveTimerMultiplier = jnum(o.objectiveTimerMultiplier, r.objectiveTimerMultiplier);
    r.enemyCoreBuildRadius = jnum(o.enemyCoreBuildRadius, r.enemyCoreBuildRadius);
    r.polygonCoreProtection = jbool(o.polygonCoreProtection, r.polygonCoreProtection);
    r.placeRangeCheck = jbool(o.placeRangeCheck, r.placeRangeCheck);
    r.cleanupDeadTeams = jbool(o.cleanupDeadTeams, r.cleanupDeadTeams);
    r.onlyDepositCore = jbool(o.onlyDepositCore, r.onlyDepositCore);
    r.allowCoreUnloaders = jbool(o.allowCoreUnloaders, r.allowCoreUnloaders);
    r.itemDepositCooldown = jnum(o.itemDepositCooldown, r.itemDepositCooldown);
    r.coreDestroyClear = jbool(o.coreDestroyClear, r.coreDestroyClear);
    r.hideBannedBlocks = jbool(o.hideBannedBlocks, r.hideBannedBlocks);
    r.allowEnvironmentDeconstruct = jbool(o.allowEnvironmentDeconstruct, r.allowEnvironmentDeconstruct);
    r.instantBuild = jbool(o.instantBuild, r.instantBuild);
    r.blockWhitelist = jbool(o.blockWhitelist, r.blockWhitelist);
    r.unitWhitelist = jbool(o.unitWhitelist, r.unitWhitelist);
    r.dropZoneRadius = jnum(o.dropZoneRadius, r.dropZoneRadius);
    r.waveSpacing = jnum(o.waveSpacing, r.waveSpacing);
    r.initialWaveSpacing = jnum(o.initialWaveSpacing, r.initialWaveSpacing);
    r.winWave = jnum(o.winWave, r.winWave);
    r.unitCap = jnum(o.unitCap, r.unitCap);
    r.disableUnitCap = jbool(o.disableUnitCap, r.disableUnitCap);
    r.dragMultiplier = jnum(o.dragMultiplier, r.dragMultiplier);
    r.env = jnum(o.env, r.env);
    if (o.attributes !== undefined) r.attributes = Attributes.fromJson(o.attributes);
    if (o.sector !== undefined && o.sector !== null) r.sector = jstr(o.sector);
    const ambient = jarr(o.ambientMusic);
    if (ambient !== null) r.ambientMusic = ambient.map((m) => jstr(m) ?? '');
    const dark = jarr(o.darkMusic);
    if (dark !== null) r.darkMusic = dark.map((m) => jstr(m) ?? '');
    r.alwaysPlayMusic = jbool(o.alwaysPlayMusic, r.alwaysPlayMusic);
    r.disableMusic = jbool(o.disableMusic, r.disableMusic);
    r.musicVolume = jnum(o.musicVolume, r.musicVolume);
    const spawns = jarr(o.spawns);
    if (spawns !== null) r.spawns = spawns.map((s) => SpawnGroup.fromJson(s));
    const loadout = jarr(o.loadout);
    if (loadout !== null) r.loadout = loadout.map((s) => ItemStack.fromJson(s));
    const weather = jarr(o.weather);
    if (weather !== null) r.weather = weather.map((s) => WeatherEntry.fromJson(s));
    if (o.blockLimits !== undefined) r.blockLimits = recordFromJson(o.blockLimits);
    if (o.bannedBlocks !== undefined) r.bannedBlocks = setFromJson(o.bannedBlocks);
    if (o.bannedUnits !== undefined) r.bannedUnits = setFromJson(o.bannedUnits);
    if (o.revealedBlocks !== undefined) r.revealedBlocks = setFromJson(o.revealedBlocks);
    if (o.researched !== undefined) r.researched = setFromJson(o.researched);
    const objectives = jarr(o.objectives);
    if (objectives !== null) r.objectives = objectives.slice();
    if (o.objectiveFlags !== undefined) r.objectiveFlags = setFromJson(o.objectiveFlags);
    r.fog = jbool(o.fog, r.fog);
    r.staticFog = jbool(o.staticFog, r.staticFog);
    if (o.staticColor !== undefined) r.staticColor = colorFromJson(o.staticColor, r.staticColor);
    if (o.dynamicColor !== undefined) r.dynamicColor = colorFromJson(o.dynamicColor, r.dynamicColor);
    r.lighting = jbool(o.lighting, r.lighting);
    if (o.ambientLight !== undefined) r.ambientLight = colorFromJson(o.ambientLight, r.ambientLight);
    if (o.defaultTeam !== undefined) {
      const t = typeof o.defaultTeam === 'number' ? Team.get(o.defaultTeam) : Team.byName(jstr(o.defaultTeam) ?? 'sharded');
      if (t !== null && t !== undefined) r.defaultTeam = t;
    }
    if (o.waveTeam !== undefined) {
      const t = typeof o.waveTeam === 'number' ? Team.get(o.waveTeam) : Team.byName(jstr(o.waveTeam) ?? 'crux');
      if (t !== null && t !== undefined) r.waveTeam = t;
    }
    if (o.cloudColor !== undefined) r.cloudColor = colorFromJson(o.cloudColor, r.cloudColor);
    if (o.modeName !== undefined && o.modeName !== null) r.modeName = jstr(o.modeName);
    if (o.mission !== undefined && o.mission !== null) r.mission = jstr(o.mission);
    r.coreIncinerates = jbool(o.coreIncinerates, r.coreIncinerates);
    r.borderDarkness = jbool(o.borderDarkness, r.borderDarkness);
    r.limitMapArea = jbool(o.limitMapArea, r.limitMapArea);
    r.limitX = jnum(o.limitX, r.limitX);
    r.limitY = jnum(o.limitY, r.limitY);
    r.limitWidth = jnum(o.limitWidth, r.limitWidth);
    r.limitHeight = jnum(o.limitHeight, r.limitHeight);
    r.disableOutsideArea = jbool(o.disableOutsideArea, r.disableOutsideArea);
    if (o.tags !== undefined) {
      const tags: Record<string, string> = {};
      const to = jobj(o.tags);
      if (to !== null) for (const k of Object.keys(to)) tags[k] = jstr(to[k]) ?? '';
      r.tags = tags;
    }
    if (o.customBackgroundCallback !== undefined && o.customBackgroundCallback !== null) {
      r.customBackgroundCallback = jstr(o.customBackgroundCallback);
    }
    if (o.backgroundTexture !== undefined && o.backgroundTexture !== null) {
      r.backgroundTexture = jstr(o.backgroundTexture);
    }
    r.backgroundSpeed = jnum(o.backgroundSpeed, r.backgroundSpeed);
    r.backgroundScl = jnum(o.backgroundScl, r.backgroundScl);
    r.backgroundOffsetX = jnum(o.backgroundOffsetX, r.backgroundOffsetX);
    r.backgroundOffsetY = jnum(o.backgroundOffsetY, r.backgroundOffsetY);
    if (o.planetBackground !== undefined && o.planetBackground !== null) r.planetBackground = o.planetBackground;
    const planet = jstr(o.planet);
    if (planet !== null) r.planet = planet;
    r.allowLogicData = jbool(o.allowLogicData, r.allowLogicData);

    return r;
  }
}

// ===========================================================================
// GameStats (mindustry.game.GameStats)
// ===========================================================================

/** Statistics for this save/game. Displayed after game over. */
export class GameStats {
  /** Enemy (red team) units destroyed. */
  public enemyUnitsDestroyed = 0;
  /** Total waves lasted. */
  public wavesLasted = 0;
  /** Friendly buildings fully built. */
  public buildingsBuilt = 0;
  /** Friendly buildings fully deconstruction. */
  public buildingsDeconstructed = 0;
  /** Friendly buildings destroyed. */
  public buildingsDestroyed = 0;
  /** Total units created by any means. */
  public unitsCreated = 0;
  /** Record of blocks that have been placed by count. Used for objectives only. */
  public placedBlockCount: Record<string, number> = {};
  /** Record of enemy blocks that have been destroyed (from any source) by count. */
  public destroyedBlockCount: Record<string, number> = {};
  /** Record of items that have entered the core through transport blocks. Used for tutorial objectives only. */
  public coreItemCount: Record<string, number> = {};

  getPlaced(block: string): number {
    return this.placedBlockCount[block] ?? 0;
  }

  getDestroyed(block: string): number {
    return this.destroyedBlockCount[block] ?? 0;
  }

  toJson(): string {
    const d = new GameStats();
    const w: string[] = [];
    const num = (name: string, v: number, dv: number): void => {
      if (v !== dv) w.push(`${quoteArcName(name)}:${arcNumber(v)}`);
    };
    num('enemyUnitsDestroyed', this.enemyUnitsDestroyed, d.enemyUnitsDestroyed);
    num('wavesLasted', this.wavesLasted, d.wavesLasted);
    num('buildingsBuilt', this.buildingsBuilt, d.buildingsBuilt);
    num('buildingsDeconstructed', this.buildingsDeconstructed, d.buildingsDeconstructed);
    num('buildingsDestroyed', this.buildingsDestroyed, d.buildingsDestroyed);
    num('unitsCreated', this.unitsCreated, d.unitsCreated);
    if (!deepEqual(this.placedBlockCount, d.placedBlockCount)) {
      w.push(`${quoteArcName('placedBlockCount')}:${recordToJson(this.placedBlockCount)}`);
    }
    if (!deepEqual(this.destroyedBlockCount, d.destroyedBlockCount)) {
      w.push(`${quoteArcName('destroyedBlockCount')}:${recordToJson(this.destroyedBlockCount)}`);
    }
    if (!deepEqual(this.coreItemCount, d.coreItemCount)) {
      w.push(`${quoteArcName('coreItemCount')}:${recordToJson(this.coreItemCount)}`);
    }
    return `{${w.join(',')}}`;
  }

  static fromJson(json: string | JsonValue): GameStats {
    const data: JsonValue = typeof json === 'string' ? parseArcJson(json) : json;
    const o = jobj(data);
    const r = new GameStats();
    if (o === null) return r;
    r.enemyUnitsDestroyed = jnum(o.enemyUnitsDestroyed, 0);
    r.wavesLasted = jnum(o.wavesLasted, 0);
    r.buildingsBuilt = jnum(o.buildingsBuilt, 0);
    r.buildingsDeconstructed = jnum(o.buildingsDeconstructed, 0);
    r.buildingsDestroyed = jnum(o.buildingsDestroyed, 0);
    r.unitsCreated = jnum(o.unitsCreated, 0);
    if (o.placedBlockCount !== undefined) r.placedBlockCount = recordFromJson(o.placedBlockCount);
    if (o.destroyedBlockCount !== undefined) r.destroyedBlockCount = recordFromJson(o.destroyedBlockCount);
    if (o.coreItemCount !== undefined) r.coreItemCount = recordFromJson(o.coreItemCount);
    return r;
  }
}

// ===========================================================================
// GameState (mindustry.core.GameState)
// ===========================================================================

/** Current game state (GameState.State). */
export enum State {
  paused,
  playing,
  menu,
}

/** Minimal stand-in for mindustry.maps.Map until the maps wave owns the real class. */
export interface GameMapInfo {
  name: string;
  tags: Record<string, string>;
  width?: number;
  height?: number;
  /** number of spawn points (Gamemode validators) */
  spawns?: number;
  /** number of teams present (Gamemode validators) */
  teams?: number;
}

/** Map with no data (Vars.emptyMap). */
export const emptyMap: GameMapInfo = { name: '', tags: {} };

/**
 * Java mindustry.game.Difficulty multipliers (Difficulty.java L6-10), the
 * subset refreshCampaignMultipliers needs. The canonical UI copy (with names
 * + percentStat formatters) is dialogs-campaign's DIFFICULTIES table; state
 * cannot import UI modules, so the 5 values are duplicated here — keep in
 * sync. Ordinal order: 0 casual … 4 eradication; default normal (2).
 */
const DIFFICULTY_MULTIPLIERS: ReadonlyArray<{ enemySpawn: number; waveTime: number }> = [
  { enemySpawn: 0.5, waveTime: 2 },    // casual
  { enemySpawn: 0.75, waveTime: 1.5 }, // easy
  { enemySpawn: 1, waveTime: 1 },      // normal
  { enemySpawn: 1.5, waveTime: 0.8 },  // hard
  { enemySpawn: 2, waveTime: 0.6 },    // eradication
];

export class GameState {
  /** Current wave number, can be anything in non-wave modes. */
  public wave = 1;
  /** Wave countdown in ticks. */
  public wavetime = 0;
  /** Logic tick. */
  public tick = 0;
  /** Continuously ticks up every non-paused update. */
  public updateId = 0;
  /** Whether the game is in game over state. */
  public gameOver = false;
  /** For the campaign, this is whether the map is in a "after game over" state. In this state, the game is always paused. */
  public afterGameOver = false;
  /** Whether the player's team won the match. */
  public won = false;
  /** Server ticks/second. Only valid in multiplayer. */
  public serverTps = -1;
  /** Map that is currently being played on. */
  public map: GameMapInfo = emptyMap;
  /** The current game rules. */
  public rules = new GameRules();
  /** Statistics for this save/game. Displayed after game over. */
  public stats = new GameStats();
  /** Global attributes of the environment, calculated by weather. */
  public envAttrs = new Attributes();
  /** Team data. Gets reset every new game. */
  public teams = new Teams();
  /** Number of enemies in the game; only used clientside in servers. */
  public enemies = 0;
  /** Map being playtested (not edited!) */
  public playtestingMap: GameMapInfo | null = null;

  /**
   * Web-port hook standing in for `spawner.spawnEnemies()` — the WaveSpawner
   * module (entities wave) assigns this; `runWave()` calls it.
   */
  public waveRunner: (() => void) | null = null;

  /**
   * Web-port hook for the campaign difficulty multiplier that Java reads from
   * `state.getPlanet().campaignRules.difficulty.waveTimeMultiplier` (Logic.java
   * L272/L322) — cached here because the planet CampaignRules model lives in
   * the UI layer (dialogs-campaign). Refreshed on every transition into a
   * game (see refreshCampaignMultipliers) and after the CampaignRulesDialog
   * applies new rules (dialogs-campaign applyCampaignRules). W12-R9b C1.
   */
  public campaignWaveTimeMultiplier = 1;
  /** Java state.rules.sector.planet.campaignRules.difficulty.enemySpawn —
   * live enemy spawn multiplier for campaign waves (WaveSpawner.java L76-82,
   * W12-A7c D7a); same caching/refresh as campaignWaveTimeMultiplier. */
  public campaignEnemySpawnMultiplier = 1;

  private st: State = State.menu;

  constructor() {
    setTeamsInstance(this.teams);
  }

  public boss(): unknown | null {
    return this.teams.bosses[0] ?? null;
  }

  public set(astate: State): void {
    //nothing to change.
    if (this.st === astate) return;
    Events.fire(new StateChangeEvent(this.st, astate));
    this.st = astate;
    // W12-R9b C1: Java reads the planet's campaign difficulty multipliers
    // LIVE (Logic.java L272/L322, WaveSpawner.java L80-81) so a save-resume
    // picks them up implicitly; the port caches them (see the field docs), so
    // re-read them on every transition INTO a game — this covers fresh
    // launches (logic.beginRun → play → set(playing), before play() computes
    // the grace-period wavetime) AND save-resume (game.ts loadSave:
    // SaveIO.load → set(playing), which does NOT go through beginRun).
    // Unpausing also passes through here — the re-read is idempotent.
    if (astate === State.playing) this.refreshCampaignMultipliers();
  }

  /**
   * Re-reads the current planet's stored CampaignRules difficulty (the
   * Planet.saveRules settings key, Planet.java L252-256 — same source
   * dialogs-campaign's loadCampaignRules reads) into the cached campaign
   * multipliers. Defaults to Difficulty.normal when nothing is stored.
   */
  public refreshCampaignMultipliers(): void {
    if (this.rules.sector === null) {
      this.campaignWaveTimeMultiplier = 1;
      this.campaignEnemySpawnMultiplier = 1;
      return;
    }
    const stored = Core.settings?.getJson<{
      /** Java Difficulty ordinal: 0 casual … 4 eradication. */
      difficulty?: number;
    }>(`${this.getPlanet()}-campaign-rules`, {});
    const ordinal = stored?.difficulty;
    // Java mindustry.game.Difficulty (Difficulty.java L6-10). Values kept in
    // sync with dialogs-campaign's DIFFICULTIES table (the canonical UI copy).
    const mult = DIFFICULTY_MULTIPLIERS[ordinal ?? 2] ?? DIFFICULTY_MULTIPLIERS[2]!;
    this.campaignWaveTimeMultiplier = mult.waveTime;
    this.campaignEnemySpawnMultiplier = mult.enemySpawn;
  }

  public hasSpawns(): boolean {
    return (
      this.rules.waves && ((this.rules.waveTeam.cores().length > 0 && this.rules.attackMode) || this.rules.spawns.length > 0)
    );
  }

  /** Note that being in a campaign does not necessarily mean having a sector. */
  get isCampaign(): boolean {
    return this.rules.sector != null;
  }

  public hasSector(): boolean {
    return this.rules.sector != null;
  }

  public getSector(): string | null {
    return this.rules.sector;
  }

  /** Java: sector != null ? sector.planet : rules.planet (sector is "planet-id" here). */
  public getPlanet(): string {
    if (this.rules.sector !== null) {
      const idx = this.rules.sector.lastIndexOf('-');
      return idx === -1 ? this.rules.planet : this.rules.sector.substring(0, idx);
    }
    return this.rules.planet;
  }

  get isEditor(): boolean {
    return this.rules.editor;
  }

  get isPaused(): boolean {
    return this.st === State.paused;
  }

  /** @return whether there is an unpaused game in progress. */
  get isPlaying(): boolean {
    return this.st === State.playing;
  }

  /** @return whether the current state is *not* the menu. */
  get isGame(): boolean {
    return this.st !== State.menu;
  }

  get isMenu(): boolean {
    return this.st === State.menu;
  }

  public is(astate: State): boolean {
    return this.st === astate;
  }

  public getState(): State {
    return this.st;
  }

  /** Convenience delegation (Java code reads rules.defaultTeam). */
  get defaultTeam(): Team {
    return this.rules.defaultTeam;
  }

  /** Web-port helper: whether in-game rules editing is available. Java shows the customize button when rules.allowEditRules && (net.server() || !net.active()); there is no direct Java method. */
  public canEditMode(): boolean {
    return this.rules.allowEditRules && this.isGame;
  }

  /** @return whether the wave timer is paused due to enemies (Logic.isWaitingWave). */
  public isWaitingWave(): boolean {
    return (
      (this.rules.waitEnemies || (this.wave >= this.rules.winWave && this.rules.winWave > 0)) && this.enemies > 0
    );
  }

  /**
   * Wave-timer update, ported from Logic.update()'s wave section (GameState
   * itself has no update() in Java; the Logic module owns the frame loop).
   * The `tick`/`updateId` counters are advanced by the Logic port.
   */
  public update(): void {
    // Java Logic.update gates the whole wave section on !net.active()
    // (Logic.java: `if(state.rules.waves && state.rules.waveTimer &&
    // !state.isEditor() && !net.active())` — an MP client must not tick the
    // wave timer locally either; the server owns waves and broadcasts them).
    // `isNetClient` is a plain flag set by net-client (no import — avoids a
    // state.ts ↔ net-client.ts cycle; the brief's registry pattern).
    if (this.isNetClient) return;
    if (this.rules.waves && this.rules.waveTimer && !this.gameOver) {
      if (!this.isWaitingWave()) {
        this.wavetime = Math.max(this.wavetime - Time.delta, 0);
      }
    }
    // Java also gates this on !net.client(); the web port is singleplayer here.
    if (this.wavetime <= 0 && this.rules.waves) {
      this.runWave();
    }
  }

  /**
   * True while a multiplayer client connection is live (net-client sets it on
   * world load and clears it on close — the Java analog is `net.active()` for
   * the wave logic above). Plain field: net-client already imports state.ts,
   * so wiring goes state ← net-client with no reverse import.
   */
  isNetClient = false;

  /** Logic.runWave: spawn enemies, advance the wave, reset the timer, fire WaveEvent. */
  public runWave(): void {
    if (this.waveRunner !== null) this.waveRunner();
    this.wave++;
    this.wavetime = this.rules.waveSpacing * (this.isCampaign ? this.campaignWaveTimeMultiplier : 1);
    Events.fire(new WaveEvent());
  }

  public skipWave(): void {
    this.runWave();
  }

  /**
   * Resets all state for a new game / return to menu. Java (Logic.reset)
   * replaces the GameState object; this port resets in place so module-level
   * `state` imports stay valid, firing the same events in the same order.
   */
  public reset(): void {
    Events.fire(new ResetEvent());
    const prev = this.st;
    this.wave = 1;
    this.wavetime = 0;
    this.tick = 0;
    this.updateId = 0;
    this.gameOver = false;
    this.afterGameOver = false;
    this.won = false;
    this.serverTps = -1;
    this.enemies = 0;
    this.map = emptyMap;
    this.playtestingMap = null;
    this.rules = new GameRules();
    this.stats = new GameStats();
    this.envAttrs = new Attributes();
    this.teams = new Teams();
    this.campaignWaveTimeMultiplier = 1;
    this.campaignEnemySpawnMultiplier = 1;
    setTeamsInstance(this.teams);
    this.st = State.menu;
    Events.fire(new StateChangeEvent(prev, State.menu));
  }
}

/** The global GameState singleton (Vars.state). */
export const state: GameState = new GameState();

// wire the teams module to this singleton (avoids a runtime import cycle)
bindGameState(state);

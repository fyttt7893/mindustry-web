/**
 * Content framework — port of mindustry.ctype.* (ContentType, Content, UnlockableContent,
 * MappableContent) + mindustry.core.ContentLoader.
 * ORDER IS CRITICAL: content ids are positional and saved in maps/saves.
 */
export enum ContentType {
  item, block, mech_UNUSED, bullet, liquid, status, unit, weather,
  effect_UNUSED, sector, loadout_UNUSED, typeid_UNUSED, error, planet,
  ammo_UNUSED, team, unitCommand, unitStance,
}

export const ContentTypeAll: ContentType[] = [
  ContentType.item, ContentType.block, ContentType.mech_UNUSED, ContentType.bullet,
  ContentType.liquid, ContentType.status, ContentType.unit, ContentType.weather,
  ContentType.effect_UNUSED, ContentType.sector, ContentType.loadout_UNUSED,
  ContentType.typeid_UNUSED, ContentType.error, ContentType.planet,
  ContentType.ammo_UNUSED, ContentType.team, ContentType.unitCommand, ContentType.unitStance,
];
const ContentTypeNames = [
  'item', 'block', 'mech', 'bullet', 'liquid', 'status', 'unit', 'weather',
  'effect', 'sector', 'loadout', 'typeid', 'error', 'planet',
  'ammo', 'team', 'unitCommand', 'unitStance',
];

/**
 * Minimal bundle surface used by the localized-name lookups below.
 * Shape matches the `bundle` object installed by core/bundles.ts loadBundles()
 * (also reachable as Core.bundle / globalThis.__mindustryBundle).
 */
interface BundleLike {
  get(key: string, args?: (string | number)[]): string;
  has(key: string): boolean;
}

/** The installed game bundle, or null before boot / after a failed load. */
function activeBundle(): BundleLike | null {
  return ((globalThis as unknown as { __mindustryBundle?: BundleLike }).__mindustryBundle) ?? null;
}

export abstract class Content {
  id = -1;
  constructor(public readonly type: ContentType) {}

  /**
   * Localized display name.
   *
   * Java: UnlockableContent ctor (mindustry/ctype/UnlockableContent.java L90):
   * `localizedName = Core.bundle.get(getContentType() + "." + name + ".name", name)`
   * where `getContentType()` stringifies to the ContentType enum constant name —
   * "item"/"block"/"unit"/"liquid"/"status"/"weather"/"planet"/"sector" — giving
   * keys like `item.copper.name`, `block.conveyor.name`, `planet.serpulo.name`.
   * A missing key falls back to the raw internal name (two-arg bundle.get), so
   * e.g. bullets/floors without bundle entries show their internal name.
   *
   * Deviation (port): looked up lazily on access instead of once in the
   * constructor — boot loads bundles before creating content, and laziness keeps
   * names correct after the port's runtime locale hot-swap (dialogs.ts
   * languageDialog reloads bundles without restarting, unlike desktop Java).
   */
  get localizedName(): string {
    const name = (this as unknown as { name?: string }).name;
    if (typeof name !== 'string') return '';
    const b = activeBundle();
    if (b == null) return name;
    // Java: ContentType.name() prefix; indexes match the ContentType enum.
    const prefix = ContentTypeNames[this.type];
    if (prefix === undefined) return name;
    const key = `${prefix}.${name}.name`;
    return b.has(key) ? b.get(key) : name;
  }

  abstract get contentType(): ContentType;
}

export abstract class MappableContent extends Content {
  constructor(public readonly type: ContentType, public readonly name: string) { super(type); }
  get contentType(): ContentType { return this.type; }
  toString(): string { return this.name; }
}

export abstract class UnlockableContent extends MappableContent {
  /**
   * Localized description, or null when the content has none.
   *
   * Java: UnlockableContent ctor L91 —
   * `description = Core.bundle.getOrNull(getContentType() + "." + name + ".description")`.
   * Lazy for the port's runtime locale hot-swap (see Content.localizedName).
   */
  get description(): string | null {
    return contentBundleString(this, 'description');
  }

  /** Java: UnlockableContent ctor L92 — `...getOrNull(... ".details")`. */
  get details(): string | null {
    return contentBundleString(this, 'details');
  }

  /** Java: UnlockableContent ctor L93 — `...getOrNull(... ".credit")`. */
  get credit(): string | null {
    return contentBundleString(this, 'credit');
  }

  unlocked = false;
  /** icon region name in atlas */
  abstract icon(): string;
}

/** Shared lookup for the per-content `.description/.details/.credit` bundle keys. */
function contentBundleString(c: Content, suffix: string): string | null {
  const name = (c as unknown as { name?: string }).name;
  if (typeof name !== 'string') return null;
  const b = activeBundle();
  if (b == null) return null;
  const prefix = ContentTypeNames[c.type];
  if (prefix === undefined) return null;
  const key = `${prefix}.${name}.${suffix}`;
  return b.has(key) ? b.get(key) : null;
}

/** mindustry.core.ContentLoader — ordered registries per type. */
export class ContentLoader {
  readonly maps: ContentType[] = [];
  private readonly contentMap: Content[][] = [];
  private byName: Map<string, Content> = new Map();
  private temporaryMapper: Content[][] | null = null;

  constructor() {
    for (const t of ContentTypeAll) this.contentMap[t] = [];
  }

  /** register content in current list order, assigning ids. */
  handle<T extends Content>(c: T): T {
    const arr = this.contentMap[c.type];
    c.id = arr.length;
    arr.push(c);
    if (c instanceof MappableContent) this.byName.set(c.name, c);
    return c;
  }

  each(handler: (c: Content) => void): void {
    for (const arr of this.contentMap) for (const c of arr) handler(c);
  }

  count(type: ContentType): number { return this.contentMap[type].length; }
  byType(type: ContentType): Content[] { return this.contentMap[type]; }

  getByName<T extends Content = Content>(type: ContentType, name: string): T | null {
    // Java ContentLoader.getByName: per-type name lookup — an item and a block
    // may share a name (e.g. "sand"), and the requested type must win (the
    // flat byName map holds whichever registered last). (W9-A4a)
    const hit = this.byName.get(name);
    if (hit != null && hit.type === type) return hit as T;
    const arr = this.contentMap[type];
    if (arr !== undefined) {
      for (const c of arr) {
        if ((c as unknown as { name?: string }).name === name) return c as T;
      }
    }
    return null;
  }

  /** id-based lookup honoring temporary save mapping. */
  get<T extends Content = Content>(type: ContentType, id: number): T {
    const map = this.temporaryMapper;
    if (map) {
      const arr = map[type];
      if (arr && id >= 0 && id < arr.length && arr[id]) return arr[id] as T;
    }
    const arr = this.contentMap[type] as T[];
    return arr[id];
  }

  setTemporaryMapper(map: Content[][] | null): void { this.temporaryMapper = map; }

  logContent(): void {
    for (let i = 0; i < ContentTypeAll.length; i++) {
      const arr = this.contentMap[ContentTypeAll[i]];
      if (arr.length) console.log(`[content] ${ContentTypeNames[i]}: ${arr.length}`);
    }
  }
}

export const content = new ContentLoader();

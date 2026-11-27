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

export abstract class Content {
  id = -1;
  constructor(public readonly type: ContentType) {}
  /** localized name via Core.bundle */
  get localizedName(): string {
    const b = (globalThis as any).__mindustryBundle;
    return b ? b.get(`${this.type}_${(this as any).name}`) ?? (this as any).name : (this as any).name;
  }
  abstract get contentType(): ContentType;
}

export abstract class MappableContent extends Content {
  constructor(public readonly type: ContentType, public readonly name: string) { super(type); }
  get contentType(): ContentType { return this.type; }
  toString(): string { return this.name; }
}

export abstract class UnlockableContent extends MappableContent {
  description = '';
  details = '';
  unlocked = false;
  /** icon region name in atlas */
  abstract icon(): string;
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
    return (this.byName.get(name) as T) ?? null;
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

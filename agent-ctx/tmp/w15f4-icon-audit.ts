// W15-F4 scratch harness (agent-ctx/tmp — NOT part of the build).
// Static resolution audit of the tech-tree hover icons:
//  - node button icon chain (port contentIcon vs Java UnlockableContent.loadIcon/uiIcon)
//  - hover info-table requirement item icons (item-<name>-ui)
// against the real sprites.aatls region list (same u16 walk as region.ts parseAatls).
import { readFileSync } from 'node:fs';

// ---- parse aatls region names (mirrors arc/graphics/region.ts parseAatls) ----
function parseRegionNames(path: string): Set<string> {
  const data = readFileSync(path);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = 0;
  const rdStr = (): string => {
    const len = view.getUint16(pos); pos += 2;
    const s = data.toString('utf8', pos, pos + len); pos += len;
    return s;
  };
  const rdByte = (): number => view.getUint8(pos++);
  const rdShort = (): number => { const v = view.getInt16(pos); pos += 2; return v; };
  const rdInt = (): number => { const v = view.getInt32(pos); pos += 4; return v; };
  pos = 6; // skip 'AATLS' magic + version
  const names = new Set<string>();
  while (pos < data.length) {
    const marker = rdByte();
    if (marker !== 1) throw new Error(`Invalid page marker at ${pos}`);
    rdStr(); // image
    rdShort(); rdShort(); // width, height
    rdByte(); rdByte(); rdByte(); rdByte(); // filters + wraps
    const count = rdInt();
    for (let j = 0; j < count; j++) {
      names.add(rdStr());
      rdShort(); rdShort(); rdShort(); rdShort(); // left, top, w, h
      if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); }
      if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); }
      if (rdByte()) { rdShort(); rdShort(); rdShort(); rdShort(); }
    }
  }
  return names;
}

const atlas = parseRegionNames('/home/z/my-project/public/assets/sprites/sprites.aatls');
console.log('atlas regions:', atlas.size);

// ---- content name sets (source-scrape; same convention as the registries) ----
const src = (f: string) => readFileSync('/home/z/my-project/src/game/mindustry/content/' + f, 'utf8');
const grab = (re: RegExp, s: string) => [...s.matchAll(re)].map((m) => m[1]);
const unitNames = new Set(grab(/new UnitType\('([a-z0-9-]+)'/g, src('units.ts')));
const itemNames = new Set(grab(/new Item\('([a-z0-9-]+)'/g, src('items.ts')));
const liquidNames = new Set(grab(/new Liquid\('([a-z0-9-]+)'/g, src('liquids.ts')));
const sectorNames = new Set(grab(/new SectorPreset\('([a-z0-9-]+)'/g, src('planets.ts')));

// ---- trees ----
const { SerpuloTechTree, ErekirTechTree } = await import('/home/z/my-project/src/game/mindustry/content/techtree.ts');

// Java UnlockableContent.loadIcon (v159.7 L108-118) — fullIcon chain per type
function javaFullIcon(type: string, name: string): string | null {
  const chain = [
    `${type}-${name}-full`,
    `${name}-full`,
    `${name}`,
    `${type}-${name}`,
    `${name}1`,
  ];
  for (const c of chain) if (atlas.has(c)) return c;
  return null;
}
function javaUiIcon(type: string, name: string): string | null {
  const ui = `${type}-${name}-ui`;
  if (atlas.has(ui)) return ui;
  return javaFullIcon(type, name);
}
// port contentIcon (dialogs-info.ts L183-198): [`${t}-${c.name}-ui`, c.icon()]
// c.icon() per port class: item -> `item-<n>`, liquid -> `liquid-<n>`, status -> `status-<n>`,
// weather -> `<n>`, planet -> `planet-<n>`, sector -> `sector-<n>`; block = block.ts loadIcon
// chain (W14-A7d: `block-<n>-full` → `<n>-full` → `<n>` → `block-<n>` → `<n>1`); unit ->
// content/units.ts icon() (check below).
function portIcon(type: string, name: string): string | null {
  const ui = `${type}-${name}-ui`;
  if (atlas.has(ui)) return ui;
  if (type === 'block') return javaFullIcon(type, name); // block.ts chain == Java fullIcon chain (verified W14-A7d)
  const fallbacks: Record<string, string[]> = {
    item: [`item-${name}`],
    liquid: [`liquid-${name}`],
    status: [`status-${name}`],
    sector: [`sector-${name}`],
    unit: [`unit-${name}`],
    weather: [name],
    planet: [`planet-${name}`],
  };
  for (const f of fallbacks[type] ?? []) if (atlas.has(f)) return f;
  return null;
}

// unit icon() in the port:
const unitsSrc = src('units.ts');
const unitIconImpl = /icon\(\)[^}]*}/.exec(unitsSrc)?.[0]?.slice(0, 160) ?? '(not found)';
console.log('--- port UnitType.icon() impl snippet:\n', unitIconImpl);

function typeOf(name: string): string {
  if (blockLike(name)) return 'block';
  if (unitNames.has(name)) return 'unit';
  if (itemNames.has(name)) return 'item';
  if (liquidNames.has(name)) return 'liquid';
  if (sectorNames.has(name)) return 'sector';
  return 'block'; // default: assume block (tech trees are block-dominated)
}
// blocks: any tech-tree node not in the other registries
function blockLike(name: string): boolean {
  return !unitNames.has(name) && !itemNames.has(name) && !liquidNames.has(name) && !sectorNames.has(name);
}

let nodes = 0, mismatches = 0, missing = 0;
const rows: string[] = [];
function walk(n: any, tree: string) {
  const name: string = n.content;
  const type = typeOf(name);
  nodes++;
  const port = portIcon(type, name);
  const java = javaUiIcon(type, name);
  if (port !== java) { mismatches++; rows.push(`MISMATCH ${tree}/${type}/${name}: port=${port} java=${java}`); }
  if (port == null) { missing++; rows.push(`MISSING ${tree}/${type}/${name} (java=${java})`); }
  // requirement items (explicit overrides only in data; runtime derives from build cost)
  for (const r of n.requirements ?? []) {
    const iname: string = r.item ?? r[0];
    const item = `item-${iname}-ui`;
    const itemFallback = `item-${iname}`;
    const resolved = atlas.has(item) ? item : atlas.has(itemFallback) ? itemFallback : null;
    if (resolved == null) rows.push(`REQ-ITEM-MISSING ${tree}/${name} req ${iname}`);
  }
  for (const c of n.children ?? []) walk(c, tree);
}
walk(SerpuloTechTree[0], 'serpulo');
walk(ErekirTechTree[0], 'erekir');
console.log(`nodes=${nodes} chain mismatches=${mismatches} missing=${missing}`);
console.log(rows.slice(0, 40).join('\n') || '(no mismatches/missing)');

// requirement items of every BLOCK derive from build requirements at runtime —
// audit ALL items referenced by any block's requirements via Block.itemCapacity?
// Simpler: audit ALL registered items' ui icons.
let badItems = 0;
for (const n of itemNames) {
  if (!atlas.has(`item-${n}-ui`) && !atlas.has(`item-${n}`)) { badItems++; console.log('ITEM-ICON-MISSING', n); }
}
console.log('items total', itemNames.size, 'missing ui+fallback', badItems);

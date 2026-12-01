/* W9-A5 static verification: run the REAL content.ts getters + bundles.ts loader in bun
   with an fs-backed BundleIo, then resolve the mission's sample list. Dev-only. */
import fs from 'node:fs';
import path from 'node:path';

const root = '/home/z/my-project';
const io = {
  async fetchText(p: string): Promise<string | null> {
    try { return fs.readFileSync(path.join(root, 'public/assets', p), 'utf8'); } catch { return null; }
  },
  async listBundles(): Promise<string[]> { return ['zh_CN']; },
};

const { loadBundles } = await import(`${root}/src/game/mindustry/core/bundles.ts`);
const { Item, Liquid, StatusEffect, Weather } = await import(`${root}/src/game/mindustry/type/types.ts`);

const cases: Array<[string, string]> = [
  ['item', 'copper'], ['item', 'lead'], ['item', 'phase-fabric'], ['item', 'surge-alloy'],
  ['liquid', 'water'], ['liquid', 'slag'], ['liquid', 'cryofluid'],
  ['status', 'burning'], ['status', 'wet'], ['status', 'none'],
  ['weather', 'rain'], ['weather', 'snowing'],
];

function run(label: string) {
  const mk = (prefix: string, name: string): { localizedName: string; description: string | null } => {
    switch (prefix) {
      case 'item': return new Item(name);
      case 'liquid': return new Liquid(name);
      case 'status': return new StatusEffect(name);
      default: return new Weather(name);
    }
  };
  console.log(`\n== ${label} ==`);
  let bad = 0;
  for (const [t, n] of cases) {
    const c = mk(t, n);
    const raw = /^\d+_/.test(c.localizedName) || c.localizedName === n;
    const desc = c.description;
    console.log(`  ${t}.${n}: name="${c.localizedName}"${raw ? '  <-- RAW FALLBACK' : ''} desc="${(desc ?? 'null').slice(0, 40)}..."`);
    if (raw) bad++;
  }
  return bad;
}

await loadBundles(undefined, io); // English default
let bad = run('default (en) bundle');
await loadBundles('zh_CN', io);
bad += run('zh_CN bundle');
console.log(bad === 0 ? '\nALL SAMPLES LOCALIZED (no raw/numeric fallbacks)' : `\n${bad} SAMPLES STILL RAW`);

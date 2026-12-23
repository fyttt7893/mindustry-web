async function tryImport(order: string[], label: string) {
  try {
    for (const m of order) await import(m);
    console.log('OK  ', label);
    return true;
  } catch (e) {
    console.log('FAIL', label, '-', (e as Error).message?.split('\n')[0]);
    return false;
  }
}
const g = '../../src/game/mindustry/';
const a = '../../src/game/arc/';
await tryImport([g + 'entities/bullets.ts'], 'entities/bullets first');
await tryImport([g + 'entities/bullets.ts', g + 'world/blocks/defense.ts'], 'entities/bullets, defense');
await tryImport([g + 'entities/effects.ts', g + 'entities/bullets.ts', g + 'world/blocks/defense.ts'], 'effects,bullets,defense');

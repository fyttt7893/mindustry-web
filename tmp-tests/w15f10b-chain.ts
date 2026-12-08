const mods = [
  '@/game/mindustry/core/content',
  '@/game/mindustry/world/world',
  '@/game/mindustry/content/items',
  '@/game/mindustry/game/research',
  '@/game/arc/settings',
];
for (const m of mods) {
  try { await import(m); console.log('[chain] OK', m); }
  catch (e) { console.log('[chain] FAIL', m, '-', e instanceof Error ? e.message : e); break; }
}

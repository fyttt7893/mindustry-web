// W12-A6b headless probe: does planet3d import cleanly under bun (no DOM)?
try {
  const m = await import('@/game/mindustry/graphics/planet3d');
  console.log('IMPORT OK. exports:', Object.keys(m).join(', '));
} catch (e) {
  console.log('IMPORT FAILED:', (e as Error).message);
  console.log((e as Error).stack?.split('\n').slice(0, 6).join('\n'));
}

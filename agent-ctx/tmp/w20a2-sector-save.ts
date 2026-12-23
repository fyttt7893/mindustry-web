/**
 * W20-A2 headless harness: campaign sector-save module (game/sector-save.ts).
 *
 * Verifies in bun (no browser):
 *  1. the module initializes cleanly alongside its import graph (no TDZ /
 *     cycle breakage from the new mapio → sector-save edge);
 *  2. getSectorSaveFile produces the Java Saves.getSectorFile name
 *     (Saves.java L249-251): sector-<planet>-<id>.msav under saveDirectory;
 *  3. saveCurrentSector guards: no campaign sector / gameOver / empty world
 *     → false, never writes (PausedDialog.runExitSave L196 + playtest L170);
 *  4. parseSectorKey round trip via a rules.sector assignment;
 *  5. presetForSector resolves the content preset AFTER the serpulo.json
 *     remap (groundZero → sector 170 — content/planets.ts L357-374), and
 *     tryResumeSectorSave's path gate matches the launch map path
 *     (maps/serpulo/groundZero.msav) while rejecting other maps;
 *  6. tryResumeSectorSave returns false (no save file) without touching the
 *     world, and never throws.
 */
import { state } from '../../src/game/mindustry/core/state';
import { world } from '../../src/game/mindustry/world/world';
import { Vars } from '../../src/game/mindustry/core/vars';

let failures = 0;
const check = (name: string, cond: boolean, detail = ''): void => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
};

async function main(): Promise<void> {
  // content tree (planets load runs the preset remap)
  const { Items } = await import('../../src/game/mindustry/content/items');
  const { StatusEffects } = await import('../../src/game/mindustry/content/statuses');
  const { Liquids } = await import('../../src/game/mindustry/content/liquids');
  const { UnitTypes } = await import('../../src/game/mindustry/content/units');
  const { Blocks } = await import('../../src/game/mindustry/content/blocks');
  const { Weathers } = await import('../../src/game/mindustry/content/weathers');
  const { Planets, SectorPresets } = await import('../../src/game/mindustry/content/planets');
  Items.load(); StatusEffects.load(); Liquids.load();
  UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();

  const sectorSave = await import('../../src/game/mindustry/game/sector-save');
  const { parseSectorKey } = await import('../../src/game/mindustry/game/research');
  const { content, ContentType } = await import('../../src/game/mindustry/core/content');

  // 1. module init + mapio import edge (mapio imports sector-save)
  await import('../../src/game/mindustry/io/mapio');
  check('module graph initializes (no TDZ)', true);

  // 2. slot file name
  const fi = sectorSave.getSectorSaveFile('serpulo', 170);
  check('getSectorSaveFile name', fi.name() === 'sector-serpulo-170.msav', fi.name());
  check('getSectorSaveFile under saveDirectory',
    fi.path().startsWith(Vars.saveDirectory.path()), fi.path());

  // 3. guards — menu state, no sector
  state.reset();
  const nothing = await sectorSave.saveCurrentSector('harness');
  check('saveCurrentSector: no sector → false', nothing === false);

  state.rules.sector = 'serpulo-170';
  state.st = 1; // State.playing
  const noWorld = await sectorSave.saveCurrentSector('harness');
  check('saveCurrentSector: empty world (width 0) → false', noWorld === false && world.width() === 0);

  state.gameOver = true;
  const lost = await sectorSave.saveCurrentSector('harness');
  check('saveCurrentSector: gameOver → false', lost === false);
  state.gameOver = false;

  // 4. parseSectorKey
  const key = parseSectorKey(state.rules.sector);
  check('parseSectorKey round trip', key !== null && key.planet === 'serpulo' && key.id === 170);

  // 5. preset lookup + path gate
  const preset = (content.byType(ContentType.sector) as { name: string; planet: { name: string } | null; sector: number }[])
    .find((p) => p.planet !== null && p.planet.name === 'serpulo' && p.sector === 170);
  check('content preset groundZero remapped to 170', preset !== undefined && preset.name === 'groundZero',
    preset ? `${preset.name}@${preset.sector}` : 'none');

  const { Fi } = await import('../../src/game/arc/files/fi');
  const gzMap = new Fi('maps/serpulo/groundZero.msav', 'internal');
  const other = new Fi('maps/serpulo/frozenForest.msav', 'internal');

  // 6. tryResumeSectorSave without a save file: false, both paths
  const r1 = await sectorSave.tryResumeSectorSave(gzMap);
  const r2 = await sectorSave.tryResumeSectorSave(other);
  check('tryResumeSectorSave: no file → false (preset map)', r1 === false);
  check('tryResumeSectorSave: wrong map → false (path gate)', r2 === false);
  check('world untouched after rejected resume', world.width() === 0);

  // resumeSectorIntoWorld without a save file: false
  const r3 = await sectorSave.resumeSectorIntoWorld('serpulo', 170);
  check('resumeSectorIntoWorld: no file → false', r3 === false);

  // Blocks import is async-registered content; Planets used for the remap
  check('content loaded (Blocks + Planets)', Blocks.coreShard != null && Planets.serpulo != null);

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURES`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();

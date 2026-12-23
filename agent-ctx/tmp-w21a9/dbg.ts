import '@/game/boot/launcher';
import '@/game/mindustry/ui/ui';
import { readZip } from '@/game/mods/loader/zip-reader';
import { findManifestEntry } from '@/game/mods/loader/content-parser';
for (const f of ['3snake3-sapphirium.zip', 'abaabaa114514-gunpowder-and-magic.zip']) {
  try {
    const bytes = new Uint8Array(await Bun.file(`/tmp/mods-test/${f}`).arrayBuffer());
    const archive = readZip(bytes);
    console.log(f, 'entries:', archive.names().length, 'rootPrefix:', JSON.stringify(archive.rootPrefix()));
    const meta = findManifestEntry(archive);
    console.log('  meta:', meta?.name ?? 'NOT FOUND');
    const names = archive.names().slice(0, 8);
    console.log('  first names:', names);
  } catch (e) {
    console.log(f, 'ERROR', e instanceof Error ? e.message : e);
  }
}

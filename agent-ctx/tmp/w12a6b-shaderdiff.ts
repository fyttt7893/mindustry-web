// W12-A6b: extract embedded GLSL template literals from planet3d.ts and diff
// against the vanilla asset files.
import * as fs from 'fs';

const src = fs.readFileSync('/home/z/my-project/src/game/mindustry/graphics/planet3d.ts', 'utf8');

const want: Array<[string, string, string]> = [
  // [constName, assetFile, whichSide ('vert'|'frag')]
  ['PLANET_VERT', 'planet.vert', 'vert'],
  ['PLANET_FRAG', 'planet.frag', 'frag'],
  ['CLOUDS_VERT', 'clouds.vert', 'vert'],
  ['UNLIT_VERT', 'unlit.vert', 'vert'],
  ['PLANETGRID_VERT', 'planetgrid.vert', 'vert'],
  ['PLANETGRID_FRAG', 'planetgrid.frag', 'frag'],
  ['ATMOSPHERE_VERT', 'atmosphere.vert', 'vert'],
  ['ATMOSPHERE_FRAG', 'atmosphere.frag', 'frag'],
];

for (const [name, file, side] of want) {
  const re = new RegExp(`const ${name} = \`([\\s\\S]*?)\`;`);
  const m = src.match(re);
  if (!m) { console.log(`${name}: NOT FOUND in planet3d.ts`); continue; }
  const embedded = m[1]!;
  const ref = fs.readFileSync(`/home/z/my-project/public/assets/shaders/${file}`, 'utf8');
  const refTrim = ref.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\n+$/, '');
  const embTrim = embedded.replace(/^\n+/, '').replace(/\n+$/, '');
  if (refTrim === embTrim) {
    console.log(`${name} == ${file}  ✓ IDENTICAL`);
  } else {
    // line-by-line diff summary
    const a = embTrim.split('\n');
    const b = refTrim.split('\n');
    console.log(`${name} != ${file}  ✗ DIFFERS (embedded ${a.length} lines, asset ${b.length} lines)`);
    let shown = 0;
    for (let i = 0; i < Math.max(a.length, b.length) && shown < 8; i++) {
      if (a[i] !== b[i]) {
        console.log(`   L${i + 1} embedded: ${JSON.stringify(a[i])}`);
        console.log(`   L${i + 1} asset   : ${JSON.stringify(b[i])}`);
        shown++;
      }
    }
    void side;
  }
}

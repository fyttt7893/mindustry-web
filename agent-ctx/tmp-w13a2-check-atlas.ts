import { parseAatls } from '@/game/arc/graphics/region';
import { readFileSync } from 'fs';
const bytes = readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls');
const parsed = parseAatls(new Uint8Array(bytes));
const names = new Set(parsed.regions.map(r => r.name));
const want = [
  'duo','duo-preview','duo-base','duo-barrel-l','duo-barrel-r','duo-barrel-l-outline','duo-barrel-r-outline',
  'scatter-mid','scatter-mid-outline','scatter-liquid','scatter-top',
  'salvo-side-l','salvo-side-r','salvo-side-l-outline','salvo-barrel','salvo-barrel-outline','salvo-top',
  'cyclone-barrel-1','cyclone-barrel-2','cyclone-barrel-3','cyclone-barrel-1-outline','cyclone-barrel-2-outline','cyclone-barrel-3-outline',
  'wave-liquid','wave-top','tsunami-liquid','tsunami-top','sublimate-liquid','sublimate-top',
  'diffuse-front-l','diffuse-front-r','diffuse-front-l-outline','diffuse-front-r-outline',
  'sublimate-back-l','sublimate-back-r','sublimate-back-l-outline','sublimate-front-l','sublimate-front-r','sublimate-nozzle-l','sublimate-nozzle-r','sublimate-nozzle-outline',
  'titan-barrel','titan-barrel-outline','titan-side-l','titan-side-r','titan-side-l-outline','titan-barrel-heat','titan-side-l-heat',
  'disperse-side-l','disperse-mid','disperse-blade-l','disperse-blade-l-outline','disperse-mid-heat','disperse-blade-l-heat',
  'afflict-blade-l','afflict-blade-glow-l','afflict-blade-glow-l-heat',
  'lustre-blade-l','lustre-inner-l','lustre-mid','lustre-inner-l-heat',
  'scathe-blade-l','scathe-side-l','scathe-mid','scathe-missile','scathe-missile-phase','scathe-missile-surge',
  'smite-mid','smite-blade-l','smite-front-l','smite-back-l','smite-mid-heat','smite-blade-l-heat',
  'malign-mouth','malign-mouth-heat',
  'meltdown','meltdown-heat','meltdown-liquid','meltdown-top','meltdown-base','meltdown-preview',
  'lancer','lancer-heat','lancer-preview','lancer-base',
  'fuse','fuse-preview','ripple','ripple-preview','spectre','spectre-preview','foreshadow','foreshadow-preview',
  'parallax','parallax-base',
];
for (const w of want) console.log((names.has(w) ? 'OK  ' : 'MISS') + ' ' + w);

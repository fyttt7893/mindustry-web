// W15-P2 boot-order smoke: import the full launcher graph headlessly.
// DOM is absent in bun; launcher guards should keep this from crashing at
// module-eval time (TDZ / cycle check for gesturedetector→widgets).
import('@/game/boot/launcher').then(
  () => { console.log('BOOT_IMPORT_OK'); process.exit(0); },
  (e) => { console.log('BOOT_IMPORT_FAIL', e && e.message); process.exit(1); },
);

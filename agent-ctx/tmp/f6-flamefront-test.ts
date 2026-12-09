// Math check: flameFront fan points vs hand-computed Java formula.
// Java: divisions=13 → round(13,2)+1 = trunc(13/2)*2+1 = 13.
// i=0: rot=-90 → v1=(0,-w); lx=(0/w)*L=0; point=(0*c-(-w)*s + x, 0*s+(-w)*c + y)
// For rotation=0 (rad=0): c=1,s=0 → (x, y-w).
const deg = Math.PI / 180;
function javaPoint(i: number, div: number, L: number, w: number, rotDeg: number, bx: number, by: number) {
  const rot = -90 + 180 * i / div;
  const vx = Math.cos(rot * deg) * w, vy = Math.sin(rot * deg) * w;
  const lx = (vx / w) * L;
  const rad = rotDeg * deg;
  const c = Math.cos(rad), s = Math.sin(rad);
  return [lx * c - vy * s + bx, lx * s + vy * c + by];
}
// Port replication of drawf.ts body
const pts: number[] = [];
const div = Math.trunc(13 / 2) * 2 + 1;
for (let i = 0; i <= div; i++) {
  const rot = -90 + (180 * i) / div;
  const vx = Math.cos(rot * deg) * 13; // width=13
  const vy = Math.sin(rot * deg) * 13;
  const lx = (vx / 13) * 7; // length=7
  pts.push(lx, vy);
}
console.log('div =', div, '(Java round(13,2)+1 = 13)');
console.log('first local point (i=0):', pts[0].toFixed(6), pts[1].toFixed(6), 'expect 0 -13');
console.log('mid local point (i=6.5→i=7):', pts[14].toFixed(6), pts[15].toFixed(6), 'expect ~+7·cos(6.92°), +13·sin(6.92°)');
console.log('last local point (i=13):', pts[26].toFixed(6), pts[27].toFixed(6), 'expect 0 +13');
console.log('point count =', pts.length / 2, '(divisions+1 = 14)');

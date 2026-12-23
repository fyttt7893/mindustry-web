/**
 * W27-C1 rotateCanvas transform verification (bun agent-ctx test) —
 * pure-function checks of the patch 0058 canvas pixel-data rotate/flip,
 * run with: bun agent-ctx/w27c1-rotatecanvas-test.ts
 * (content/units first: rotatecanvas's inputhandler import must load after
 * the game module graph — the launcher's dynamic-import order; a cold
 * inputhandler import hits the pre-existing units.ts BulletType cycle.)
 */
await import('@/game/mindustry/content/units');
const { rotateCanvasConfig, flipCanvasConfig } = await import('@/game/mods/mdtx/rotatecanvas');

// 2x2, bpp=1 canvas (1 byte): pixels A B / C D at bits 0..3
const A = 1, B = 0, C = 1, D = 0;
const src = new Uint8Array([A | (B << 1) | (C << 2) | (D << 3)]);
const px = (data: Uint8Array, x: number, y: number): number => (data[0] >> (y * 2 + x)) & 1;

// --- rotate: upstream dest(dx,dy) = (dir>=0 ? py : s-1-py, dir>=0 ? s-1-px : px)
const r1 = rotateCanvasConfig(src, 2, 1, 1);
console.log('rotate(2x2, +1): grid =',
  px(r1, 0, 0), px(r1, 1, 0), '/', px(r1, 0, 1), px(r1, 1, 1));
// expected dest(0,0)=old(1,0)=B=0; dest(1,0)=old(1,1)=D=0;
//          dest(0,1)=old(0,0)=A=1; dest(1,1)=old(0,1)=C=1  →  0 0 / 1 1
const okRot = px(r1, 0, 0) === B && px(r1, 1, 0) === D && px(r1, 0, 1) === A && px(r1, 1, 1) === C;
console.log('rotate mapping 1:1 upstream formula:', okRot ? 'PASS' : 'FAIL');

// rotate 4x = identity
let acc = src;
for (let i = 0; i < 4; i++) acc = rotateCanvasConfig(acc, 2, 1, 1);
console.log('rotate x4 identity:', acc[0] === src[0] ? 'PASS' : 'FAIL');

// rotate(-1) twice = rotate(+1) twice? (both are 90° steps of opposite handedness)
const rm1 = rotateCanvasConfig(src, 2, 1, -1);
const r2 = rotateCanvasConfig(rotateCanvasConfig(src, 2, 1, 1), 2, 1, 1);
console.log('rotate(-1) === rotate(+1)x3:',
  rm1[0] === rotateCanvasConfig(r2, 2, 1, 1)[0] ? 'PASS' : 'FAIL');

// --- flip: flipX mirrors x; flipY mirrors y
const fx = flipCanvasConfig(src, 2, 1, true);
const fy = flipCanvasConfig(src, 2, 1, false);
const okFx = px(fx, 0, 0) === B && px(fx, 1, 0) === A && px(fx, 0, 1) === D && px(fx, 1, 1) === C;
const okFy = px(fy, 0, 0) === C && px(fy, 1, 0) === D && px(fy, 0, 1) === A && px(fy, 1, 1) === B;
console.log('flipX mapping:', okFx ? 'PASS' : 'FAIL');
console.log('flipY mapping:', okFy ? 'PASS' : 'FAIL');
console.log('flip x2 identity:',
  flipCanvasConfig(fx, 2, 1, true)[0] === src[0] ? 'PASS' : 'FAIL');

// --- bpp=3 packing (canvas 8-color palette): 2x2 → ceil(4*3/8) = 2 bytes
const s3 = new Uint8Array([0b11101110, 0b00000001]); // pixels 6,7,5,4... (bits LSB-first per pixel)
const p3 = (d: Uint8Array, x: number, y: number): number => {
  let v = 0;
  const off = (y * 2 + x) * 3;
  for (let i = 0; i < 3; i++) v |= (((d[(i + off) >>> 3] & (1 << ((i + off) & 7))) === 0 ? 0 : 1) << i);
  return v;
};
console.log('bpp3 source pixels:', p3(s3, 0, 0), p3(s3, 1, 0), p3(s3, 0, 1), p3(s3, 1, 1));
const f3 = flipCanvasConfig(s3, 2, 3, true);
const okF3 = p3(f3, 0, 0) === p3(s3, 1, 0) && p3(f3, 1, 0) === p3(s3, 0, 0)
  && p3(f3, 0, 1) === p3(s3, 1, 1) && p3(f3, 1, 1) === p3(s3, 0, 1);
console.log('bpp3 flipX pixel values preserved+mirrored:', okF3 ? 'PASS' : 'FAIL');
const r4 = rotateCanvasConfig(rotateCanvasConfig(rotateCanvasConfig(rotateCanvasConfig(s3, 2, 3, 1), 2, 3, 1), 2, 3, 1), 2, 3, 1);
console.log('bpp3 rotate x4 identity:', r4[0] === s3[0] && r4[1] === s3[1] ? 'PASS' : 'FAIL');

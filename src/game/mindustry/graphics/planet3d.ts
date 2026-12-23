/**
 * planet3d.ts — the real 3D planet renderer (shared module).
 *
 * 1:1 port of the vanilla v159 planet pipeline:
 *   - mindustry/graphics/g3d/PlanetRenderer.java   (whole class)
 *   - mindustry/graphics/g3d/HexMesh.java, HexMesher.java, HexSkyMesh.java,
 *     SunMesh.java, MeshBuilder.java (buildHex / buildPlanetGrid)
 *   - mindustry/graphics/g3d/PlanetGrid.java       (moved here from dialogs-campaign)
 *   - mindustry/graphics/Shaders.java              (PlanetShader/CloudShader/
 *     AtmosphereShader/PlanetGridShader uniform setup)
 *   - mindustry/type/Planet.java                   (draw/drawClouds/drawAtmosphere/
 *     renderSectors/fill/drawBorders/drawSelection/drawArc/drawArcLine/setPlane/
 *     lookAt/project/getSector/intersect/getTransform)
 *   - mindustry/maps/planet/SerpuloPlanetGenerator.java + ErekirPlanetGenerator.java
 *     (mesh-side HexMesher impls: getHeight/getColor/getEmissiveColor/getBlock)
 *   - mindustry/content/Planets.java               (mesh/cloud/atmosphere params)
 *   - arc/util/noise/Simplex.java + Ridged.java + VectorTable.java
 *   - arc/graphics/g3d/VertexBatch3D.java + PlaneBatch3D.java (lite ports)
 *
 * GLSL sources below are VERBATIM copies of the vanilla shader assets
 * (public/assets/shaders/*.vert|frag — byte-identical to v159 core assets) plus
 * the two shaders arc generates inside VertexBatch3D.createDefaultShader
 * (VertexBatch3D.java L71-120).
 *
 * Not ported (deviations, see W11-A6b report):
 *   - Bloom (PlanetRenderer.bloom) — sun glow / emissive bloom absent (the
 *     bloomshaders assets are shipped for a later pass).
 *   - The FrameBuffer path for dialog fade alpha (PlanetDialog.draw L906-924);
 *     the 3D scene ignores the dialog's fade color (always full alpha).
 *   - Multiplayer/planet-launch camera pan (otherCamPos) — look-mode only.
 */
import { Camera3D, Mat3D, Ray, Vec3, V3_Y, V3_ZERO, intersectRaySphere } from '@/game/arc/graphics/camera3d';
import { Color } from '@/game/arc/graphics/color';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Draw } from '@/game/arc/graphics/batch';
import { preprocessShaderEx } from '@/game/arc/graphics/shaders';
import { Core } from '@/game/core';
import { Pal } from '@/game/mindustry/ui/styles';
import type { TextureRegion } from '@/game/arc/graphics/region';

// ═════════════════════════════════════════════════════════════════════════════
// region arc.util.noise.Simplex (Simplex.java — verbatim math)
// ═════════════════════════════════════════════════════════════════════════════

const GRAD3: ReadonlyArray<ReadonlyArray<number>> = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

/** Simplex.perm (Simplex.java L470-477) — hash: seed + masked x → 0..255.
 * Java int arithmetic WRAPS at 32 bits; JS double math does not — 69% of
 * gradient indices differed with the previous double-math version, changing
 * ALL planet terrain (W11-R6 defect D1). Math.imul version matches the
 * already-verified arc/util/noise.ts Simplex.perm exactly. */
function perm(seed: number, x: number): number {
  let h = Math.imul(x & 255, 0x45d9f3b) | 0;
  h = Math.imul((h >>> 16) ^ h, (0x45d9f3b + seed) | 0) | 0;
  h = ((h >>> 16) ^ h) | 0;
  return h & 0xff;
}

/** Simplex.fastfloor. */
function fastfloor(x: number): number {
  return x > 0 ? Math.floor(x) : Math.floor(x) - 1;
}

/** 3D multi-octave simplex noise (Simplex.java L71-89). */
export function simplex3d(seed: number, octaves: number, persistence: number, scale: number, x: number, y: number, z: number): number {
  let total = 0;
  let frequency = scale;
  let amplitude = 1;
  let maxAmplitude = 0;
  for (let i = 0; i < octaves; i++) {
    total += ((raw3d(seed, x * frequency, y * frequency, z * frequency) + 1) / 2) * amplitude;
    frequency *= 2;
    maxAmplitude += amplitude;
    amplitude *= persistence;
  }
  return total / maxAmplitude;
}

/** 3D raw simplex noise (Simplex.java L189-331). */
function raw3d(seed: number, x: number, y: number, z: number): number {
  let n0 = 0, n1 = 0, n2 = 0, n3 = 0;
  const F3 = 1 / 3;
  const s = (x + y + z) * F3;
  const i = fastfloor(x + s), j = fastfloor(y + s), k = fastfloor(z + s);
  const G3 = 1 / 6;
  const t = (i + j + k) * G3;
  const x0 = x - (i - t), y0 = y - (j - t), z0 = z - (k - t);

  let i1: number, j1: number, k1: number, i2: number, j2: number, k2: number;
  if (x0 >= y0) {
    if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } // X Y Z
    else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; } // X Z Y
    else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; } // Z X Y
  } else { // x0<y0
    if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; } // Z Y X
    else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; } // Y Z X
    else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } // Y X Z
  }

  const x1 = x0 - i1 + G3, y1 = y0 - j1 + G3, z1 = z0 - k1 + G3;
  const x2 = x0 - i2 + 2 * G3, y2 = y0 - j2 + 2 * G3, z2 = z0 - k2 + 2 * G3;
  const x3 = x0 - 1 + 3 * G3, y3 = y0 - 1 + 3 * G3, z3 = z0 - 1 + 3 * G3;

  const ii = i & 255, jj = j & 255, kk = k & 255;
  const gi0 = perm(seed, ii + perm(seed, jj + perm(seed, kk))) % 12;
  const gi1 = perm(seed, ii + i1 + perm(seed, jj + j1 + perm(seed, kk + k1))) % 12;
  const gi2 = perm(seed, ii + i2 + perm(seed, jj + j2 + perm(seed, kk + k2))) % 12;
  const gi3 = perm(seed, ii + 1 + perm(seed, jj + 1 + perm(seed, kk + 1))) % 12;

  let t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
  if (t0 >= 0) { t0 *= t0; n0 = t0 * t0 * dotGrad(gi0, x0, y0, z0); }
  let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
  if (t1 >= 0) { t1 *= t1; n1 = t1 * t1 * dotGrad(gi1, x1, y1, z1); }
  let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
  if (t2 >= 0) { t2 *= t2; n2 = t2 * t2 * dotGrad(gi2, x2, y2, z2); }
  let t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
  if (t3 >= 0) { t3 *= t3; n3 = t3 * t3 * dotGrad(gi3, x3, y3, z3); }

  return 32 * (n0 + n1 + n2 + n3);
}

function dotGrad(gi: number, x: number, y: number, z: number): number {
  const g = GRAD3[gi]!;
  return g[0]! * x + g[1]! * y + g[2]! * z;
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region arc.util.noise.Ridged + VectorTable (verbatim)
// ═════════════════════════════════════════════════════════════════════════════

const RIDGED_X = 1619, RIDGED_Y = 31337, RIDGED_Z = 6971, RIDGED_SEED = 1013, RIDGED_SHIFT = 8;
const RIDGED_QUALITY = 2;

/** Ridged.noise3d (Ridged.java L113-222). */
export function ridged3d(seed: number, x: number, y: number, z: number, octaves: number, frequency: number): number {
  let x1 = x * frequency, y1 = y * frequency, z1 = z * frequency;
  let value = 0;
  let weight = 1;
  const offset = 1, gain = 2, scaling = 0.5;
  let sweight = 1;

  for (let curOctave = 0; curOctave < octaves; curOctave++) {
    const nx = ridgedRange(x1), ny = ridgedRange(y1), nz = ridgedRange(z1);
    const x0 = nx > 0 ? Math.floor(nx) : Math.floor(nx) - 1, x11 = x0 + 1;
    const y0 = ny > 0 ? Math.floor(ny) : Math.floor(ny) - 1, y11 = y0 + 1;
    const z0 = nz > 0 ? Math.floor(nz) : Math.floor(nz) - 1, z11 = z0 + 1;

    // quality 2 → scurve5
    const xs = scurve5(nx - x0), ys = scurve5(ny - y0), zs = scurve5(nz - z0);

    const octSeed = (seed + curOctave) & 0x7fffffff;
    let n0 = gradNoise3d(nx, ny, nz, x0, y0, z0, octSeed);
    let n1 = gradNoise3d(nx, ny, nz, x11, y0, z0, octSeed);
    let ix0 = rlerp(n0, n1, xs);
    n0 = gradNoise3d(nx, ny, nz, x0, y11, z0, octSeed);
    n1 = gradNoise3d(nx, ny, nz, x11, y11, z0, octSeed);
    const ix1 = rlerp(n0, n1, xs);
    const iy0 = rlerp(ix0, ix1, ys);
    n0 = gradNoise3d(nx, ny, nz, x0, y0, z11, octSeed);
    n1 = gradNoise3d(nx, ny, nz, x11, y0, z11, octSeed);
    ix0 = rlerp(n0, n1, xs);
    n0 = gradNoise3d(nx, ny, nz, x0, y11, z11, octSeed);
    n1 = gradNoise3d(nx, ny, nz, x11, y11, z11, octSeed);
    const iy1 = rlerp(ix0, rlerp(n0, n1, xs), ys);

    let signal = rlerp(iy0, iy1, zs);
    signal = Math.abs(signal);
    signal = offset - signal;
    signal *= signal;
    signal *= weight;
    weight = signal * gain;
    if (weight > 1) weight = 1;
    if (weight < 0) weight = 0;
    value += signal * sweight;
    sweight *= scaling;
    x1 *= 2; y1 *= 2; z1 *= 2;
  }
  return value * 1.25 - 1;
}

/** Ridged.range (L225-232). */
function ridgedRange(n: number): number {
  if (n >= 1073741824) return (2 * (n % 1073741824)) - 1073741824;
  if (n <= -1073741824) return (2 * (n % 1073741824)) + 1073741824;
  return n;
}

/** Ridged.gradientNoise3D (L234-265). */
function gradNoise3d(fx: number, fy: number, fz: number, ix: number, iy: number, iz: number, seed: number): number {
  let vectorIndex = RIDGED_X * ix + RIDGED_Y * iy + RIDGED_Z * iz + RIDGED_SEED * seed;
  vectorIndex ^= vectorIndex >> RIDGED_SHIFT;
  vectorIndex &= 0xff;
  vectorIndex *= 3;
  const xvGradient = VECTOR_TABLE[vectorIndex]!;
  const yvGradient = VECTOR_TABLE[vectorIndex + 1]!;
  const zvGradient = VECTOR_TABLE[vectorIndex + 2]!;
  return ((xvGradient * (fx - ix)) + (yvGradient * (fy - iy)) + (zvGradient * (fz - iz))) * 2.12;
}

function rlerp(n0: number, n1: number, a: number): number { return (1 - a) * n0 + a * n1; }
function scurve3(a: number): number { return a * a * (3 - 2 * a); }
function scurve5(a: number): number { const a3 = a * a * a, a4 = a3 * a, a5 = a4 * a; return 6 * a5 - 15 * a4 + 10 * a3; }
void scurve3;

/** arc VectorTable.randomVectors — 769 entries (the last one is Java's trailing
 *  `0.0` literal, never read — kept verbatim). */
const VECTOR_TABLE: ReadonlyArray<number> = JSON.parse(`[-0.763874,-0.596439,-0.246489,0.396055,0.904518,-0.158073,-0.499004,-0.8665,-0.0131631,0.468724,-0.824756,0.316346,
0.829598,0.43195,0.353816,-0.454473,0.629497,-0.630228,-0.162349,-0.869962,-0.465628,0.932805,0.253451,0.256198,
-0.345419,0.927299,-0.144227,-0.715026,-0.293698,-0.634413,-0.245997,0.717467,-0.651711,-0.967409,-0.250435,-0.037451,
0.901729,0.397108,-0.170852,0.892657,-0.0720622,-0.444938,0.0260084,-0.0361701,0.999007,0.949107,-0.19486,0.247439,
0.471803,-0.807064,-0.355036,0.879737,0.141845,0.453809,0.570747,0.696415,0.435033,-0.141751,-0.988233,-0.0574584,
-0.58219,-0.0303005,0.812488,-0.60922,0.239482,-0.755975,0.299394,-0.197066,-0.933557,-0.851615,-0.220702,-0.47544,
0.848886,0.341829,-0.403169,-0.156129,-0.687241,0.709453,-0.665651,0.626724,0.405124,0.595914,-0.674582,0.43569,
0.171025,-0.509292,0.843428,0.78605,0.536414,-0.307222,0.18905,-0.791613,0.581042,-0.294916,0.844994,0.446105,
0.342031,-0.58736,-0.7335,0.57155,0.7869,0.232635,0.885026,-0.408223,0.223791,-0.789518,0.571645,0.223347,
0.774571,0.31566,0.548087,-0.79695,-0.0433603,-0.602487,-0.142425,-0.473249,-0.869339,-0.0698838,0.170442,0.982886,
0.687815,-0.484748,0.540306,0.543703,-0.534446,-0.647112,0.97186,0.184391,-0.146588,0.707084,0.485713,-0.513921,
0.942302,0.331945,0.043348,0.499084,0.599922,0.625307,-0.289203,0.211107,0.9337,0.412433,-0.71667,-0.56239,
0.87721,-0.082816,0.47291,-0.420685,-0.214278,0.881538,0.752558,-0.0391579,0.657361,0.0765725,-0.996789,0.0234082,
-0.544312,-0.309435,-0.779727,-0.455358,-0.415572,0.787368,-0.874586,0.483746,0.0330131,0.245172,-0.0838623,0.965846,
0.382293,-0.432813,0.81641,-0.287735,-0.905514,0.311853,-0.667704,0.704955,-0.239186,0.717885,-0.464002,-0.518983,
0.976342,-0.214895,0.0240053,-0.0733096,-0.921136,0.382276,-0.986284,0.151224,-0.0661379,-0.899319,-0.429671,0.0812908,
0.652102,-0.724625,0.222893,0.203761,0.458023,-0.865272,-0.030396,0.698724,-0.714745,-0.460232,0.839138,0.289887,
-0.0898602,0.837894,0.538386,-0.731595,0.0793784,0.677102,-0.447236,-0.788397,0.422386,0.186481,0.645855,-0.740335,
-0.259006,0.935463,0.240467,0.445839,0.819655,-0.359712,0.349962,0.755022,-0.554499,-0.997078,-0.0359577,0.0673977,
-0.431163,-0.147516,-0.890133,0.299648,-0.63914,0.708316,0.397043,0.566526,-0.722084,-0.502489,0.438308,-0.745246,
0.0687235,0.354097,0.93268,-0.0476651,-0.462597,0.885286,-0.221934,0.900739,-0.373383,-0.956107,-0.225676,0.186893,
-0.187627,0.391487,-0.900852,-0.224209,-0.315405,0.92209,-0.730807,-0.537068,0.421283,-0.0353135,-0.816748,0.575913,
-0.941391,0.176991,-0.287153,-0.154174,0.390458,0.90762,-0.283847,0.533842,0.796519,-0.482737,-0.850448,0.209052,
-0.649175,0.477748,0.591886,0.885373,-0.405387,-0.227543,-0.147261,0.181623,-0.972279,0.0959236,-0.115847,-0.988624,
-0.89724,-0.191348,0.397928,0.903553,-0.428461,-0.00350461,0.849072,-0.295807,-0.437693,0.65551,0.741754,-0.141804,
0.61598,-0.178669,0.767232,0.0112967,0.932256,-0.361623,-0.793031,0.258012,0.551845,0.421933,0.454311,0.784585,
-0.319993,0.0401618,-0.946568,-0.81571,0.551307,-0.175151,-0.377644,0.00322313,0.925945,0.129759,-0.666581,-0.734052,
0.601901,-0.654237,-0.457919,-0.927463,-0.0343576,-0.372334,-0.438663,-0.868301,-0.231578,-0.648845,-0.749138,-0.133387,
0.507393,-0.588294,0.629653,0.726958,0.623665,0.287358,0.411159,0.367614,-0.834151,0.806333,0.585117,-0.0864016,
0.263935,-0.880876,0.392932,0.421546,-0.201336,0.884174,-0.683198,-0.569557,-0.456996,-0.117116,-0.0406654,-0.992285,
-0.643679,-0.109196,-0.757465,-0.561559,-0.62989,0.536554,0.0628422,0.104677,-0.992519,0.480759,-0.2867,-0.828658,
-0.228559,-0.228965,-0.946222,-0.10194,-0.65706,-0.746914,0.0689193,-0.678236,0.731605,0.401019,-0.754026,0.52022,
-0.742141,0.547083,-0.387203,-0.00210603,-0.796417,-0.604745,0.296725,-0.409909,-0.862513,-0.260932,-0.798201,0.542945,
-0.641628,0.742379,0.192838,-0.186009,-0.101514,0.97729,0.106711,-0.962067,0.251079,-0.743499,0.30988,-0.592607,
-0.795853,-0.605066,-0.0226607,-0.828661,-0.419471,-0.370628,0.0847218,-0.489815,-0.8677,-0.381405,0.788019,-0.483276,
0.282042,-0.953394,0.107205,0.530774,0.847413,0.0130696,0.0515397,0.922524,0.382484,-0.631467,-0.709046,0.313852,
0.688248,0.517273,0.508668,0.646689,-0.333782,-0.685845,-0.932528,-0.247532,-0.262906,0.630609,0.68757,-0.359973,
0.577805,-0.394189,0.714673,-0.887833,-0.437301,-0.14325,0.690982,0.174003,0.701617,-0.866701,0.0118182,0.498689,
-0.482876,0.727143,0.487949,-0.577567,0.682593,-0.447752,0.373768,0.0982991,0.922299,0.170744,0.964243,-0.202687,
0.993654,-0.035791,-0.106632,0.587065,0.4143,-0.695493,-0.396509,0.26509,-0.878924,-0.0866853,0.83553,-0.542563,
0.923193,0.133398,-0.360443,0.00379108,-0.258618,0.965972,0.239144,0.245154,-0.939526,0.758731,-0.555871,0.33961,
0.295355,0.309513,0.903862,0.0531222,-0.91003,-0.411124,0.270452,0.0229439,-0.96246,0.563634,0.0324352,0.825387,
0.156326,0.147392,0.976646,-0.0410141,0.981824,0.185309,-0.385562,-0.576343,-0.720535,0.388281,0.904441,0.176702,
0.945561,-0.192859,-0.262146,0.844504,0.520193,0.127325,0.0330893,0.999121,-0.0257505,-0.592616,-0.482475,-0.644999,
0.539471,0.631024,-0.557476,0.655851,-0.027319,-0.754396,0.274465,0.887659,0.369772,-0.123419,0.975177,-0.183842,
-0.223429,0.708045,0.66989,-0.908654,0.196302,0.368528,-0.95759,-0.00863708,0.288005,0.960535,0.030592,0.276472,
-0.413146,0.907537,0.0754161,-0.847992,0.350849,-0.397259,0.614736,0.395841,0.68221,-0.503504,-0.666128,-0.550234,
-0.268833,-0.738524,-0.618314,0.792737,-0.60001,-0.107502,-0.637582,0.508144,-0.579032,0.750105,0.282165,-0.598101,
-0.351199,-0.392294,-0.850155,0.250126,-0.960993,-0.118025,-0.732341,0.680909,-0.0063274,-0.760674,-0.141009,0.633634,
0.222823,-0.304012,0.926243,0.209178,0.505671,0.836984,0.757914,-0.56629,-0.323857,-0.782926,-0.339196,0.52151,
-0.462952,0.585565,0.665424,0.61879,0.194119,-0.761194,0.741388,-0.276743,0.611357,0.707571,0.702621,0.0752872,
0.156562,0.819977,0.550569,-0.793606,0.440216,0.42,0.234547,0.885309,-0.401517,0.132598,0.80115,-0.58359,
-0.377899,-0.639179,0.669808,-0.865993,-0.396465,0.304748,-0.624815,-0.44283,0.643046,-0.485705,0.825614,-0.287146,
-0.971788,0.175535,0.157529,-0.456027,0.392629,0.798675,-0.0104443,0.521623,-0.853112,-0.660575,-0.74519,0.091282,
-0.0157698,-0.307475,-0.951425,-0.603467,-0.250192,0.757121,0.506876,0.25006,0.824952,0.255404,0.966794,0.00884498,
0.466764,-0.874228,-0.133625,0.475077,-0.0682351,-0.877295,-0.224967,-0.938972,-0.260233,-0.377929,-0.814757,-0.439705,
-0.305847,0.542333,-0.782517,0.26658,-0.902905,-0.337191,0.0275773,0.322158,-0.946284,0.0185422,0.716349,0.697496,
-0.20483,0.978416,0.0273371,-0.898276,0.373969,0.230752,-0.00909378,0.546594,0.837349,0.6602,-0.751089,0.000959236,
0.855301,-0.303056,0.420259,0.797138,0.0623013,-0.600574,0.48947,-0.866813,0.0951509,0.251142,0.674531,0.694216,
-0.578422,-0.737373,-0.348867,-0.254689,-0.514807,0.818601,0.374972,0.761612,0.528529,0.640303,-0.734271,-0.225517,
-0.638076,0.285527,0.715075,0.772956,-0.15984,-0.613995,0.798217,-0.590628,0.118356,-0.986276,-0.0578337,-0.154644,
-0.312988,-0.94549,0.0899272,-0.497338,0.178325,0.849032,-0.101136,-0.981014,0.165477,-0.521688,0.0553434,-0.851339,
-0.786182,-0.583814,0.202678,-0.565191,0.821858,-0.0714658,0.437895,0.152598,-0.885981,-0.92394,0.353436,-0.14635,
0.212189,-0.815162,-0.538969,-0.859262,0.143405,-0.491024,0.991353,0.112814,0.0670273,0.0337884,-0.979891,-0.196654,
0.0]`);

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region GLSL sources (verbatim vanilla shaders + VertexBatch3D generated ones)
// ═════════════════════════════════════════════════════════════════════════════

/** assets/shaders/planet.vert — verbatim. */
const PLANET_VERT = `
attribute vec4 a_position;
attribute vec3 a_normal;
attribute vec4 a_color;
attribute vec4 a_emissive;

uniform mat4 u_proj;
uniform mat4 u_trans;
uniform vec3 u_lightdir;
uniform vec3 u_camdir;
uniform vec3 u_campos;
uniform vec3 u_ambientColor;
uniform float u_emissive;

varying vec4 v_col;

const vec3 diffuse = vec3(0.01);

void main(){
    vec3 specular = vec3(0.0, 0.0, 0.0);

    //TODO this calculation is probably wrong
    vec3 lightReflect = normalize(reflect(a_normal, u_lightdir));
    vec3 vertexEye = normalize(u_campos - (u_trans * a_position).xyz);

    float albedo = 1.0 - a_color.a;

    float specularFactor = dot(vertexEye, lightReflect);
    if(specularFactor > 0.0){
        specular = vec3(1.0 * pow(specularFactor, 40.0)) * albedo;
    }

          vec3 norc = (u_ambientColor + specular) * (diffuse + vec3(clamp((dot(a_normal, u_lightdir) + 1.0) / 2.0, 0.0, 1.0)));

    float emissive = a_emissive.a * u_emissive * min(pow(max(0.0, (1.0 - norc.r) * 1.2), 3.0), 1.1);

          v_col = vec4(mix(a_color.rgb, a_emissive.rgb, emissive), 1.0) * vec4(mix(norc, vec3(1.0), emissive), 1.0);
    gl_Position = u_proj * u_trans * a_position;
}`;

/** assets/shaders/planet.frag — verbatim. */
const PLANET_FRAG = `
varying vec4 v_col;

void main(){
    gl_FragColor = v_col;
}`;

/** assets/shaders/clouds.vert — verbatim (LoadShader("planet", "clouds")). */
const CLOUDS_VERT = `
attribute vec4 a_position;
attribute vec3 a_normal;
attribute vec4 a_color;

uniform mat4 u_proj;
uniform mat4 u_trans;
uniform vec3 u_lightdir;
uniform vec3 u_ambientColor;
uniform float u_alpha;

varying vec4 v_col;

const vec3 diffuse = vec3(0.01);

void main(){
        vec3 norc = u_ambientColor * (diffuse + vec3(clamp((dot(a_normal, u_lightdir) + 1.0) / 2.0, 0.0, 1.0)));

        v_col = a_color * vec4(norc, u_alpha);
    gl_Position = u_proj * u_trans * a_position;
}`;

/** assets/shaders/unlit.vert — verbatim (LoadShader("planet", "unlit")). */
const UNLIT_VERT = `
attribute vec4 a_position;
attribute vec3 a_normal;
attribute vec4 a_color;

uniform mat4 u_proj;
uniform mat4 u_trans;

varying vec4 v_col;

void main(){
  v_col = a_color;
  gl_Position = u_proj * u_trans * a_position;
}`;

/** assets/shaders/planetgrid.vert + .frag — verbatim. */
const PLANETGRID_VERT = `
attribute vec4 a_position;
attribute vec4 a_color;

uniform mat4 u_proj;
uniform mat4 u_trans;

varying vec4 v_col;
varying vec4 v_position;

void main(){
    gl_Position = u_proj * u_trans * a_position;
    v_col = a_color;
    v_position = a_position;
}`;
const PLANETGRID_FRAG = `

varying vec4 v_col;
varying vec4 v_position;

uniform vec3 u_mouse;

const vec4 shadow = vec4(0, 0, 0, 0);

void main(){
    gl_FragColor = mix(v_col, shadow, distance(u_mouse, v_position.xyz));
}`;

/** assets/shaders/atmosphere.vert + .frag — verbatim. */
const ATMOSPHERE_VERT = `
attribute vec4 a_position;

varying vec4 v_position;
varying mat4 v_model;

uniform mat4 u_model;
uniform mat4 u_projection;

void main(){
    v_position = a_position;
    v_model = u_model;
    gl_Position = u_projection*u_model*a_position;
}`;
const ATMOSPHERE_FRAG = `
#define HIGHP

const float PI = 3.14159265359;
const float MAX = 10000.0;

const float PEAK = 0.1;
const float FLARE = 0.0025;
const float INTENSITY = 14.3;
const float G_M = -0.85;

#define SCATTER_OUT 3
#define SCATTER_IN 3

const int numOutScatter = SCATTER_OUT;
const float fNumOutScatter = float(SCATTER_OUT);
const int numInScatter = SCATTER_IN;
const float fNumInScatter = float(SCATTER_IN);

varying vec4 v_position;
varying mat4 v_model;

uniform float u_innerRadius;
uniform float u_outerRadius;
uniform vec3 u_color;
uniform vec2 u_resolution;
uniform float u_time;
uniform vec3 u_campos;
uniform vec3 u_rcampos;
uniform mat4 u_invproj;
uniform vec3 u_light;

vec2 rayIntersection(vec3 p, vec3 dir, float radius){
    float b = dot(p, dir);
    float c = dot(p, p) - radius * radius;

    float d = b * b - c;
    if(d < 0.0){
        return vec2(MAX, -MAX);
    }
    d = sqrt(d);

    float near = -b - d;
    float far = -b + d;

    return vec2(near, far);
}

float miePhase(float g, float c, float cc){
    float gg = g * g;

    float a = (1.0 - gg) * (1.0 + cc);

    float b = 1.0 + gg - 2.0 * g * c;
    b *= sqrt(b);
    b *= 2.0 + gg;

    return 1.5 * a / b;
}

float rayleighPhase(float cc){
    return 0.75 * (1.0 + cc);
}

float density(vec3 p){
    return exp(-(length(p) - u_innerRadius) * (4.0 / (u_outerRadius - u_innerRadius)));
}

float optic(vec3 p, vec3 q){
    vec3 step = (q - p) / fNumOutScatter;
    vec3 v = p + step * 0.5;

    float sum = 0.0;
    for(int i = 0; i < numOutScatter; i++){
        sum += density(v);
        v += step;
    }
    sum *= length(step)*(1.0 / (u_outerRadius - u_innerRadius));
    return sum;
}

vec3 inScatter(vec3 o, vec3 dir, vec2 e, vec3 l){
    float len = (e.y - e.x) / fNumInScatter;
    vec3 step = dir * len;
    vec3 p = o + dir * e.x;
    vec3 v = p + dir * (len * 0.5);

    vec3 sum = vec3(0.0);
    for(int i = 0; i < numInScatter; i++){
        vec2 f = rayIntersection(v, l, u_outerRadius);
        vec3 u = v + l * f.y;
        float n = (optic(p, v) + optic(v, u))*(PI * 4.0);

        sum += density(v) * exp(-n * (PEAK * u_color + FLARE));
        v += step;
    }
    sum *= len * (1.0 / (u_outerRadius - u_innerRadius));
    float c = dot(dir, -l);
    float cc = c * c;
    return sum * (PEAK * u_color * rayleighPhase(cc) + FLARE * miePhase(G_M, c, cc)) * INTENSITY;
}

vec3 rayDirection(){
    vec4 ray = v_model*v_position - vec4(u_campos, 1.0);
    return normalize(vec3(ray));
}

void main(){
    vec3 dir = rayDirection();
    vec3 eye = u_rcampos;

    vec3 l = u_light;

    vec2 e = rayIntersection(eye, dir, u_outerRadius);
    vec2 f = rayIntersection(eye, dir, u_innerRadius);
    e.y = min(e.y, f.x);

    vec3 result = inScatter(eye, dir, e, l);

    gl_FragColor = vec4(result, 1.0);
}`;

/** VertexBatch3D.createDefaultShader(false, true, 0) — the generated source
 *  (VertexBatch3D.java L71-120, expanded for hasColors / no normals / no uv). */
const BATCH_VERT = `
attribute vec4 a_position;
attribute vec4 a_color;
uniform mat4 u_proj;
varying vec4 v_col;
void main() {
   gl_Position = u_proj * a_position;
   v_col = a_color;
   gl_PointSize = 1.0;
}
`;
const BATCH_FRAG = `
varying vec4 v_col;
void main(){
   gl_FragColor = v_col;
}`;

/** VertexBatch3D.createDefaultShader(false, true, 1) — the plane batch's
 *  generated source (one texcoord, sampler named u_sampler0). */
const PLANE_BATCH_VERT = `
attribute vec4 a_position;
attribute vec4 a_color;
attribute vec2 a_texcoord0;
uniform mat4 u_proj;
varying vec4 v_col;
varying vec2 v_tex0;
void main() {
   gl_Position = u_proj * a_position;
   v_col = a_color;
   v_tex0 = a_texcoord0;
   gl_PointSize = 1.0;
}
`;
const PLANE_BATCH_FRAG = `
varying vec4 v_col;
varying vec2 v_tex0;
uniform sampler2D u_sampler0;
void main(){
   gl_FragColor = v_col * texture2D(u_sampler0, v_tex0);
}`;

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region tiny GL helpers (Shader + GlMesh — arc.graphics.gl.Shader / Mesh subset)
// ═════════════════════════════════════════════════════════════════════════════

class Shader3D {
  readonly program: WebGLProgram;
  private readonly locs = new Map<string, WebGLUniformLocation | null>();

  constructor(private readonly gl: WebGL2RenderingContext, vert: string, frag: string) {
    this.program = compileProgram(gl, vert, frag);
  }

  loc(name: string): WebGLUniformLocation | null {
    let l = this.locs.get(name);
    if (l === undefined) {
      l = this.gl.getUniformLocation(this.program, name);
      this.locs.set(name, l);
    }
    return l;
  }

  use(): void { this.gl.useProgram(this.program); }

  /** setUniformMatrix4 — uploads a column-major Mat3D. */
  mat4(name: string, m: Mat3D): void {
    const l = this.loc(name);
    if (l != null) this.gl.uniformMatrix4fv(l, false, m.val);
  }

  f1(name: string, v: number): void { const l = this.loc(name); if (l != null) this.gl.uniform1f(l, v); }
  f2(name: string, x: number, y: number): void { const l = this.loc(name); if (l != null) this.gl.uniform2f(l, x, y); }
  f3(name: string, x: number, y: number, z: number): void { const l = this.loc(name); if (l != null) this.gl.uniform3f(l, x, y, z); }
  i1(name: string, v: number): void { const l = this.loc(name); if (l != null) this.gl.uniform1i(l, v); }

  attr(name: string): number { return this.gl.getAttribLocation(this.program, name); }

  dispose(): void { this.gl.deleteProgram(this.program); }
}

function compileProgram(gl: WebGL2RenderingContext, vert: string, frag: string): WebGLProgram {
  // arc Shader.preprocess (Shader.java L134-190; ported in arc/graphics/shaders.ts):
  // prepends the GL_ES precision header (a WebGL/ESSL fragment shader REQUIRES a
  // default float precision — "No precision specified for (float)" otherwise) and
  // performs the GLSL 100 -> 300 es conversion (attribute/varying/gl_FragColor/
  // texture2D/textureCube). Sources that already declare a version are used
  // verbatim, matching the arc Shader constructor convention.
  const prep = (src: string, fragment: boolean): string =>
    /#\s*version/.test(src) ? src : preprocessShaderEx(src, fragment);
  const compile = (type: number, src: string): WebGLShader => {
    const sh = gl.createShader(type);
    if (!sh) throw new Error('planet3d: gl.createShader returned null');
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) ?? '(no log)';
      gl.deleteShader(sh);
      throw new Error(`planet3d: shader compile failed:\n${log}\n${src}`);
    }
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, prep(vert, false));
  let fs: WebGLShader;
  try {
    fs = compile(gl.FRAGMENT_SHADER, prep(frag, true));
  } catch (e) {
    gl.deleteShader(vs);
    throw e;
  }
  const prog = gl.createProgram();
  if (!prog) throw new Error('planet3d: gl.createProgram returned null');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) ?? '(no log)';
    gl.deleteProgram(prog);
    throw new Error(`planet3d: program link failed:\n${log}`);
  }
  return prog;
}

/** Interleaved mesh data ready for upload (arc.graphics.Mesh subset). */
export interface MeshData {
  /** interleaved vertex bytes */
  buffer: ArrayBuffer;
  vertexCount: number;
  /** null for non-indexed meshes */
  indices: Uint16Array | null;
  /** attribute byte offsets inside the vertex stride */
  stride: number;
  posOffset: number;
  normalOffset: number;
  colorOffset: number;
  emissiveOffset: number;
}

/** Uploaded mesh bound to one shader program (VAO + VBO + optional EBO). */
class GlMesh {
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly ebo: WebGLBuffer | null;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    shader: Shader3D,
    data: MeshData,
    bindEmissive: boolean,
  ) {
    const gl2 = gl;
    this.vao = gl2.createVertexArray()!;
    gl2.bindVertexArray(this.vao);
    this.vbo = gl2.createBuffer()!;
    gl2.bindBuffer(gl2.ARRAY_BUFFER, this.vbo);
    gl2.bufferData(gl2.ARRAY_BUFFER, data.buffer, gl2.STATIC_DRAW);

    const aPos = shader.attr('a_position');
    if (aPos >= 0) {
      gl2.enableVertexAttribArray(aPos);
      gl2.vertexAttribPointer(aPos, 3, gl2.FLOAT, false, data.stride, data.posOffset);
    }
    const aNor = shader.attr('a_normal');
    if (aNor >= 0 && data.normalOffset >= 0) {
      gl2.enableVertexAttribArray(aNor);
      gl2.vertexAttribPointer(aNor, 3, gl2.FLOAT, false, data.stride, data.normalOffset);
    }
    const aCol = shader.attr('a_color');
    if (aCol >= 0 && data.colorOffset >= 0) {
      gl2.enableVertexAttribArray(aCol);
      gl2.vertexAttribPointer(aCol, 4, gl2.UNSIGNED_BYTE, true, data.stride, data.colorOffset);
    }
    const aEmi = shader.attr('a_emissive');
    if (aEmi >= 0 && bindEmissive && data.emissiveOffset >= 0) {
      gl2.enableVertexAttribArray(aEmi);
      gl2.vertexAttribPointer(aEmi, 4, gl2.UNSIGNED_BYTE, true, data.stride, data.emissiveOffset);
    }

    if (data.indices != null) {
      this.ebo = gl2.createBuffer()!;
      gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, this.ebo);
      gl2.bufferData(gl2.ELEMENT_ARRAY_BUFFER, data.indices, gl2.STATIC_DRAW);
    } else {
      this.ebo = null;
    }
    gl2.bindVertexArray(null);
  }

  render(mode: number): void {
    const gl2 = this.gl;
    gl2.bindVertexArray(this.vao);
    // ebo binding is part of the VAO state; re-bind defensively (Fast Refresh)
    if (this.ebo != null) gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, this.ebo);
    if (this.ebo != null) {
      gl2.drawElements(mode, this.indexCount, gl2.UNSIGNED_SHORT, 0);
    } else {
      gl2.drawArrays(mode, 0, this.vertexCount);
    }
    gl2.bindVertexArray(null);
  }

  private indexCount = 0;
  private vertexCount = 0;
  setCounts(vertexCount: number, indexCount: number): void {
    this.vertexCount = vertexCount;
    this.indexCount = indexCount;
  }

  dispose(): void {
    this.gl.deleteBuffer(this.vbo);
    if (this.ebo != null) this.gl.deleteBuffer(this.ebo);
    this.gl.deleteVertexArray(this.vao);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region PlanetGrid — 1:1 port of mindustry.graphics.g3d.PlanetGrid
// (moved verbatim from ui/dialogs-campaign.ts where it was originally ported)
// ═════════════════════════════════════════════════════════════════════════════

export class Ptile {
  static readonly empty = new Ptile(0, 0);
  id: number;
  edgeCount: number;
  tiles: Ptile[];
  corners: Corner[];
  edges: Edge[];
  v = new Vec3();

  constructor(id: number, edgeCount: number) {
    this.id = id;
    this.edgeCount = edgeCount;
    this.tiles = new Array<Ptile>(edgeCount);
    this.corners = new Array<Corner>(edgeCount);
    this.edges = new Array<Edge>(edgeCount);
  }
}

export class Corner {
  id: number;
  tiles: Ptile[] = new Array<Ptile>(3);
  corners: Corner[] = new Array<Corner>(3);
  edges: Edge[] = new Array<Edge>(3);
  v = new Vec3();
  constructor(id: number) { this.id = id; }
}

export class Edge {
  id: number;
  tiles: Ptile[] = new Array<Ptile>(2);
  corners: Corner[] = new Array<Corner>(2);
  constructor(id: number) { this.id = id; }
}

const GRID_CACHE: (PlanetGrid | null)[] = new Array(10).fill(null);

export class PlanetGrid {
  size: number;
  tiles: Ptile[];
  corners: Corner[];
  edges: Edge[];

  protected constructor(size: number) {
    this.size = size;
    this.tiles = new Array(PlanetGrid.tileCount(size));
    for (let i = 0; i < this.tiles.length; i++) this.tiles[i] = new Ptile(i, i < 12 ? 5 : 6);
    this.corners = new Array(PlanetGrid.cornerCount(size));
    for (let i = 0; i < this.corners.length; i++) this.corners[i] = new Corner(i);
    this.edges = new Array(PlanetGrid.edgeCount(size));
    for (let i = 0; i < this.edges.length; i++) this.edges[i] = new Edge(i);
  }

  static tileCount(size: number): number { return 10 * 3 ** size + 2; }
  static cornerCount(size: number): number { return 20 * 3 ** size; }
  static edgeCount(size: number): number { return 30 * 3 ** size; }

  static create(size: number): PlanetGrid {
    if (size < GRID_CACHE.length && GRID_CACHE[size] != null) return GRID_CACHE[size]!;
    const result = size === 0 ? PlanetGrid.initialGrid() : PlanetGrid.subdividedGrid(PlanetGrid.create(size - 1));
    if (size < GRID_CACHE.length) GRID_CACHE[size] = result;
    return result;
  }

  /** Shared empty grid for gridless planets (Java: Planet.grid == null). */
  static readonly empty: PlanetGrid = PlanetGrid.makeEmpty();

  private static makeEmpty(): PlanetGrid {
    const grid = new PlanetGrid(0);
    grid.tiles = [];
    grid.corners = [];
    grid.edges = [];
    return grid;
  }

  /** Java PlanetGrid.initialGrid() — icosahedron tables copied verbatim. */
  private static initialGrid(): PlanetGrid {
    const gx = -0.525731112119133606;
    const gz = -0.850650808352039932;

    const iTiles: Array<[number, number, number]> = [
      [-gx, 0, gz], [gx, 0, gz], [-gx, 0, -gz], [gx, 0, -gz],
      [0, gz, gx], [0, gz, -gx], [0, -gz, gx], [0, -gz, -gx],
      [gz, gx, 0], [-gz, gx, 0], [gz, -gx, 0], [-gz, -gx, 0],
    ];
    const iTilesP = [
      [9, 4, 1, 6, 11], [4, 8, 10, 6, 0], [11, 7, 3, 5, 9], [2, 7, 10, 8, 5],
      [9, 5, 8, 1, 0], [2, 3, 8, 4, 9], [0, 1, 10, 7, 11], [11, 6, 10, 3, 2],
      [5, 3, 10, 1, 4], [2, 5, 4, 0, 11], [3, 7, 6, 1, 8], [7, 2, 9, 0, 6],
    ];

    const grid = new PlanetGrid(0);
    for (const t of grid.tiles) t.v.set(iTiles[t.id]![0], iTiles[t.id]![1], iTiles[t.id]![2]);
    for (let t = 0; t < grid.tiles.length; t++) {
      for (let k = 0; k < 5; k++) grid.tiles[t]!.tiles[k] = grid.tiles[iTilesP[t]![k]!]!;
    }
    for (let i = 0; i < 5; i++) PlanetGrid.addCorner(i, grid, 0, iTilesP[0]![(i + 4) % 5]!, iTilesP[0]![i]!);
    for (let i = 0; i < 5; i++) PlanetGrid.addCorner(i + 5, grid, 3, iTilesP[3]![(i + 4) % 5]!, iTilesP[3]![i]!);
    PlanetGrid.addCorner(10, grid, 10, 1, 8);
    PlanetGrid.addCorner(11, grid, 1, 10, 6);
    PlanetGrid.addCorner(12, grid, 6, 10, 7);
    PlanetGrid.addCorner(13, grid, 6, 7, 11);
    PlanetGrid.addCorner(14, grid, 11, 7, 2);
    PlanetGrid.addCorner(15, grid, 11, 2, 9);
    PlanetGrid.addCorner(16, grid, 9, 2, 5);
    PlanetGrid.addCorner(17, grid, 9, 5, 4);
    PlanetGrid.addCorner(18, grid, 4, 5, 8);
    PlanetGrid.addCorner(19, grid, 4, 8, 1);

    // corners to corners
    for (const c of grid.corners) {
      for (let k = 0; k < 3; k++) {
        c.corners[k] = c.tiles[k]!.corners[(PlanetGrid.posTC(c.tiles[k]!, c) + 1) % 5]!;
      }
    }
    // new edges
    let nextEdge = 0;
    for (const t of grid.tiles) {
      for (let k = 0; k < 5; k++) {
        if (t.edges[k] == null) PlanetGrid.addEdge(nextEdge++, grid, t.id, iTilesP[t.id]![k]!);
      }
    }
    return grid;
  }

  /** Java PlanetGrid.subdividedGrid(). */
  private static subdividedGrid(prev: PlanetGrid): PlanetGrid {
    const grid = new PlanetGrid(prev.size + 1);
    const prevTiles = prev.tiles.length;
    const prevCorners = prev.corners.length;

    // old tiles
    for (let i = 0; i < prevTiles; i++) {
      grid.tiles[i]!.v.setv(prev.tiles[i]!.v);
      for (let k = 0; k < grid.tiles[i]!.edgeCount; k++) {
        grid.tiles[i]!.tiles[k] = grid.tiles[prev.tiles[i]!.corners[k]!.id + prevTiles]!;
      }
    }
    // old corners become tiles
    for (let i = 0; i < prevCorners; i++) {
      grid.tiles[i + prevTiles]!.v.setv(prev.corners[i]!.v);
      for (let k = 0; k < 3; k++) {
        grid.tiles[i + prevTiles]!.tiles[2 * k] = grid.tiles[prev.corners[i]!.corners[k]!.id + prevTiles]!;
        grid.tiles[i + prevTiles]!.tiles[2 * k + 1] = grid.tiles[prev.corners[i]!.tiles[k]!.id]!;
      }
    }
    // new corners
    let nextCorner = 0;
    for (const n of prev.tiles) {
      const t = grid.tiles[n.id]!;
      for (let k = 0; k < t.edgeCount; k++) {
        PlanetGrid.addCorner(nextCorner, grid, t.id, t.tiles[(k + t.edgeCount - 1) % t.edgeCount]!.id, t.tiles[k]!.id);
        nextCorner++;
      }
    }
    // connect corners
    for (const c of grid.corners) {
      for (let k = 0; k < 3; k++) {
        c.corners[k] = c.tiles[k]!.corners[(PlanetGrid.posTC(c.tiles[k]!, c) + 1) % c.tiles[k]!.edgeCount]!;
      }
    }
    // new edges
    let nextEdge = 0;
    for (const t of grid.tiles) {
      for (let k = 0; k < t.edgeCount; k++) {
        if (t.edges[k] == null) {
          PlanetGrid.addEdge(nextEdge, grid, t.id, t.tiles[k]!.id);
          nextEdge++;
        }
      }
    }
    return grid;
  }

  private static addCorner(id: number, grid: PlanetGrid, t1: number, t2: number, t3: number): void {
    const c = grid.corners[id]!;
    const t = [grid.tiles[t1]!, grid.tiles[t2]!, grid.tiles[t3]!];
    c.v.setv(t[0]!.v).add(t[1]!.v).add(t[2]!.v).nor();
    for (let i = 0; i < 3; i++) {
      t[i]!.corners[PlanetGrid.posTT(t[i]!, t[(i + 2) % 3]!)] = c;
      c.tiles[i] = t[i]!;
    }
  }

  private static addEdge(id: number, grid: PlanetGrid, t1: number, t2: number): void {
    const e = grid.edges[id]!;
    const t = [grid.tiles[t1]!, grid.tiles[t2]!];
    const c = [
      grid.corners[t[0]!.corners[PlanetGrid.posTT(t[0]!, t[1]!)]!.id]!,
      grid.corners[t[0]!.corners[(PlanetGrid.posTT(t[0]!, t[1]!) + 1) % t[0]!.edgeCount]!.id]!,
    ];
    for (let i = 0; i < 2; i++) {
      t[i]!.edges[PlanetGrid.posTT(t[i]!, t[(i + 1) % 2]!)] = e;
      e.tiles[i] = t[i]!;
      c[i]!.edges[PlanetGrid.posCE(c[i]!, c[(i + 1) % 2]!)] = e;
      e.corners[i] = c[i]!;
    }
  }

  private static posTT(t: Ptile, n: Ptile): number {
    for (let i = 0; i < t.edgeCount; i++) if (t.tiles[i] === n) return i;
    return -1;
  }

  private static posTC(t: Ptile, c: Corner): number {
    for (let i = 0; i < t.edgeCount; i++) if (t.corners[i] === c) return i;
    return -1;
  }

  private static posCE(c: Corner, n: Corner): number {
    for (let i = 0; i < 3; i++) if (c.corners[i] === n) return i;
    return -1;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region MeshBuilder (buildHex / buildPlanetGrid — MeshBuilder.java L39-193, 239-258)
// ═════════════════════════════════════════════════════════════════════════════

/** mindustry.graphics.g3d.HexMesher. */
export interface HexMesher {
  getHeight(position: Vec3): number;
  getColor(position: Vec3, out: Color): void;
  getEmissiveColor?(position: Vec3, out: Color): void;
  isEmissive(): boolean;
  skip(position: Vec3): boolean;
}

/** ABGR packed vertex color (arc Color.toFloatBits). */
function packColorBits(c: Color): number {
  return (((255 * c.a) << 24) | ((255 * c.b) << 16) | ((255 * c.g) << 8) | (255 * c.r)) >>> 0;
}

/** MeshBuilder.buildHex (L84-193) — WebGL1 layout (packNormals = false). */
export function buildHex(mesher: HexMesher, divisions: number, radius: number, intensity: number): MeshData {
  const grid = PlanetGrid.create(divisions);
  const emit = mesher.isEmissive();
  const indexed = grid.tiles.length * 6 < 65535;
  if (!indexed) throw new Error('planet3d.buildHex: non-indexed meshes not supported (divisions too high)');

  // cache heights in an array to prevent redundant calls to getHeight
  const heights = new Float32Array(grid.corners.length);
  for (let i = 0; i < grid.corners.length; i++) {
    heights[i] = (1 + mesher.getHeight(grid.corners[i]!.v) * intensity) * radius;
  }

  // vertex layout: pos(3f) normal(3f) color(4ub) [emissive(4ub)]
  const strideF = 6 + 1 + (emit ? 1 : 0);
  const stride = strideF * 4;
  const colorOffset = 6 * 4;
  const emissiveOffset = emit ? 7 * 4 : -1;

  const maxVerts = grid.tiles.length * 6;
  const buffer = new ArrayBuffer(maxVerts * stride);
  const f32 = new Float32Array(buffer);
  const u32 = new Uint32Array(buffer);
  const indices: number[] = [];
  const tmpCol = new Color();
  const nor = new Vec3();
  let vertIdx = 0;

  for (const tile of grid.tiles) {
    if (mesher.skip(tile.v)) continue;

    const c = tile.corners;
    const h1 = heights[c[0]!.id]!, h2 = heights[c[2]!.id]!, h3 = heights[c[4]!.id]!;
    const v1 = c[0]!.v, v2 = c[2]!.v, v3 = c[4]!.v;

    // MeshBuilder.normal(L243-258)
    const ax = v2.x * h2 - v1.x * h1, ay = v2.y * h2 - v1.y * h1, az = v2.z * h2 - v1.z * h1;
    const bx = v3.x * h3 - v1.x * h1, by = v3.y * h3 - v1.y * h1, bz = v3.z * h3 - v1.z * h1;
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    const nl = Math.hypot(cx, cy, cz) || 1;
    nor.set(cx / nl, cy / nl, cz / nl);

    tmpCol.set(1, 1, 1, 1);
    mesher.getColor(tile.v, tmpCol);
    const color = packColorBits(tmpCol);

    let emissive = 0;
    if (emit) {
      tmpCol.set(0, 0, 0, 0);
      mesher.getEmissiveColor?.(tile.v, tmpCol);
      emissive = packColorBits(tmpCol);
    }

    const position = vertIdx;
    for (const corner of c) {
      const height = heights[corner.id]!;
      const o = vertIdx * strideF;
      f32[o] = corner.v.x * height;
      f32[o + 1] = corner.v.y * height;
      f32[o + 2] = corner.v.z * height;
      f32[o + 3] = nor.x;
      f32[o + 4] = nor.y;
      f32[o + 5] = nor.z;
      u32[o + 6] = color;
      if (emit) u32[o + 7] = emissive;
      vertIdx++;
    }

    indices.push(position, position + 1, position + 2);
    indices.push(position, position + 2, position + 3);
    indices.push(position, position + 3, position + 4);
    if (c.length > 5) {
      indices.push(position, position + 4, position + 5);
    }
  }

  return {
    buffer,
    vertexCount: vertIdx,
    indices: new Uint16Array(indices),
    stride,
    posOffset: 0,
    normalOffset: 3 * 4,
    colorOffset,
    emissiveOffset,
  };
}

/** MeshBuilder.buildPlanetGrid (L39-67) — line-list mesh. */
export function buildPlanetGridMesh(grid: PlanetGrid, color: Color, scale: number): MeshData {
  const col = packColorBits(color);
  const stride = 16; // pos(3f) + color(4ub)
  const maxVerts = grid.tiles.length * 12;
  const buffer = new ArrayBuffer(maxVerts * stride);
  const f32 = new Float32Array(buffer);
  const u32 = new Uint32Array(buffer);
  let vertIdx = 0;

  for (const tile of grid.tiles) {
    const c = tile.corners;
    for (let i = 0; i < c.length; i++) {
      const v1 = c[i]!.v;
      const v2 = c[(i + 1) % c.length]!.v;
      let o = vertIdx * 4;
      f32[o] = v1.x * scale; f32[o + 1] = v1.y * scale; f32[o + 2] = v1.z * scale;
      u32[o + 3] = col;
      vertIdx++;
      o = vertIdx * 4;
      f32[o] = v2.x * scale; f32[o + 1] = v2.y * scale; f32[o + 2] = v2.z * scale;
      u32[o + 3] = col;
      vertIdx++;
    }
  }

  return {
    buffer,
    vertexCount: vertIdx,
    indices: null,
    stride,
    posOffset: 0,
    normalOffset: -1,
    colorOffset: 12,
    emissiveOffset: -1,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region VertexBatch3D + PlaneBatch3D (lite ports)
// ═════════════════════════════════════════════════════════════════════════════

/**
 * arc.graphics.g3d.VertexBatch3D — dynamic colored triangle/line batch.
 * Fixed layout: position(3f) + color(4ub) (+ texcoord(2f) when uv=true).
 */
export class VertexBatch3D {
  readonly proj = new Mat3D();
  private readonly buffer: ArrayBuffer;
  private readonly f32: Float32Array;
  private readonly u32: Uint32Array;
  private readonly strideF: number;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private count = 0;
  private readonly capacity: number;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly shader: Shader3D,
    maxVertices: number,
    private readonly hasUv: boolean,
  ) {
    this.strideF = 4 + (hasUv ? 2 : 0);
    this.capacity = maxVertices;
    this.buffer = new ArrayBuffer(maxVertices * this.strideF * 4);
    this.f32 = new Float32Array(this.buffer);
    this.u32 = new Uint32Array(this.buffer);

    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.buffer, gl.DYNAMIC_DRAW);
    const aPos = shader.attr('a_position');
    if (aPos >= 0) {
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, this.strideF * 4, 0);
    }
    const aCol = shader.attr('a_color');
    if (aCol >= 0) {
      gl.enableVertexAttribArray(aCol);
      gl.vertexAttribPointer(aCol, 4, gl.UNSIGNED_BYTE, true, this.strideF * 4, 12);
    }
    if (hasUv) {
      const aUv = shader.attr('a_texcoord0');
      if (aUv >= 0) {
        gl.enableVertexAttribArray(aUv);
        gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, this.strideF * 4, 16);
      }
    }
    gl.bindVertexArray(null);
  }

  /** Java batch.proj(mat) — copies. */
  setProj(mat: Mat3D): void { this.proj.set(mat); }

  /** Java `batch.proj().mul(m)` — proj = proj · m (returns the matrix). */
  mulProj(m: Mat3D): Mat3D { return this.proj.mul(m); }

  /** Java batch.vertex(Vec3, Color). */
  vertex(v: Vec3, packedColor: number): void {
    if (this.count >= this.capacity) this.flush(this.gl.TRIANGLES);
    const o = this.count * this.strideF;
    this.f32[o] = v.x; this.f32[o + 1] = v.y; this.f32[o + 2] = v.z;
    this.u32[o + 3] = packedColor;
    this.count++;
  }

  /** Java batch.vertex(float[6]) — xyzcuv (PlaneBatch3D.vertex). */
  vertexUv(x: number, y: number, z: number, packedColor: number, u: number, v: number): void {
    if (this.count >= this.capacity) this.flush(this.gl.TRIANGLES);
    const o = this.count * this.strideF;
    this.f32[o] = x; this.f32[o + 1] = y; this.f32[o + 2] = z;
    this.u32[o + 3] = packedColor;
    this.f32[o + 4] = u; this.f32[o + 5] = v;
    this.count++;
  }

  getNumVertices(): number { return this.count; }
  getMaxVertices(): number { return this.capacity; }

  /** Java batch.flush(primitiveType). */
  flush(mode: number): void {
    if (this.count === 0) return;
    const gl = this.gl;
    this.shader.use();
    this.shader.mat4('u_proj', this.proj);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.f32, 0, this.count * this.strideF);
    gl.drawArrays(mode, 0, this.count);
    gl.bindVertexArray(null);
    this.count = 0;
  }
}

/** arc.graphics.g3d.PlaneBatch3D — draws sprites onto a plane in 3D space. */
export class PlaneBatch3D {
  private readonly origin = new Vec3();
  private readonly up = new Vec3();
  private readonly right = new Vec3();
  private readonly vec = new Vec3();
  private scaling = 1;
  private lastTexture: WebGLTexture | null = null;

  constructor(private readonly gl: WebGL2RenderingContext, private readonly batch: VertexBatch3D, private readonly shader: Shader3D) {}

  /** PlaneBatch3D.setScaling. */
  setScaling(scaling: number): void { this.scaling = scaling; }

  /** PlaneBatch3D.setPlane. */
  setPlane(origin: Vec3, up: Vec3, right: Vec3): void {
    this.origin.setv(origin);
    this.up.setv(up).nor();
    this.right.setv(right).nor();
  }

  proj(mat: Mat3D): void { this.batch.setProj(mat); }

  /** PlaneBatch3D.draw(region, x, y, originX, originY, width, height, rotation)
   *  with originX/originY/rotation all 0 (only usage in the planet dialog). */
  draw(region: TextureRegion, x: number, y: number, width: number, height: number, packedColor: number): void {
    const texture = region.texture?.glTexture ?? null;
    if (texture !== this.lastTexture) {
      this.flush();
      this.lastTexture = texture;
    }
    if (this.batch.getNumVertices() >= this.batch.getMaxVertices() / 6 / 6) this.flush();

    const fx = x, fy = y, fx2 = x + width, fy2 = y + height;
    // u/v mapping per PlaneBatch3D.draw: u = region.u, v = region.v2 …
    const u = region.u, v = region.v2, u2 = region.u2, v2 = region.v;

    // (x2,y2) (x1,y1) (x3,y3) then (x4,y4) (x3,y3) (x1,y1) — Java draw order
    this.vertex(fx, fy2, packedColor, u, v2);
    this.vertex(fx, fy, packedColor, u, v);
    this.vertex(fx2, fy2, packedColor, u2, v2);

    this.vertex(fx2, fy, packedColor, u2, v);
    this.vertex(fx2, fy2, packedColor, u2, v2);
    this.vertex(fx, fy, packedColor, u, v);
  }

  /** PlaneBatch3D.vertex — maps a 2D sprite coordinate onto the plane
   *  (Java: vec.set(origin).add(right, x1*scaling).add(up, y1*scaling)). */
  private vertex(x1: number, y1: number, c1: number, u1: number, v1: number): void {
    this.vec.setv(this.origin).addScaled(this.right, x1 * this.scaling).addScaled(this.up, y1 * this.scaling);
    this.batch.vertexUv(this.vec.x, this.vec.y, this.vec.z, c1, u1, v1);
  }

  /** PlaneBatch3D.flush — bind texture + depth-mask dance. */
  flush(): void {
    if (this.lastTexture == null || this.batch.getNumVertices() === 0) return;
    // disable depth mask when flushing to prevent Z fighting
    this.gl.depthMask(false);
    this.gl.activeTexture(this.gl.TEXTURE0);
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.lastTexture);
    this.shader.i1('u_sampler0', 0);
    this.batch.flush(this.gl.TRIANGLES);
    this.gl.depthMask(true);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region block mapColors + albedos (Block.createIcons L1543 center-pixel table,
// extracted from the v159 raw sprites — W11-A6 t1 + W11-A6b raw extraction)
// ═════════════════════════════════════════════════════════════════════════════

/** Vanilla Block.mapColor hex values used by the planet meshers. */
/** arc Color.mul(float) (Color.java L403-408): multiply rgb only, then
 * clamp; alpha untouched. The port's Color.mulFloat wrongly multiplies and
 * packs alpha too (no clamp) — with colorScale 1.1 the sun's alpha byte
 * became 0x18 and rgb spilled into adjacent bytes (W12-R2 R2). */
function mulRgb(c: Color, v: number): Color {
  c.r = Mathf.clamp(c.r * v, 0, 1);
  c.g = Mathf.clamp(c.g * v, 0, 1);
  c.b = Mathf.clamp(c.b * v, 0, 1);
  return c;
}

const MAP_COLORS: Record<string, string> = {
  water: '586ab8', deepwater: '4d5ca4', sandWater: '92839c', darksandWater: '414466',
  darksandTaintedWater: '483d5d', taintedWater: '5e4892', deepTaintedWater: '43336a',
  darksand: '3c3838', sand: 'd2ae8d', stone: '54545b', salt: 'ffffff', snow: 'e0e8f0',
  iceSnow: 'e0e8f0', ice: 'c1bffb', moss: '6b4474', sporeMoss: '6b4474', basalt: '515151',
  hotrock: '3c3838', shale: '676493', regolith: '925e46', yellowStone: '925e46',
  rhyolite: '925e46', carbonStone: '3c4448', crystallineStone: '57485b',
  crystalFloor: '60496c', beryllicStone: '323935', redStone: 'ca6e5c',
  metalFloor: '858898', darkPanel6: '3f4049',
  // asteroid walls (makeAsteroid base/tint — center pixel of the wall sprites)
  ferricStoneWall: '675b53', carbonWall: '3c4448', beryllicStoneWall: '465248',
  stoneWall: '706f74', iceWall: 'e8ebff',
};

/** Vanilla Block.albedo values (Blocks.java — water family 0.9, snow 0.7 …). */
const BLOCK_ALBEDOS: Record<string, number> = {
  water: 0.9, deepwater: 0.9, sandWater: 0.9, darksandWater: 0.9, taintedWater: 0.9,
  darksandTaintedWater: 0.9, deepTaintedWater: 0.9,
  snow: 0.7, iceSnow: 0.6, ice: 0.65,
};

const mapColorCache = new Map<string, Color>();
function blockColor(name: string): Color {
  let c = mapColorCache.get(name);
  if (c == null) {
    c = new Color().setHex(MAP_COLORS[name] ?? 'ff00ff');
    mapColorCache.set(name, c);
  }
  return c;
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region Universe (Universe.java L63-82 subset) — drives orbit + spin
// ═════════════════════════════════════════════════════════════════════════════

let universeSeconds = -1;
let universeSecondCounter = 0;

/** Universe.secondsf() (persisted as "utimei"). */
export function universeSecondsf(): number {
  if (universeSeconds < 0) {
    universeSeconds = Math.trunc(Core.settings?.getFloat('utimei', 0) ?? 0);
  }
  return universeSeconds;
}

/** Universe.update() — call once per rendered frame. Java Universe.java
 *  L70-86: `seconds` is an INT stepped in whole units — secondCounter keeps
 *  the fractional remainder; save cadence seconds%10==1 (W12-R2 R12: the
 *  port accumulated float — orbit angle drifted ≤0.002° from vanilla). */
export function updateUniverse(): void {
  universeSecondCounter += Time.delta / 60;
  if (universeSecondCounter >= 1) {
    universeSeconds = universeSecondsf() + Math.trunc(universeSecondCounter);
    universeSecondCounter %= 1;
    // save every few seconds (Java: seconds % 10 == 1)
    if (universeSeconds % 10 === 1) {
      Core.settings?.putFloat('utimei', universeSeconds);
    }
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region arc.math.Rand + Mathf.randomSeed (exact xorshift128+ / murmur port)
// ═════════════════════════════════════════════════════════════════════════════

class ArcRand {
  private seed0 = 0n;
  private seed1 = 0n;
  private static wrap(x: bigint): bigint { return BigInt.asIntN(64, x); }
  private static ushr(x: bigint, n: bigint): bigint { return ArcRand.wrap(BigInt.asUintN(64, x) >> n); }
  private static murmurHash3(x: bigint): bigint {
    x = ArcRand.wrap(x);
    x = ArcRand.wrap(x ^ ArcRand.ushr(x, 33n));
    x = ArcRand.wrap(x * 0xff51afd7ed558ccdn);
    x = ArcRand.wrap(x ^ ArcRand.ushr(x, 33n));
    x = ArcRand.wrap(x * 0xc4ceb9fe1a85ec53n);
    x = ArcRand.wrap(x ^ ArcRand.ushr(x, 33n));
    return x;
  }
  setSeed(seed: bigint): void {
    const s = seed === 0n ? -9223372036854775808n : seed;
    const seed0 = ArcRand.murmurHash3(s);
    this.seed0 = seed0;
    this.seed1 = ArcRand.murmurHash3(seed0);
  }
  nextLong(): bigint {
    let s1 = this.seed0;
    const s0 = this.seed1;
    this.seed0 = s0;
    s1 = ArcRand.wrap(s1 ^ ArcRand.wrap(s1 << 23n));
    this.seed1 = ArcRand.wrap(s1 ^ s0 ^ ArcRand.ushr(s1, 17n) ^ ArcRand.ushr(s0, 26n));
    return ArcRand.wrap(this.seed1 + s0);
  }
  nextFloat(): number {
    return Number(BigInt.asUintN(64, this.nextLong()) >> 40n) * (1 / (1 << 24));
  }
  /** arc Rand.random(min, max). */
  random(min: number, max: number): number {
    return min + (max - min) * this.nextFloat();
  }
  /** arc Rand.setToRandomDirection (unit sphere). */
  randomDirection(out: Vec3): Vec3 {
    // arc Vec3.setToRandomDirection (Vec3.java L165-177 → setFromSpherical
    // L154-162): azimuth FIRST, polar SECOND — the RNG consumption order
    // matters for 1:1 seeds (W12-R2 R6); component mapping x=cosθ·sinφ,
    // y=sinθ·sinφ, z=cosφ (W12-R9 milestone 1: the port had y/z swapped →
    // asteroid piece positions differed from vanilla).
    const theta = this.nextFloat() * Math.PI * 2; // azimuthal angle
    const cosPolar = 2 * this.nextFloat() - 1;    // cos(polar angle)
    const sinPolar = Math.sqrt(1 - cosPolar * cosPolar);
    return out.set(Math.cos(theta) * sinPolar, Math.sin(theta) * sinPolar, cosPolar);
  }
}

/** arc Mathf.randomSeed(seed, max) (Mathf.java L316-319). */
export function randomSeedMax(seed: number, max: number): number {
  const r = new ArcRand();
  r.setSeed(BigInt(seed) * 99999n);
  return r.nextFloat() * max;
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region Shaders (mindustry/graphics/Shaders.java — PlanetShader/CloudShader/
// PlanetGridShader/AtmosphereShader uniform setup; unlit = LoadShader("planet","unlit"))
// ═════════════════════════════════════════════════════════════════════════════

/** The renderer whose camera is active (Java: `renderer.planets`). */
let activeRenderer: PlanetRenderer3D | null = null;

/** Shaders.planet (Shaders.java L108-130). */
class PlanetShader3D extends Shader3D {
  lightDir = new Vec3(1, 1, 1).nor();
  ambientColor = Color.white.cpy();
  readonly camDir = new Vec3();
  readonly campos = new Vec3();
  emissive = false;
  planet: Planet3D | null = null;

  constructor(gl: WebGL2RenderingContext) { super(gl, PLANET_VERT, PLANET_FRAG); }

  /** Shader.apply() — uniform setup. */
  apply(): void {
    const cam = activeRenderer?.cam;
    if (cam != null && this.planet != null) {
      // camDir.set(renderer.planets.cam.direction).rotate(Vec3.Y, planet.getRotation())
      this.camDir.setv(cam.direction).rotate(V3_Y, this.planet.getRotation());
      this.campos.setv(cam.position);
    }
    this.f3('u_lightdir', this.lightDir.x, this.lightDir.y, this.lightDir.z);
    this.f3('u_ambientColor', this.ambientColor.r, this.ambientColor.g, this.ambientColor.b);
    this.f3('u_camdir', this.camDir.x, this.camDir.y, this.camDir.z);
    this.f3('u_campos', this.campos.x, this.campos.y, this.campos.z);
    this.f1('u_emissive', this.emissive ? 1 : 0);
  }
}

/** Shaders.clouds. */
class CloudShader3D extends Shader3D {
  lightDir = new Vec3(1, 1, 1).nor();
  ambientColor = Color.white.cpy();
  alpha = 1;
  planet: Planet3D | null = null;

  constructor(gl: WebGL2RenderingContext) { super(gl, CLOUDS_VERT, PLANET_FRAG); }

  apply(): void {
    this.f1('u_alpha', this.alpha);
    this.f1('u_emissive', 0);
    this.f3('u_lightdir', this.lightDir.x, this.lightDir.y, this.lightDir.z);
    this.f3('u_ambientColor', this.ambientColor.r, this.ambientColor.g, this.ambientColor.b);
  }
}

/** Shaders.planetGrid — u_mouse is lerped planet-locally (Planet.java L631). */
class PlanetGridShader3D extends Shader3D {
  readonly mouse = new Vec3();

  constructor(gl: WebGL2RenderingContext) { super(gl, PLANETGRID_VERT, PLANETGRID_FRAG); }

  apply(): void {
    this.f3('u_mouse', this.mouse.x, this.mouse.y, this.mouse.z);
  }
}

/** Shaders.atmosphere. */
class AtmosphereShader3D extends Shader3D {
  camera: Camera3D | null = null;
  planet: Planet3D | null = null;

  constructor(gl: WebGL2RenderingContext) { super(gl, ATMOSPHERE_VERT, ATMOSPHERE_FRAG); }

  apply(): void {
    const cam = this.camera;
    const planet = this.planet;
    if (cam == null || planet == null) return;
    const g = Core.graphics;
    this.f2('u_resolution', g?.width ?? 1, g?.height ?? 1);
    this.f1('u_time', Time.globalTime / 10);
    this.f3('u_campos', cam.position.x, cam.position.y, cam.position.z);
    // Java: Tmp.v31.set(camera.position).sub(planet.position) (Shaders.java L96)
    const rc = TMP_V31.setv(cam.position).sub(planet.position);
    this.f3('u_rcampos', rc.x, rc.y, rc.z);
    const light = planet.getLightNormal();
    this.f3('u_light', light.x, light.y, light.z);
    this.f3('u_color', planet.atmosphereColor.r, planet.atmosphereColor.g, planet.atmosphereColor.b);
    this.f1('u_innerRadius', planet.radius + planet.atmosphereRadIn);
    this.f1('u_outerRadius', planet.radius + planet.atmosphereRadOut);
    this.mat4('u_model', planet.getTransform(planet.rendererMat));
    this.mat4('u_projection', cam.combined);
    this.mat4('u_invproj', cam.invProjectionView);
  }
}

/** Shaders.unlit = LoadShader("planet", "unlit"). */
class UnlitShader3D extends Shader3D {
  constructor(gl: WebGL2RenderingContext) { super(gl, UNLIT_VERT, PLANET_FRAG); }
  apply(): void { /* passthrough */ }
}

/** The lazy shader set (Java static Shaders.* fields). */
export class Shaders3D {
  readonly planet: PlanetShader3D;
  readonly clouds: CloudShader3D;
  readonly planetGrid: PlanetGridShader3D;
  readonly atmosphere: AtmosphereShader3D;
  readonly unlit: UnlitShader3D;
  /** VertexBatch3D.createDefaultShader(false, true, 0). */
  readonly batch: Shader3D;
  /** VertexBatch3D.createDefaultShader(false, true, 1) — the plane batch. */
  readonly planeBatch: Shader3D;

  constructor(gl: WebGL2RenderingContext) {
    this.planet = new PlanetShader3D(gl);
    this.clouds = new CloudShader3D(gl);
    this.planetGrid = new PlanetGridShader3D(gl);
    this.atmosphere = new AtmosphereShader3D(gl);
    this.unlit = new UnlitShader3D(gl);
    this.batch = new Shader3D(gl, BATCH_VERT, BATCH_FRAG);
    this.planeBatch = new Shader3D(gl, PLANE_BATCH_VERT, PLANE_BATCH_FRAG);
  }

  dispose(): void {
    for (const s of [this.planet, this.clouds, this.planetGrid, this.atmosphere, this.unlit, this.batch, this.planeBatch]) s.dispose();
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region GenericMesh impls (PlanetMesh/HexMesh/HexSkyMesh/SunMesh/NoiseMesh/
// MatMesh/MultiMesh — g3d package, verbatim behavior)
// ═════════════════════════════════════════════════════════════════════════════

interface GenericMesh3D {
  render(params: PlanetParams3D, projection: Mat3D, transform: Mat3D): void;
  dispose(): void;
}

/** mindustry.graphics.g3d.PlanetMesh. */
abstract class PlanetMesh3D implements GenericMesh3D {
  protected glMesh: GlMesh | null;
  protected shader: Shader3D & { apply?: () => void };

  constructor(protected planet: Planet3D, data: MeshData, shader: Shader3D & { apply?: () => void }) {
    this.shader = shader;
    this.glMesh = new GlMesh(planet.renderer.gl, shader, data, true);
    this.glMesh.setCounts(data.vertexCount, data.indices?.length ?? 0);
  }

  preRender(_params: PlanetParams3D): void { /* hook */ }

  render(params: PlanetParams3D, projection: Mat3D, transform: Mat3D): void {
    if (this.glMesh == null) return;
    this.preRender(params);
    this.shader.use();
    this.shader.mat4('u_proj', projection);
    this.shader.mat4('u_trans', transform);
    this.shader.apply?.();
    this.glMesh.render(this.planet.renderer.gl.TRIANGLES);
  }

  dispose(): void {
    this.glMesh?.dispose();
    this.glMesh = null;
  }
}

/** HexMesh(this, divisions) → buildHex(generator, divisions, radius, 0.2) + planet shader. */
class HexMesh3D extends PlanetMesh3D {
  constructor(planet: Planet3D, mesher: HexMesher, divisions: number, shader: Shader3D & { apply?: () => void },
    radius = planet.radius, intensity = 0.2) {
    super(planet, buildHex(mesher, divisions, radius, intensity), shader);
  }

  /** HexMesh.preRender (HexMesh.java L20-26). */
  override preRender(params: PlanetParams3D): void {
    void params;
    // Java writes the GLOBAL Shaders.planet singleton, NOT this mesh's own
    // shader — SunMesh renders with Shaders.unlit yet still updates
    // Shaders.planet (so reading this.shader here crashed on the unlit
    // shader, which has no lightDir).
    const shader = this.planet.renderer.shaders.planet;
    shader.planet = this.planet;
    shader.emissive = this.planet.generatorEmissive;
    shader.lightDir.setv(this.planet.solarSystem.position).sub(this.planet.position).rotate(V3_Y, this.planet.getRotation()).nor();
    shader.ambientColor.setc(this.planet.solarSystem.lightColor);
  }
}

/** HexSkyMesh — clouds with their own spin. */
class HexSkyMesh3D extends PlanetMesh3D {
  private static readonly mat = new Mat3D();
  speed: number;

  constructor(planet: Planet3D, seed: number, speed: number, intensity: number, divisions: number,
    color: Color, octaves: number, persistence: number, scl: number, thresh: number) {
    super(planet, buildHex({
      getHeight(): number { return 1; },
      getColor(_p: Vec3, out: Color): void { out.setc(color); },
      skip(p: Vec3): boolean {
        return simplex3d(7 + seed, octaves, persistence, scl, p.x, p.y * 3, p.z) >= thresh;
      },
      isEmissive(): boolean { return false; },
    }, divisions, planet.radius, intensity), planet.renderer.shaders.clouds);
    this.speed = speed;
  }

  /** HexSkyMesh.relRot. */
  relRot(): number { return Time.globalTime * this.speed / 40; }

  /** HexSkyMesh.render (own transform + alpha skip). */
  override render(params: PlanetParams3D, projection: Mat3D, _transform: Mat3D): void {
    if (this.glMesh == null) return;
    //don't waste performance rendering 0-alpha clouds
    if (params.planet === this.planet && Math.abs(1 - params.uiAlpha) < 0.01) return;

    this.preRender(params);
    const shader = this.shader as CloudShader3D;
    shader.use();
    shader.mat4('u_proj', projection);
    shader.mat4('u_trans', HexSkyMesh3D.mat.setToTranslation(this.planet.position.x, this.planet.position.y, this.planet.position.z).rotate(V3_Y, this.planet.getRotation() + this.relRot()));
    shader.apply();
    this.glMesh.render(this.planet.renderer.gl.TRIANGLES);
  }

  /** HexSkyMesh.preRender. */
  override preRender(params: PlanetParams3D): void {
    const shader = this.shader as CloudShader3D;
    shader.planet = this.planet;
    shader.lightDir.setv(this.planet.solarSystem.position).sub(this.planet.position).rotate(V3_Y, this.planet.getRotation() + this.relRot()).nor();
    shader.ambientColor.setc(this.planet.solarSystem.lightColor);
    shader.alpha = params.planet === this.planet ? 1 - params.uiAlpha : 1;
  }
}

/** SunMesh — flat-noise palette on the unlit shader. */
class SunMesh3D extends HexMesh3D {
  constructor(planet: Planet3D, divisions: number, octaves: number, persistence: number, scl: number,
    pow: number, mag: number, colorScale: number, colors: Color[]) {
    super(planet, {
      getHeight(): number { return 0; },
      getColor(position: Vec3, out: Color): void {
        const height = Math.pow(simplex3d(0, octaves, persistence, scl, position.x, position.y, position.z), pow) * mag;
        out.setc(colors[Mathf.clamp(Math.trunc(height * colors.length), 0, colors.length - 1)]!); mulRgb(out, colorScale);
      },
      skip(): boolean { return false; },
      isEmissive(): boolean { return false; },
    }, divisions, planet.renderer.shaders.unlit);
  }
}

/** NoiseMesh — asteroid surface noise (g3d/NoiseMesh.java, two-color variant). */
class NoiseMesh3D extends HexMesh3D {
  constructor(planet: Planet3D, seed: number, divisions: number, radius: number, octaves: number,
    persistence: number, scl: number, mag: number, color1: Color, color2: Color,
    coct: number, cper: number, cscl: number, cthresh: number) {
    super(planet, {
      getHeight(position: Vec3): number {
        return simplex3d(7 + seed, octaves, persistence, scl, 5 + position.x, 5 + position.y, 5 + position.z) * mag;
      },
      getColor(position: Vec3, out: Color): void {
        out.setc(simplex3d(8 + seed, coct, cper, cscl, 5 + position.x, 5 + position.y, 5 + position.z) > cthresh ? color2 : color1);
      },
      skip(): boolean { return false; },
      isEmissive(): boolean { return false; },
      // Java: buildHex(mesher, divisions, radius, 0.2f) — the `radius` arg is
      // the buildHex radius (planet radius for the main rock, piece size for
      // the MatMesh-translated chunks).
    }, divisions, planet.renderer.shaders.planet, radius, 0.2);
  }
}

/** MatMesh — a mesh rendered with an extra transform. */
class MatMesh3D implements GenericMesh3D {
  /** Java MatMesh.java L11: `private static final Mat3D tmp` — render() must
   *  stay allocation-free (it runs per asteroid piece per frame; R6-D10). */
  private static readonly tmp = new Mat3D();

  constructor(private mesh: GenericMesh3D, private matrix: Mat3D) {}
  render(params: PlanetParams3D, projection: Mat3D, transform: Mat3D): void {
    const combined = MatMesh3D.tmp.set(transform).mul(this.matrix);
    this.mesh.render(params, projection, combined);
  }
  dispose(): void { this.mesh.dispose(); }
}

/** MultiMesh. */
class MultiMesh3D implements GenericMesh3D {
  constructor(private meshes: GenericMesh3D[]) {}
  render(params: PlanetParams3D, projection: Mat3D, transform: Mat3D): void {
    for (const m of this.meshes) m.render(params, projection, transform);
  }
  dispose(): void { for (const m of this.meshes) m.dispose(); }
}


// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region meshers (SerpuloPlanetGenerator.java + ErekirPlanetGenerator.java —
// the mesh-side HexMesher impls: getHeight/getColor/getEmissiveColor/getBlock)
// ═════════════════════════════════════════════════════════════════════════════

/** The sector state the meshers/see (implemented by the campaign dialog). */
export interface SectorLike {
  tile: Ptile;
  hasBase(): boolean;
  hasEnemyBase(): boolean;
  isCaptured(): boolean;
  /** whether a SectorPreset is attached (numbered sectors → false). */
  hasPreset(): boolean;
  /** SectorPreset difficulty (0 for numbered sectors). */
  presetDifficulty(): number;
}

/** ErekirPlanetGenerator (mesh side) — baseSeed 2. */
function erekirMesher(): HexMesher {
  const seed = 2;
  const heightScl = 0.9, octaves = 8, persistence = 0.7, heightPow = 3, heightMult = 1.6;
  const arkThresh = 0.28, arkScl = 0.83, arkSeed = 7, arkOct = 2;
  const redThresh = 3.1, noArkThresh = 0.3;
  const crystalSeed = 8, crystalOct = 2, crystalScl = 0.9, crystalMag = 0.3;
  // terrain = {regolith ×4, yellowStone, rhyolite ×2, carbonStone}
  const terrain = ['regolith', 'regolith', 'regolith', 'regolith', 'yellowStone', 'rhyolite', 'rhyolite', 'carbonStone'];

  const rawHeight = (p: Vec3): number =>
    simplex3d(seed, octaves, persistence, 1 / heightScl, 10 + p.x, 10 + p.y, 10 + p.z);

  const rawTemp = (p: Vec3): number =>
    p.dst(new Vec3(0, 0, 1)) * 2.2 - simplex3d(seed, 8, 0.54, 1.4, 10 + p.x, 10 + p.y, 10 + p.z) * 2.9;

  const getBlock = (p: Vec3): string => {
    const ice = rawTemp(p);
    let height = rawHeight(p);
    height *= 1.2;
    height = Mathf.clamp(height);
    let result = terrain[Mathf.clamp(Math.trunc(height * terrain.length), 0, terrain.length - 1)]!;
    if (ice < 0.3 + Math.abs(ridged3d(seed + crystalSeed, p.x + 4, p.y + 8, p.z + 1, crystalOct, crystalScl)) * crystalMag) {
      return 'crystallineStone';
    }
    if (ice < 0.6) {
      if (result === 'rhyolite' || result === 'yellowStone' || result === 'regolith') {
        return 'carbonStone';
      }
    }
    if (ice < redThresh - noArkThresh && ridged3d(seed + arkSeed, p.x + 2, p.y + 8, p.z + 1, arkOct, arkScl) > arkThresh) {
      result = 'beryllicStone';
    }
    if (ice > redThresh) {
      result = 'redStone';
    } else if (ice > redThresh - 0.4) {
      result = 'regolith';
    }
    return result;
  };

  return {
    getHeight(position: Vec3): number {
      return Math.pow(rawHeight(position), heightPow) * heightMult;
    },
    getColor(position: Vec3, out: Color): void {
      let block = getBlock(position);
      if (block === 'crystallineStone') block = 'crystalFloor';
      out.setc(blockColor(block)).aof(1 - (BLOCK_ALBEDOS[block] ?? 0));
    },
    isEmissive(): boolean { return false; },
    skip(): boolean { return false; },
  };
}

/** SerpuloPlanetGenerator (mesh side) — baseSeed 0. */
function serpuloMesher(sectors: () => ReadonlyArray<SectorLike>): HexMesher {
  const seed = 0;
  const scl = 5, heightYOffset = 42.7, waterOffset = 0.04, heightScl = 1.01;
  const water = 2 / 13;
  const metalDstScl = 0.25;
  const basePos = new Vec3(0.9341721, 0.0, 0.3568221);

  // biome table [temp][height] (SerpuloPlanetGenerator.java L31-44)
  const arr: string[][] = [
    ['water', 'darksandWater', 'darksand', 'darksand', 'darksand', 'darksand', 'sand', 'sand', 'sand', 'sand', 'darksandTaintedWater', 'stone', 'stone'],
    ['water', 'darksandWater', 'darksand', 'darksand', 'sand', 'sand', 'sand', 'sand', 'sand', 'darksandTaintedWater', 'stone', 'stone', 'stone'],
    ['water', 'darksandWater', 'darksand', 'sand', 'salt', 'sand', 'sand', 'sand', 'sand', 'darksandTaintedWater', 'stone', 'stone', 'stone'],
    ['water', 'sandWater', 'sand', 'salt', 'salt', 'salt', 'sand', 'stone', 'stone', 'stone', 'snow', 'iceSnow', 'ice'],
    ['deepwater', 'water', 'sandWater', 'sand', 'salt', 'sand', 'sand', 'basalt', 'snow', 'snow', 'snow', 'snow', 'ice'],
    ['deepwater', 'water', 'sandWater', 'sand', 'sand', 'sand', 'moss', 'iceSnow', 'snow', 'snow', 'ice', 'snow', 'ice'],
    ['deepwater', 'sandWater', 'sand', 'sand', 'moss', 'moss', 'snow', 'basalt', 'basalt', 'basalt', 'ice', 'snow', 'ice'],
    ['deepTaintedWater', 'darksandTaintedWater', 'darksand', 'darksand', 'basalt', 'moss', 'basalt', 'hotrock', 'basalt', 'ice', 'snow', 'ice', 'ice'],
    ['darksandWater', 'darksand', 'darksand', 'darksand', 'moss', 'sporeMoss', 'snow', 'basalt', 'basalt', 'ice', 'snow', 'ice', 'ice'],
    ['darksandWater', 'darksand', 'darksand', 'sporeMoss', 'ice', 'ice', 'snow', 'snow', 'snow', 'snow', 'ice', 'ice', 'ice'],
    ['deepTaintedWater', 'darksandTaintedWater', 'darksand', 'sporeMoss', 'sporeMoss', 'ice', 'ice', 'snow', 'snow', 'ice', 'ice', 'ice', 'ice'],
    ['taintedWater', 'darksandTaintedWater', 'darksand', 'sporeMoss', 'moss', 'sporeMoss', 'iceSnow', 'snow', 'ice', 'ice', 'ice', 'ice', 'ice'],
    ['darksandWater', 'darksand', 'snow', 'ice', 'iceSnow', 'snow', 'snow', 'snow', 'ice', 'ice', 'ice', 'ice', 'ice'],
  ];
  const tars: Record<string, string> = { sporeMoss: 'shale', moss: 'shale' };

  const rawHeight = (p: Vec3): number =>
    (Math.pow(simplex3d(seed, 7, 0.5, 1 / 3, p.x * scl, p.y * scl + heightYOffset, p.z * scl) * heightScl, 2.3) + waterOffset) / (1 + waterOffset);

  const getBlock = (position: Vec3, visualOnly: boolean): string => {
    const height0 = rawHeight(position);
    const px = position.x * scl, py = position.y * scl, pz = position.z * scl;
    const rad = scl;
    let temp = Mathf.clamp(Math.abs(py * 2) / rad);
    const tnoise = simplex3d(seed, 7, 0.56, 1 / 3, px, py + 999 - 0.1, pz);
    temp = Mathf.lerp(temp, tnoise, 0.5);
    let height = height0 * 1.2;
    height = Mathf.clamp(height);

    const tar = simplex3d(seed, 4, 0.55, 1 / 2, px, py + 999, pz) * 0.3 + position.dst(new Vec3(0, 0, 1)) * 0.2;

    const res = arr[Mathf.clamp(Math.trunc(temp * arr.length), 0, arr[0]!.length - 1)]![
      Mathf.clamp(Math.trunc(height * arr[0]!.length), 0, arr[0]!.length - 1)]!;
    if (tar > 0.5) {
      return tars[res] ?? res;
    }
    if (visualOnly && position.dst(basePos) <= 0.65) {
      let dst = 999;
      for (const sector of sectors()) {
        if (sector.hasEnemyBase()) dst = Math.min(dst, position.dst(sector.tile.v));
      }
      const freq = 0.05, freq2 = 0.07;
      if (dst * 0.85 + simplex3d(seed, 3, 0.4, 5.5, position.x, position.y + 200, position.z) * 0.015
        + (basePos.dst(position) % freq < freq / 2 ? 1 : 0) * 0.07 < 0.15) {
        return (basePos.dst(position) + 0.01) % freq2 < freq2 * 0.65 ? 'metalFloor' : 'darkPanel6';
      }
    }
    return res;
  };

  return {
    getHeight(position: Vec3): number {
      return Math.max(rawHeight(position), water);
    },
    getColor(position: Vec3, out: Color): void {
      let block = getBlock(position, true);
      if (block === 'salt') block = 'sand'; // replace salt with sand color
      out.setc(blockColor(block)).aof(1 - (BLOCK_ALBEDOS[block] ?? 0));
    },
    getEmissiveColor(position: Vec3, out: Color): void {
      let dst = 999, captureDst = 999, lightScl = 0;
      for (const sector of sectors()) {
        if (sector.hasEnemyBase() && !sector.isCaptured()) {
          dst = Math.min(dst, position.dst(sector.tile.v)
            - (sector.hasPreset() ? (sector.presetDifficulty() / 10 * 0.03 - 0.03) : 0));
        } else if (sector.hasBase()) {
          const cdst = position.dst(sector.tile.v);
          if (cdst < captureDst) {
            captureDst = cdst;
            lightScl = 0; // fresh-save info.lightCoverage = 0
          }
        }
      }
      lightScl = Math.min(lightScl / 50000, 1.3);
      if (lightScl < 1) lightScl = Interp_pow5Out(lightScl);

      const freq = 0.05;
      if (position.dst(basePos) < 0.3
        ? dst * metalDstScl + simplex3d(seed + 1, 3, 0.4, 5.5, position.x, position.y + 200, position.z) * 0.08
          + (basePos.dst(position) % freq < freq / 2 ? 1 : 0) * 0.07 < 0.08
        : dst * metalDstScl + simplex3d(seed, 3, 0.4, 9, position.x, position.y + 370, position.z) * 0.06 < 0.045) {
        // crux glow (Team.crux #f25555 lerp sharded 0.2·noise)
        out.set(0.949, 0.333, 0.333, 1);
        mulRgb(out, 0.8 + simplex3d(seed, 1, 1, 9, position.x, position.y + 99, position.z) * 0.4);
        out.lerp(new Color(1, 0.827, 0.498, 1), 0.2 * simplex3d(seed, 1, 1, 9, position.x, position.y + 999, position.z));
      } else if (captureDst * metalDstScl + simplex3d(seed, 3, 0.4, 9, position.x, position.y + 600, position.z) * 0.07 < 0.05 * lightScl) {
        out.set(1, 0.827, 0.498, 1);
        mulRgb(out, 0.7 + simplex3d(seed, 1, 1, 9, position.x, position.y + 99, position.z) * 0.4);
        out.lerp(new Color(0.949, 0.333, 0.333, 1), 0.3 * simplex3d(seed, 1, 1, 9, position.x, position.y + 999, position.z));
      }
    },
    isEmissive(): boolean { return true; },
    skip(): boolean { return false; },
  };
}

/** Interp.pow5Out (arc/math/Interp.java). */
function Interp_pow5Out(a: number): number {
  const f = 1 - a;
  return 1 - f * f * f * f * f;
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region PlanetParams (PlanetParams.java)
// ═════════════════════════════════════════════════════════════════════════════

/** PlanetDialog's render hooks (PlanetRenderer.PlanetInterfaceRenderer). */
export interface PlanetInterfaceRenderer3D {
  renderSectors(planet: Planet3D): void;
  renderProjections(planet: Planet3D): void;
  renderOverProjections?(planet: Planet3D): void;
}

/** Parameters for rendering a solar system (PlanetParams.java, verbatim). */
export class PlanetParams3D {
  /** Camera direction relative to the planet. Length is determined by zoom. */
  camPos = new Vec3(0, 0, 4);
  camUp = new Vec3(0, 1, 0);
  /** the unit length direction vector of the camera (cam.direction). */
  camDir = new Vec3(0, 0, -1);
  planet: Planet3D;
  /** Zoom relative to planet. */
  zoom = 1;
  /** Alpha of orbit rings and other UI elements. */
  uiAlpha = 1;
  /** If false, orbit and sector grid are not drawn. */
  drawUi = false;
  /** If true, a space skybox is drawn. */
  drawSkybox = true;
  renderer: PlanetInterfaceRenderer3D | null = null;
  viewW = -1;
  viewH = -1;
  alwaysDrawAtmosphere = false;

  constructor(planet: Planet3D) {
    this.planet = planet;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region Planet3D (type/Planet.java — the render/orbit model)
// ═════════════════════════════════════════════════════════════════════════════

export class Planet3D {
  static readonly OUTLINE_RAD = 1.17;

  name: string;
  /** Java content id (Planets.load order) — orbit offset seed. */
  contentId: number;
  parent: Planet3D | null;
  solarSystem: Planet3D;
  readonly children: Planet3D[] = [];
  position = new Vec3();

  radius: number;
  camRadius = 0;
  minZoom = 0.5;
  maxZoom = 2;
  drawOrbit = true;
  visible = true;
  hasAtmosphere = true;
  atmosphereColor = new Color(0.3, 0.7, 1.0, 1);
  atmosphereRadIn = 0;
  atmosphereRadOut = 0.3;
  lightColor = Color.white.cpy();
  iconColor = Color.white.cpy();
  clipRadius = -1;
  orbitSpacing = 12;
  orbitRadius: number;
  orbitTime: number;
  readonly orbitOffset: number;
  totalRadius: number;
  rotateTime = 24 * 60;
  tidalLock = false;
  bloom = false;

  grid: PlanetGrid;
  sectors: SectorLike[] = [];
  hasGenerator = false;
  /** whether the generator isEmissive (mesh emissive attribute). */
  generatorEmissive = false;
  startSector = 0;

  mesh: GenericMesh3D | null = null;
  cloudMesh: GenericMesh3D | null = null;
  gridMesh: GlMesh | null = null;
  meshLoader: ((renderer: PlanetRenderer3D) => GenericMesh3D | null) | null = null;
  cloudMeshLoader: ((renderer: PlanetRenderer3D) => GenericMesh3D | null) | null = null;

  /** owning renderer (assigned when the renderer is constructed). */
  renderer!: PlanetRenderer3D;
  /** shared scratch matrix (Planet.java static mat). */
  readonly rendererMat = new Mat3D();

  constructor(name: string, parent: Planet3D | null, radius: number, contentId: number, sectorSize = -1) {
    this.name = name;
    this.contentId = contentId;
    this.radius = radius;
    this.parent = parent;
    this.orbitOffset = randomSeedMax(contentId + 1, 360);
    this.totalRadius = radius;
    this.orbitRadius = parent == null ? 0 : parent.totalRadius + parent.orbitSpacing + this.totalRadius;
    this.orbitTime = Math.pow(this.orbitRadius, 1.5) * 1000;
    if (parent != null) {
      parent.children.push(this);
      parent.updateTotalRadius();
    }
    this.solarSystem = this;
    for (let p = this.parent; p != null; p = p.parent) this.solarSystem = p;
    this.grid = sectorSize > 0 ? PlanetGrid.create(sectorSize) : PlanetGrid.empty;
    this.clipRadius = Math.max(this.clipRadius, radius + this.atmosphereRadOut + 0.5);
  }

  updateTotalRadius(): void {
    this.totalRadius = this.radius;
    for (const child of this.children) {
      this.totalRadius = Math.max(this.totalRadius, child.orbitRadius + child.totalRadius);
    }
  }

  setSectors(sectors: SectorLike[], hasGenerator: boolean, emissive: boolean): void {
    this.sectors = sectors;
    this.hasGenerator = hasGenerator;
    this.generatorEmissive = emissive;
  }

  hasGrid(): boolean { return this.grid.tiles.length > 0 && this.hasGenerator && this.sectors.length > 0; }
  isLandable(): boolean { return this.sectors.length > 0; }

  getStartSector(): SectorLike | null {
    return this.sectors.length === 0 ? null : (this.sectors[this.startSector] ?? null);
  }

  getLightNormal(): Vec3 {
    // Java Planet.java L345-347: Tmp.v31 (transient — consumed immediately by
    // the atmosphere shader; R6-D10).
    return TMP_V31.setv(this.solarSystem.position).sub(this.position).nor();
  }

  /** Planet.getOrbitAngle (Planet.java L350-352). */
  getOrbitAngle(): number {
    return (this.orbitOffset + universeSecondsf() / (this.orbitTime / 360)) % 360;
  }

  /** Planet.getRotation (Planet.java L355-363). */
  getRotation(): number {
    if (this.tidalLock) return -this.getOrbitAngle() + 90;
    const offset = randomSeedMax(this.contentId + 1, 360);
    return (offset + universeSecondsf() / (this.rotateTime / 360)) % 360;
  }

  /** Planet.getWorldPosition (Planet.java L377-383 — addParentOffset inlined: Angles.trns in the XZ plane). */
  getWorldPosition(out: Vec3): Vec3 {
    out.set(0, 0, 0);
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- parent-chain walk (Java for-loop)
    let current: Planet3D | null = this;
    while (current != null) {
      // addParentOffset: Angles.trnsx/trnsy in the XZ plane
      if (current.parent != null && !Mathf.zero(current.orbitRadius)) {
        const angle = current.getOrbitAngle() * Mathf.radiansDeg;
        out.add(current.orbitRadius * Math.cos(angle), 0, current.orbitRadius * Math.sin(angle));
      }
      current = current.parent;
    }
    return out;
  }

  /** Universe.update position refresh. */
  updatePosition(): void {
    this.getWorldPosition(this.position);
    for (const child of this.children) child.updatePosition();
  }

  /** Planet.getTransform (Planet.java L406-408). */
  getTransform(mat: Mat3D): Mat3D {
    return mat.setToTranslation(this.position.x, this.position.y, this.position.z).rotate(V3_Y, this.getRotation());
  }

  /** Planet.draw. */
  draw(params: PlanetParams3D, projection: Mat3D, transform: Mat3D): void {
    this.ensureMeshes();
    this.mesh?.render(params, projection, transform);
  }

  /** Planet.drawClouds. */
  drawClouds(params: PlanetParams3D, projection: Mat3D, transform: Mat3D): void {
    if (this.cloudMesh != null) {
      this.cloudMesh.render(params, projection, transform);
    }
  }

  /** Planet.drawAtmosphere (Planet.java L537-553). */
  drawAtmosphere(atmosphere: GlMesh, cam: Camera3D): void {
    const gl = this.renderer.gl;
    const shader = this.renderer.shaders.atmosphere;
    // atmosphere does not contribute to depth buffer
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // Blending.additive
    shader.camera = cam;
    shader.planet = this;
    shader.use();
    shader.apply();
    atmosphere.render(gl.TRIANGLES);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // Blending.normal
    gl.depthMask(true);
  }

  /** Planet.load() mesh initialization. */
  ensureMeshes(): void {
    if (this.mesh == null && this.meshLoader != null) this.mesh = this.meshLoader(this.renderer);
    if (this.cloudMesh == null && this.cloudMeshLoader != null) this.cloudMesh = this.cloudMeshLoader(this.renderer);
    if (this.gridMesh == null && this.grid.tiles.length > 0) {
      const data = buildPlanetGridMesh(this.grid, OUTLINE_COLOR_3D, Planet3D.OUTLINE_RAD * this.radius);
      this.gridMesh = new GlMesh(this.renderer.gl, this.renderer.shaders.planetGrid, data, true);
      this.gridMesh.setCounts(data.vertexCount, 0);
    }
  }

  /** Planet.intersect (Planet.java L512-516). */
  intersect(ray: Ray, radius: number): Vec3 | null {
    return intersectRaySphere(ray, this.position, radius, INTERSECT_TMP);
  }

  /** Planet.getSector(ray, radius) (Planet.java L504-509). */
  getSector(ray: Ray, radius: number): SectorLike | null {
    const vec = this.intersect(ray, radius);
    if (vec == null) return null;
    vec.sub(this.position).rotate(V3_Y, this.getRotation());
    let best: SectorLike | null = null;
    let bestDst = Infinity;
    for (const sector of this.sectors) {
      const d = TMP_V31.setv(sector.tile.v).setLength(radius).dst2(vec);
      if (d < bestDst) { bestDst = d; best = sector; }
    }
    return best;
  }

  /** Planet.lookAt (Planet.java L692-694). */
  lookAt(sector: SectorLike, out: Vec3): Vec3 {
    return out.setv(sector.tile.v).rotate(V3_Y, -this.getRotation());
  }

  /** Planet.project (Planet.java L696-698). */
  project(sector: SectorLike, cam: Camera3D, out: Vec3): Vec3 {
    const g = Core.graphics;
    return cam.project(out.setv(sector.tile.v).setLength(Planet3D.OUTLINE_RAD * this.radius)
      .rotate(V3_Y, -this.getRotation()).add(this.position), 0, 0, g?.width ?? 1, g?.height ?? 1);
  }

  /** Planet.fill (Planet.java L586-592) — batch triangles. */
  fill(batch: VertexBatch3D, sector: SectorLike, color: number, offset: number): void {
    const rr = Planet3D.OUTLINE_RAD * this.radius + offset;
    const corners = sector.tile.corners;
    for (let i = 0; i < corners.length; i++) {
      const c = corners[i]!;
      const next = corners[(i + 1) % corners.length]!;
      batch.vertex(TMP_V31.setv(c.v).setLength(rr), color);
      batch.vertex(TMP_V32.setv(next.v).setLength(rr), color);
      batch.vertex(TMP_V33.setv(sector.tile.v).setLength(rr), color);
    }
  }

  /** Planet.drawBorders (Planet.java L562-583) — tri2 double-sided rim. */
  drawBorders(batch: VertexBatch3D, sector: SectorLike, base: Color, alpha: number): void {
    const color = packColorBits(TMP_C1.setc(base).aof((base.a + 0.3 + Mathf.absin(Time.globalTime, 5, 0.3)) * alpha));
    const r1 = this.radius;
    const r2 = Planet3D.OUTLINE_RAD * this.radius + 0.001;
    const corners = sector.tile.corners;
    for (let i = 0; i < corners.length; i++) {
      const c = corners[i]!;
      const next = corners[(i + 1) % corners.length]!;
      this.tri2(batch, TMP_V31.setv(c.v).setLength(r2), TMP_V32.setv(next.v).setLength(r2), TMP_V33.setv(c.v).setLength(r1), color);
      this.tri2(batch, TMP_V31.setv(next.v).setLength(r2), TMP_V32.setv(next.v).setLength(r1), TMP_V33.setv(c.v).setLength(r1), color);
    }
  }

  /** VertexBatch3D.tri2 — double-sided triangle. */
  private tri2(batch: VertexBatch3D, a: Vec3, b: Vec3, c: Vec3, color: number): void {
    batch.vertex(a, color);
    batch.vertex(b, color);
    batch.vertex(c, color);
    batch.vertex(a, color);
    batch.vertex(c, color);
    batch.vertex(b, color);
  }

  /** VertexBatch3D.quad. */
  private quad(batch: VertexBatch3D, a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: number): void {
    batch.vertex(a, color); batch.vertex(b, color); batch.vertex(c, color);
    batch.vertex(a, color); batch.vertex(c, color); batch.vertex(d, color);
  }

  /** Planet.drawSelection (Planet.java L595-615). */
  drawSelection(batch: VertexBatch3D, sector: SectorLike, color: number, stroke: number, length: number): void {
    const arad = (Planet3D.OUTLINE_RAD + length) * this.radius;
    const corners = sector.tile.corners;
    for (let i = 0; i < corners.length; i++) {
      const next = corners[(i + 1) % corners.length]!;
      const curr = corners[i]!;
      next.v.scl(arad); curr.v.scl(arad); sector.tile.v.scl(arad);
      TMP_V31.setv(curr.v).sub(sector.tile.v).setLength(curr.v.dst(sector.tile.v) - stroke).add(sector.tile.v);
      TMP_V32.setv(next.v).sub(sector.tile.v).setLength(next.v.dst(sector.tile.v) - stroke).add(sector.tile.v);
      this.quad(batch, curr.v, next.v, TMP_V32, TMP_V31, color);
      sector.tile.v.scl(1 / arad); next.v.scl(1 / arad); curr.v.scl(1 / arad);
    }
  }

  /** PlanetRenderer.drawSpecialSelection (PlanetRenderer.java L237-265). */
  drawSpecialSelection(batch: VertexBatch3D, sector: SectorLike, color: number, stroke: number, length: number): void {
    this.drawSelection(batch, sector, color, stroke, length);
    const arad = (Planet3D.OUTLINE_RAD + length) * this.radius;
    const span = 0.1;
    const corners = sector.tile.corners;
    for (let i = 0; i < corners.length; i += 2) {
      const next = corners[(i + 1) % corners.length]!;
      const curr = corners[i]!;
      next.v.scl(arad); curr.v.scl(arad); sector.tile.v.scl(arad);
      TMP_V31.setv(curr.v).sub(sector.tile.v).setLength(curr.v.dst(sector.tile.v) - stroke).add(sector.tile.v);
      TMP_V32.setv(next.v).sub(sector.tile.v).setLength(next.v.dst(sector.tile.v) - stroke).add(sector.tile.v);
      TMP_V33.setv(TMP_V31).lerp(TMP_V32, span);
      TMP_V34.setv(TMP_V31).lerp(TMP_V32, 1 - span);
      TMP_V31.setv(TMP_V33).sub(sector.tile.v).setLength(TMP_V31.len() - stroke).add(sector.tile.v);
      TMP_V32.setv(TMP_V34).sub(sector.tile.v).setLength(TMP_V32.len() - stroke).add(sector.tile.v);
      this.quad(batch, TMP_V33, TMP_V34, TMP_V32, TMP_V31, color);
      sector.tile.v.scl(1 / arad); next.v.scl(1 / arad); curr.v.scl(1 / arad);
    }
  }

  /** Planet.drawArc (Planet.java L641-660) — animated lineStrip. */
  drawArc(batch: VertexBatch3D, a: Vec3, b: Vec3, from: Color, to: Color, length: number, timeScale: number, pointCount: number): void {
    const scaledOutlineRad = Planet3D.OUTLINE_RAD * this.radius;
    const dot = 1 - (TMP_V32.setv(a).nor().dot(TMP_V33.setv(b).nor()) + 1) / 2;
    const avg = TMP_V31.setv(b).add(a).scl(0.5);
    avg.setLength(this.radius * (1 + length) + dot * 1.35);
    // Bezier3 bz3: (b, avg, a) — v159 point order
    const p0 = TMP_V33.setv(b).setLength(scaledOutlineRad);
    const p1 = TMP_V31;
    const p2 = TMP_V34.setv(a).setLength(scaledOutlineRad);
    for (let i = 0; i <= pointCount; i++) {
      const f = i / pointCount;
      TMP_C1.setc(from).lerp(to, (f + Time.globalTime / timeScale) % 1);
      const u = 1 - f;
      TMP_V32.set(
        u * u * p0.x + 2 * u * f * p1.x + f * f * p2.x,
        u * u * p0.y + 2 * u * f * p1.y + f * f * p2.y,
        u * u * p0.z + 2 * u * f * p1.z + f * f * p2.z,
      );
      batch.vertex(TMP_V32, packColorBits(TMP_C1));
    }
    batch.flush(this.renderer.gl.LINE_STRIP);
  }

  /** Planet.drawArcLine (Planet.java L663-690) — stroked ribbon (triangleStrip). */
  drawArcLine(batch: VertexBatch3D, a: Vec3, b: Vec3, from: Color, to: Color, length: number, timeScale: number, pointCount: number, stroke: number): void {
    const scaledOutlineRad = Planet3D.OUTLINE_RAD * this.radius;
    const dot = 1 - (TMP_V32.setv(a).nor().dot(TMP_V33.setv(b).nor()) + 1) / 2;
    const avg = TMP_V31.setv(b).add(a).scl(0.5);
    avg.setLength(this.radius * (1 + length) + dot * 1.35);
    const p0 = TMP_V33.setv(b).setLength(scaledOutlineRad);
    const p1 = TMP_V31;
    const p2 = TMP_V34.setv(a).setLength(scaledOutlineRad);
    // plane normal — Java L677: (point1−point2)×(point2−point3) = (b−avg)×(avg−a)
    // (W12-R2 R11: the port had (a−avg) → negated normal; symmetric ribbon so
    // visually identical, fixed for byte-parity)
    TMP_NORMAL.setv(p0).sub(p1).crs3(p1.x - p2.x, p1.y - p2.y, p1.z - p2.z).nor();

    for (let i = 0; i <= pointCount; i++) {
      const f = i / pointCount;
      TMP_C1.setc(from).lerp(to, (f + Time.globalTime / timeScale) % 1);
      const u = 1 - f;
      TMP_V32.set(
        u * u * p0.x + 2 * u * f * p1.x + f * f * p2.x,
        u * u * p0.y + 2 * u * f * p1.y + f * f * p2.y,
        u * u * p0.z + 2 * u * f * p1.z + f * f * p2.z,
      );
      batch.vertex(TMP_V35.setv(TMP_V32).addScaled(TMP_NORMAL, stroke), packColorBits(TMP_C1));
      batch.vertex(TMP_V36.setv(TMP_V32).subScaled(TMP_NORMAL, stroke), packColorBits(TMP_C1));
    }
    const gl = this.renderer.gl;
    gl.disable(gl.CULL_FACE);
    batch.flush(gl.TRIANGLE_STRIP);
    gl.enable(gl.CULL_FACE);
  }

  /** Planet.renderSectors (Planet.java L618-638) — dialog hook + grid mesh. */
  renderSectors(batch: VertexBatch3D, cam: Camera3D, params: PlanetParams3D): void {
    // apply transformed position
    batch.mulProj(this.getTransform(this.rendererMat));

    params.renderer?.renderSectors(this);

    // render sector grid
    const scaledOutlineRad = Planet3D.OUTLINE_RAD * this.radius;
    this.ensureMeshes();
    const mesh = this.gridMesh;
    if (mesh == null) return;
    const shader = this.renderer.shaders.planetGrid;
    const tile = this.intersect(this.renderer.getMouseRay(), scaledOutlineRad);
    // u_mouse is in planet-LOCAL (un-spun) space
    TMP_V35.set(0, 0, 0);
    if (tile != null) TMP_V35.setv(tile).sub(this.position).rotate(V3_Y, this.getRotation());
    shader.mouse.lerp(TMP_V35, 0.2);

    shader.use();
    shader.mat4('u_proj', cam.combined);
    shader.mat4('u_trans', this.getTransform(this.rendererMat));
    shader.apply();
    mesh.render(this.renderer.gl.LINES);
  }

  /** Planet.setPlane (Planet.java L700-712). */
  setPlane(sector: SectorLike, projector: PlaneBatch3D): void {
    const rotation = -this.getRotation();
    const length = 0.01;
    const tileV = sector.tile.v;
    // origin on sector position
    const origin = TMP_V33.setv(tileV).setLength((Planet3D.OUTLINE_RAD + length) * this.radius).rotate(V3_Y, rotation).add(this.position);
    // up: sector.plane is the default Plane (zero normal → project is identity),
    // so up = (tile.v + Y) - tile.v·radius rotated — Y for unit radius planets.
    const up = TMP_V32.setv(tileV).add(V3_Y).subScaled(tileV, this.radius).rotate(V3_Y, rotation).nor();
    // right vector
    const right = TMP_V31.setv(TMP_V32).rotate(V3_Y, -rotation).add(tileV).rotate(tileV, 90).sub(tileV).rotate(V3_Y, rotation).nor();
    projector.setPlane(origin, up, right);
  }

  dispose(): void {
    this.mesh?.dispose();
    this.cloudMesh?.dispose();
    this.gridMesh?.dispose();
    this.mesh = this.cloudMesh = null;
    this.gridMesh = null;
  }
}

// Planet.java statics
const INTERSECT_TMP = new Vec3();
const TMP_V31 = new Vec3(), TMP_V32 = new Vec3(), TMP_V33 = new Vec3(), TMP_V34 = new Vec3();
const TMP_V35 = new Vec3(), TMP_V36 = new Vec3(), TMP_NORMAL = new Vec3();
const TMP_C1 = new Color();
/** Java Tmp.c3 (PlanetRenderer.drawArcLine L187). */
const TMP_C3 = new Color();
/** PlanetRenderer.outlineColor (Pal.accent a 1). */
const OUTLINE_COLOR_3D = new Color().setHex('ffd37f').aof(1);

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region CubemapMesh (mindustry/graphics/CubemapMesh.java + arc Cubemap)
// ═════════════════════════════════════════════════════════════════════════════

const CUBEMAP_VERT_SRC = `
attribute vec3 a_position;
varying vec3 v_texCoords;
uniform mat4 u_proj;
const float SCALE = 50.0;
void main(){
    v_texCoords = a_position;
    gl_Position = u_proj * vec4(a_position * SCALE, 1.0);
}`;

const CUBEMAP_FRAG_SRC = `
varying vec3 v_texCoords;
uniform samplerCube u_cubemap;
void main(){
    gl_FragColor = textureCube(u_cubemap, v_texCoords);
}`;

/** CubemapMesh — the stars skybox (async texture; ready() gates rendering). */
export class CubemapMesh3D {
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  readonly shader: Shader3D;
  private texture: WebGLTexture | null = null;
  private requested = false;

  constructor(private readonly gl: WebGL2RenderingContext) {
    // CubemapMesh vertices (36 cube verts) — verbatim
    const vertices = new Float32Array([
      -1.0, 1.0, -1.0, -1.0, -1.0, -1.0, 1.0, -1.0, -1.0, 1.0, -1.0, -1.0, 1.0, 1.0, -1.0, -1.0, 1.0, -1.0,
      -1.0, -1.0, 1.0, -1.0, -1.0, -1.0, -1.0, 1.0, -1.0, -1.0, 1.0, -1.0, -1.0, 1.0, 1.0, -1.0, -1.0, 1.0,
      1.0, -1.0, -1.0, 1.0, -1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, -1.0, 1.0, -1.0, -1.0,
      -1.0, -1.0, 1.0, -1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, -1.0, 1.0, -1.0, -1.0, 1.0,
      -1.0, 1.0, -1.0, 1.0, 1.0, -1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, -1.0, 1.0, 1.0, -1.0, 1.0, -1.0,
      -1.0, -1.0, -1.0, -1.0, -1.0, 1.0, 1.0, -1.0, -1.0, 1.0, -1.0, -1.0, -1.0, -1.0, 1.0, 1.0, -1.0, 1.0,
    ]);
    this.shader = new Shader3D(gl, CUBEMAP_VERT_SRC, CUBEMAP_FRAG_SRC);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    const aPos = this.shader.attr('a_position');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
  }

  ready(): boolean {
    if (this.texture != null) return true;
    if (!this.requested) {
      this.requested = true;
      void this.load();
    }
    return false;
  }

  private async load(): Promise<void> {
    const faces: Array<[number, string]> = [
      [this.gl.TEXTURE_CUBE_MAP_POSITIVE_X, 'right'],
      [this.gl.TEXTURE_CUBE_MAP_NEGATIVE_X, 'left'],
      [this.gl.TEXTURE_CUBE_MAP_POSITIVE_Y, 'top'],
      [this.gl.TEXTURE_CUBE_MAP_NEGATIVE_Y, 'bottom'],
      [this.gl.TEXTURE_CUBE_MAP_POSITIVE_Z, 'front'],
      [this.gl.TEXTURE_CUBE_MAP_NEGATIVE_Z, 'back'],
    ];
    try {
      const bitmaps = await Promise.all(faces.map(([, name]) =>
        fetch(`/assets/cubemaps/stars/${name}.png`)
          .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(`HTTP ${res.status}`))))
          .then((blob) => createImageBitmap(blob))));
      const gl = this.gl;
      const tex = gl.createTexture();
      if (tex == null) return;
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); // arc Pixmap upload — no flip
      faces.forEach(([target], i) => {
        gl.texImage2D(target, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmaps[i]!);
      });
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      // CubemapMesh ctor: setFilter(linear); wraps stay clampToEdge
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
      this.texture = tex;
    } catch (e) {
      // skybox stays disabled (stars absent) — matches a missing asset silently
      console.warn('[planet3d] cubemap load failed', e);
    }
  }

  /** CubemapMesh.render(Mat3D). */
  render(projection: Mat3D): void {
    if (this.texture == null) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.texture);
    this.shader.use();
    this.shader.i1('u_cubemap', 0);
    this.shader.mat4('u_proj', projection);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    if (this.texture != null) this.gl.deleteTexture(this.texture);
    this.gl.deleteBuffer(this.vbo);
    this.gl.deleteVertexArray(this.vao);
    this.shader.dispose();
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region PlanetRenderer (graphics/g3d/PlanetRenderer.java — bloom omitted)
// ═════════════════════════════════════════════════════════════════════════════

export class PlanetRenderer3D {
  static readonly outlineRad = 1.17;
  static readonly camLength = 4;

  readonly cam = new Camera3D();
  readonly batch: VertexBatch3D;
  /** the projector's own batch (Java PlaneBatch3D ctor). */
  readonly planeBatch: VertexBatch3D;
  readonly projector: PlaneBatch3D;
  readonly mat = new Mat3D();
  readonly shaders: Shaders3D;
  readonly atmosphere: GlMesh;
  readonly skybox: CubemapMesh3D;

  /** port mouse (CSS px, y-down) for getMouseRay — flipped to arc y-up here. */
  mouseX = 0;
  mouseY = 0;

  constructor(readonly gl: WebGL2RenderingContext) {
    this.shaders = new Shaders3D(gl);
    this.batch = new VertexBatch3D(gl, this.shaders.batch, 20000, false);
    // Java: `new PlaneBatch3D()` owns a SEPARATE VertexBatch3D(5000, false,
    // true, 1) — the projector's projection stays cam.combined while the
    // main batch gets planet-transformed by renderSectors/renderOverProjections.
    this.planeBatch = new VertexBatch3D(gl, this.shaders.planeBatch, 5000, true);
    this.projector = new PlaneBatch3D(gl, this.planeBatch, this.shaders.planeBatch);
    this.projector.setScaling(1 / 150);
    this.cam.fov = 60;
    this.cam.far = 150;
    const atmosphereData = buildHex({
      getHeight(): number { return 0; },
      getColor(_p: Vec3, out: Color): void { out.set(1, 1, 1, 1); },
      skip(): boolean { return false; },
      isEmissive(): boolean { return false; },
    }, 2, 1.5, 0);
    this.atmosphere = new GlMesh(gl, this.shaders.atmosphere, atmosphereData, true);
    this.atmosphere.setCounts(atmosphereData.vertexCount, atmosphereData.indices?.length ?? 0);
    this.skybox = new CubemapMesh3D(gl);
  }

  /** arc Camera3D.getMouseRay — input y is flipped (port scene is y-down). */
  getMouseRay(): Ray {
    const h = Core.graphics?.height ?? this.cam.height;
    return this.cam.getPickRay(this.mouseX, h - this.mouseY);
  }

  /** Render the entire planet scene to the screen (PlanetRenderer.render L47-130). */
  render(params: PlanetParams3D): void {
    Draw.flush();
    const gl = this.gl;

    updateUniverse();
    params.planet.solarSystem.updatePosition();

    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    const w = params.viewW > 0 ? params.viewW : (Core.graphics?.width ?? 1);
    const h = params.viewH > 0 ? params.viewH : (Core.graphics?.height ?? 1);

    // lock to up vector so it doesn't get confusing
    this.cam.up.set(0, 1, 0);

    this.cam.resize(w, h);
    params.camPos.setLength((params.planet.radius + params.planet.camRadius) * PlanetRenderer3D.camLength
      + (params.zoom - 1) * (params.planet.radius + params.planet.camRadius) * 2);

    this.cam.position.setv(params.planet.position).add(params.camPos);
    this.cam.lookAt(params.planet.position.x, params.planet.position.y, params.planet.position.z);
    this.cam.update();
    // write back once it changes
    params.camUp.setv(this.cam.up);
    params.camDir.setv(this.cam.direction);

    this.projector.proj(this.cam.combined);
    this.batch.setProj(this.cam.combined);

    const prevRenderer = activeRenderer;
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- module singleton (Java: renderer.planets)
    activeRenderer = this;

    if (params.drawSkybox && this.skybox.ready()) {
      // render skybox at 0,0,0 — Java uses Tmp.v31 for lastPos (L90; R6-D10)
      const lastPos = TMP_V31.setv(this.cam.position);
      this.cam.position.set(0, 0, 0);
      this.cam.update();
      gl.depthMask(false);
      this.skybox.render(this.cam.combined);
      gl.depthMask(true);
      this.cam.position.setv(lastPos);
      this.cam.update();
    }

    // blending is on for everything after the skybox (clouds/grid/UI need it)
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const solarSystem = params.planet.solarSystem;
    this.renderPlanet(solarSystem, params);
    this.renderTransparent(solarSystem, params);

    if (params.renderer != null) {
      this.batch.setProj(this.cam.combined);
      this.batch.mulProj(params.planet.getTransform(this.mat));
      params.renderer.renderOverProjections?.(params.planet);
    }

    if (params.renderer != null) {
      params.renderer.renderProjections(params.planet);
    }

    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false); // 2D batch contract

    activeRenderer = prevRenderer;
  }

  /** PlanetRenderer.renderPlanet (L132-145). */
  renderPlanet(planet: Planet3D, params: PlanetParams3D): void {
    if (!planet.visible) return;
    this.cam.update();
    if (this.cam.containsSphere(planet.position.x, planet.position.y, planet.position.z, planet.clipRadius)) {
      planet.draw(params, this.cam.combined, planet.getTransform(this.mat));
    }
    for (const child of planet.children) {
      this.renderPlanet(child, params);
    }
  }

  /** PlanetRenderer.renderTransparent (L147-169). */
  renderTransparent(planet: Planet3D, params: PlanetParams3D): void {
    if (!planet.visible) return;

    planet.drawClouds(params, this.cam.combined, planet.getTransform(this.mat));

    if (planet.hasGrid() && planet === params.planet && params.drawUi) {
      this.renderSectors(planet, params);
    }

    if (this.cam.containsSphere(planet.position.x, planet.position.y, planet.position.z, planet.clipRadius)
      && planet.parent != null && planet.hasAtmosphere
      && (params.alwaysDrawAtmosphere || (Core.settings?.getBool('atmosphere', true) ?? true))) {
      planet.drawAtmosphere(this.atmosphere, this.cam);
    }

    for (const child of planet.children) {
      this.renderTransparent(child, params);
    }

    this.batch.setProj(this.cam.combined);

    if (params.drawUi) {
      this.renderOrbit(planet, params);
    }
  }

  /** PlanetRenderer.renderOrbit (L171-179). */
  renderOrbit(planet: Planet3D, params: PlanetParams3D): void {
    if (planet.parent == null || !planet.visible || params.uiAlpha <= 0.02 || !planet.drawOrbit) return;

    const center = planet.parent.position;
    const radius = planet.orbitRadius;
    const points = Math.trunc(radius * 10);
    // Angles.circleVectors + Pal.gray a(uiAlpha)
    const color = packColorBits(TMP_C1.setc(Pal.gray).aof(params.uiAlpha));
    for (let i = 0; i < points; i++) {
      const f = i * 360 / points;
      const ang = f * Mathf.radiansDeg;
      batchVertex(this.batch, TMP_V35.set(center.x + Math.cos(ang) * radius, center.y, center.z + Math.sin(ang) * radius), color);
    }
    this.batch.flush(this.gl.LINE_LOOP);
  }

  /** PlanetRenderer.renderSectors (L181-184). */
  renderSectors(planet: Planet3D, params: PlanetParams3D): void {
    if (params.uiAlpha <= 0.02) return;
    planet.renderSectors(this.batch, this.cam, params);
  }

  // ---- PlanetRenderer delegation helpers (L186-265) ----

  drawArcLine(planet: Planet3D, a: Vec3, b: Vec3): void {
    // Java L186-188: Pal.accent + Tmp.c3.set(Pal.accent).a(0f) — no cpy (R6-D10)
    this.drawArcLineStyled(planet, a, b, Pal.accent, TMP_C3.setc(Pal.accent).aof(0), 1, 80, 25, 0.006);
  }

  drawArcLineStyled(planet: Planet3D, a: Vec3, b: Vec3, from: Color, to: Color, length: number, timeScale: number, pointCount: number, stroke: number): void {
    planet.drawArcLine(this.batch, a, b, from, to, length, timeScale, pointCount, stroke);
  }

  drawArc(planet: Planet3D, a: Vec3, b: Vec3): void {
    // Java L190-192: Pal.accent + Color.clear passed directly — no cpy (the
    // drawArc color chain only reads from/to; R6-D10)
    planet.drawArc(this.batch, a, b, Pal.accent, Color.clear, 1, 80, 25);
  }

  drawBorders(sector: SectorLike, base: Color, alpha: number): void {
    sectorTilePlanet(sector).drawBorders(this.batch, sector, base, alpha);
    if (this.batch.getNumVertices() >= this.batch.getMaxVertices() - 6 * 6) {
      this.batch.flush(this.gl.TRIANGLES);
    }
  }

  drawPlane(sector: SectorLike, run: (projector: PlaneBatch3D) => void): void {
    this.setPlane(sector);
    run(this.projector);
    this.projector.flush();
  }

  setPlane(sector: SectorLike): void {
    sectorTilePlanet(sector).setPlane(sector, this.projector);
  }

  fill(sector: SectorLike, color: number, offset: number): void {
    sectorTilePlanet(sector).fill(this.batch, sector, color, offset);
  }

  drawSelection(sector: SectorLike, alpha: number): void {
    this.drawSelectionStyled(sector, packColorBits(TMP_C1.setc(Pal.accent).aof(alpha)), 0.04, 0.001);
  }

  drawSelectionStyled(sector: SectorLike, color: number, stroke: number, length: number): void {
    sectorTilePlanet(sector).drawSelection(this.batch, sector, color, stroke, length);
  }

  drawSpecialSelection(sector: SectorLike, color: number, stroke: number, length: number): void {
    sectorTilePlanet(sector).drawSpecialSelection(this.batch, sector, color, stroke, length);
  }

  dispose(): void {
    this.skybox.dispose();
    this.atmosphere.dispose();
    this.shaders.dispose();
  }
}

/** VertexBatch3D.vertex with the shared scratch vector. */
function batchVertex(batch: VertexBatch3D, v: Vec3, packed: number): void {
  batch.vertex(v, packed);
}

/** SectorLike → its planet (Planet3D registry by tile identity). */
const sectorPlanetMap = new WeakMap<object, Planet3D>();
function sectorTilePlanet(sector: SectorLike): Planet3D {
  const p = sectorPlanetMap.get(sector as unknown as object);
  if (p == null) throw new Error('planet3d: sector not registered to a planet');
  return p;
}

// ═════════════════════════════════════════════════════════════════════════════
// endregion
// ═════════════════════════════════════════════════════════════════════════════

// ═════════════════════════════════════════════════════════════════════════════
// region the solar system (content/Planets.java — sun/erekir/serpulo + asteroids)
// ═════════════════════════════════════════════════════════════════════════════

export interface SolarSystem3D {
  sun: Planet3D;
  erekir: Planet3D;
  serpulo: Planet3D;
  /** all planets in content order (PlanetDialog.getHoverPlanet iterates these). */
  all: Planet3D[];
}

const SUN_MESH_COLORS = ['ff7a38', 'ff9638', 'ffc64c', 'ffc64c', 'ffe371', 'f4ee8e'].map((h) => new Color().setHex(h));

let solarSystemInstance: SolarSystem3D | null = null;

/** Planets.load() — the vanilla solar system, constructed in content order. */
export function solarSystem(renderer: PlanetRenderer3D): SolarSystem3D {
  if (solarSystemInstance != null) return solarSystemInstance;

  // sun (Planets.java L29-44)
  const sun = new Planet3D('sun', null, 4, 0);
  sun.bloom = true;
  sun.meshLoader = (r) => new SunMesh3D(sun, 4, 5, 0.3, 1.7, 1.2, 1, 1.1, SUN_MESH_COLORS.map((c) => c.cpy()));
  sun.renderer = renderer;

  // erekir (Planets.java L46-89) — id 1
  const erekir = new Planet3D('erekir', sun, 1, 1, 2);
  erekir.hasGenerator = true;
  erekir.meshLoader = (r) => new HexMesh3D(erekir, erekirMesher(), 5, r.shaders.planet);
  erekir.cloudMeshLoader = (r) => new MultiMesh3D([
    new HexSkyMesh3D(erekir, 2, 0.15, 0.14, 5, new Color().setHex('eba768').aof(0.75), 2, 0.42, 1, 0.43),
    new HexSkyMesh3D(erekir, 3, 0.6, 0.15, 5, new Color().setHex('eea293').aof(0.75), 2, 0.42, 1.2, 0.45),
  ]);
  erekir.atmosphereColor = new Color().setHex('f07218');
  erekir.startSector = 10;
  erekir.atmosphereRadIn = 0.02;
  erekir.atmosphereRadOut = 0.3;
  erekir.tidalLock = true;
  erekir.orbitSpacing = 2;
  erekir.totalRadius += 2.6;
  erekir.clipRadius = Math.max(erekir.clipRadius, erekir.radius + erekir.atmosphereRadOut + 0.5);
  erekir.iconColor = new Color().setHex('ff9266');
  erekir.renderer = renderer;

  // asteroids (makeAsteroid) — ids in construction order
  const makeAsteroid = (name: string, parent: Planet3D, id: number, base: string, tint: string,
    seed: number, tintThresh: number, pieces: number, scale: number): Planet3D => {
    const p = new Planet3D(name, parent, 0.12, id);
    p.hasAtmosphere = false;
    p.sectors = [{ tile: Ptile.empty, hasBase: () => false, hasEnemyBase: () => false, isCaptured: () => false, hasPreset: () => false, presetDifficulty: () => 0 }];
    p.camRadius = 0.68 * scale;
    p.minZoom = 0.6;
    p.drawOrbit = false;
    p.clipRadius = 2;
    const baseColor = blockColor(base);
    const tintColor = blockColor(tint);
    p.iconColor = tintColor.cpy();
    const tinted = tintColor.cpy().aof(1 - tintColor.a);
    p.meshLoader = (r) => {
      const rand = new ArcRand();
      rand.setSeed(BigInt(id + 2));
      const meshes: GenericMesh3D[] = [];
      meshes.push(new NoiseMesh3D(p, seed, 2, p.radius, 2, 0.55, 0.45, 14, baseColor.cpy(), tinted.cpy(), 3, 0.6, 0.38, tintThresh));
      for (let j = 0; j < pieces; j++) {
        // Java draws the piece radius FIRST, then direction + length (Planets.java
        // L197-205: the NoiseMesh arg — rand.random(0.039f) — is evaluated before
        // setToRandomDirection/rand.random(0.44f, 1.4f); the port drew direction
        // first → piece sizes/positions ≠ vanilla; W11-R6 D4).
        const pieceRadius = 0.022 + rand.random(0, 0.039) * scale;
        const dir = rand.randomDirection(new Vec3());
        meshes.push(new MatMesh3D(
          new NoiseMesh3D(p, seed + j + 1, 1, pieceRadius, 2, 0.6, 0.38, 20, baseColor.cpy(), tinted.cpy(), 3, 0.6, 0.38, tintThresh),
          new Mat3D().setToTranslation(dir.setLength(rand.random(0.44, 1.4) * scale).x, dir.y, dir.z),
        ));
      }
      return new MultiMesh3D(meshes);
    };
    p.renderer = renderer;
    return p;
  };

  const gier = makeAsteroid('gier', erekir, 2, 'ferricStoneWall', 'carbonWall', -5, 0.4, 7, 1);
  const notva = makeAsteroid('notva', sun, 3, 'ferricStoneWall', 'beryllicStoneWall', -4, 0.55, 9, 1.3);

  // tantros (Planets.java L105-125) — id 4, not visible
  const tantros = new Planet3D('tantros', sun, 1, 4, 2);
  tantros.visible = false;
  tantros.atmosphereColor = new Color().setHex('3db899');
  tantros.iconColor = new Color().setHex('597be3');
  tantros.startSector = 10;
  tantros.atmosphereRadIn = -0.01;
  tantros.atmosphereRadOut = 0.3;
  tantros.renderer = renderer;

  // serpulo (Planets.java L127-162) — id 5
  const serpulo = new Planet3D('serpulo', sun, 1, 5, 3);
  serpulo.hasGenerator = true;
  serpulo.generatorEmissive = true; // SerpuloPlanetGenerator.isEmissive
  const spore = new Color().setHex('7457ce'); // Pal.spore (Pal.java L27)
  serpulo.meshLoader = (r) => new HexMesh3D(serpulo, serpuloMesher(() => serpulo.sectors), 6, r.shaders.planet);
  serpulo.cloudMeshLoader = (r) => new MultiMesh3D([
    new HexSkyMesh3D(serpulo, 11, 0.15, 0.13, 5, spore.cpy().mulFloat(0.9).aof(0.75), 2, 0.45, 0.9, 0.38),
    new HexSkyMesh3D(serpulo, 1, 0.6, 0.16, 5, Color.white.cpy().lerp(spore, 0.55).aof(0.75), 2, 0.45, 1, 0.41),
  ]);
  serpulo.iconColor = new Color().setHex('7d4dff');
  serpulo.atmosphereColor = new Color().setHex('3c1b8f');
  serpulo.atmosphereRadIn = 0.02;
  serpulo.atmosphereRadOut = 0.3;
  serpulo.startSector = 170;
  serpulo.renderer = renderer;

  const verilus = makeAsteroid('verilus', sun, 6, 'stoneWall', 'iceWall', -1, 0.5, 12, 2);

  solarSystemInstance = { sun, erekir, serpulo, all: [sun, erekir, gier, notva, tantros, serpulo, verilus] };
  return solarSystemInstance;
}

/** Register the dialog's sectors with their Planet3D node (WeakMap lookup). */
export function registerSectors(planet: Planet3D, sectors: SectorLike[]): void {
  planet.setSectors(sectors, planet.hasGenerator, planet.generatorEmissive);
  for (const s of sectors) sectorPlanetMap.set(s as unknown as object, planet);
}

/** W14-A2e supplemental: mixed zh+EN+markup real-pattern wrap + prefSize consistency. */
import { Font, type Glyph } from '@/game/arc/graphics/font';
import { wrapText } from '@/game/arc/scene/widgets';

function mkGlyph(cp: number, adv: number, width: number, left: number): Glyph {
  return { id: cp, page: 0, srcX: 0, srcY: 0, srcW: width, srcH: 10, xoffset: left, yoffset: 0,
    xadvance: adv, width, height: 10, u: 0, v: 0, u2: 1, v2: 1, texture: null, fixedWidth: false };
}
class HF extends Font {
  protected rasterize(cp: number): Glyph {
    const g = cp === 32 ? mkGlyph(cp, 8, 8, 0) : mkGlyph(cp, 16, 14, 1);
    // @ts-expect-error harness
    this.data.glyphs.set(cp, g);
    return g;
  }
}
const font = new HF('mindustry-font', 18, { shadowOffset: 2 });
let fails = 0;
const check = (n: string, a: unknown, e: unknown) => {
  const j = (v: unknown) => JSON.stringify(v);
  if (j(a) !== j(e)) { fails++; console.log(`FAIL ${n}: ${j(a)} want ${j(e)}`); } else console.log(`ok   ${n} = ${j(a)}`);
};

// real pattern: zh with spaces + markup, e.g. "摧毁 [accent]120[] 个单位 后 获得"
const s1 = '摧毁 [accent]120[] 个单位 后 获得';
const lines1 = wrapText(font, s1, 60);
console.log('mixed lines:', lines1);
for (const [i, l] of lines1.entries()) {
  const lw = font.getWidth(l); // Label.computePrefSize path
  const ref = font.getLayout(s1, 60).lines[i].width;
  check(`line${i} width-consistency`, lw, ref);
}
// markup mid-word zh (no spaces) — break anywhere + color survival
const s2 = '[accent]每秒修复[lightgray]周围友方单位建筑';
const lines2 = wrapText(font, s2, 64);
console.log('zh markup lines:', lines2);
check('zh markup line count', lines2.length, 3) // 12 glyphs, 4/line = 3 lines;
check('line0 has accent tag', lines2[0].startsWith('[#'), true);
check('line1 re-emits accent', lines2[1].startsWith('[#'), true);
const l2runs = font.getLayout(lines2[1]).runs;
check('line1 first run colored', l2runs[0].markup, true);
console.log(fails === 0 ? 'ALL PASS' : `${fails} FAILURES`);
process.exit(fails ? 1 : 0);

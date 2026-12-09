import { Font, type Glyph } from '@/game/arc/graphics/font';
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
const l = font.getLayout('摧毁 [accent]120[] 个单位 后 获得', 60);
for (const r of l.runs) {
  console.log(`run "${r.text}" x=${r.x} w=${r.width} line=${r.lineIndex} color=${r.color} markup=${r.markup}`);
}
console.log('lines:', l.lines);

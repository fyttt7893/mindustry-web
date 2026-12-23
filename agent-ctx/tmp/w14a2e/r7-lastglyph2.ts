/** R7: same defect, run2 FITS on the wrapped line (no second wrap). */
import { Font, type Glyph } from '@/game/arc/graphics/font';
function mkGlyph(cp: number, adv: number, width: number, left: number): Glyph {
  return { id: cp, page: 0, srcX: 0, srcY: 0, srcW: width, srcH: 10,
    xoffset: left, yoffset: 0, xadvance: adv, width, height: 10,
    u: 0, v: 0, u2: 1, v2: 1, texture: null, fixedWidth: false };
}
class HarnessFont extends Font {
  protected rasterize(cp: number): Glyph {
    const g = cp === 32 ? mkGlyph(cp, 8, 8, 0) : mkGlyph(cp, 16, 14, 1);
    // @ts-expect-error protected access for harness wiring
    this.data.glyphs.set(cp, g);
    return g;
  }
}
const font = new HarnessFont('mindustry-font', 18, { shadowOffset: 2 });
const layout = font.getLayout('[red]aaaaaaaa[]cc', 90);
console.log('runs:', layout.runs.map(r => [r.text, r.x, r.width, r.lineIndex]));
// Java: run1 wraps 5+3; leftover x=47; run2 (lastGlyph=null): x=47, xa0=-1.
const run2 = layout.runs[layout.runs.length - 1];
console.log(`run2.x: port=${run2.x} java-expected=47 ${run2.x === 47 ? 'MATCH' : 'MISMATCH (defect confirmed)'}`);

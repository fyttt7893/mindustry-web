/**
 * W14-R7 verification: missing `lastGlyph = null` after wrap restart
 * (GlyphLayout.java L250) in font.ts layoutInto.
 *
 * Uniform metrics (same as trace-wrap.ts): adv=16, ink width=14, xoffset=1,
 * space adv=8/ink 8. ink(glyph)=15, ink(space)=8.
 *
 * Text: "[red]aaaaaaaa[]cc" wrapWidth=66.
 * Run1 = "aaaaaaaa" (red) — wraps at glyph 5 (x=63+15=78 > 66):
 *   wrapIndex: back-scan finds no ws → 0; run1.x==0 → wrapIndex = i-1 = 4
 *   → wrapSplit: line0 "aaaa", second "aaaa" restarts line1.
 * Run1 fit continues on line1: 4 glyphs fit (x = -1+16+16+16 = 47; check
 * 5th? only 4 glyphs remain: "aaaa"). Loop ends with x = 47+16 = 63.
 * Run2 = "cc" (base color, after "[]" pop).
 *
 * JAVA: lastGlyph = null after the wrap restart (L250) →
 *   run2: no move-back; run2.x = 63; xa[0] = -xoffset('c') = -1.
 *   → run2.x === 63, first-pen = 63 + (-1) = 62.
 * PORT (suspected): lastGlyph stays 'a' (stale, set at run1 creation) →
 *   x -= ink('a') → run2.x = 63 - 15 = 48; xa[0] = xadvance('a') = 16.
 *   → run2.x === 48, first-pen = 48 + 16 = 64.
 */
import { Font, type Glyph } from '@/game/arc/graphics/font';

function mkGlyph(cp: number, adv: number, width: number, left: number): Glyph {
  return {
    id: cp, page: 0, srcX: 0, srcY: 0, srcW: width, srcH: 10,
    xoffset: left, yoffset: 0, xadvance: adv, width, height: 10,
    u: 0, v: 0, u2: 1, v2: 1, texture: null, fixedWidth: false,
  };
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
const layout = font.getLayout('[red]aaaaaaaa[]cc', 66);
console.log('runs:', layout.runs.map(r => [r.text, r.x, r.width, r.lineIndex]));
console.log('lines:', layout.lines);
const javaRun2X = 63;
const portRun2X = layout.runs[layout.runs.length - 1].x;
console.log(`run2.x: port=${portRun2X} java-expected=${javaRun2X} ${portRun2X === javaRun2X ? 'MATCH' : 'MISMATCH (defect confirmed)'}`);

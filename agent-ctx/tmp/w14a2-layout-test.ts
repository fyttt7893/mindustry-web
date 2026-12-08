// W14-A2: headless replica of font.ts layout math (no canvas — synthetic glyphs
// with Java-exact advances from EXACT_METRICS_RAW + plausible ink metrics).
// Verifies glyph positions at markup run boundaries vs Arc GlyphLayout.java.
import { Font, Glyph } from '@/game/arc/graphics/font';
import { Colors, Color } from '@/game/arc/graphics/color';

// synthetic ink metrics: cp -> [xoffset, width] (advance from exact table)
const INK: Record<number, [number, number]> = {
  49: [0, 4],   // '1' adv 5
  50: [0, 9],   // '2'
  46: [0, 3],   // '.'
  120: [1, 9],  // 'x' adv 13
  37: [0, 9],   // '%'
  43: [0, 8],   // '+'
  45: [0, 5],   // '-'
};

class TestFont extends Font {
  constructor() {
    super('mindustry-font', 18, {});
  }
  protected rasterize(cp: number): Glyph {
    const adv = this.exactAdvance(cp) ?? 18; // CJK fallback 18
    const ink = INK[cp] ?? [0, Math.min(adv, 17)];
    const g: Glyph = {
      id: cp, page: 0, srcX: 0, srcY: 0, srcW: ink[1], srcH: 18,
      xoffset: ink[0], yoffset: 0, xadvance: adv, width: ink[1], height: 18,
      u: 0, u2: 1, v: 0, v2: 1, texture: null, fixedWidth: false,
    };
    this.data.glyphs.set(cp, g);
    return g;
  }
}

Colors.set('stat', new Color(1, 0.83, 0.5, 1));
Colors.set('lightgray', new Color(0.69, 0.69, 0.69, 1));
Colors.set('negstat', new Color(0.9, 0.33, 0.33, 1));

const font = new TestFont();

function positions(text: string): { runs: { text: string; x: number }[]; drawn: { ch: string; x: number }[]; width: number } {
  const layout = font.getLayout(text);
  // replicate drawLayout pen walk
  const drawn: { ch: string; x: number }[] = [];
  let prev: Glyph | null = null;
  let curLine = -1;
  for (const run of layout.runs) {
    if (run.lineIndex !== curLine) { prev = null; curLine = run.lineIndex; }
    let pen = run.x;
    for (const ch of run.text) {
      const cp = ch.codePointAt(0)!;
      const g = font.data.getGlyph(cp);
      if (g == null) continue;
      if (prev == null) pen += g.fixedWidth ? 0 : -g.xoffset;
      else pen += prev.xadvance;
      drawn.push({ ch, x: pen + g.xoffset }); // ink start x
      prev = g;
    }
  }
  return { runs: layout.runs.map((r) => ({ text: r.text, x: r.x })), drawn, width: layout.width };
}

// case 1: zh_CN bullet.multiplier = "[stat]1[lightgray]x 装填倍数"
const c1 = positions('[stat]1[lightgray]x 装填倍数');
console.log('CASE 1 [stat]1[lightgray]x 装填倍数  (width=' + c1.width + ')');
console.log('  runs:', JSON.stringify(c1.runs));
console.log('  drawn ink-start:', JSON.stringify(c1.drawn.slice(0, 4)));
console.log('  JAVA expect: 1@0  x@6');

// case 2: merged multiplierModifier = "[stat]1x"
const c2 = positions('[stat]1x');
console.log('CASE 2 [stat]1x (merged svMultModifier)  (width=' + c2.width + ')');
console.log('  runs:', JSON.stringify(c2.runs));
console.log('  drawn:', JSON.stringify(c2.drawn));
console.log('  JAVA expect: 1@0  x@6');

// case 3: en bullet.damage = "[stat]9[lightgray] damage"
const c3 = positions('[stat]9[lightgray] damage');
console.log('CASE 3 [stat]9[lightgray] damage  (width=' + c3.width + ')');
console.log('  runs:', JSON.stringify(c3.runs));
console.log('  drawn:', JSON.stringify(c3.drawn));
console.log('  JAVA expect: 9@0  space@8  d@14');

// case 4: formatAmount "2.5[gray]k[]"
const c4 = positions('2.5[gray]k[]');
console.log('CASE 4 2.5[gray]k[]  (width=' + c4.width + ')');
console.log('  runs:', JSON.stringify(c4.runs));
console.log('  drawn:', JSON.stringify(c4.drawn));
console.log('  JAVA expect: 2@0 .@10 5@13 k@25');

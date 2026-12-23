/**
 * W14-A2e wrap trace harness — verifies the arc-exact GlyphLayout wrap port
 * against HAND-COMPUTED expectations from GlyphLayout.java + Font.java
 * (uniform glyph metrics: adv=16, ink width=14, xoffset=1; space adv=8 ink 8).
 *
 * Hand math (see W14-A2e-PROGRESS milestone 2):
 *  ink(glyph)=width+xoffset=15; ink(space)=8; xA=[-1,16,...,16,ink(last)].
 *  Case A "aa bb cc" @50 → 'aa'(30)/'bb'(30)/'cc'(30)   (whitespace breaks)
 *  Case B "一二三四五六七八" @70 → 4+4 chars, w=62 each (i-1 fallback: CJK anywhere)
 *  Case C "[red]aaaa[blue]bbbb" @80 → line1 red 'aaaa' w=63; line2 blue 'bbbb' w=63
 *          (blue run.x=48≠0 & wrapIndex=0 → whole-run move; colors survive lines)
 *  Case D "aaaaaaaa" @70 → 'aaaa'/'aaaa' (mid-WORD break — vanilla)
 */
import { Font, type Glyph } from '@/game/arc/graphics/font';
import { wrapText } from '@/game/arc/scene/widgets';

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
let fails = 0;
function check(name: string, actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    fails++;
    console.log(`FAIL ${name}: got ${a} want ${e}`);
  } else {
    console.log(`ok   ${name} = ${a}`);
  }
}

// --- Case A: EN multi-word, breaks at whitespace (getWrapIndex ws scan) ---
{
  const layout = font.getLayout('aa bb cc', 50);
  check('A lines', layout.lines.map((l) => l.text), ['aa', 'bb', 'cc']);
  check('A widths', layout.lines.map((l) => l.width), [30, 30, 30]);
  check('A layout.width', layout.width, 30);
  check('A runs', layout.runs.map((r) => [r.text, r.x, r.width, r.lineIndex]),
    [['aa', 0, 30, 0], ['bb', 0, 30, 1], ['cc', 0, 30, 2]]);
  check('A height', layout.height, font.capHeight + 2 * font.lineHeight);
  check('A wrapText', wrapText(font, 'aa bb cc', 50), ['aa', 'bb', 'cc']);
}

// --- Case B: zh long string — break between ANY two chars (i-1 fallback) ---
{
  const layout = font.getLayout('一二三四五六七八', 70);
  check('B lines', layout.lines.map((l) => l.text), ['一二三四', '五六七八']);
  check('B widths', layout.lines.map((l) => l.width), [62, 62]);
  check('B layout.width', layout.width, 62);
  check('B wrapText', wrapText(font, '一二三四五六七八', 70), ['一二三四', '五六七八']);
}

// --- Case C: markup colors survive across wrapped lines ---
{
  const text = '[red]aaaa[blue]bbbb';
  const layout = font.getLayout(text, 80);
  check('C line1 runs', layout.runs.filter((r) => r.lineIndex === 0).map((r) => [r.text, r.x, r.width, r.color.toString(), r.markup]),
    [["aaaa", 0, 62, "#ff0000ff", true]]);
  check('C line2 runs', layout.runs.filter((r) => r.lineIndex === 1).map((r) => [r.text, r.x, r.width, r.color.toString(), r.markup]),
    [["bbbb", 0, 62, "#0000ffff", true]]);
  check('C layout.width', layout.width, 62);
  const lines = wrapText(font, text, 80);
  check('C wrapText[0]', lines[0], '[#ff0000ff]aaaa');
  check('C wrapText[1]', lines[1], '[#0000ffff]bbbb');
  // round-trip: each emitted line re-parses to the same colored run
  const rt0 = font.getLayout(lines[0]);
  const rt1 = font.getLayout(lines[1]);
  check('C roundtrip colors', [rt0.runs[0].color.toString(), rt1.runs[0].color.toString()], ['#ff0000ff', '#0000ffff']);
}

// --- Case D: single long unspaced EN word breaks mid-word (vanilla) ---
{
  check('D wrapText', wrapText(font, 'aaaaaaaa', 70), ['aaaa', 'aaaa']);
  const layout = font.getLayout('aaaaaaaa', 70);
  check('D layout.width', layout.width, 62);
}

// --- Case E: edge cases ---
{
  check('E empty', wrapText(font, '', 50), ['']);
  check('E blanklines', wrapText(font, 'a\n\nb', 50), ['a', '', 'b']);
  check('E nowrap width<=0', wrapText(font, 'a b', 0), ['a b']);
  const nl = font.getLayout('a\n\nb', 0);
  check('E newline lines', nl.lines.map((l) => l.text), ['a', '', 'b']);
  check('E newline height', nl.height, font.capHeight + 2 * font.lineHeight);
  // escape round-trip: '[[b' → glyph text '[b' → re-emitted '[[b' (single line: 46 ≤ 50)
  const esc = wrapText(font, 'a[[b', 50);
  check('E escape line0', esc[0], 'a[[b');
  // open color spanning a wrap: red text continues on line 2
  const span = wrapText(font, '[red]aaaaaaaa', 70);
  check('E span[0]', span[0], '[#ff0000ff]aaaa');
  check('E span[1]', span[1], '[#ff0000ff]aaaa');
}

// --- Case F: hex-tag shift regression (GlyphLayout.java L437-441) ---
{
  const l6 = font.getLayout('[#ff0000]x');
  check('F hex6 color', l6.runs[0].color.toString(), '#ff0000ff');
  const l3 = font.getLayout('[#f00]x');
  check('F hex3 color', l3.runs[0].color.toString(), '#f00000ff');
  const l8 = font.getLayout('[#ff0000c8]x');
  check('F hex8 color', l8.runs[0].color.toString(), '#ff0000c8');
}

console.log(fails === 0 ? '\nALL PASS' : `\n${fails} FAILURES`);
process.exit(fails === 0 ? 0 : 1);

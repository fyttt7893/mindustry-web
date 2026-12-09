/**
 * W14-A2d harness — "1x" markup-run layout positions (port vs Java).
 *
 * Runs the REAL src/game/arc/graphics/font.ts layoutInto on the exact composed
 * stat strings and dumps per-glyph pen/quad x positions, then computes the
 * Java GlyphLayout/FontCache reference positions from the same FreeType
 * metrics (arc autoMedium hinting, FreeType.toInt) and diffs them.
 *
 * No browser: Font subclass replaces rasterize() with precomputed freetype-py
 * metrics (agent-ctx/tmp/w14a2d/metrics.json); advances come from the port's
 * own EXACT_METRICS table via the real class (so the port's table drives it).
 */
import { readFileSync } from 'fs';
import { Font, type Glyph, Align } from '@/game/arc/graphics/font';

const metrics: Record<string, { adv: number; left: number; width: number; top: number; rows: number }> =
  JSON.parse(readFileSync('/home/z/my-project/agent-ctx/tmp/w14a2d/metrics.json', 'utf8'));

/** Port-canvas-equivalent glyph geometry from freetype metrics:
 *  port rasterize: xoffset = floor(-bbLeft) ≈ bitmap_left; width = ceil(bbRight)−floor(−bbLeft)
 *  ≈ (left+w) − left = w (integer FT metrics). */
function makeGlyph(cp: number): Glyph {
  const m = metrics[String(cp)];
  const adv = m ? m.adv : 1;
  if (!m || m.width === 0) {
    // space-like: blank glyph, width = advance (A1's Java L509-516 fix)
    return {
      id: cp, page: -1, srcX: 0, srcY: 0, srcW: 0, srcH: 0,
      xoffset: 0, yoffset: 0, xadvance: adv, width: cp === 32 ? adv : 0, height: 0,
      u: 0, v: 0, u2: 0, v2: 0, texture: null, fixedWidth: false,
    };
  }
  return {
    id: cp, page: 0, srcX: 0, srcY: 0, srcW: m.width, srcH: m.rows,
    xoffset: m.left, yoffset: 0, xadvance: adv, width: m.width, height: m.rows,
    u: 0, v: 0, u2: 0, v2: 0, texture: null, fixedWidth: false,
  };
}

class HarnessFont extends Font {
  protected rasterize(cp: number): Glyph {
    const g = makeGlyph(cp);
    // @ts-expect-error protected access for harness wiring
    this.data.glyphs.set(cp, g);
    return g;
  }
}

// def font: 18px shadow 2 (Fonts.java def params)
const font = new HarnessFont('mindustry-font', 18, { shadowOffset: 2 });

interface RefGlyph { ch: string; adv: number; off: number; w: number }
function refG(ch: string): RefGlyph {
  const m = metrics[String(ch.codePointAt(0))] ?? { adv: 1, left: 0, width: 0 };
  return { ch, adv: m.adv, off: m.left, w: m.width };
}

/** Java GlyphLayout no-wrap reference: markup runs, per-run xAdvances
 *  (FontData.getGlyphs L869-905), run.x accumulation (GlyphLayout L147-165),
 *  glyph pen = run.x + Σ xAdvances[0..i] (FontCache.addToCache L524-526). */
function javaReference(str: string): { runs: string[]; glyphs: { ch: string; quadX: number }[]; width: number } {
  // split into (color,text) runs on [tag]
  const runsRaw: { text: string }[] = [];
  let cur = '';
  let i = 0;
  while (i < str.length) {
    if (str[i] === '[') {
      const close = str.indexOf(']', i);
      if (close !== -1 && close - i <= 14 && str[i + 1] !== '[') {
        if (cur) runsRaw.push({ text: cur });
        cur = '';
        i = close + 1;
        continue;
      }
    }
    cur += str[i];
    i++;
  }
  if (cur) runsRaw.push({ text: cur });

  const glyphs: { ch: string; quadX: number }[] = [];
  let x = 0;
  let last: RefGlyph | null = null;
  const runs: string[] = [];
  for (const r of runsRaw) {
    if (!r.text) continue;
    // getGlyphs
    const xAdvances: number[] = [];
    const gs = [...r.text].map(refG).filter((g) => metrics[String(g.ch.codePointAt(0))] != null || g.ch === ' ');
    let lg: RefGlyph | null = null;
    for (const g of gs) {
      // FontData.getGlyphs L887-899: first entry is -xoffset (run starts a
      // line) OR the xadvance of the previous run's last glyph (lastGlyph
      // argument of getGlyphs, GlyphLayout.java L140).
      if (lg == null) xAdvances.push(last == null ? -g.off : last.adv);
      else xAdvances.push(lg.adv); // advance of previous glyph
      lg = g;
    }
    if (lg != null) xAdvances.push(lg.w + lg.off); // last ink width
    if (gs.length === 0) continue;
    // GlyphLayout: move back previous run's last-glyph ink width
    if (last != null) x -= last.w + last.off;
    const runX = x;
    runs.push(`${r.text} @${runX}`);
    // no-wrap: x += Σ xAdvances
    let runW = 0;
    for (const a of xAdvances) runW += a;
    x += runW;
    // FontCache pen walk
    let pen = runX;
    for (let k = 0; k < gs.length; k++) {
      pen += xAdvances[k];
      glyphs.push({ ch: gs[k].ch, quadX: pen + gs[k].off });
    }
    last = gs[gs.length - 1];
  }
  return { runs, glyphs, width: x };
}

/** Port positions: real layoutInto + exact drawLayout pen-walk replication. */
function portPositions(str: string): { runs: string[]; glyphs: { ch: string; quadX: number }[]; width: number } {
  const layout = font.getLayout(str, 0, Align.left);
  const runs: string[] = [];
  const glyphs: { ch: string; quadX: number }[] = [];
  let prev: Glyph | null = null;
  let curLine = -1;
  for (const run of layout.runs) {
    if (run.lineIndex !== curLine) { prev = null; curLine = run.lineIndex; }
    runs.push(`${run.text} @${run.x.toFixed(1)} (w=${run.width.toFixed(1)})`);
    let pen = run.x; // drawLayout: pen = x + run.x (x=0)
    for (const ch of run.text) {
      const cp = ch.codePointAt(0)!;
      const g = font.data.getGlyph(cp);
      if (g == null) continue;
      if (prev == null) pen += g.fixedWidth ? 0 : -g.xoffset;
      else pen += prev.xadvance;
      glyphs.push({ ch, quadX: pen + g.xoffset });
      prev = g;
    }
  }
  return { runs, glyphs, width: layout.width };
}

const cases: Array<[string, string]> = [
  ['merged multiplierModifier', '[stat]1x'],
  ['zh bullet.pierce (1x 穿透)', '[stat]1[lightgray]x 穿透'],
  ['zh bullet.multiplier', '[stat]2[lightgray]x 装填倍数'],
  ['zh bullet.damage', '[stat]10[lightgray] 伤害'],
  ['plain 1x', '1x'],
  ['EN antiarmor (same-run 2x)', '[stat]2x[lightgray] anti-armor'],
];

for (const [name, str] of cases) {
  console.log(`\n=== ${name}:  "${str}"`);
  const p = portPositions(str);
  const j = javaReference(str);
  console.log('port runs :', p.runs.join(' | '));
  console.log('java runs :', j.runs.join(' | '));
  console.log('port width:', p.width.toFixed(1), ' java width:', j.width);
  const n = Math.max(p.glyphs.length, j.glyphs.length);
  let overlapOrGap = '';
  for (let k = 0; k < n; k++) {
    const pg = p.glyphs[k], jg = j.glyphs[k];
    const d = pg && jg ? (pg.quadX - jg.quadX) : NaN;
    console.log(`  ${jg?.ch ?? '?'}  java quadX=${jg?.quadX}  port quadX=${pg?.quadX ?? NaN}  Δ=${isNaN(d) ? '?' : d}`);
  }
  // detect intra-string ink overlap on the port side
  let prevEnd: number | null = null;
  for (const g of p.glyphs) {
    const m = metrics[String(g.ch.codePointAt(0))];
    const end = g.quadX + (m?.width ?? 0);
    if (prevEnd != null && g.quadX < prevEnd && (m?.width ?? 0) > 0) {
      overlapOrGap += ` OVERLAP(${g.ch} starts ${prevEnd - g.quadX}px before prev ink end)`;
    }
    if ((m?.width ?? 0) > 0) prevEnd = Math.max(prevEnd ?? -1e9, end);
  }
  console.log('port intra-string artifact:', overlapOrGap || 'none');
}

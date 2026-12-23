// W21-V1 — VLM judging of 31 captured screenshots (no browser needed).
// Uses z-ai-web-dev-sdk (VLM skill pattern: base64 PNG -> createVision, glm-4.6v).
// Outputs consolidated per-issue JSON: agent-ctx/W21-V1-vlm-i1.json / -i2.json / -i3.json
import ZAI, { VisionMessage } from 'z-ai-web-dev-sdk';
import { readFileSync, writeFileSync, existsSync } from 'fs';

const R = '/home/z/my-project/agent-ctx';

type Shot = {
  file: string;          // basename without .png
  combo: string;         // combo / scene id for aggregation
  kind: 'full' | 'crop' | 'far';
  scene: string;         // per-scene checkpoint description
};
type Row = Shot & {
  verdict: 'PASS' | 'FAIL' | 'ERROR';
  observed: string;
  issues: string;
  raw: string;
  attempts: number;
};

// ---------------- prompts ----------------
const i1Head = `Screenshot of a web port of the tile-based factory game Mindustry (top-down 2D, chunky pixel sprites, 8x8 world units per tile). This is a rendering acceptance test for DRAW-ORDER (z-layer) correctness between transport blocks and buildings.
Scene: {SCENE}
Judge ONLY these z-layer errors:
(a) a conduit/duct/conveyor sprite — including its diagonal "blend" slices that extend into the neighboring tile — painted ON TOP of the body of an adjacent building (router / junction / wall), visibly covering part of that building's main sprite;
(b) a building sprite painted over a bridge deck that must float above it.
These are CORRECT vanilla Mindustry behaviors — do NOT report them as errors: pipe/belt blend slices and graphics sliding UNDER routers, junctions or walls; a bridge deck rendered ABOVE the buildings it spans; power laser beams rendered ABOVE duct-bridge decks; a ground unit rendered ABOVE conduits.
Reply with strict JSON only, no markdown fences:
{"verdict":"PASS|FAIL","observed":"<one short sentence: what you see at the pipe/belt-to-building contacts>","issues":"<if FAIL: exact defect and where; else empty string>"}`;

const i2Head = `Far zoomed-out screenshot of terrain in a web port of the tile-based factory game Mindustry. Terrain: {SCENE}
This is an acceptance test of FLOOR RENDERING quality. Judge ONLY these floor defects:
(1) black seams/gaps: thin black lines or dark grid cracks between floor tiles or inside otherwise uniform floor areas;
(2) misaligned/torn floor sprites: edge transition decals pointing the wrong direction, partial sprite fragments, halved tiles or wrong-pixel garbage at floor-type boundaries;
(3) missing floor chunks: background color / black rectangles showing through;
(4) long straight crack lines running across the terrain.
Do NOT report: a soft ~1px halo at tile edges (bilinear filtering, normal desktop behavior); ore speckle textures or map decorations (normal); the dark void beyond the map border; tiny pixel-scale noise at this zoom.
Reply with strict JSON only, no markdown fences:
{"verdict":"PASS|FAIL","observed":"<one sentence on floor transition/seam quality>","issues":"<if FAIL: defect type and location; else empty string>"}`;

const i3Head = `Close-up screenshot of conveyor belts / item ducts in a web port of the tile-based factory game Mindustry. Scene: {SCENE}
This is an acceptance test for CARRIED ITEM sprites (small copper icons: orange/amber squares). Judge ONLY these item defects:
(1) an item visually cut in half or clipped — a clean straight edge slicing the item square where it crosses a tile boundary or enters a building (half the square simply absent);
(2) an item completely missing/invisible where it should be visible on a belt or in a duct window.
CORRECT vanilla behaviors — do NOT report: an item's leading half sinking UNDER the rim/edge of a router, junction or duct-router at a handoff (partial occlusion by the building is correct); an item visible only through the window/slot of a duct's dark top frame; items vanishing inside routers/duct-routers (no in-transit display there); items drawn on top of belt graphics.
Reply with strict JSON only, no markdown fences:
{"verdict":"PASS|FAIL","observed":"<one sentence: item visibility and completeness along the belts/ducts>","issues":"<if FAIL: which item and where; else empty string>"}`;

// ---------------- shot inventory ----------------
const i1Scenes: Record<string, string> = {
  '01-conduit-router':
    'a liquid conduit (small pipe) placed directly below a liquid router, its opening facing north into the router. Checkpoint: the conduit top and its blend pieces disappear UNDER the router body; no conduit sprite may overlap the router square body.',
  '02-conduit-junction':
    'a vertical conduit -> liquid junction -> conduit chain. Checkpoint: the liquid junction (small square block) must fully cover the conduit pieces passing beneath it; no conduit sprite on top of the junction.',
  '03-platedconduit-wall':
    'a plated (armored) conduit facing north, ending against solid tungsten walls. Checkpoint: conduit/blend slides under the walls; the wall faces stay fully visible, not covered by conduit graphics.',
  '04-conveyor-router':
    'a conveyor belt facing north into a block router. Checkpoint: the belt body and its blend slices slide UNDER the router; belt graphics must not cover the router body.',
  '05-duct-ductrouter':
    'an item duct facing north into a duct router. Checkpoint: duct top and blends render UNDER the duct-router body.',
  '06-bridgeconduit-router':
    'two bridge-conduit endpoints with a block router in the gap between them; the bridge conduit deck spans over the router tile. Checkpoint: the bridge deck must be drawn ABOVE the router (deck visible over it) — FAIL if the router hides/covers the deck.',
  '07-ductbridge-laser':
    'a duct-bridge pair spanning vertically, with a power-node laser beam crossing the scene over the duct-bridge deck. Checkpoint: the laser beam must be drawn ABOVE the duct-bridge deck.',
  '08-platedconduit-junction':
    'a vertical plated (armored) conduit chain passing through a liquid junction. Checkpoint: the junction fully covers the armored conduit beneath it.',
  '09-conduit-corner':
    'an L-shaped conduit run (north then east) ending at a liquid router. Checkpoint: corner conduit blends look coherent; conduit pieces slide under the router; no conduit sprite over the router body.',
  '10-unit-on-conduit':
    'a dagger ground unit (mech) standing on a vertical conduit pair. Checkpoint: the unit is drawn ABOVE the conduit (correct). FAIL only if conduit graphics are painted over the unit body or the unit/conduit order looks inverted.',
};
const i2Scenes: Record<string, string> = {
  'i2-1-wasteland-far':
    'Serpulo "Wasteland" map: sand-colored floors (sand/darksand variants) with stone patches and dark water pools; many floor-type transition boundaries. (Sand-variant random tiling + edge blending regression check.)',
  'i2-2-fork-far':
    'Serpulo "Fork" map: dark gray shale and light salt floors with ice patches. Check the shale-salt-ice transition bands and chunk boundaries (every 30 tiles).',
  'i2-4-gz-ore-far':
    'Serpulo "Ground Zero" map: snow-white floor with dark basalt patches, ice, and sparse ore overlay specks (orange copper / gray lead). Check snow-basalt-ice transitions and ore overlay alignment.',
};
const i3Scenes: Record<string, string> = {
  '1-belt-full':
    'a straight eastward conveyor line, every belt tile loaded with copper items (up to 3 per tile); near the right end the last belt has items offset (positions 0.15/0.55/0.97) so the leading item sits right at the tile edge (a router may be visible at the far right edge in the wide view). Checkpoint: every item square is complete; no item sliced by a straight cut at any tile boundary.',
  '2-belt-turn':
    'an L-shaped conveyor: three belts going east, then a corner belt turning north plus two more north belts; all loaded with copper items. Checkpoint: items on the corner tile and at the inner/outer corners are complete and not covered by the corner belt diagonal blend slices.',
  '3-belt-router':
    'a short eastward conveyor (3 belts) feeding into a block router; the last belt has items at positions 0.15/0.55/0.97, so the leading item is exactly at the belt-to-router boundary. Checkpoint: the leading item front half sinks UNDER the router rim (correct); it must NOT be half-erased with a straight cut, and must NOT float fully ABOVE the router.',
  '4-duct-chain':
    'a duct chain: five ducts going east, then two turning north, ending at a duct router; each duct carries one copper item at a different progress, visible through the window slots of the duct tops. Checkpoint: each item square is complete inside its window; no dark duct bottom bar covering a neighboring duct top; an item next to the duct-router sinks under it.',
};

const shots: Shot[] = [];
for (const combo of Object.keys(i1Scenes)) {
  shots.push({ file: `W21-V1-i1-${combo}`, combo, kind: 'full', scene: i1Scenes[combo] });
  shots.push({ file: `W21-V1-i1-${combo}-z`, combo, kind: 'crop', scene: i1Scenes[combo] });
}
for (const s of Object.keys(i2Scenes)) {
  shots.push({ file: `W21-V1-${s}`, combo: s, kind: 'far', scene: i2Scenes[s] });
}
for (const combo of Object.keys(i3Scenes)) {
  shots.push({ file: `W21-V1-i3-${combo}`, combo, kind: 'full', scene: i3Scenes[combo] });
  shots.push({ file: `W21-V1-i3-${combo}-z`, combo, kind: 'crop', scene: i3Scenes[combo] });
}

// ---------------- VLM call ----------------
function extractJson(text: string): { verdict: string; observed: string; issues: string } | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const v = JSON.parse(m[0]);
    return {
      verdict: String(v.verdict ?? '').toUpperCase(),
      observed: String(v.observed ?? '').slice(0, 600),
      issues: String(v.issues ?? '').slice(0, 900),
    };
  } catch {
    return null;
  }
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  // NOTE: timer hoisted to its own const — bun 1.3.14 parser chokes on
  // `await Promise.race([x, new Promise(nested-arrow-executor)])` written inline.
  const timer: Promise<never> = new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${ms}ms`)), ms));
  return await Promise.race([p, timer]);
}

async function judge(zai: any, shot: Shot): Promise<Row> {
  const path = `${R}/${shot.file}.png`;
  if (!existsSync(path)) {
    return { ...shot, verdict: 'ERROR', observed: '', issues: 'file missing', raw: '', attempts: 0 };
  }
  const head = shot.file.includes('-i2-') ? i2Head : shot.file.includes('-i3-') ? i3Head : i1Head;
  const prompt = head.replace('{SCENE}', shot.scene);
  const b64 = readFileSync(path).toString('base64');
  const messages: VisionMessage[] = [
    {
      role: 'user',
      content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
      ],
    },
  ];
  let lastErr = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const resp = await withTimeout(
        zai.chat.completions.createVision({ model: 'glm-4.6v', messages, thinking: { type: 'disabled' } }),
        240000,
      );
      const content = resp.choices?.[0]?.message?.content ?? '';
      if (!content) throw new Error('empty content');
      const parsed = extractJson(content);
      if (parsed && (parsed.verdict === 'PASS' || parsed.verdict === 'FAIL')) {
        return { ...shot, ...parsed, raw: content.slice(0, 1200), attempts: attempt };
      }
      lastErr = `unparsed: ${content.slice(0, 200)}`;
    } catch (e: any) {
      lastErr = String(e?.message ?? e).slice(0, 200);
    }
    await new Promise((r) => setTimeout(r, 3000 * attempt));
  }
  return { ...shot, verdict: 'ERROR', observed: '', issues: `vlm-failed after retries: ${lastErr}`, raw: '', attempts: 3 };
}

// ---------------- run with pool ----------------
async function main() {
  const only = process.argv.slice(2); // optional: filter by file substring
  const todo = only.length ? shots.filter((s) => only.some((f) => s.file.includes(f))) : shots;
  console.log(`[vlm-judge] ${todo.length} shots to judge, start ${new Date().toISOString()}`);
  const zai = await ZAI.create();
  const rows: Row[] = [];
  const queue = [...todo];
  const worker = async () => {
    while (queue.length) {
      const s = queue.shift()!;
      const row = await judge(zai, s);
      rows.push(row);
      console.log(`  ${row.verdict.padEnd(5)} ${row.file} (try ${row.attempts}) ${row.issues.slice(0, 110)}`);
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  // aggregate per issue
  const groups: Record<string, { head: string; combos: Record<string, string> }> = {
    i1: { head: i1Head, combos: i1Scenes },
    i2: { head: i2Head, combos: i2Scenes },
    i3: { head: i3Head, combos: i3Scenes },
  };
  for (const [issue, g] of Object.entries(groups)) {
    const issueRows = rows.filter((r) => (issue === 'i1' ? r.file.includes('-i1-') : issue === 'i2' ? r.file.includes('-i2-') : r.file.includes('-i3-')));
    const comboOut = Object.keys(g.combos).map((combo) => {
      const key = issue === 'i2' ? combo : combo;
      const shots2 = issueRows.filter((r) => r.combo === key).sort((a, b) => a.kind.localeCompare(b.kind));
      const verdict =
        shots2.some((r) => r.verdict === 'FAIL') ? 'FAIL'
        : shots2.some((r) => r.verdict === 'ERROR') ? (shots2.every((r) => r.verdict === 'ERROR') ? 'ERROR' : shots2.find((r) => r.verdict === 'PASS') ? 'PASS*'
          : 'ERROR')
        : shots2.length && shots2.every((r) => r.verdict === 'PASS') ? 'PASS' : 'ERROR';
      return {
        combo,
        scene: g.combos[combo],
        verdict,
        shots: shots2.map((r) => ({
          file: `${r.file}.png`,
          kind: r.kind,
          verdict: r.verdict,
          observed: r.observed,
          issues: r.issues,
          model_raw: r.raw,
        })),
      };
    });
    const pass = comboOut.filter((c) => c.verdict.startsWith('PASS')).length;
    const out = {
      issue,
      task: issue === 'i1' ? 'Issue 1: transport sprites must not cover adjacent buildings' : issue === 'i2' ? 'Issue 2: floor rendering without tears/seams/misalignment' : 'Issue 3: carried items must not be clipped/missing',
      model: 'glm-4.6v (z-ai-web-dev-sdk createVision, thinking disabled)',
      generated: new Date().toISOString(),
      prompt_template: g.head,
      combos: comboOut,
      summary: {
        pass,
        fail: comboOut.filter((c) => c.verdict === 'FAIL').length,
        error: comboOut.filter((c) => c.verdict === 'ERROR').length,
        total: comboOut.length,
        note: issue === 'i2' ? 'erekir/karst + metal-tiles coverage pending (V3 re-shoot)' : undefined,
      },
    };
    const outPath = `${R}/W21-V1-vlm-${issue}.json`;
    writeFileSync(outPath, JSON.stringify(out, null, 1));
    console.log(`[vlm-judge] wrote ${outPath}: ${pass}/${comboOut.length} PASS`);
  }
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});

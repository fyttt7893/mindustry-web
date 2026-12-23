// W21-V1 — VLM re-check batch (sequential, rate-limit friendly).
// 1) i3-4 duct-chain (429'd in first pass)  2) i1-05 tie-break with refined prompt
// 3) i2 focused checks (fork band character, gz content description)
import ZAI, { VisionMessage } from 'z-ai-web-dev-sdk';
import { readFileSync, writeFileSync } from 'fs';

const R = '/home/z/my-project/agent-ctx';
const CTX = `${R}/tmp-w21v1`;

const P_I3_DUCT = `Close-up screenshot of item ducts in a web port of the tile-based factory game Mindustry. Scene: a duct chain — five ducts going east, then two turning north, ending at a duct router; each duct carries one copper item (small orange/amber square) at a different progress, visible through the window slots of the duct tops.
Judge ONLY these item defects: (1) an item cut in half or clipped — a clean straight edge slicing the item square (half the square simply absent); (2) an item completely missing where it should be visible in a duct window.
CORRECT vanilla behaviors — do NOT report: an item visible only through the window/slot of a duct's dark top frame (the frame may hide item edges — that is the design); items vanishing inside the duct-router (no in-transit display there); the dark duct bottom bar passing UNDER a neighboring duct's top.
Reply with strict JSON only, no markdown fences:
{"verdict":"PASS|FAIL","observed":"<one sentence: item visibility and completeness along the duct chain>","issues":"<if FAIL: which item and where; else empty string>"}`;

const P_I1_05 = `Close-up screenshot of a web port of Mindustry: an item duct (a thin dark tube with small square window slots along its length) placed directly below a duct-router, facing north into it.
IMPORTANT sprite facts (do not misattribute): the DUCT-ROUTER's own sprite consists of a square dark base plate plus a ROTATING TOP with an arrow/spinner on its face — that arrow and base plate BELONG to the router and are supposed to be fully visible on top. The DUCT is only the thin slotted tube segment.
Judge ONLY this: does the DUCT's tube sprite (the slotted tube itself, not the router's arrow) visibly cover or overlap the duct-router's square base plate? Correct vanilla behavior: the duct tube ends by sliding UNDER the router base plate; the router base + arrow spinner sit on top.
Reply with strict JSON only, no markdown fences:
{"verdict":"PASS|FAIL","observed":"<what you see at the duct-to-router contact>","issues":"<if FAIL: exactly which sprite covers what; else empty string>"}`;

const P_FORK_BAND = `This is a 2x-enlarged vertical strip from a zoomed-out Mindustry (web port) screenshot, centered on a dark vertical band. Decide what the dark band is:
(A) an intentional dark terrain feature — e.g. a tar streak or dark floor vein: has internal texture/noise, non-uniform dark color, wavy or branching edges, blends into the surrounding floor;
(B) a rendering defect — an empty pure-black gap (flat #000 interior, sharp straight rectangular edges, floor tiles visibly cut off at its border) or a torn/misaligned seam;
(C) the straight edge/boundary of a large region where the floor is simply NOT RENDERED (flat black area meeting rendered floor along an abrupt vertical line).
Reply with strict JSON only: {"what":"A|B|C","verdict":"PASS|FAIL","observed":"<what the band looks like>","issues":""}`;

const P_GZ_DESCRIBE = `This is a downscaled full screenshot from a Mindustry web port session (Ground Zero map, snow terrain expected). Describe exactly what is visible: (1) main viewport — terrain floors visible or black? any buildings/units? (2) any UI elements (buttons, bars, minimap) and what the minimap (if present) shows. Reply strict JSON only: {"viewport":"<description>","minimap":"<description or not visible>","all_black":true|false}`;

type Job = { key: string; file: string; prompt: string; out: string };
const jobs: Job[] = [
  { key: 'i3-4-z', file: `${R}/W21-V1-i3-4-duct-chain-z.png`, prompt: P_I3_DUCT, out: `${CTX}/recheck-i3-4-z.json` },
  { key: 'i3-4', file: `${R}/W21-V1-i3-4-duct-chain.png`, prompt: P_I3_DUCT, out: `${CTX}/recheck-i3-4.json` },
  { key: 'i1-05-z', file: `${R}/W21-V1-i1-05-duct-ductrouter-z.png`, prompt: P_I1_05, out: `${CTX}/recheck-i1-05-z.json` },
  { key: 'i1-05', file: `${R}/W21-V1-i1-05-duct-ductrouter.png`, prompt: P_I1_05, out: `${CTX}/recheck-i1-05.json` },
  { key: 'fork-band', file: `${CTX}/fork-line-region.png`, prompt: P_FORK_BAND, out: `${CTX}/recheck-fork-band.json` },
  { key: 'gz-desc', file: `${CTX}/gz-full-small.png`, prompt: P_GZ_DESCRIBE, out: `${CTX}/recheck-gz.json` },
];

function extractJson(text: string) {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

async function main() {
  const zai = await ZAI.create();
  for (const j of jobs) {
    let done = false, lastErr = '';
    for (let a = 1; a <= 3 && !done; a++) {
      try {
        const b64 = readFileSync(j.file).toString('base64');
        const messages: VisionMessage[] = [{
          role: 'user',
          content: [
            { type: 'text', text: j.prompt },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
          ],
        }];
        const timer: Promise<never> = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 240000));
        const resp = await Promise.race([
          zai.chat.completions.createVision({ model: 'glm-4.6v', messages, thinking: { type: 'disabled' } }),
          timer,
        ]);
        const content = resp.choices?.[0]?.message?.content ?? '';
        const parsed = extractJson(content);
        writeFileSync(j.out, JSON.stringify({ key: j.key, file: j.file, parsed, raw: content.slice(0, 1200) }, null, 1));
        console.log(`${j.key}: ${parsed ? JSON.stringify(parsed).slice(0, 220) : 'UNPARSED: ' + content.slice(0, 150)}`);
        done = true;
      } catch (e: any) {
        lastErr = String(e?.message ?? e).slice(0, 160);
        console.log(`${j.key}: attempt ${a} failed: ${lastErr}`);
        await new Promise((r) => setTimeout(r, a * 20000)); // long backoff for 429
      }
    }
    if (!done) writeFileSync(j.out, JSON.stringify({ key: j.key, file: j.file, error: lastErr }));
    await new Promise((r) => setTimeout(r, 6000));
  }
}
main().catch((e) => { console.error('FATAL', e); process.exit(1); });

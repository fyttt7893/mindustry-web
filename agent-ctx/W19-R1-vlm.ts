/* W19-R1: VLM audit for #22/#23 (conveyor item / floor texture tearing) on current HEAD.
 * Usage: bun agent-ctx/W19-R1-vlm.ts [job...] | all | list
 * Model + invocation pattern per agent-ctx/W12-D5-vlm.ts (z-ai-web-dev-sdk createVision). */
import ZAI from 'z-ai-web-dev-sdk';
import { readFileSync, writeFileSync } from 'fs';

const CTX = '/home/z/my-project/agent-ctx';

const TEAR_PROMPT = `You are auditing a screenshot of the Mindustry JS port for TEXTURE TEARING artifacts.
Inspect pixel-level detail and report on:
1) CONVEYOR ITEM SPRITES (copper orbs on belts): any horizontal/vertical splits, offset halves, duplicated/missing rows, wrong-color edge pixels (atlas bleeding), stretched icons, half-clipped sprites (not UI occlusion).
2) CONVEYOR BELT TILES: segment seams, misaligned rows, duplicated/lighter columns at tile boundaries.
3) FLOOR TILES: 1px dark/light seam lines between tiles, visible tiling grid, texture discontinuities at tile boundaries vs intentional terrain edges.
4) OTHER SPRITES (ore/rocks/units): clipped edges, doubled borders, halos.
Be strict about what you can ACTUALLY see; do not invent defects. If clean, say so explicitly per category.`;

interface Job { label: string; images: string[]; prompt?: string }
const P = (f: string) => `${CTX}/${f}`;

const JOBS: Record<string, Job> = {
  // filled in after the live session; keys W19-R1-<shot>.png
};

async function main() {
  const args = process.argv.slice(2);
  // allow ad-hoc: --img a.png b.png --label "..." --prompt-file f
  const zai = await ZAI.create();
  const names = args.length === 0 || args[0] === 'all' ? Object.keys(JOBS) : args;
  for (const n of names) {
    const job = JOBS[n];
    if (!job) { console.log(`!! no job ${n}`); continue; }
    try {
      const content: any[] = [{ type: 'text', text: job.prompt ?? TEAR_PROMPT }];
      for (const img of job.images) {
        content.push({ type: 'image_url', image_url: { url: `data:image/png;base64,${readFileSync(img, 'base64')}` } });
      }
      const response = await zai.chat.completions.createVision({
        model: 'glm-4.6v',
        messages: [{ role: 'user', content }],
        thinking: { type: 'disabled' },
      } as never);
      const text = response.choices?.[0]?.message?.content ?? JSON.stringify(response).slice(0, 500);
      writeFileSync(`${CTX}/${n}.md`, `# ${n} — ${job.label}\nImages: ${job.images.map((i) => i.replace(CTX + '/', '')).join(' + ')}\n\n${text}\n`);
      console.log(`== ${n} ==\n${text}\n`);
    } catch (e) {
      console.log(`!! job ${n} FAILED: ${e}`);
    }
  }
}
main();

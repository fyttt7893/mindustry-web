/* W12-A6e: VLM describe pass on the planet screenshots. */
import ZAI, { VisionMessage } from 'z-ai-web-dev-sdk';
import { readFileSync } from 'fs';

const CTX = '/home/z/my-project/agent-ctx';
const P = (f: string) => `${CTX}/${f}`;
const b64 = (f: string) => readFileSync(P(f)).toString('base64');

const DESCRIBE = `Describe this Mindustry planet/campaign view screenshot precisely:
1) Is a 3D planet sphere visible? Does it have visible TERRAIN (colored surface: blue oceans/green land for Serpulo, red/orange rock for Erekir)?
2) Is an ATMOSPHERE glow/rim visible around the sphere edge?
3) Is the SECTOR GRID (hexagonal wireframe overlay) visible on the sphere?
4) Are there any RED/reddish glowing spots or patches on the planet surface (enemy base sectors)? How many, where, how bright?
5) What UI elements are visible (buttons, labels, panels, top-left planet list, bottom bar, selected-sector info panel)?
6) Any rendering glitches: black screen, missing sphere, banding, stripes?
Be factual and precise. Do not invent details.`;

const imgs = process.argv.slice(2);
const zai = await ZAI.create();
for (const f of imgs) {
  const msg: VisionMessage = {
    role: 'user',
    content: [
      { type: 'image_url', image_url: { url: `data:image/png;base64,${b64(f)}` } },
      { type: 'text', text: `File: ${f}\n\n${DESCRIBE}` },
    ],
  };
  const res = await zai.chat.completions.createVision({ messages: [msg], model: 'glm-4.6v' });
  console.log(`\n===== ${f} =====`);
  console.log(res.choices[0]?.message?.content ?? 'NO REPLY');
}

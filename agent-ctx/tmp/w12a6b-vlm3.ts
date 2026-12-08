// W12-A6b: VLM pass 3 — W11-era planet screenshots (was it ever rendering?)
import ZAI from 'z-ai-web-dev-sdk';
import * as fs from 'fs';

const files = [
  ['W11-A6d-1-sunview.png', 'Does this screenshot show 3D rendered planets (spheres with terrain)? Describe all 3D objects visible, their sizes and colors.'],
  ['W11-A6d-2-erekir-grid.png', 'Does this screenshot show a 3D planet sphere with hex grid? Describe: sphere size, terrain colors, grid lines, atmosphere.'],
  ['W11-final-02-planetview.png', 'Does this screenshot show a 3D planet sphere? Describe size, colors, grid, atmosphere.'],
  ['W11-final-04-erekir-closeup.png', 'Does this screenshot show a 3D planet sphere closeup? Describe terrain colors, grid lines.'],
  ['W11-final-17-erekir.png', 'Does this screenshot show a 3D planet? Describe.'],
];

async function main() {
  const zai = await ZAI.create();
  for (const [file, prompt] of files) {
    const p = `/home/z/my-project/agent-ctx/${file}`;
    if (!fs.existsSync(p)) { console.log(`\n===== ${file}: MISSING`); continue; }
    const b = fs.readFileSync(p);
    const url = `data:image/png;base64,${b.toString('base64')}`;
    try {
      const response = await zai.chat.completions.createVision({
        model: 'glm-4.6v',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url' as never, image_url: { url } } as never,
            ],
          },
        ] as never,
        thinking: { type: 'disabled' },
      });
      const reply = (response.choices?.[0]?.message?.content ?? '') as string;
      console.log(`\n===== ${file} =====\n${reply}`);
    } catch (e) {
      console.log(`\n===== ${file} FAILED: ${e?.message ?? e}`);
    }
  }
}
main().catch((e) => { console.error('VLM failed:', e?.message ?? e); process.exit(1); });

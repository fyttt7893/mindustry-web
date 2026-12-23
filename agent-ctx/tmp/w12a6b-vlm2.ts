// W12-A6b: VLM pass 2 — diag + zoom-extreme + erekir
import ZAI from 'z-ai-web-dev-sdk';
import * as fs from 'fs';

const files = [
  ['W12-A6-diag-01-menu.png', 'Main menu screenshot. Describe any visible issues.'],
  ['W12-A6-diag-02-modal.png', 'Screenshot of a dialog. Describe exactly what is visible: any 3D planet rendering, its size, colors, UI elements, anything broken.'],
  ['W12-A6-diag-03-manual.png', 'Screenshot. Describe exactly what is visible: any 3D planet rendering, its size, colors, UI elements, anything broken.'],
  ['W12-D1-08-planet-serpulo-zoom_extreme.png', '3D planet view at extreme zoom. Describe: is a planet sphere visible? colors? size? grid lines? glitches?'],
  ['W12-D1-09-planet-erekir.png', '3D planet view of Erekir (should be orange rocky planet). Describe: is a planet sphere visible? its size on screen, terrain colors, hex grid, atmosphere, anything broken.'],
  ['W11-final-02.png', 'W11-era screenshot for comparison. Describe what 3D planet rendering is visible: size, colors, grid.'],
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

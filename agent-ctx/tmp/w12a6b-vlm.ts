// W12-A6b: VLM analysis of current planet-view screenshots
import ZAI from 'z-ai-web-dev-sdk';
import * as fs from 'fs';

const files = [
  ['W12-D1-05a-campaign-first.png', 'campaign dialog first run: describe planet cards layout'],
  ['W12-D1-06-planet-serpulo-initial.png', '3D planet view of Serpulo. Describe exactly: planet size on screen (tiny/small/half/full), position on screen, terrain colors visible, hex grid lines visibility/color, atmosphere glow color, sun lighting direction, stars background, UI panels. Note anything broken/unusable.'],
  ['W12-D1-07-planet-serpulo-zoomin.png', '3D planet Serpulo zoomed in. Describe: apparent zoom change vs initial, grid lines, terrain colors, sector highlight, blips/icons on sectors, usability.'],
  ['W12-D1-07b-planet-serpulo-dragged.png', '3D planet Serpulo after drag rotate. Describe: viewing angle, poles orientation, terrain, grid, any rendering glitches (holes, z-fighting, clipping).'],
  ['W12-D1-08-planet-serpulo-zoom_extreme.png', '3D planet Serpulo at zoom extreme. Describe: how big planet is, clipping/flat shading/wireframe issues, usability.'],
  ['W12-D1-09-planet-erekir.png', '3D planet Erekir. Describe: terrain colors (should be orange/red rocky), grid, atmosphere (orange), size, any glitches.'],
];

async function main() {
  const zai = await ZAI.create();
  for (const [file, prompt] of files) {
    const p = `/home/z/my-project/agent-ctx/${file}`;
    if (!fs.existsSync(p)) { console.log(`=== ${file}: MISSING`); continue; }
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

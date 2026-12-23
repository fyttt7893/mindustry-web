// W12-A6b: VLM pass 4 — zoom-extreme + vanilla refs for the planet view
import ZAI from 'z-ai-web-dev-sdk';
import * as fs from 'fs';

const files = [
  ['W12-D1-08-planet-serpulo-zoom-extreme.png', '3D planet view at maximum zoom. Is a planet sphere/surface visible? Describe colors, lighting (which side is lit), grid lines, atmosphere glow, overall usability.'],
  ['W12-D1-06b-planet-serpulo-gz-selected.png', '3D planet view with a sector selected. Is a planet sphere visible? Describe: disc, colors, lighting, terminator (day/night line), grid, atmosphere rim glow. Is the planet mostly dark?'],
  ['orig-ref-2.jpg', 'Is this vanilla Mindustry? Does it show the campaign 3D planet view? If so describe the planet: how much is lit, terrain colors, hex grid, atmosphere.'],
  ['orig-ref-4.jpg', 'Is this vanilla Mindustry? What does it show? If a 3D planet is visible describe its lighting/terrain/grid.'],
  ['W8-E2-refs/ref2.jpg', 'Is this vanilla Mindustry campaign planet view? Describe the planet: size, lit fraction, terrain colors, hex grid visibility, atmosphere.'],
];

async function main() {
  const zai = await ZAI.create();
  for (const [file, prompt] of files) {
    const p = `/home/z/my-project/agent-ctx/${file}`;
    if (!fs.existsSync(p)) { console.log(`\n===== ${file}: MISSING`); continue; }
    const b = fs.readFileSync(p);
    const mime = file.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
    const url = `data:${mime};base64,${b.toString('base64')}`;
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

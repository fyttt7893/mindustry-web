// W12-A6c: VLM verification of planet-view screenshots (both planets)
import ZAI from 'z-ai-web-dev-sdk';
import * as fs from 'fs';

const files = [
  ['W12-A6c-04-campaign-first-run.png', 'First-run campaign planet-select dialog over the solar system view. Describe: is a glowing SUN sphere visible in the background? orbit rings? the two planets (serpulo purple-ish, erekir orange) as 3D spheres? the two planet cards (Serpulo/Erekir) with images, the description text, OK button. Any broken/black areas?'],
  ['W12-A6c-05-serpulo-initial.png', '3D planet view of Serpulo (fresh campaign). Describe exactly: planet sphere size on screen, position, terrain colors visible (greens/sand/ice?), RED GLOWING SPOTS on the planet surface (enemy bases — how many, where), hex sector grid lines, atmosphere rim glow, sun/lighting, stars background, UI panels (planet list left, back/tech buttons bottom). Note anything broken.'],
  ['W12-A6c-06-serpulo-zoomin.png', 'Serpulo planet zoomed in via mouse wheel. Describe: apparent size change, hex grid visibility, red enemy-base glows more visible? sector fill colors, terrain detail, atmosphere edge.'],
  ['W12-A6c-07-serpulo-dragged.png', 'Serpulo planet after drag rotation. Describe: new viewing angle (pole visible?), terrain colors, grid, red glows, any rendering glitches (holes, seams, clipping, black patches).'],
  ['W12-A6c-08-serpulo-gz-selected.png', 'Serpulo planet with the Ground Zero sector selected. Describe: bottom-center sector info panel (name Ground Zero, threat, Launch button), selected sector highlight, hover outline, any sector icons/blips.'],
  ['W12-A6c-09-erekir.png', '3D planet view of Erekir. Describe: terrain colors (orange/red rocky), grid, atmosphere (orange rim), size, any red glows (should be NONE for erekir), planet list showing Erekir selected, glitches.'],
  ['W12-A6c-10-gz-loading.png', 'Ground Zero map loading or loaded. Describe what is visible.'],
  ['W12-A6c-11-gz-ingame.png', 'Ground Zero in-game view. Describe: map terrain (should be winter/snow), core, HUD, waves indicator.'],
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

void main();

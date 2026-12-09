// W19-B3: VLM read of mobile screenshots
import ZAI from 'z-ai-web-dev-sdk';
import * as fs from 'fs';

const jobs: [string, string][] = [
  ['W19-B3-01-menu.png', 'Mobile phone portrait (390x844 CSS) main menu of a Mindustry web port. Describe: 1) is the menu visible and fully laid out (title, buttons list) or blank/overlapping? 2) any content cut off / overflowing the screen edges? 3) version number text visible? 4) any garbled text or missing text? Be concise.'],
];

async function main() {
  const zai = await ZAI.create();
  for (const [file, prompt] of jobs) {
    const p = `/home/z/my-project/agent-ctx/${file}`;
    if (!fs.existsSync(p)) { console.log(`=== ${file}: MISSING`); continue; }
    const b = fs.readFileSync(p);
    const url = `data:image/png;base64,${b.toString('base64')}`;
    try {
      const response = await zai.chat.completions.createVision({
        model: 'glm-4.6v',
        messages: [
          { role: 'user', content: [
            { type: 'text', text: prompt } as never,
            { type: 'image_url' as never, image_url: { url } } as never,
          ] } as never,
        ],
      } as never);
      const txt = (response as unknown as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? JSON.stringify(response).slice(0, 400);
      console.log(`=== ${file}\n${txt}`);
    } catch (e) {
      console.log(`=== ${file} ERROR: ${String(e).slice(0, 300)}`);
    }
  }
}
void main();

// W12 E2E helper: VLM "where is the Play button" on a screenshot
import ZAI from 'z-ai-web-dev-sdk';
import fs from 'node:fs';

async function main() {
  const zai = await ZAI.create();
  const img = fs.readFileSync(process.argv[2]!);
  const b64 = img.toString('base64');
  const r = await zai.chat.completions.create({
    messages: [
      { role: 'user', content: [
        { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
        { type: 'text', text: process.argv[3] ?? 'This is a Mindustry main menu screenshot. List every clickable button with its approximate CENTER pixel coordinates (x,y) in the format "name: x,y". Include the big play button, settings, etc.' },
      ]},
    ],
  });
  const c = r.choices[0]?.message?.content;
  console.log(typeof c === 'string' ? c : JSON.stringify(c));
}
void main();

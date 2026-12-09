// W11-D5: VLM analysis of a local PNG/JPG screenshot (base64 data URL)
import ZAI from 'z-ai-web-dev-sdk';
import * as fs from 'fs';

async function main(file: string, prompt: string) {
  const b = fs.readFileSync(file);
  const mime = file.endsWith('.jpg') || file.endsWith('.jpeg') ? 'image/jpeg' : 'image/png';
  const url = `data:${mime};base64,${b.toString('base64')}`;
  const zai = await ZAI.create();
  const messages = [
    {
      role: 'user',
      content: [
        { type: 'text', text: prompt },
        { type: 'image_url' as never, image_url: { url } } as never,
      ],
    },
  ];
  const response = await zai.chat.completions.createVision({
    model: 'glm-4.6v',
    messages: messages as never,
    thinking: { type: 'disabled' },
  });
  const reply = (response.choices?.[0]?.message?.content ?? '') as string;
  console.log(reply);
}

const [file, prompt] = process.argv.slice(2);
if (!file || !prompt) {
  console.error('usage: bun run w11d5-vlm.ts <image> <prompt>');
  process.exit(1);
}
main(file, prompt).catch((e) => {
  console.error('VLM failed:', e?.message ?? e);
  process.exit(1);
});

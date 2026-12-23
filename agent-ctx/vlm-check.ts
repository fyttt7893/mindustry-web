import ZAI, { VisionMessage } from 'z-ai-web-dev-sdk';
import { readFileSync } from 'fs';

async function main(file: string, prompt: string) {
  const zai = await ZAI.create();
  const b64 = readFileSync(file).toString('base64');
  const messages: VisionMessage[] = [
    {
      role: 'user',
      content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
      ],
    },
  ];
  const response = await zai.chat.completions.createVision({
    model: 'glm-4.6v',
    messages,
    thinking: { type: 'disabled' },
  });
  console.log(response.choices?.[0]?.message?.content ?? JSON.stringify(response).slice(0, 500));
}

main(process.argv[2], process.argv.slice(3).join(' ') || 'Describe this image.');

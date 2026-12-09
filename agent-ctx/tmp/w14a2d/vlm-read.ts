import ZAI from 'z-ai-web-dev-sdk';
import { readFileSync } from 'fs';

const [file, q] = [process.argv[2], process.argv[3]];
const b64 = readFileSync(file).toString('base64');
const zai = await ZAI.create();
const res = await zai.chat.completions.createVision({
  messages: [{ role: 'user', content: [
    { type: 'text', text: q },
    { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
  ] }],
  thinking: { type: 'disabled' },
});
console.log(res.choices[0]?.message?.content);

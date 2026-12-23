// W21-A8b: community-server TCP reachability from the sandbox (proxy POV)
import { connect } from 'node:net';
const targets: [string, number][] = JSON.parse(await Bun.file('/tmp/w21a8b-targets.json').text());
const t0 = Date.now();
const results = await Promise.all(targets.map(([host, port]) => new Promise<{h: string; r: string}>((res) => {
  const s = connect({ host, port });
  const done = (r: string) => { try { s.destroy(); } catch {} res({ h: `${host}:${port}`, r }); };
  s.setTimeout(4000, () => done('timeout'));
  s.on('connect', () => done('OPEN'));
  s.on('error', (e) => done(String((e as Error).message).slice(0, 40)));
})));
for (const { h, r } of results) console.log(`${h.padEnd(34)} ${r} (+${Date.now() - t0}ms)`);

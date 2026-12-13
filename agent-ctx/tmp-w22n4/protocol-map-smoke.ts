/**
 * W22-N4 verification — protocol-map.ts unit checks (bun):
 *   1. embedded packets.jsonl is verbatim vs upstream (176 entries)
 *   2. ProtocolMap.getId reproduces the W21-A8 reflection dumps for
 *      v160/v159/v146 (ConnectPacket/ConnectConfirm/Kick ids)
 *   3. mapId is the exact inverse for kicked/confirm ids at v146
 *   4. LogicExt flags (contentsCompatibleMode/v146Mode) + safeConnect reset
 *   5. parse/serialize roundtrip (ProtocolMap.kt L19-31 parity)
 * Run: bun agent-ctx/tmp-w22n4/protocol-map-smoke.ts
 */
import { readFileSync } from 'node:fs';

const m = await import('/home/z/my-project/src/game/mindustry/net/protocol-map.ts');

const checks: Array<[string, boolean]> = [];

// 1. embedded registry is the upstream jsonl, byte-for-byte
const ts = readFileSync('/home/z/my-project/src/game/mindustry/net/protocol-map.ts', 'utf8');
const decl = ts.indexOf('const PACKETS_JSONL = `');
const text = ts.slice(decl + 'const PACKETS_JSONL = `'.length, ts.indexOf('`;', decl));
const up = readFileSync('/home/z/mindustry-ref/mindustryx/assets/packets.jsonl', 'utf8')
  .split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
const mine = text.split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
checks.push(['jsonl-verbatim-176-entries', mine.length === 176 && mine.every((l, i) => l === up[i])]);

// 2. W21-A8 known wire ids
const expect: Array<[number, string, number]> = [
  [160, 'ConnectPacket', 3], [160, 'ConnectConfirmCallPacket', 34], [160, 'KickCallPacket', 65], [160, 'KickCallPacket2', 66],
  [159, 'ConnectConfirmCallPacket', 33], [159, 'KickCallPacket', 60], [159, 'KickCallPacket2', 61],
  [146, 'ConnectPacket', 3], [146, 'ConnectConfirmCallPacket', 22], [146, 'KickCallPacket', 44], [146, 'KickCallPacket2', 45],
];
for (const [v, n, want] of expect) {
  m.setMockProtocol(v);
  checks.push([`getId ${n}@v${v}=${want}`, m.getId(n) === want]);
}

// 3. mapId inverse at v146
m.setMockProtocol(146);
for (const [old, cur] of [[44, 65], [45, 66], [22, 34]]) {
  checks.push([`mapId ${old}->${cur}@146`, m.mapId(old) === cur]);
}

// 4. LogicExt flags + JoinDialog.safeConnect reset
checks.push(['contentsCompatibleMode@146', m.contentsCompatibleMode() === true]);
checks.push(['v146Mode@146', m.v146Mode() === true]);
m.resetMockProtocol();
checks.push(['reset->160+flags-off', m.mockProtocol() === 160 && m.contentsCompatibleMode() === false]);

// 5. parse/serialize roundtrip (kt L19-31)
const entries = m.parsePacketEntries(up);
const reparsed = m.parsePacketEntries(m.serializePacketEntries(entries).split('\n'));
checks.push(['parse/serialize roundtrip', JSON.stringify(reparsed) === JSON.stringify(entries)]);

let pass = 0;
let fail = 0;
for (const [name, ok] of checks) {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}`); }
}
console.log(`\n${pass}/${pass + fail} PASS`);
process.exit(fail === 0 ? 0 : 1);

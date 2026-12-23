'use strict';
/**
 * chat-logger - example middleware
 *
 * Extracts printable ASCII runs from server->client frames and logs them as
 * possible chat/message text. Mindustry chat arrives in dedicated packets
 * (type byte + sender/message fields, message as a length-prefixed UTF string),
 * but without a full stream-aware packet parser this middleware uses a
 * heuristic: any printable run of >= 4 consecutive bytes (0x20..0x7E) is
 * logged. Expect occasional false positives (unit names, bundle keys, binary
 * data that happens to look printable). Read-only.
 *
 * Configuration (env, read at proxy startup):
 *   MW_CHAT_MIN_RUN   minimum run length, default 4
 *   MW_CHAT_MAX_LOG   max characters logged per run, default 120
 */
const minRun = parseInt(
  (typeof process !== 'undefined' && process.env && process.env.MW_CHAT_MIN_RUN) || '4',
  10,
) || 4;
const maxLog = parseInt(
  (typeof process !== 'undefined' && process.env && process.env.MW_CHAT_MAX_LOG) || '120',
  10,
) || 120;

function printableRuns(payload) {
  const runs = [];
  let start = -1;
  for (let i = 0; i <= payload.length; i++) {
    const b = i < payload.length ? payload[i] : -1;
    const printable = b >= 0x20 && b <= 0x7e;
    if (printable && start < 0) start = i;
    if (!printable && start >= 0) {
      if (i - start >= minRun) {
        let text = '';
        for (let j = start; j < i && text.length < maxLog; j++) text += String.fromCharCode(payload[j]);
        runs.push(text);
      }
      start = -1;
    }
  }
  return runs;
}

module.exports = {
  name: 'chat-logger',
  priority: 0,
  inspect(payload, ctx) {
    if (ctx.direction !== 'server-to-client' || payload.length === 0) return;
    const runs = printableRuns(payload);
    for (const text of runs) ctx.log('possible text: "' + text + '"');
  },
};

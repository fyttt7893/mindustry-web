'use strict';
/**
 * log-packets - example middleware
 *
 * Logs the first 32 bytes of every data frame (both directions) as hex.
 * Read-only (uses `inspect`, never modifies traffic).
 *
 * Enable per session:  options.middleware = ["log-packets"]  (or ["*"])
 */
module.exports = {
  name: 'log-packets',
  priority: 0,

  inspect(payload, ctx) {
    if (payload.length === 0) return;
    const n = Math.min(payload.length, 32);
    let hex = '';
    for (let i = 0; i < n; i++) {
      hex += payload[i].toString(16).padStart(2, '0');
      if (i + 1 < n) hex += ' ';
    }
    ctx.log('[' + ctx.direction + '] len=' + payload.length + ' head: ' + hex);
  },
};

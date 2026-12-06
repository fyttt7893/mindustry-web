'use strict';
/**
 * traffic-stats - example middleware
 *
 * Tracks per-direction byte/packet counts (cumulative + per 10s window) and
 * logs a summary every 10 seconds whenever there was traffic in the window.
 * Traffic is passed through unchanged.
 *
 * Enable per session:  options.middleware = ["traffic-stats"]  (or ["*"])
 */
const totals = {
  'client-to-server': { bytes: 0, packets: 0 },
  'server-to-client': { bytes: 0, packets: 0 },
};
const window_ = {
  'client-to-server': { bytes: 0, packets: 0 },
  'server-to-client': { bytes: 0, packets: 0 },
};
let lastSummary = Date.now();

function fmt(n) {
  if (n >= 1048576) return (n / 1048576).toFixed(2) + 'MB';
  if (n >= 1024) return (n / 1024).toFixed(2) + 'KB';
  return n + 'B';
}

const timer = setInterval(function summarize() {
  const now = Date.now();
  if (now - lastSummary < 10000) return;
  lastSummary = now;
  const c2s = window_['client-to-server'];
  const s2c = window_['server-to-client'];
  if (c2s.packets === 0 && s2c.packets === 0) return; // idle - stay quiet
  console.log(
    '[mw:traffic-stats] summary(10s): c2s ' +
      c2s.packets +
      ' pkts / ' +
      fmt(c2s.bytes) +
      ', s2c ' +
      s2c.packets +
      ' pkts / ' +
      fmt(s2c.bytes) +
      ' | totals: c2s ' +
      fmt(totals['client-to-server'].bytes) +
      ', s2c ' +
      fmt(totals['server-to-client'].bytes),
  );
  c2s.bytes = 0;
  c2s.packets = 0;
  s2c.bytes = 0;
  s2c.packets = 0;
}, 10000);
if (timer && typeof timer.unref === 'function') timer.unref();

module.exports = {
  name: 'traffic-stats',
  priority: -10, // run last, after any packet drops/rewrites
  transform(payload, ctx) {
    const t = totals[ctx.direction];
    const w = window_[ctx.direction];
    if (t) {
      t.bytes += payload.length;
      t.packets++;
    }
    if (w) {
      w.bytes += payload.length;
      w.packets++;
    }
    return payload;
  },
};

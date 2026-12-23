'use strict';
/**
 * modify-player-name - example middleware
 *
 * Replaces byte occurrences of a "find" string with a "replace" string in
 * client->server traffic (the Mindustry ConnectPacket carries the player name
 * as a Java modified-UTF8 string early in the connection).
 *
 * Configuration (env, read at proxy startup):
 *   MW_NAME_FIND      default "Shrimple"
 *   MW_NAME_REPLACE   default "ProxyGal"
 *
 * PROTOCOL SAFETY: the player name inside ConnectPacket is length-prefixed,
 * so changing its byte length would corrupt the packet. Keep FIND and REPLACE
 * the same byte length (the defaults are). A length mismatch is logged as a
 * warning and the rewrite still happens - expect the server to reject the
 * connection if you ignore this.
 */
const encoder = new TextEncoder();
const findEnv = (typeof process !== 'undefined' && process.env && process.env.MW_NAME_FIND) || 'Shrimple';
const replaceEnv = (typeof process !== 'undefined' && process.env && process.env.MW_NAME_REPLACE) || 'ProxyGal';
const find = encoder.encode(findEnv);
const replace = encoder.encode(replaceEnv);
if (find.length !== replace.length) {
  console.log(
    '[mw:modify-player-name] WARNING: MW_NAME_FIND (' + find.length + ' bytes) and MW_NAME_REPLACE (' +
      replace.length + ' bytes) differ in length - length-prefixed strings will be corrupted',
  );
}

/** Returns a new Uint8Array with all occurrences of `find` replaced, or the input when unchanged. */
function replaceAll(buf) {
  if (find.length === 0 || buf.length < find.length) return buf;
  const out = [];
  let i = 0;
  let changed = false;
  while (i < buf.length) {
    let match = false;
    if (buf[i] === find[0] && i + find.length <= buf.length) {
      match = true;
      for (let j = 1; j < find.length; j++) {
        if (buf[i + j] !== find[j]) {
          match = false;
          break;
        }
      }
    }
    if (match) {
      for (let j = 0; j < replace.length; j++) out.push(replace[j]);
      i += find.length;
      changed = true;
    } else {
      out.push(buf[i]);
      i++;
    }
  }
  return changed ? new Uint8Array(out) : buf;
}

module.exports = {
  name: 'modify-player-name',
  priority: 50,
  transform(payload, ctx) {
    if (ctx.direction !== 'client-to-server' || find.length === 0) return payload;
    const result = replaceAll(payload);
    if (result !== payload) {
      ctx.log('rewrote player name occurrence "' + findEnv + '" -> "' + replaceEnv + '"');
    }
    return result;
  },
};

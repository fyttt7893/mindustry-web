/**
 * Java .properties parser — faithful port of arc.util.io.PropertiesUtils.load
 * (itself the libgdx port of java.util.Properties line-oriented syntax).
 *
 * Supports: '#'/'!' comments, '=' ':' or whitespace separators, backslash escapes
 * (\n \t \r \f \b \\ \uXXXX), and line continuations with a trailing backslash.
 */

const NONE = 0, SLASH = 1, UNICODE = 2, CONTINUE = 3, KEY_DONE = 4, IGNORE = 5;

/** Character.digit(c, 16) — returns -1 when not a hex digit. */
function hexDigit(c: number): number {
  if (c >= 48 && c <= 57) return c - 48; // '0'..'9'
  if (c >= 97 && c <= 102) return c - 97 + 10; // 'a'..'f'
  if (c >= 65 && c <= 70) return c - 65 + 10; // 'A'..'F'
  return -1;
}

/** Character.isWhitespace — ASCII whitespace plus Unicode space separators (excluding non-breaking spaces). */
function isWhitespace(c: number): boolean {
  if (c === 0x20 || (c >= 0x09 && c <= 0x0d) || (c >= 0x1c && c <= 0x1f)) return true;
  if (c === 0xa0 || c === 0x2007 || c === 0x202f) return false; // non-breaking spaces are NOT whitespace in Java
  return c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x205f || c === 0x3000;
}

/**
 * Parses .properties text into a Map. Keys/values keep Java semantics:
 * the first unescaped '=', ':' or whitespace run separates key from value;
 * leading whitespace on a line is skipped; continuation lines are joined.
 */
export function parseProperties(text: string): Map<string, string> {
  const properties = new Map<string, string>();
  let mode = NONE, unicode = 0, count = 0;
  let nextChar = 0;
  const buf: string[] = [];
  let offset = 0, keyLength = -1;
  let firstChar = true;

  const len = text.length;
  let pos = 0;
  // local read() — mirrors br.read() on a BufferedReader
  const read = (): number => (pos < len ? text.charCodeAt(pos++) : -1);

  while (true) {
    const intVal = read();
    if (intVal === -1) break;
    nextChar = intVal;

    if (mode === UNICODE) {
      const digit = hexDigit(nextChar);
      if (digit >= 0) {
        unicode = (unicode << 4) + digit;
        if (++count < 4) {
          continue;
        }
      } else if (count <= 4) {
        throw new Error('Invalid Unicode sequence: illegal character');
      }
      mode = NONE;
      buf[offset++] = String.fromCharCode(unicode);
      if (nextChar !== 10 /* \n */) {
        continue;
      }
    }

    if (mode === SLASH) {
      mode = NONE;
      switch (nextChar) {
        case 13: // \r
          mode = CONTINUE; // look for a following \n
          continue;
        case 10: // \n
          mode = IGNORE; // ignore whitespace on the next line
          continue;
        case 98: nextChar = 8; break; // \b
        case 102: nextChar = 12; break; // \f
        case 110: nextChar = 10; break; // \n
        case 114: nextChar = 13; break; // \r
        case 116: nextChar = 9; break; // \t
        case 117: // \u
          mode = UNICODE;
          unicode = count = 0;
          continue;
      }
    } else {
      if (nextChar === 35 /* # */ || nextChar === 33 /* ! */) {
        if (firstChar) {
          // consume the whole comment line
          while (true) {
            const intVal2 = read();
            if (intVal2 === -1) break;
            if (intVal2 === 13 || intVal2 === 10) break;
          }
          continue;
        }
      } else if (nextChar === 10 /* \n */ || nextChar === 13 /* \r */) {
        if (nextChar === 10 && mode === CONTINUE) {
          // part of a \r\n sequence after a continuation backslash
          mode = IGNORE;
          continue;
        }
        mode = NONE;
        firstChar = true;
        if (offset > 0 || (offset === 0 && keyLength === 0)) {
          if (keyLength === -1) keyLength = offset;
          const temp = buf.slice(0, offset).join('');
          properties.set(temp.substring(0, keyLength), temp.substring(keyLength));
        }
        keyLength = -1;
        offset = 0;
        continue;
      } else if (nextChar === 92 /* \\ */) {
        if (mode === KEY_DONE) {
          keyLength = offset;
        }
        mode = SLASH;
        continue;
      } else if (nextChar === 58 /* : */ || nextChar === 61 /* = */) {
        if (keyLength === -1) { // if parsing the key
          mode = NONE;
          keyLength = offset;
          continue;
        }
      }

      if (isWhitespace(nextChar)) {
        if (mode === CONTINUE) {
          mode = IGNORE;
        }
        // if key length == 0 or value length == 0
        if (offset === 0 || offset === keyLength || mode === IGNORE) {
          continue;
        }
        if (keyLength === -1) { // if parsing the key
          mode = KEY_DONE;
          continue;
        }
      }
      if (mode === IGNORE || mode === CONTINUE) {
        mode = NONE;
      }
    }

    firstChar = false;
    if (mode === KEY_DONE) {
      keyLength = offset;
      mode = NONE;
    }
    buf[offset++] = String.fromCharCode(nextChar);
  }

  if (mode === UNICODE && count <= 4) {
    throw new Error('Invalid Unicode sequence: expected format \\uxxxx');
  }
  if (keyLength === -1 && offset > 0) {
    keyLength = offset;
  }
  if (keyLength >= 0) {
    const temp = buf.slice(0, offset).join('');
    const key = temp.substring(0, keyLength);
    let value = temp.substring(keyLength);
    if (mode === SLASH) {
      value += '\u0000';
    }
    properties.set(key, value);
  }

  return properties;
}

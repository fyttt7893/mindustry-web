/**
 * manifest.ts — mod.json (mod.hjson/mod.hmeta) manifest parsing.
 *
 * Java reference: mindustry.core.Mods (v160.8)
 * - metaFiles L34: {"mod.json", "mod.hjson", "plugin.json", "plugin.hjson"}
 *   (the web port loads content mods only — plugin.* is rejected).
 * - loadMod L1078-1192: ZipFi root → findMeta → version check (L1150) → content.
 * - ModMeta L1411-1483 + cleanup() L1446-1455: stripColors on
 *   name/displayName/author/description, displayName defaults to name,
 *   version defaults to "0", internalName = name lowercase with spaces → '-'.
 * - Every ModMeta field is parsed here since W23-G (full-field matrix lives
 *   in java-shim/mod-meta-matrix.ts — repo, softDependencies,
 *   iosCompatible, texturescale, pregenerated, contentOrder,
 *   legacyCompatible included).
 * - loadMod L1146-1154: a Java-class main mod only initializes when
 *   `Version.isAtLeast(meta.minGameVersion)` — mirrored by isSupported()
 *   (minGameVersion above the port's 159.7 base = unsupported, still listed).
 */

import { parseFullModMeta, type FullModMeta } from './java-shim/mod-meta-matrix';

/** mindustry.mod.Mods.ModMeta — every field (see java-shim/mod-meta-matrix.ts).
 *  Re-export alias (type-only); the field set lives in FullModMeta. */
export type ModManifest = FullModMeta;

/** Java ModMeta.cleanup: Strings.stripColors — removes "[#hex]"-style tags. */
export function stripColors(text: string): string {
  return text.replace(/\[[#wW]?:?[^[\]]*\]/g, '');
}

/** Errors thrown on manifest problems (Mods.ModLoadException equivalent). */
export class ModLoadException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModLoadException';
  }
}

/**
 * Parses mod metadata/content files: strict JSON first, then HJSON.
 *
 * Java reads .json with JsonIO and .hjson with the hjson library (both are
 * accepted by the content scan, Mods.java L879). The HJSON dialect
 * (hjson.org): comments (slash-slash, hash, block), optional commas, optional root
 * unquoted keys/values, ''' multiline strings. Most community mods ship
 * mod.hjson + content/*.hjson, so the fallback is the common path.
 */
export function parseModJson(text: string): Record<string, unknown> {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  try {
    const strict = JSON.parse(trimmed) as unknown;
    if (strict !== null && typeof strict === 'object' && !Array.isArray(strict)) {
      return strict as Record<string, unknown>;
    }
  } catch {
    // fall through to HJSON
  }
  const parsed = parseHjson(trimmed);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ModLoadException('mod manifest must be a JSON/HJSON object');
  }
  return parsed as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// HJSON parser (recursive descent; JSON is a subset)
// ---------------------------------------------------------------------------

class HjsonParser {
  private pos = 0;

  constructor(private readonly text: string) {}

  private fail(message: string): never {
    const line = this.text.slice(0, this.pos).split('\n').length;
    throw new ModLoadException(`hjson: ${message} at line ${line}`);
  }

  /** Whitespace + line/hash/block comments. */
  private skipWs(inline = false): void {
    while (this.pos < this.text.length) {
      const c = this.text[this.pos]!;
      if (c === ' ' || c === '\t' || c === '\r') { this.pos++; continue; }
      if (!inline && c === '\n') { this.pos++; continue; }
      if (c === '#' || (c === '/' && this.text[this.pos + 1] === '/')) {
        while (this.pos < this.text.length && this.text[this.pos] !== '\n') this.pos++;
        continue;
      }
      if (c === '/' && this.text[this.pos + 1] === '*') {
        this.pos += 2;
        while (this.pos < this.text.length && !(this.text[this.pos] === '*' && this.text[this.pos + 1] === '/')) this.pos++;
        this.pos += 2;
        continue;
      }
      return;
    }
  }

  private peek(): string {
    this.skipWs();
    return this.text[this.pos] ?? '';
  }

  /** "quoted" string with \ escapes. */
  private quotedString(): string {
    // assumes text[pos] === '"'
    this.pos++;
    let out = '';
    while (this.pos < this.text.length) {
      const c = this.text[this.pos]!;
      if (c === '"') { this.pos++; return out; }
      if (c === '\\') {
        const next = this.text[this.pos + 1] ?? '';
        if (next === 'n') out += '\n';
        else if (next === 't') out += '\t';
        else if (next === 'r') out += '\r';
        else if (next === 'u') {
          const hex = this.text.slice(this.pos + 2, this.pos + 6);
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            out += String.fromCharCode(Number.parseInt(hex, 16));
            this.pos += 4;
          } else out += next;
        } else out += next;
        this.pos += 2;
        continue;
      }
      out += c;
      this.pos++;
    }
    this.fail('unterminated string');
  }

  /** '''...''' multiline string (hjson: leading whitespace dedented). */
  private multilineString(): string {
    this.pos += 3;
    const end = this.text.indexOf("'''", this.pos);
    if (end === -1) this.fail("unterminated ''' string");
    const raw = this.text.slice(this.pos, end);
    this.pos = end + 3;
    const lines = raw.replace(/^\n/, '').replace(/\n[ \t]*$/, '').split('\n');
    const indents = lines.filter((l) => l.trim().length > 0).map((l) => l.match(/^[ \t]*/)![0].length);
    const cut = indents.length > 0 ? Math.min(...indents) : 0;
    return lines.map((l) => l.slice(cut).trimEnd()).join('\n');
  }

  /** Unquoted value. 'line' mode (hjson root): everything up to EOL, no
   *  comments inside. 'delim' mode (inside [ ] or { }): stops at , ] } or
   *  newline — hjson bracket semantics. Typed number/bool/null when exact. */
  private unquotedValue(mode: 'line' | 'delim'): unknown {
    let end = this.text.length;
    if (mode === 'delim') {
      for (let i = this.pos; i < this.text.length; i++) {
        const c = this.text[i]!;
        if (c === ',' || c === ']' || c === '}' || c === '\n' || c === '\r') {
          end = i;
          break;
        }
      }
    } else {
      const nl = this.text.indexOf('\n', this.pos);
      if (nl !== -1) end = nl;
    }
    const raw = this.text.slice(this.pos, end);
    const line = raw.trim();
    if (line.length === 0) this.fail('empty value');
    this.pos = end;
    const value = line.replace(/,+$/, '').trim();
    if (/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(value)) return Number(value);
    if (value === 'true') return true;
    if (value === 'false') return false;
    if (value === 'null') return null;
    // strip matched quotes if the author quoted the value anyway
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      return value.slice(1, -1);
    }
    return value;
  }

  parseValue(mode: 'line' | 'delim' = 'line'): unknown {
    const c = this.peek();
    if (c === '') return null;
    if (c === '{') return this.parseObject(false);
    if (c === '[') return this.parseArray();
    if (c === '"') return this.quotedString();
    if (c === "'" && this.text.startsWith("'''", this.pos)) return this.multilineString();
    return this.unquotedValue(mode);
  }

  parseObject(root: boolean): Record<string, unknown> {
    if (this.text[this.pos] === '{') this.pos++;
    const out: Record<string, unknown> = {};
    for (;;) {
      this.skipWs();
      let c = this.text[this.pos] ?? '';
      if (c === '' || c === '}') {
        if (c === '}') this.pos++;
        else if (!root) this.fail('unterminated object');
        return out;
      }
      // key
      let key: string;
      this.skipWs(true);
      c = this.text[this.pos] ?? '';
      if (c === '"') key = this.quotedString();
      else {
        const colon = this.text.indexOf(':', this.pos);
        const nl = this.text.indexOf('\n', this.pos);
        if (colon === -1 || (nl !== -1 && nl < colon)) this.fail('expected key');
        key = this.text.slice(this.pos, colon).trim();
        this.pos = colon;
      }
      if (key.length === 0) this.fail('empty key');
      // ':' (hjson requires it)
      this.skipWs(true);
      if (this.text[this.pos] !== ':') this.fail(`expected ':' after key '${key}'`);
      this.pos++;
      this.skipWs(true);
      const value = this.parseValue(root ? 'line' : 'delim');
      out[key] = value;
      // optional comma
      this.skipWs(true);
      if (this.text[this.pos] === ',') this.pos++;
    }
  }

  parseArray(): unknown[] {
    this.pos++; // '['
    const out: unknown[] = [];
    for (;;) {
      this.skipWs();
      const c = this.text[this.pos] ?? '';
      if (c === '' ) this.fail('unterminated array');
      if (c === ']') { this.pos++; return out; }
      out.push(this.parseValue('delim'));
      this.skipWs(true);
      if (this.text[this.pos] === ',') this.pos++;
    }
  }
}

/** Parses HJSON text into a JS value. */
export function parseHjson(text: string): unknown {
  const parser = new HjsonParser(text);
  return parser.parseObject(true);
}

/**
 * Parses + validates a manifest object (ModMeta.fromJson + cleanup()).
 * Every ModMeta field is filled (parseFullModMeta); throws ModLoadException
 * when `name` is missing.
 */
export function parseManifest(raw: Record<string, unknown>): ModManifest {
  const meta = parseFullModMeta(raw);
  if (meta.name.length === 0) {
    throw new ModLoadException("Invalid file: No mod.json found. (manifest has no 'name')");
  }
  return meta;
}

/** ModMeta.shortDescription (Mods.java L1406-1408). */
export function shortDescription(manifest: ModManifest): string {
  const max = 90; // Java maxModSubtitleLength
  const source = manifest.subtitle != null
    ? manifest.subtitle
    : (manifest.description == null || manifest.description.length > max ? '' : manifest.description);
  return source.length > max ? `${source.slice(0, max)}...` : source;
}

/**
 * Version.isAtLeast(meta.minGameVersion) equivalent for the port's v159.7
 * base (Java loadMod L1150): "146", "140.1", "159" pass; "160", "200" fail.
 */
export function isSupported(manifest: ModManifest): boolean {
  const min = manifest.minGameVersion;
  if (min === '0' || min.length === 0) return true;
  const parse = (v: string): [number, number] => {
    const [major = '0', minor = '0'] = v.replace(/[^0-9.].*$/, '').split('.');
    return [Number.parseInt(major, 10) || 0, Number.parseInt(minor, 10) || 0];
  };
  const [minMajor, minMinor] = parse(min);
  const [baseMajor, baseMinor] = parse('159.7');
  if (minMajor !== baseMajor) return minMajor < baseMajor;
  return minMinor <= baseMinor;
}

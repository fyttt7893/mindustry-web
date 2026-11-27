/**
 * MLOG logic processor — parser and assembler.
 * Semantic port of Mindustry v159.7:
 *   - mindustry/logic/LParser.java (tokenizer, statement splitting, jump labels, op renames)
 *   - mindustry/logic/LAssembler.java (variable/symbol resolution, number & color literals)
 *   - arc.util.Strings.parseDouble (exact port lives in logic.ts)
 *
 * EXTENSION (documented deviation): `set <dest> = <infix expression>` desugaring. v159.7 mlog has
 * no expression syntax (the logic editor writes plain mlog); this superset — modeled after newer
 * Mindustry versions — accepts `set result = a + b * 2` and compiles it to `op` instructions with
 * standard precedence. Vanilla programs are unaffected unless they relied on a variable literally
 * named "=" (impossible to produce from the official editor). If an expression fails to parse, the
 * line falls back to vanilla statement parsing.
 */
import {
  ConditionOp, LogicOp, LVar, StringBuilder, canParseInt, logicVars, namedColorDoubleBits,
  parseDoubleDefault, parseIntRadix, toDoubleBits, logicOpValueOf,
} from './logic';
import {
  InvalidStatement, JumpStatement, LInstruction, LStatement, LogicIO, OperationStatement,
  SetStatement, LExecutor,
} from './lexecutor';

/** Thrown on invalid mlog source (LParser.error). */
export class LParseException extends Error {
  constructor(message: string) {
    super('Invalid code. ' + message);
    this.name = 'LParseException';
  }
}

const LONG_MIN = -9223372036854775808n;
const LONG_MAX = 9223372036854775807n;

//region ------------------------------------------------------------------ LParser

/** mindustry.logic.LParser. */
export class LParser {
  private static readonly maxJumps = 500;
  /** legacy op name changes. */
  private static readonly opNameChanges = new Map<string, string>([
    ['atan2', 'angle'],
    ['dst', 'len'],
  ]);

  statements: LStatement[] = [];
  private chars: string;
  private pos = 0;
  private line = 0;
  private tok = 0;
  private privileged: boolean;

  private jumps: { jump: JumpStatement; location: string }[] = [];
  private jumpLocations = new Map<string, number>();

  constructor(text: string, privileged: boolean) {
    this.privileged = privileged;
    this.chars = text;
  }

  private comment(): void {
    // read until \n or eof
    while (this.pos < this.chars.length && this.chars.charAt(this.pos++) !== '\n') { /* skip */ }
  }

  error(message: string): never {
    throw new LParseException(message);
  }

  /** Reads a quoted string token; the returned token INCLUDES the quotes. */
  private string(): string {
    const from = this.pos;
    let utflen = 0;

    while (++this.pos < this.chars.length) {
      const c = this.chars.charAt(this.pos);
      if (c === '\n') {
        this.error('Missing closing quote " before end of line.');
      } else if (c === '"') {
        break;
      }

      // See ByteBufferOutput.writeUTF()
      utflen += c !== '\0' && c <= '\u007F' ? 1 : c <= '\u07FF' ? 2 : 3;
    }

    if (this.pos >= this.chars.length || this.chars.charAt(this.pos) !== '"') {
      this.error('Missing closing quote " before end of file.');
    }
    if (utflen > 65535) this.error('String value too long.');

    this.pos++;
    return this.chars.substring(from, this.pos);
  }

  private token(): string {
    const from = this.pos;

    while (this.pos < this.chars.length) {
      const c = this.chars.charAt(this.pos);
      if (c === '\n' || c === ' ' || c === '#' || c === '\t' || c === ';') break;
      this.pos++;
    }

    return this.chars.substring(from, this.pos);
  }

  /** Apply changes after reading a list of tokens. */
  private checkRead(tokens: string[]): void {
    if (tokens[0] === 'op') {
      // legacy name change
      const renamed = LParser.opNameChanges.get(tokens[1]);
      if (renamed !== undefined) tokens[1] = renamed;
    }
  }

  /** Reads the next statement until EOL/EOF. */
  private statement(): void {
    const tokens: string[] = [];
    let expectNext = false;
    this.tok = 0;

    while (this.pos < this.chars.length) {
      const c = this.chars.charAt(this.pos);
      if (this.tok >= 16) this.error('Line too long; may only contain 16 tokens');

      // reached end of line, bail out.
      if (c === '\n' || c === ';') break;

      if (expectNext && c !== ' ' && c !== '#' && c !== '\t') {
        this.error('Expected space after string/token.');
      }

      expectNext = false;

      if (c === '#') {
        this.comment();
        break;
      } else if (c === '"') {
        tokens[this.tok++] = this.string();
        expectNext = true;
      } else if (c !== ' ' && c !== '\t') {
        tokens[this.tok++] = this.token();
        expectNext = true;
      } else {
        this.pos++;
      }
    }

    // only process lines with at least 1 token
    if (this.tok > 0) {
      this.checkRead(tokens);

      // EXTENSION: `set dest = <expression>` desugaring (falls back to vanilla on failure)
      if (this.tok >= 4 && tokens[0] === 'set' && tokens[2] === '=') {
        const generated = tryParseSetExpression(tokens[1], tokens.slice(3, this.tok));
        if (generated != null) {
          for (const g of generated) this.statements.push(g);
          this.line += generated.length;
          return;
        }
      }

      // store jump location, always ends with colon
      if (this.tok === 1 && tokens[0].charAt(tokens[0].length - 1) === ':') {
        if (this.jumpLocations.size >= LParser.maxJumps) {
          this.error(`Too many jump locations. Max jumps: ${LParser.maxJumps}`);
        }
        const label = tokens[0].substring(0, tokens[0].length - 1);
        if (this.jumpLocations.has(label)) {
          this.error(`Jump label already defined: "${label}".`);
        }
        this.jumpLocations.set(label, this.line);
      } else {
        let wasJump = false;
        let jumpLoc: string | null = null;
        // clean up jump position before parsing
        if (tokens[0] === 'jump' && this.tok > 1 && !canParseInt(tokens[1])) {
          wasJump = true;
          jumpLoc = tokens[1];
          tokens[1] = '-1';
        }

        for (let i = 1; i < this.tok; i++) {
          if (tokens[i] === '@configure') tokens[i] = '@config';
          if (tokens[i] === 'configure') tokens[i] = 'config';
        }

        let st: LStatement | null;

        try {
          st = LogicIO.read(tokens, this.tok);
        } catch (_e) {
          // replace invalid statements
          st = new InvalidStatement();
        }

        // discard misplaced privileged instructions
        if (!this.privileged && st != null && st.privileged()) {
          st = new InvalidStatement();
        }

        // store jumps that use labels
        if (st instanceof JumpStatement && wasJump) {
          this.jumps.push({ jump: st, location: jumpLoc as string });
        }

        if (st != null) {
          this.statements.push(st);
        } else {
          // attempt parsing using custom parser if a match is found; this is for mods
          const custom = LAssembler.customParsers.get(tokens[0]);
          if (custom !== undefined) {
            const parsed = custom(tokens);

            if (!this.privileged && parsed != null && parsed.privileged()) {
              this.statements.push(new InvalidStatement());
            } else if (parsed != null) {
              this.statements.push(parsed);
            } else {
              this.statements.push(new InvalidStatement());
            }
          } else {
            // unparseable statement
            this.statements.push(new InvalidStatement());
          }
        }
        this.line++;
      }
    }
  }

  parse(): LStatement[] {
    this.jumps.length = 0;
    this.jumpLocations.clear();

    while (this.pos < this.chars.length && this.line < LExecutor.maxInstructions) {
      switch (this.chars.charAt(this.pos)) {
        case '\n':
        case ';':
        case ' ':
          this.pos++; // skip newlines and spaces
          break;
        case '\r':
          this.pos += 2; // skip the newline after the \r
          break;
        default:
          this.statement();
          break;
      }
    }

    // load destination indices
    for (const i of this.jumps) {
      const loc = this.jumpLocations.get(i.location);
      if (loc === undefined) {
        this.error(`Undefined jump location: "${i.location}". Make sure the jump label exists and is typed correctly.`);
      }
      i.jump.destIndex = loc;
    }

    return this.statements;
  }
}

//endregion

//region ------------------------------------------------------------------ LAssembler

/** "Compiles" a sequence of statements into instructions. */
export class LAssembler {
  /** Custom statement parsers for mods (keyword → factory). */
  static customParsers = new Map<string, (tokens: string[]) => LStatement | null>();

  private static readonly invalidNumNegative = LONG_MIN;
  private static readonly invalidNumPositive = LONG_MAX;

  privileged = false;
  /** Maps names to variable (insertion ordered). */
  vars = new Map<string, LVar>();
  /** All instructions to be executed. */
  instructions: LInstruction[] = [];

  constructor() {
    // instruction counter
    this.putVar('@counter').isobj = false;
    // currently controlled unit
    this.putConst('@unit', null);
    // reference to self
    this.putConst('@this', null);
  }

  static assemble(data: string, privileged: boolean): LAssembler {
    const asm = new LAssembler();
    const st = LAssembler.read(data, privileged);

    asm.privileged = privileged;

    asm.instructions = st.map((l) => l.build(asm)).filter((l): l is LInstruction => l != null);
    return asm;
  }

  static write(statements: LStatement[]): string {
    const out = new StringBuilder();
    for (const s of statements) {
      s.write(out);
      out.append('\n');
    }

    return out.toString();
  }

  /** Parses a sequence of statements from a string. */
  static read(text: string | null, privileged: boolean): LStatement[] {
    // don't waste time parsing null/empty text
    if (text == null || text.length === 0) return [];
    return new LParser(text, privileged).parse();
  }

  /** @return a variable by name. This may be a constant variable referring to a number or object. */
  var(symbol: string): LVar {
    const constVar = logicVars.get(symbol, this.privileged);
    if (constVar != null) return constVar;

    symbol = symbol.trim();

    // string case
    if (symbol.length > 0 && symbol.charAt(0) === '"' && symbol.charAt(symbol.length - 1) === '"') {
      return this.putConst('___' + symbol, symbol.substring(1, symbol.length - 1).replace(/\\n/g, '\n'));
    }

    // remove spaces for non-strings
    symbol = symbol.replace(/ /g, '_');

    // use a positive invalid number if number might be negative, else use a negative invalid number
    const value = this.parseDouble(symbol);

    if (Number.isNaN(value)) {
      return this.putVar(symbol);
    } else {
      const v = Number.isFinite(value) ? value : 0.0;
      // this creates a hidden const variable with the specified value
      return this.putConst('___' + v, v);
    }
  }

  parseDouble(symbol: string): number {
    // parse hex/binary syntax
    if (symbol.startsWith('0b')) return this.parseLong(false, symbol, 2, 2);
    if (symbol.startsWith('+0b')) return this.parseLong(false, symbol, 2, 3);
    if (symbol.startsWith('-0b')) return this.parseLong(true, symbol, 2, 3);
    if (symbol.startsWith('0x')) return this.parseLong(false, symbol, 16, 2);
    if (symbol.startsWith('+0x')) return this.parseLong(false, symbol, 16, 3);
    if (symbol.startsWith('-0x')) return this.parseLong(true, symbol, 16, 3);
    if (symbol.startsWith('%[') && symbol.endsWith(']') && symbol.length > 3) return this.parseNamedColor(symbol);
    if (symbol.startsWith('%') && (symbol.length === 7 || symbol.length === 9)) return this.parseColor(symbol);

    return parseDoubleDefault(symbol, NaN);
  }

  private parseLong(negative: boolean, s: string, radix: number, start: number): number {
    const usedInvalidNum = negative ? LAssembler.invalidNumPositive : LAssembler.invalidNumNegative;
    const l = parseLongRadixLocal(s, radix, start, s.length, usedInvalidNum);
    if (l === usedInvalidNum) return NaN;
    return negative ? Number(-l) : Number(l);
  }

  parseColor(symbol: string): number {
    const r = parseIntRadix(symbol, 16, 0, 1, 3);
    const g = parseIntRadix(symbol, 16, 0, 3, 5);
    const b = parseIntRadix(symbol, 16, 0, 5, 7);
    const a = symbol.length === 9 ? parseIntRadix(symbol, 16, 0, 7, 9) : 255;

    return toDoubleBits(r, g, b, a);
  }

  parseNamedColor(symbol: string): number {
    return namedColorDoubleBits(symbol.substring(2, symbol.length - 1));
  }

  /** Adds a constant value by name. */
  putConst(name: string, value: unknown): LVar {
    const v = this.putVar(name);
    if (typeof value === 'number') {
      v.isobj = false;
      v.numval = value;
      v.objval = null;
    } else {
      v.isobj = true;
      v.objval = value;
    }
    v.constant = true;
    return v;
  }

  /** Registers a variable name mapping. */
  putVar(name: string): LVar {
    const existing = this.vars.get(name);
    if (existing != null) {
      return existing;
    } else {
      // variables are null objects by default
      const v = new LVar(name);
      v.isobj = true;
      this.vars.set(name, v);
      return v;
    }
  }

  getVar(name: string): LVar | null {
    return this.vars.get(name) ?? null;
  }
}

/** Strings.parseLong with bigint sentinel (module-local to avoid extra exports). */
function parseLongRadixLocal(s: string, radix: number, start: number, end: number, defaultValue: bigint): bigint {
  let i = start;
  const len = end - start;
  if (len <= 0) return defaultValue;
  let negative = false;
  const firstChar = s.charAt(i);
  if (firstChar < '0') {
    if (firstChar === '-') negative = true;
    else if (firstChar !== '+') return defaultValue;
    if (len === 1) return defaultValue;
    ++i;
  }
  let result = 0n;
  const limit = negative ? LONG_MIN : -LONG_MAX;
  const multmin = limit / BigInt(radix);
  for (; i < end;) {
    const code = s.charCodeAt(i++);
    let digit = -1;
    if (code >= 48 && code <= 57) digit = code - 48;
    else if (code >= 97 && code <= 122) digit = code - 97 + 10;
    else if (code >= 65 && code <= 90) digit = code - 65 + 10;
    if (digit < 0 || digit >= radix) return defaultValue;
    if (result < multmin) return defaultValue;
    result *= BigInt(radix);
    if (result < limit + BigInt(digit)) return defaultValue;
    result -= BigInt(digit);
  }
  return negative ? result : -result;
}

//endregion

//region ------------------------------------------------------------------ expression desugaring (EXTENSION)

interface ExprToken {
  kind: 'atom' | 'op' | 'lparen' | 'rparen' | 'comma';
  text: string;
}

/** Splits an expression source string into atoms/operators (strings kept whole). */
function tokenizeExpression(src: string): ExprToken[] {
  const out: ExprToken[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src.charAt(i);
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '"') {
      // string literal — include quotes
      let j = i + 1;
      while (j < n && src.charAt(j) !== '"' && src.charAt(j) !== '\n') j++;
      if (j >= n || src.charAt(j) !== '"') throw new Error('missing closing quote');
      out.push({ kind: 'atom', text: src.substring(i, j + 1) });
      i = j + 1;
      continue;
    }
    if (c === '(') { out.push({ kind: 'lparen', text: c }); i++; continue; }
    if (c === ')') { out.push({ kind: 'rparen', text: c }); i++; continue; }
    if (c === ',') { out.push({ kind: 'comma', text: c }); i++; continue; }
    // multi-char operators (longest first)
    const three = src.substring(i, i + 3);
    if (three === '>>>' || three === '===') { out.push({ kind: 'op', text: three }); i += 3; continue; }
    const two = src.substring(i, i + 2);
    if (two === '<=' || two === '>=' || two === '==' || two === '!=' || two === '&&' || two === '||' ||
      two === '<<' || two === '>>' || two === '//') { out.push({ kind: 'op', text: two }); i += 2; continue; }
    if ('+-*/%^<>!'.includes(c)) { out.push({ kind: 'op', text: c }); i++; continue; }
    // atoms: numbers (incl. hex/binary/floats), colors (%rgb / %[name]), @constants, identifiers
    if (c === '%' && src.charAt(i + 1) === '[') {
      let j = i + 2;
      while (j < n && src.charAt(j) !== ']') j++;
      if (j >= n) throw new Error('missing ] in color');
      out.push({ kind: 'atom', text: src.substring(i, j + 1) });
      i = j + 1;
      continue;
    }
    if (/[0-9.%@A-Za-z_π]/.test(c)) {
      let j = i;
      while (j < n && /[0-9.%xXbBa-fA-FeE+-_@.]/.test(src.charAt(j))) {
        // '+'/'-' only valid inside exponent — stop if not
        if ((src.charAt(j) === '+' || src.charAt(j) === '-') &&
          !/[eE]/.test(src.charAt(j - 1) ?? '')) break;
        j++;
      }
      if (j === i) throw new Error('unexpected character: ' + c);
      out.push({ kind: 'atom', text: src.substring(i, j) });
      i = j;
      continue;
    }
    throw new Error('unexpected character: ' + c);
  }
  return out;
}

interface BinOpInfo {
  op: LogicOp;
  prec: number;
  rightAssoc?: boolean;
}

const binOps = new Map<string, BinOpInfo>([
  ['&&', { op: LogicOp.land, prec: 2 }],
  ['and', { op: LogicOp.land, prec: 2 }],
  ['===', { op: LogicOp.strictEqual, prec: 3 }],
  ['==', { op: LogicOp.equal, prec: 3 }],
  ['!=', { op: LogicOp.notEqual, prec: 3 }],
  ['<', { op: LogicOp.lessThan, prec: 4 }],
  ['<=', { op: LogicOp.lessThanEq, prec: 4 }],
  ['>', { op: LogicOp.greaterThan, prec: 4 }],
  ['>=', { op: LogicOp.greaterThanEq, prec: 4 }],
  ['<<', { op: LogicOp.shl, prec: 5 }],
  ['>>', { op: LogicOp.shr, prec: 5 }],
  ['>>>', { op: LogicOp.ushr, prec: 5 }],
  ['+', { op: LogicOp.add, prec: 6 }],
  ['-', { op: LogicOp.sub, prec: 6 }],
  ['*', { op: LogicOp.mul, prec: 7 }],
  ['/', { op: LogicOp.div, prec: 7 }],
  ['//', { op: LogicOp.idiv, prec: 7 }],
  ['%', { op: LogicOp.mod, prec: 7 }],
  ['%%', { op: LogicOp.emod, prec: 7 }],
  ['^', { op: LogicOp.pow, prec: 8, rightAssoc: true }],
]);

/** mlog has no logical-or op; a || b desugars to ((a==0) and (b==0)) != 1. */
const lorOps = new Set(['||', 'or']);

/** Generates the statement list for `set dest = expr`, or null if not an expression. */
function tryParseSetExpression(dest: string, exprTokens: string[]): LStatement[] | null {
  try {
    const src = exprTokens.join(' ');
    const toks = tokenizeExpression(src);
    if (toks.length === 0) return null;

    const gen = new ExprGenerator();
    const result = gen.parse(toks);
    if (result == null) return null;

    const st = new SetStatement();
    st.to = dest;
    st.from = result;
    gen.out.push(st);
    return gen.out;
  } catch (_e) {
    return null; // fall back to vanilla parsing
  }
}

class ExprGenerator {
  out: LStatement[] = [];
  private n = 0;
  private pos = 0;

  private peek(): ExprToken | null {
    return this.pos < this.tokens.length ? this.tokens[this.pos] : null;
  }

  private next(): ExprToken | null {
    return this.pos < this.tokens.length ? this.tokens[this.pos++] : null;
  }

  private tmp(): string {
    return `___e${this.n++}`;
  }

  private emitOp(op: LogicOp, a: string, b: string, dest: string): void {
    const st = new OperationStatement();
    st.op = op;
    st.a = a;
    st.b = b;
    st.dest = dest;
    this.out.push(st);
  }

  parse(tokens: ExprToken[]): string | null {
    this.tokens = tokens;
    this.pos = 0;
    const result = this.parseBinary(0);
    if (this.pos !== tokens.length) return null; // trailing junk
    return result;
  }

  private parseBinary(minPrec: number): string | null {
    let lhs = this.parseUnary();
    if (lhs == null) return null;

    for (;;) {
      const t = this.peek();
      if (t == null || t.kind !== 'op') break;
      if (lorOps.has(t.text)) {
        // logical or desugar (no direct mlog op)
        this.pos++;
        const rhs = this.parseBinary(2); // || binds loosest
        if (rhs == null) return null;
        const l0 = this.tmp();
        this.emitOp(LogicOp.equal, lhs, '0', l0);
        const r0 = this.tmp();
        this.emitOp(LogicOp.equal, rhs, '0', r0);
        const both = this.tmp();
        this.emitOp(LogicOp.land, l0, r0, both);
        const res = this.tmp();
        this.emitOp(LogicOp.notEqual, both, '1', res);
        lhs = res;
        continue;
      }
      const info = binOps.get(t.text);
      if (info == null || info.prec < minPrec) break;
      this.pos++;
      const rhs = this.parseBinary(info.rightAssoc ? info.prec : info.prec + 1);
      if (rhs == null) return null;

      const dest = this.tmp();
      this.emitOp(info.op, lhs, rhs, dest);
      lhs = dest;
    }
    return lhs;
  }

  private parseUnary(): string | null {
    const t = this.peek();
    if (t != null && t.kind === 'op') {
      if (t.text === '-') {
        this.pos++;
        // math convention: -x^2 == -(x^2), but -x*3 == (-x)*3 → operand includes `^` (prec 8) only
        const operand = this.parseBinary(8);
        if (operand == null) return null;
        if (/^([0-9]|0[xXbB])/.test(operand)) return '-' + operand; // negative literal
        const dest = this.tmp();
        this.emitOp(LogicOp.sub, '0', operand, dest);
        return dest;
      }
      if (t.text === '+') {
        this.pos++;
        return this.parseBinary(8);
      }
      if (t.text === '!') {
        this.pos++;
        const operand = this.parseBinary(8);
        if (operand == null) return null;
        const dest = this.tmp();
        this.emitOp(LogicOp.equal, operand, '0', dest);
        return dest;
      }
      return null; // binary operator in unary position
    }
    // keyword unary ops
    if (t != null && t.kind === 'atom' && (t.text === 'not' || t.text === 'flip')) {
      this.pos++;
      const operand = this.parseBinary(8);
      if (operand == null) return null;
      const dest = this.tmp();
      const st = new OperationStatement();
      st.op = LogicOp.not;
      st.a = operand;
      st.b = '0';
      st.dest = dest;
      this.out.push(st);
      return dest;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): string | null {
    const t = this.next();
    if (t == null) return null;

    if (t.kind === 'lparen') {
      const inner = this.parseBinary(0);
      if (inner == null) return null;
      const close = this.next();
      if (close == null || close.kind !== 'rparen') return null;
      return inner;
    }

    if (t.kind !== 'atom') return null;

    // function call: name(args)
    const next = this.peek();
    if (next != null && next.kind === 'lparen' && !t.text.startsWith('@') && !t.text.startsWith('"') &&
      !/^[0-9]/.test(t.text) && !t.text.startsWith('%')) {
      const op = logicOpValueOf(t.text);
      if (op == null) return null;
      this.pos++; // consume '('
      const args: string[] = [];
      const first = this.parseBinary(0);
      if (first == null) return null;
      args.push(first);
      while (this.peek()?.kind === 'comma') {
        this.pos++;
        const arg = this.parseBinary(0);
        if (arg == null) return null;
        args.push(arg);
      }
      const close = this.next();
      if (close == null || close.kind !== 'rparen') return null;

      const dest = this.tmp();
      const st = new OperationStatement();
      st.op = op;
      if (op.unary) {
        st.a = args[0];
        st.b = '0';
      } else {
        if (args.length < 2) return null;
        st.a = args[0];
        st.b = args[1];
      }
      st.dest = dest;
      this.out.push(st);
      return dest;
    }

    return t.text;
  }

  private tokens: ExprToken[] = [];
}

//endregion

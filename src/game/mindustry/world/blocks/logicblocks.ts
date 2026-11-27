/**
 * logicblocks.ts — behavior classes for logic blocks (W3-N).
 * Java sources: world/blocks/logic/{LogicBlock,LogicDisplay,MemoryBlock,
 * MessageBlock,SwitchBlock}.java
 *
 * The processor runs the LExecutor from logic/{lparser,lexecutor}.ts — the
 * updateTile accumulator loop, link management, updateCode and link naming
 * are ported 1:1. Displays keep a command queue (LongQueue) that the
 * renderer wave replays into a frame buffer.
 *
 * Save format: EXACT Java LogicBlock format — the config (code + links) is a
 * zlib-compressed blob (version byte 1 + int codeLen + code + int linkCount +
 * per link UTF name + short x/y), written as int length + bytes. Decompression
 * uses the pure-TS sync inflater in arc/util/inflate.ts.
 */
import { Reads, Writes, ByteBuf, readUTFBytes, writeUTFBytes } from '@/game/arc/util/io';
import { inflateSync, deflateStoredSync } from '@/game/arc/util/inflate';

/** Java LogicBlock.compress: zlib(version byte 1 + int codeLen + code + int linkCount + links). */
function compressLogicConfig(code: string, links: { name: string; x: number; y: number }[]): Uint8Array {
  const codeBytes = new TextEncoder().encode(code);
  const inner = new ByteBuf(64);
  inner.writeByte(1); // config format version
  inner.writeInt(codeBytes.length);
  inner.writeBytes(codeBytes);
  inner.writeInt(links.length);
  for (const l of links) {
    writeUTFBytes(inner, l.name);
    inner.writeShort(l.x);
    inner.writeShort(l.y);
  }
  return deflateStoredSync(inner.bytes);
}

/** Java LogicBlock.readCompressed inverse. */
function decompressLogicConfig(bytes: Uint8Array): { code: string; links: { name: string; x: number; y: number }[] } {
  const data = inflateSync(bytes);
  const buf = new ByteBuf(data.length);
  buf.writeBytes(data);
  buf.length = data.length;
  const version = buf.readByte();
  const codeLen = buf.readInt();
  const codeBytes = buf.readBytes(codeLen);
  const code = new TextDecoder().decode(codeBytes);
  const links: { name: string; x: number; y: number }[] = [];
  if (version >= 1) {
    const n = buf.readInt();
    for (let i = 0; i < n; i++) {
      const name = readUTFBytes(buf);
      const x = buf.readShort();
      const y = buf.readShort();
      links.push({ name, x, y });
    }
  }
  return { code, links };
}
import { Draw } from '@/game/arc/graphics/batch';
import { Vars } from '@/game/mindustry/core/vars';
import { Building } from '../building';
import type { Block } from '../block';
import { world } from '../world';
import { LExecutor } from '../../logic/lexecutor';
import type { LogicBuildLike } from '../../logic/lexecutor';
import { LAssembler } from '../../logic/lparser';
import { LongSeq, StringBuilder } from '../../logic/logic';
import type { LVar } from '../../logic/logic';
import type { BuildingLike } from '../../logic/logic';
import { canDraw, findRegion, st, BehaviorBuild } from './behavior-bridge';
import { Point2 } from '../tile';

const tilesize = Vars.tilesize;

// ===========================================================================
// stats
// ===========================================================================

export interface LogicBlockStats {
  instructionsPerTick?: number;
  maxInstructionsPerTick?: number;
  /** privileged (world processors) */
  privileged?: boolean;
  range?: number;
}

export interface LogicDisplayStats {
  displaySize?: number;
  scaleFactor?: number;
}

export interface MemoryBlockStats {
  memoryCapacity?: number;
}

export interface MessageBlockStats {
  maxTextLength?: number;
}

// ===========================================================================
// LogicBlock link (Java LogicLink)
// ===========================================================================

export class LogicLink {
  x: number;
  y: number;
  name: string;
  valid = false;
  lastBuild: Building | null = null;
  logicVar: LVar | null = null;

  constructor(x: number, y: number, name: string, valid: boolean) {
    this.x = x;
    this.y = y;
    this.name = name;
    this.valid = valid;
  }

  trySet(_executor: LExecutor, value: Building | null): void {
    if (this.logicVar !== null) {
      this.logicVar.objval = value;
      this.logicVar.isobj = value != null;
    }
  }
}

// ===========================================================================
// LogicBlock (micro/logic/hyper/world processor)
// ===========================================================================

export class LogicBuild extends BehaviorBuild {
  code = '';
  executor = new LExecutor();
  accumulator = 0;
  links: LogicLink[] = [];
  linkMap: Map<string, number> | null = null;
  checkedDuplicates = false;
  /** dynamic only for privileged processors */
  ipt = 1;
  tag: string | null = null;
  iconTag = '';
  linksVar: LVar | null = null;

  /** Block of code to run after load. */
  loadBlock: (() => void) | null = null;

  get instructionsPerTick(): number {
    return st<LogicBlockStats>(this.block).instructionsPerTick ?? 1;
  }

  get maxInstructionsPerTick(): number {
    return st<LogicBlockStats>(this.block).maxInstructionsPerTick ?? 40;
  }

  get logicRange(): number {
    return st<LogicBlockStats>(this.block).range ?? 8 * 10;
  }

  get privilegedBlock(): boolean {
    return st<LogicBlockStats>(this.block).privileged === true;
  }

  created(): void {
    this.executor.privileged = this.privilegedBlock;
    this.syncBuildView();
  }

  /** LExecutor.build adapter (LogicBuildLike over this). */
  readonly buildView: LogicBuildLike = {
    ipt: 1,
    block: { maxInstructionsPerTick: 40, instructionsPerTick: 1 },
    validLink: (b: BuildingLike) => this.validLink(b as unknown as Building),
  };

  private syncBuildView(): void {
    this.buildView.ipt = this.ipt;
    this.buildView.block.instructionsPerTick = this.instructionsPerTick;
    this.buildView.block.maxInstructionsPerTick = this.maxInstructionsPerTick;
    this.executor.build = this.buildView;
  }

  /** Java getLinkName(block). */
  getLinkName(block: Block): string {
    // strip trailing "-processor"/"-block" segments? Java: block.name + "1"
    return block.name.replace(/-/g, '_') + '1';
  }

  findLinkName(block: Block): string {
    const bname = this.getLinkName(block);
    const taken = new Set<number>();
    let max = 1;

    for (const others of this.links) {
      if (others.name.startsWith(bname)) {
        const num = others.name.substring(bname.length);
        const val = parseInt(num, 10);
        if (!Number.isNaN(val)) {
          taken.add(val);
          max = Math.max(val, max);
        }
      }
    }

    let outnum = 0;
    for (let i = 1; i < max + 2; i++) {
      if (!taken.has(i)) {
        outnum = i;
        break;
      }
    }

    return bname + outnum;
  }

  updateCode(str: string | null, keep = false): void {
    this.linkMap = null;
    if (str === null) return;
    this.code = str;

    try {
      // create assembler to store extra variables
      const asm = LAssembler.assemble(str, this.privilegedBlock);

      // store connections
      for (const link of this.links) {
        link.valid = this.validLink(world.build(link.x, link.y));
        if (link.valid) {
          link.logicVar = asm.putConst(link.name, world.build(link.x, link.y));
        }
      }

      // store link objects
      this.executor.links = this.links.filter((l) => l.valid).map((l) => world.build(l.x, l.y)) as unknown as LExecutor['links'];
      this.executor.linkIds.clear();
      for (const link of this.links) {
        if (link.valid) {
          const build = world.build(link.x, link.y);
          if (build != null) this.executor.linkIds.add(build.id);
        }
      }

      this.linksVar = asm.putConst('@links', this.executor.links.length);
      asm.putConst('@ipt', this.instructionsPerTick);

      let oldUnit: unknown = null;

      if (keep && this.executor.unit !== null) {
        oldUnit = this.executor.unit.objval;
        // store any older variables
        for (const v of this.executor.vars) {
          if (!v.constant) {
            const dest = asm.getVar(v.name);
            if (dest != null && !dest.constant) {
              dest.set(v);
            }
          }
        }
      }

      const thisVar = asm.getVar('@this');
      if (thisVar != null) thisVar.setconst(this);
      asm.putConst('@thisx', this.x / tilesize);
      asm.putConst('@thisy', this.y / tilesize);

      this.executor.build = this.buildView;
      this.executor.load(asm);
      if (this.executor.unit !== null) {
        this.executor.unit.objval = oldUnit;
        this.executor.unit.isobj = true;
      }
    } catch (_e) {
      // handle malformed code and replace it with nothing
      this.code = '';
      this.executor.load(LAssembler.assemble('', this.privilegedBlock));
    }
  }

  removeFromProximity(): void {
    super.removeFromProximity();

    for (const link of this.executor.links as unknown as Building[]) {
      if (link != null && !link.enabled && link.lastDisabler === (this as never)) {
        link.enabled = true;
      }
    }
  }

  validLink(other: Building | null): boolean {
    return (
      other != null &&
      other.isValid() &&
      (this.privilegedBlock ||
        (!st<LogicBlockStats>(other.block).privileged && other.team === this.team && other.within(this.x, this.y, this.logicRange + (other.block!.size * tilesize) / 2)))
    );
  }

  /** config with a link position (Integer). */
  configuredLink(pos: number): void {
    const lbuild = world.build(pos);
    // if there is no valid link in the first place, nobody cares
    if (!this.validLink(lbuild)) return;
    const x = lbuild!.tileX, y = lbuild!.tileY;
    const oldSize = this.links.length;

    this.links = this.links.filter((l) => world.build(l.x, l.y) !== lbuild);

    if (oldSize > this.links.length) {
      // re-enable the target when unlinking
      if (lbuild!.block!.autoResetEnabled && lbuild!.lastDisabler === this) {
        lbuild!.enabled = true;
      }
    } else {
      this.links.push(new LogicLink(x, y, this.findLinkName(lbuild!.block!), true));
    }

    this.updateCode(this.code, true);
  }

  updateLinks(): void {
    if (this.linksVar === null) return;

    const valids = this.links.filter((l) => l.valid).length;
    this.executor.links = this.links.filter((l) => l.valid).map((l) => world.build(l.x, l.y)) as unknown as LExecutor['links'];
    this.executor.linkIds.clear();

    for (const link of this.links) {
      if (link.valid) {
        const build = world.build(link.x, link.y);
        if (build != null) this.executor.linkIds.add(build.id);
      }
    }

    this.linksVar.numval = valids;
  }

  updateTile(): void {
    this.checkReadCode();

    this.executor.team = this.team;

    if (!this.checkedDuplicates) {
      this.checkedDuplicates = true;
      const removal = new Set<number>();
      const removeLinks: LogicLink[] = [];
      for (const link of this.links) {
        const build = world.build(link.x, link.y);
        if (build != null) {
          if (removal.has(build.id)) {
            removeLinks.push(link);
          } else {
            removal.add(build.id);
          }
        }
      }
      this.links = this.links.filter((l) => !removeLinks.includes(l));
    }

    // check for previously invalid links to add after configuration
    let changed = false;
    let updates = true;

    while (updates) {
      updates = false;

      for (let i = 0; i < this.links.length; i++) {
        const l = this.links[i];

        const cur = world.build(l.x, l.y);

        const valid = this.validLink(cur);
        const lastBlock = l.lastBuild === null ? null : l.lastBuild.block;
        if (l.lastBuild === null) l.lastBuild = cur;
        if (valid !== l.valid || l.lastBuild !== cur) {
          l.lastBuild = cur;
          changed = true;
          l.valid = valid;

          l.trySet(this.executor, null); // always clear old variable, it may get a new name

          if (valid) {
            if (lastBlock !== null && cur != null && cur.block !== lastBlock) {
              // name was reassigned because block type changed
              l.logicVar = null;
              l.name = this.findLinkName(cur.block!);
            }

            // remove redundant links
            this.links = this.links.filter((o) => {
              const remove = world.build(o.x, o.y) === cur && o !== l;
              if (remove) o.trySet(this.executor, null);
              return !remove;
            });

            // set the newly assigned building value
            l.trySet(this.executor, cur);

            updates = true;
            break;
          }
        }
      }
    }

    if (changed) {
      this.updateLinks();
    }

    if (!this.privilegedBlock) {
      this.ipt = this.instructionsPerTick;
    }

    if (this.enabled && this.executor.initialized()) {
      if (this.accumulator > 5 * this.ipt) this.accumulator = 5 * this.ipt;

      while (this.accumulator >= 1) {
        this.executor.runOnce();
        if (this.executor.yield) {
          this.executor.yield = false;
          break;
        }
        this.accumulator--;
      }

      this.accumulator += this.edelta() * this.ipt;
    }
  }

  checkReadCode(): void {
    if (this.loadBlock !== null) {
      this.loadBlock();
      this.loadBlock = null;
    }
  }

  /** logic `read` from this processor's variables. */
  readLogic(position: LVar, output: LVar): void {
    if (position.isobj && typeof position.objval === 'string') {
      const ret = this.executor.optionalVarByName(position.objval);
      if (ret === null) {
        output.setobj(this.optionalLink(position.objval));
        return;
      }
      if (output.constant) return;
      output.set(ret);
    } else {
      const index = position.numi();
      output.setobj(index >= 0 && index < this.executor.links.length ? (this.executor.links as unknown as Building[])[index] : null);
    }
  }

  readable(_exec: unknown): boolean {
    return this.isValid() && (this.executor.privileged || this.team === this.executor.team);
  }

  /** logic `write` to this processor's variables. */
  writeLogic(position: LVar, value: LVar): void {
    if (position.isobj && typeof position.objval === 'string') {
      const at = this.executor.optionalVarByName(position.objval);
      if (at === null || at.constant) return;
      at.set(value);
    }
  }

  writable(exec: unknown): boolean {
    return this.readable(exec);
  }

  optionalLink(name: string): Building | null {
    if (name == null || name.length === 0) return null;
    // quick check the name can even be a link
    const ch = name.charAt(name.length - 1);
    if (ch < '0' || ch > '9') return null;

    if (this.linkMap === null) {
      this.linkMap = new Map();
      for (let i = 0; i < this.links.length; i++) {
        this.linkMap.set(this.links[i].name, i);
      }
    }
    const index = this.linkMap.get(name);
    return index !== undefined && index >= 0 && index < this.links.length && this.links[index].valid ? this.links[index].lastBuild : null;
  }

  config(): { code: string; links: { x: number; y: number; name: string }[] } {
    return {
      code: this.code,
      links: this.links.map((l) => ({ x: l.x - this.tileX, y: l.y - this.tileY, name: l.name })),
    };
  }

  /** Apply config from UI/logic: string code (or {code, links} object). */
  applyConfig(value: unknown): void {
    if (typeof value === 'string') {
      this.updateCode(value);
    } else if (value != null && typeof value === 'object' && 'code' in (value as Record<string, unknown>)) {
      const v = value as { code: string; links?: { x: number; y: number; name: string }[] };
      if (v.links != null) {
        this.links = v.links.map((l) => new LogicLink(l.x + this.tileX, l.y + this.tileY, l.name, false));
      }
      this.updateCode(v.code);
    }
  }

  /** save view */
  write(write: Writes): void;
  /** logic view (`write` instruction on this processor) */
  write(position: LVar, value: LVar): void;
  write(a: Writes | LVar, b?: LVar): void {
    if (a instanceof Writes) {
      // Java LogicBlock.LogicBuild.write: zlib-compressed config blob
      const compressed = compressLogicConfig(this.code, this.links);
      a.i(compressed.length);
      a.bytes(compressed);
      return;
    }
    if (a != null && b != null) this.writeLogic(a, b);
  }

  /** save view */
  read(read: Reads, revision: number): void;
  /** logic view (`read` instruction on this processor) */
  read(position: LVar, output: LVar): void;
  read(a: Reads | LVar, b?: number | LVar): void {
    if (a instanceof Reads) {
      const revision = typeof b === 'number' ? b : 0;
      if (revision >= 1) {
        // Java: int len + zlib bytes (version 1 config blob)
        const len = a.i();
        const bytes = a.bytes(len);
        const { code, links } = decompressLogicConfig(bytes);
        this.code = code;
        this.links = links.map((l) => new LogicLink(l.x, l.y, l.name, false));
      } else {
        this.code = a.str();
        const amount = a.s();
        this.links = [];
        for (let i = 0; i < amount; i++) {
          const name = a.str();
          const x = a.s();
          const y = a.s();
          this.links.push(new LogicLink(x, y, name, false));
        }
      }
      this.loadBlock = () => this.updateCode(this.code);
      return;
    }
    if (a != null && b != null) this.readLogic(a, b as LVar);
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }
}

/** Config handler: processor code (string or {code, links}). */
export function logicConfig(build: Building, value: unknown): void {
  (build as LogicBuild).applyConfig(value);
}

/** Config handler: processor link position (Integer). */
export function logicLinkConfig(build: Building, value: unknown): void {
  (build as LogicBuild).configuredLink(value as number);
}

// ===========================================================================
// LogicDisplay
// ===========================================================================

/** Java LogicDisplayBuild.LongQueue — FIFO of packed draw commands. */
export class LongQueue {
  items: number[] = [];

  get size(): number {
    return this.items.length / 2;
  }

  addLast(v: bigint): void {
    this.items.push(Number(BigInt.asUintN(32, v)), Number(BigInt.asUintN(32, v >> 32n)));
  }

  removeFirst(): bigint {
    const lo = BigInt(this.items.shift() ?? 0);
    const hi = BigInt(this.items.shift() ?? 0);
    return (hi << 32n) | lo;
  }

  isEmpty(): boolean {
    return this.items.length === 0;
  }

  clear(): void {
    this.items.length = 0;
  }
}

export class LogicDisplayBuild extends BehaviorBuild {
  rootDisplay: LogicDisplayBuild = this;
  commands = new LongQueue();
  operations = 0;
  index = -1;

  get displaySize(): number {
    return st<LogicDisplayStats>(this.block).displaySize ?? 64;
  }

  flushCommands(graphicsBuffer: LongSeq): void {
    const added = Math.min(graphicsBuffer.size, LExecutor.maxDisplayBuffer - this.commands.size);

    for (let i = 0; i < added; i++) {
      this.commands.addLast(graphicsBuffer.getLong(i));
    }

    this.operations++;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    // buffer playback is the renderer wave's job (it owns the frame buffer)
  }
}

// ===========================================================================
// MemoryBlock
// ===========================================================================

export class MemoryBuild extends BehaviorBuild {
  private mem: number[] | null = null;

  static memoryCapacityOf(block: Block): number {
    return st<MemoryBlockStats>(block).memoryCapacity ?? 64;
  }

  memoryCapacity(): number {
    return st<MemoryBlockStats>(this.block).memoryCapacity ?? 64;
  }

  get memory(): number[] {
    if (this.mem === null) this.mem = new Array(this.memoryCapacity()).fill(0);
    return this.mem;
  }

  canPickup(): boolean {
    // massive byte size means picking up causes sync issues
    return false;
  }

  readable(_exec: unknown): boolean {
    return this.isValid();
  }

  /** logic view (`read` instruction). */
  readLogic(position: LVar, output: LVar): void {
    const address = position.numi();
    // return NaN when out of bounds (instead of 0)
    output.setnum(address < 0 || address >= this.memory.length ? NaN : this.memory[address]);
  }

  /** save view. */
  read(read: Reads, revision: number): void;
  /** logic view. */
  read(position: LVar, output: LVar): void;
  read(a: Reads | LVar, b?: number | LVar): void {
    if (a instanceof Reads) {
      const amount = a.i();
      this.mem = new Array(this.memoryCapacity()).fill(0);
      for (let i = 0; i < amount; i++) {
        const val = a.d();
        if (i < this.memory.length) this.memory[i] = val;
      }
      return;
    }
    if (a != null && b != null) this.readLogic(a, b as LVar);
  }

  writable(exec: unknown): boolean {
    return this.readable(exec);
  }

  /** logic view (`write` instruction). */
  writeLogic(position: LVar, value: LVar): void {
    const address = position.numi();
    if (address < 0 || address >= this.memory.length) return;
    this.memory[address] = value.num();
  }

  /** save view. */
  write(write: Writes): void;
  /** logic view. */
  write(position: LVar, value: LVar): void;
  write(a: Writes | LVar, b?: LVar): void {
    if (a instanceof Writes) {
      a.i(this.memory.length);
      for (const v of this.memory) {
        a.d(v);
      }
      return;
    }
    if (a != null && b != null) this.writeLogic(a, b);
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }
}

// ===========================================================================
// MessageBlock
// ===========================================================================

export class MessageBuild extends BehaviorBuild {
  message = new StringBuilder();

  get maxTextLength(): number {
    return st<MessageBlockStats>(this.block).maxTextLength ?? 220;
  }

  readable(_exec: unknown): boolean {
    return this.isValid();
  }

  /** logic view (`read` instruction). */
  readLogic(position: LVar, output: LVar): void {
    const address = position.numi();
    output.setnum(address < 0 || address >= this.message.length ? NaN : this.message.charAt(address).charCodeAt(0));
  }

  /** save view. */
  read(read: Reads, revision: number): void;
  /** logic view. */
  read(position: LVar, output: LVar): void;
  read(a: Reads | LVar, b?: number | LVar): void {
    if (a instanceof Reads) {
      this.message.setLength(0);
      this.message.append(a.str());
      return;
    }
    if (a != null && b != null) this.readLogic(a, b as LVar);
  }

  handleString(value: unknown): void {
    this.message.setLength(0);
    this.message.append(String(value));
  }

  config(): string {
    return this.message.toString();
  }

  write(write: Writes): void {
    write.str(this.message.toString());
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }
}

/** Config handler: message text. */
export function messageConfig(build: Building, value: unknown): void {
  (build as MessageBuild).handleString(value);
}

// ===========================================================================
// SwitchBlock
// ===========================================================================

export class SwitchBuild extends BehaviorBuild {
  configTapped(): boolean {
    this.configure(!this.enabled);
    return false;
  }

  config(): boolean {
    return this.enabled;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    if (this.enabled) {
      const on = findRegion(`${this.block.name}-on`);
      if (on !== null) Draw.rect(on, this.x, this.y);
    }
  }

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    write.bool(this.enabled);
  }

  read(read: Reads, revision: number): void {
    if (revision === 1) {
      this.enabled = read.bool();
    }
  }
}

/** Config handler: switch state. */
export function switchConfig(build: Building, value: unknown): void {
  build.enabled = value === true;
}

/** re-export Point2 (config typing) */
export type { Point2 as LogicPoint2 };

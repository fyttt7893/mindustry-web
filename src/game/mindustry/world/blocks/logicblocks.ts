/**
 * logicblocks.ts — behavior classes for logic blocks (W3-N; W10-A4a runtime).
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
 * per link UTF name + short x/y), written as int length + bytes, followed by
 * the variable pool, ipt (privileged), tag/iconTag, wait timers and the
 * accumulator (LogicBlock.java L785-917). Decompression uses the pure-TS
 * sync inflater in arc/util/inflate.ts. W10-A4a wired the LExecutor to the
 * real game via logic/env-binding.ts (tickLogicEnv in updateTile).
 */
import { Reads, Writes, ByteBuf, readUTFBytes, writeUTFBytes } from '@/game/arc/util/io';
import { inflateSync, deflateStoredSync } from '@/game/arc/util/inflate';
import { Mathf } from '@/game/arc/util/math';
import { state } from '@/game/mindustry/core/state';
import { readObjectBoxed, readString, writeString } from '@/game/mindustry/io/typeio';
import { Content } from '@/game/mindustry/core/content';
import { Team } from '@/game/mindustry/core/teams';
import { Groups } from '@/game/mindustry/entities/groups';
import { tickLogicEnv } from '@/game/mindustry/logic/env-binding';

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
import { LExecutor, WaitI } from '../../logic/lexecutor';
import type { LogicBuildLike } from '../../logic/lexecutor';
import { LAssembler } from '../../logic/lparser';
import { LongSeq, StringBuilder } from '../../logic/logic';
import type { LVar } from '../../logic/logic';
import type { BuildingLike } from '../../logic/logic';
import { canDraw, findRegion, st, BehaviorBuild } from './behavior-bridge';
// W27-C5: MindustryX game-rule read-gate (mdtx-domain helper).
import { logicDisplayNoBorderActive } from '@/game/mods/mdtx/gamerules';
import { Point2 } from '../tile';
import type { Tile } from '../tile';

const tilesize = Vars.tilesize;

// Java LogicBlock constants (LogicBlock.java L36-39).
const maxByteLen = 1024 * 100;
const maxLinks = 6000;
export const maxLogicNameLength = 32;
/** Java LogicBlock.maxCompressedLen — the editor rejects longer programs. */
export const maxCompressedLen = 16_000;

/** arc Strings.canParseFloat (used by getLinkName, LogicBlock.java L128). */
function canParseFloatLocal(s: string): boolean {
  const t = s.trim();
  if (t.length === 0) return false;
  return !Number.isNaN(Number(t));
}

/** Port Unit duck-type (no instanceof import — unit.ts pulls heavy deps):
 *  a Unit has a numeric entity `id` and a UnitType `type` object, but no
 *  `block` (that's a Building). Java writes it as case 17 (TypeIO.java
 *  L112-114: `object instanceof Unit u`). */
function isUnitLike(v: object): boolean {
  return typeof (v as { id?: unknown }).id === 'number' &&
    (v as { type?: unknown }).type != null && typeof (v as { type?: unknown }).type === 'object' &&
    !('block' in v);
}

/**
 * Java-exact TypeIO.writeObject for logic variable values (TypeIO.java
 * L50-153 — the cases an LVar can hold). File-local because the shared
 * writeObject() (io/typeio.ts) writes JS numbers as legacy int(1)/float(3)
 * cases, while Java always boxes LVar.numval as Double → case 11 + 8-byte
 * double (TypeIO.java L87-89; verified against onset.msav: `@counter` is
 * stored as byte 0x0B + 8 zero bytes). It also cannot write Units (no
 * `__unitRef` marker is ever set), which would throw on `spawn` results.
 * Unknown objects degrade to case 0 (null) like Java's Seq/Bullet branch
 * (TypeIO.java L150-151) instead of throwing.
 */
function writeLogicVarValue(a: Writes, value: unknown): void {
  if (value == null) {
    a.b(0); // Java: null (TypeIO.java L50-52)
  } else if (typeof value === 'number') {
    a.b(11); // Java: Double (TypeIO.java L87-89)
    a.d(value);
  } else if (typeof value === 'string') {
    a.b(4); // Java: String (TypeIO.java L54-56)
    writeString(a, value);
  } else if (value instanceof Content) {
    a.b(5); // Java: Content (TypeIO.java L57-60)
    a.b(value.contentType);
    a.s(value.id);
  } else if (typeof value === 'boolean') {
    a.b(10); // Java: Boolean (TypeIO.java L84-86)
    a.bool(value);
  } else if (typeof value === 'object' && typeof (value as Building).pos === 'function' && 'tile' in value) {
    a.b(12); // Java: Building (TypeIO.java L90-92)
    a.i((value as Building).pos());
  } else if (typeof value === 'object' && isUnitLike(value)) {
    a.b(17); // Java: Unit (TypeIO.java L112-114)
    a.i((value as { id: number }).id);
  } else if (value instanceof Team) {
    a.b(20); // Java: Team (TypeIO.java L131-133)
    a.b(value.id);
  } else {
    a.b(0); // Java: unknown / Seq / Bullet → null (TypeIO.java L150-151)
  }
}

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

  /** Java getLinkName(block) — LogicBlock.java L123-135: split on '-', drop a
   *  trailing 'large' or numeric segment ("core-bastion" → "bastion"). */
  getLinkName(block: Block): string {
    let name = block.name;
    if (name.includes('-')) {
      const split = name.split('-');
      // filter out 'large' at the end of block names
      if (split.length >= 2 && (split[split.length - 1] === 'large' || canParseFloatLocal(split[split.length - 1]))) {
        name = split[split.length - 2];
      } else {
        name = split[split.length - 1];
      }
    }
    return name;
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

  updateCode(str: string | null, keep = false, assemble?: (asm: LAssembler) => void): void {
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

      // inject any extra variables (save-load var restore, Java L415-421)
      if (assemble != null) {
        assemble(asm);

        if (oldUnit == null && asm.getVar('@unit') != null) {
          const unitVar = asm.getVar('@unit') as unknown as { objval: unknown };
          const u = unitVar.objval as { type?: unknown; isValid?: unknown } | null;
          // Java: objval instanceof Unit
          if (u != null && u.type != null && typeof u.isValid === 'function') {
            oldUnit = unitVar.objval;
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
    // Java LogicBlock.java L731-733:
    //   other != null && other.isValid() && (privileged || (!other.block.privileged
    //     && other.team == team && other.within(this, range + other.block.size*tilesize/2f)))
    //     && !(privileged && !state.rules.worldProcessorPlayerLink && other.team == state.rules.defaultTeam)
    //     && !(other instanceof ConstructBuild)
    return (
      other != null &&
      other.isValid() &&
      (this.privilegedBlock ||
        (!st<LogicBlockStats>(other.block).privileged && other.team === this.team && other.within(this.x, this.y, this.logicRange + (other.block!.size * tilesize) / 2))) &&
      !(this.privilegedBlock && !state.rules.worldProcessorPlayerLink && other.team === state.rules.defaultTeam) &&
      !other.block!.name.startsWith('construct')
    );
  }

  /** Java accessible() — LogicBlock.java L114-116: privileged processors are
   *  only editable in the editor / playtest / allowEditWorldProcessors. */
  accessible(): boolean {
    return !this.privilegedBlock || state.rules.editor || state.playtestingMap != null || state.rules.allowEditWorldProcessors;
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
    // W10-A4a: per-tick global logic env update (Java: Logic.update →
    // logicVars.update(), core/Logic.java L538) — runs once per game tick
    // before the first processor executes.
    tickLogicEnv();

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

    // Java LogicBlock.java L558: disabled world processors halt execution but
    // keep accumulating (the accumulator update below is inside the same
    // `if` in Java — matching that exactly).
    if (state.rules.disableWorldProcessors && this.privilegedBlock) return;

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

      // Do not move in front of the loop, otherwise the curTime accumulated
      // in WaitI may get out of sync with the accumulator increase (Java L572).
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

  /** Java config() — LogicBlock.java L648-651: compressed code + RELATIVE
   *  connections (links relative to this tile). */
  config(): Uint8Array {
    return compressLogicConfig(this.code, this.relativeConnections());
  }

  /** Java relativeConnections() — LogicBlock.java L653-662. */
  relativeConnections(): { name: string; x: number; y: number }[] {
    return this.links.map((l) => ({ x: l.x - this.tileX, y: l.y - this.tileY, name: l.name }));
  }

  /** Java readCompressed — LogicBlock.java L279-329: inflate, read code +
   *  links (resolving stale names), then updateCode immediately. */
  readCompressed(data: Uint8Array, relative: boolean): void {
    try {
      const inflated = inflateSync(data);
      const buf = new ByteBuf(inflated.length);
      buf.writeBytes(inflated);
      buf.length = inflated.length;
      const version = buf.readByte();

      const bytelen = buf.readInt();
      if (bytelen > maxByteLen) throw new Error(`Malformed logic data! Length: ${bytelen}`);
      const bytes = buf.readBytes(bytelen);
      const code = new TextDecoder().decode(bytes);

      this.links = [];

      const total = Math.min(buf.readInt(), maxLinks);

      if (version === 0) {
        // old version just had links, ignore those
        for (let i = 0; i < total; i++) buf.readInt();
      } else {
        const usedBuildings = new Set<number>();
        for (let i = 0; i < total; i++) {
          const name = readUTFBytes(buf);
          let x = buf.readShort();
          let y = buf.readShort();

          if (relative) {
            x += this.tileX;
            y += this.tileY;
          }

          const build = world.build(x, y);

          if (build != null) {
            if (usedBuildings.has(build.id)) continue;
            usedBuildings.add(build.id);
            const bestName = this.getLinkName(build.block!);
            if (!name.startsWith(bestName)) {
              this.links.push(new LogicLink(x, y, this.findLinkName(build.block!), false));
              continue;
            }
          }

          this.links.push(new LogicLink(x, y, name, false));
        }
      }

      this.updateCode(code);
    } catch (_e) {
      // invalid logic doesn't matter here (Java L326-328)
    }
  }

  /** Apply config from UI/logic. Java handlers (LogicBlock.java L65-106):
   *  byte[] → readCompressed(data, true); String → tag (privileged only);
   *  Character → iconTag; Integer → link toggle (configuredLink). The
   *  {code, links} object form is the port's map-import extension. */
  applyConfig(value: unknown): void {
    if (value instanceof Uint8Array) {
      this.readCompressed(value, true);
    } else if (typeof value === 'string') {
      // Java: privileged processors take the tag through the String config
      if (this.privilegedBlock && value.length < maxLogicNameLength) {
        this.tag = value;
      } else if (!this.privilegedBlock) {
        // port extension: plain-code string config (used before the editor
        // dialog wrote compressed configs)
        this.updateCode(value);
      }
    } else if (typeof value === 'number' && Number.isInteger(value)) {
      this.configuredLink(value);
    } else if (value != null && typeof value === 'object' && 'code' in (value as Record<string, unknown>)) {
      const v = value as { code: string; links?: { x: number; y: number; name: string }[] };
      if (v.links != null) {
        this.links = v.links.map((l) => new LogicLink(l.x + this.tileX, l.y + this.tileY, l.name, false));
      }
      this.updateCode(v.code);
    }
  }

  /** save view — Java LogicBlock.LogicBuild.write (LogicBlock.java L785-844). */
  write(write: Writes): void;
  /** logic view (`write` instruction on this processor) */
  write(position: LVar, value: LVar): void;
  write(a: Writes | LVar, b?: LVar): void {
    if (a instanceof Writes) {
      // zlib-compressed config blob (code + links)
      const compressed = compressLogicConfig(this.code, this.links);
      a.i(compressed.length);
      a.bytes(compressed);

      const writeUnit = this.executor.unit !== null && this.executor.unit.objval != null;

      // only write non-null values; constants cannot be contained in executor.vars
      let count = 0;
      for (const v of this.executor.vars) {
        if (!(v.isobj && v.objval == null)) count++;
      }
      if (writeUnit) count++;

      a.i(count);

      // the unit is technically a constant that isn't the variable pool, so
      // write that separately
      if (writeUnit) {
        a.str('@unit');
        writeLogicVarValue(a, this.executor.unit!.objval);
      }

      for (const v of this.executor.vars) {
        // null is the default variable value, so waste no time serializing it
        if (v.isobj && v.objval == null) continue;

        a.str(v.name);
        writeLogicVarValue(a, v.isobj ? v.objval : v.numval);
      }

      // no memory
      a.i(0);

      if (this.privilegedBlock) {
        a.s(Mathf.clamp(this.ipt, 1, this.maxInstructionsPerTick));
      }

      writeString(a, this.tag);
      a.s(this.iconTag.length === 0 ? 0 : this.iconTag.charCodeAt(0));

      const waitIndices: number[] = [];
      const waitValues: number[] = [];
      for (let i = 0; i < this.executor.instructions.length; i++) {
        const inst = this.executor.instructions[i];
        if (inst instanceof WaitI) {
          waitValues.push(inst.curTime);
          waitIndices.push(i);
        }
      }

      a.s(waitIndices.length);
      for (let i = 0; i < waitIndices.length; i++) {
        a.s(waitIndices[i]);
        a.f(waitValues[i]);
      }

      a.f(this.accumulator);
      return;
    }
    if (a != null && b != null) this.writeLogic(a, b);
  }

  /** save view — Java LogicBlock.LogicBuild.read (LogicBlock.java L859-946). */
  read(read: Reads, revision: number): void;
  /** logic view (`read` instruction on this processor) */
  read(position: LVar, output: LVar): void;
  read(a: Reads | LVar, b?: number | LVar): void {
    if (a instanceof Reads) {
      const revision = typeof b === 'number' ? b : 0;

      if (revision >= 1) {
        // int len + zlib bytes (version 1 config blob)
        const compl = a.i();
        const bytes = a.bytes(compl);
        this.readCompressed(bytes, false);
      } else {
        this.code = a.str();
        this.links = [];
        const total = a.s();
        for (let i = 0; i < total; i++) {
          a.i(); // old link position, ignored
        }
      }

      // variables need to be temporarily stored in an array until they can
      // be applied once the asm is loaded
      const varcount = a.i();
      const names = new Array<string>(varcount);
      const values = new Array<unknown>(varcount);

      for (let i = 0; i < varcount; i++) {
        names[i] = a.str();
        values[i] = readObjectBoxed(a, true);
      }

      const memory = a.i();
      // skip memory, it isn't used anymore
      if (memory > 0) a.bytes(memory * 8);

      if (this.privilegedBlock && revision >= 2) {
        this.ipt = Mathf.clamp(a.s(), 1, this.maxInstructionsPerTick);
      }

      if (revision >= 3) {
        this.tag = readString(a);
        const icon = a.s() & 0xffff; // read.us()
        this.iconTag = icon === 0 ? '' : String.fromCharCode(icon);
      }

      const waitIndices: number[] = [];
      const waitValues: number[] = [];

      // read wait times into a list for processing once the asm is loaded
      if (revision >= 4) {
        const waits = a.s() & 0xffff; // read.us()
        for (let i = 0; i < waits; i++) {
          waitIndices.push(a.s() & 0xffff);
          waitValues.push(a.f());
        }
        this.accumulator = a.f();
      }

      const code = this.code;
      this.loadBlock = () => this.updateCode(code, false, (asm) => {
        // load up the variables that were stored (Java L921-935)
        for (let i = 0; i < varcount; i++) {
          const v = asm.getVar(names[i]);
          if (v != null && (!v.constant || v.name === '@unit')) {
            let value = unboxRef(values[i]);

            if (typeof value === 'number') {
              v.numval = value;
              v.isobj = false;
            } else {
              v.objval = value;
              v.isobj = true;
            }
          }
        }

        // wait times can only be applied once the instructions are loaded
        for (let i = 0; i < waitIndices.length; i++) {
          const waitIndex = waitIndices[i];
          if (waitIndex >= 0 && waitIndex < asm.instructions.length && asm.instructions[waitIndex] instanceof WaitI) {
            (asm.instructions[waitIndex] as WaitI).curTime = waitValues[i];
          }
        }
      });
      return;
    }
    if (a != null && b != null) this.readLogic(a, b as LVar);
  }

  /** Java afterReadAll → checkReadCode (LogicBlock.java L854-856). */
  afterReadAll(): void {
    this.checkReadCode();
  }

  /** Java version() — LogicBlock.java L780-782. */
  version(): number {
    return 4;
  }

  /** Java shouldShowConfigure — LogicBlock.java L736-738. */
  shouldShowConfigure(_player: unknown): boolean {
    return this.accessible();
  }

  /** Java onConfigureBuildTapped — LogicBlock.java L765-777: tapping another
   *  building while this processor is selected toggles a link to it. (Needs
   *  the inputhandler tileTapped hook — see the W10-A4a report.) */
  onConfigureBuildTapped(other: Building): boolean {
    if (this === other || !this.accessible()) {
      this.deselect();
      return false;
    }

    if (this.validLink(other)) {
      this.configure(other.pos());
      return false;
    }

    return super.onConfigureBuildTapped(other);
  }

  /** Java showEditDialog — LogicBlock.java L745-762. The opener is installed
   *  by ui/dialogs-logic.ts (setLogicEditorOpener) to avoid a world→ui
   *  import; before that it falls back to nothing. */
  showEditDialog(forceEditor = false): void {
    if (logicEditorOpener != null) {
      logicEditorOpener(this, forceEditor);
    }
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }
}

/** Config handler: processor compressed config / code (Java byte[] handler,
 *  LogicBlock.java L65-69 — rejected when !accessible()). */
export function logicConfig(build: Building, value: unknown): void {
  const b = build as LogicBuild;
  if (!b.accessible()) return;
  b.applyConfig(value);
}

/** Config handler: processor link position (Integer; Java L85-106). */
export function logicLinkConfig(build: Building, value: unknown): void {
  const b = build as LogicBuild;
  if (!b.accessible()) return;
  b.configuredLink(value as number);
}

/** Config handler: world-processor display name tag (Java String handler,
 *  LogicBlock.java L71-77 — privileged only, max 32 chars). */
export function logicTagConfig(build: Building, value: unknown): void {
  const b = build as LogicBuild;
  if (!b.accessible() || !b.privilegedBlock) return;
  if (typeof value === 'string' && value.length < maxLogicNameLength) {
    b.tag = value;
  }
}

/** Config handler: world-processor icon tag (Java Character handler,
 *  LogicBlock.java L79-83 — privileged only). */
export function logicIconConfig(build: Building, value: unknown): void {
  const b = build as LogicBuild;
  if (!b.accessible() || !b.privilegedBlock) return;
  if (typeof value === 'string') {
    b.iconTag = value;
  }
}

/** Java LogicBlock.compress(code, links) — LogicBlock.java L137-166. Exported
 *  for the logic editor dialog (ui/dialogs-logic.ts) so it can apply edited
 *  code through the exact same compressed-config path as Java's
 *  LogicBuild.showEditDialog consumer (LogicBlock.java L749-762). */
export function compressProcessorConfig(code: string, links: { name: string; x: number; y: number }[]): Uint8Array {
  return compressLogicConfig(code, links);
}

/** Editor-dialog opener — installed by ui/dialogs-logic.ts at load. */
export let logicEditorOpener: ((build: LogicBuild, forceEditor?: boolean) => void) | null = null;
/** Installs the logic editor dialog (ui/dialogs-logic.ts). */
export function setLogicEditorOpener(opener: (build: LogicBuild, forceEditor?: boolean) => void): void {
  logicEditorOpener = opener;
}

/** TypeIO Boxed unbox — BuildingBox/UnitBox resolve after the map is loaded
 *  (TypeIO.java L1305-1330; Java LogicBuild.read L925). */
function unboxRef(value: unknown): unknown {
  if (value != null && typeof value === 'object' && '__buildingBox' in (value as Record<string, unknown>)) {
    return world.build((value as { pos: number }).pos);
  }
  // Java TypeIO.UnitBox.unbox() → Groups.unit.getByID(id) (TypeIO.java
  // L1336-1343); readObjectBoxed returns `{id}` for boxed units, and Groups
  // is a linear-scan registry in this port.
  if (value != null && typeof value === 'object' && 'id' in (value as Record<string, unknown>)) {
    const id = (value as { id: unknown }).id;
    if (typeof id === 'number') {
      return Groups.unit.all.find((u) => u.id === id) ?? null;
    }
  }
  return value;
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
    // W27-C5 (MindustryX patch 0016, LogicDisplay.java L101-103):
    // `if(!RenderExt.logicDisplayNoBorder) super.draw();` — the block body
    // sprite (the outer frame) is skipped when the RenderExt.java L81
    // `block.logicDisplayNoBorder` pref is on, so the display renders with
    // no outer frame line. Upstream then draws the content buffer rect
    // enlarged by +16px to cover the frame area — the port's display buffer
    // playback is not ported yet (logicblocks.ts header: "the renderer wave
    // replays into a frame buffer"; documented gap W8-I3), so with the pref
    // on nothing else draws here (same as the upstream no-border corner with
    // renderer.drawDisplays off: an invisible body). TileableLogicDisplay
    // inherits this draw through the shared LogicDisplayBuild attach
    // (apply.ts L729-730: logic-display / large- / tile-logic-display).
    if (!logicDisplayNoBorderActive()) {
      const region = findRegion(this.block.name);
      if (region !== null) Draw.rect(region, this.x, this.y);
    }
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

// ===========================================================================
// Block-level canBreak rules (W16-A9, R9-3)
// ===========================================================================

/**
 * Java LogicBlock.canBreak (LogicBlock.java L118-121) → accessible()
 * (LogicBlock.java L114-116): privileged processors (world-processor) can only
 * be broken in the editor / playtest / with allowEditWorldProcessors.
 */
export function logicCanBreak(this: Block, _tile: Tile): boolean {
  return (
    st<LogicBlockStats>(this).privileged !== true ||
    state.rules.editor ||
    state.playtestingMap != null ||
    state.rules.allowEditWorldProcessors
  );
}

/**
 * Java SwitchBlock.canBreak (SwitchBlock.java L35-38), MemoryBlock.canBreak
 * (MemoryBlock.java L35-38), MessageBlock.canBreak (MessageBlock.java L68-71)
 * → accessible() (no playtestingMap clause — the build-level accessible() of
 * LogicBuild only).
 */
export function logicAccessibleCanBreak(this: Block, _tile: Tile): boolean {
  return (
    st<LogicBlockStats>(this).privileged !== true ||
    state.rules.editor ||
    state.rules.allowEditWorldProcessors
  );
}

/** re-export Point2 (config typing) */
export type { Point2 as LogicPoint2 };

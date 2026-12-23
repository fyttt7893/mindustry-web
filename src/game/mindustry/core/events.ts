/**
 * Event system — port of arc.util.Events (arc/Events.java) +
 * mindustry.game.EventType (v159.7).
 *
 * Listeners are registered by event *class* (constructor) and fired by the
 * runtime class of the event instance, exactly like Java `Events.fire(T)`
 * which dispatches on `type.getClass()`.
 *
 * Java `Events.fire(Enum)` / `Events.run(...)` (Trigger) is exposed as
 * `Events.fireTrigger(...)` / `Events.run(...)` since TypeScript cannot
 * overload on runtime enum-vs-class the way Java does.
 *
 * Entity payload types (Tile, Building, Unit, Bullet, Player, ...) are ported
 * in later waves; here they are permissive structural placeholders
 * (`EntityLike`) so later fully-typed classes assign without casts.
 */
import type { State } from './state';
import type { UnlockableContent } from './content';

// ---------------------------------------------------------------------------
// permissive placeholders for types owned by later waves
// ---------------------------------------------------------------------------

/** Structural stand-in for entity/objects ported in later waves. */
export interface EntityLike {
  x?: number;
  y?: number;
  [key: string]: any;
}

/** mindustry.gen.Tile */
export type TileRef = EntityLike;
/** mindustry.world.tiles WorldBuild / Building */
export type BuildingRef = EntityLike;
/** mindustry.gen.Unit */
export type UnitRef = EntityLike;
/** mindustry.entities.bullet.Bullet */
export type BulletRef = EntityLike;
/** mindustry.gen.Player */
export type PlayerRef = EntityLike;
/** mindustry.gen.Call / NetConnection */
export type NetConnectionRef = EntityLike;
/** mindustry.net.DiscoveryHost */
export type HostRef = EntityLike;
/** mindustry.net.Packets.ConnectPacket */
export type ConnectPacketRef = EntityLike;
/** mindustry.type.Sector */
export type SectorRef = EntityLike;
/** mindustry.Schematic */
export type SchematicRef = EntityLike;
/** mindustry.world.blocks.environment.Floor */
export type FloorRef = EntityLike;
/** mindustry.type.Item */
export type ItemRef = EntityLike;
/** mindustry.graphics.MultiPacker */
export type MultiPackerRef = EntityLike;
/** mindustry.mod.data.DataAsset */
export type DataAssetRef = EntityLike;

// ---------------------------------------------------------------------------
// EventType — ported event classes (v159.7 field-for-field)
// ---------------------------------------------------------------------------

export class WinEvent {}
export class LoseEvent {}
export class ResizeEvent {}
export class MapMakeEvent {}
export class MapPublishEvent {}
export class SaveWriteEvent {}
export class ClientCreateEvent {}
export class ServerLoadEvent {}
export class DisposeEvent {}
export class PlayEvent {}
export class ResetEvent {}
export class HostEvent {}
export class WaveEvent {}
export class TurnEvent {}
/** Called when the player places a line, mobile or desktop. */
export class LineConfirmEvent {}
/** Called when the player opens info for a specific block. */
export class BlockInfoEvent {}
/** Called *after* all content has been initialized. */
export class ContentInitEvent {}
/** Called *after* all mod content has been loaded, but before it has been initialized. */
export class ModContentLoadEvent {}
/** Called when the client game is first loaded. */
export class ClientLoadEvent {}
/** Called after SoundControl registers its music. */
export class MusicRegisterEvent {}
/** Called *after* all the modded files have been added into Vars.tree */
export class FileTreeInitEvent {}

/** Called *after* all content has been added to the atlas, but before its pixmaps are disposed. */
export class AtlasPackEvent {
  constructor(public multiPacker: MultiPackerRef) {}
}

/** Called when a game begins and the world tiles are loaded, just set `generating = false`. Entities are not yet loaded at this stage. */
export class WorldLoadEvent {}
/** Called when the world begin to load, just set `generating = true`. */
export class WorldLoadBeginEvent {}
/** Called when a game begins and the world tiles are initiated. About to update tile proximity and set up physics for the world (Before WorldLoadEvent). */
export class WorldLoadEndEvent {}

/** Called when a save loads custom data patches. The array may be empty. */
export class DataPatchLoadEvent {
  constructor(public assets: DataAssetRef[]) {}
}

export class SaveLoadEvent {
  constructor(public isMap: boolean) {}
}

/** Called when a sector is destroyed by waves when you're not there. */
export class SectorLoseEvent {
  constructor(public sector: SectorRef) {}
}

/** Called when a sector is invaded while you're not there. */
export class SectorInvasionEvent {
  constructor(public sector: SectorRef) {}
}

export class LaunchItemEvent {
  constructor(public stack: { item: string; amount: number }) {}
}

export class SectorLaunchEvent {
  constructor(public sector: SectorRef) {}
}

export class SectorLaunchLoadoutEvent {
  constructor(public sector: SectorRef, public from: SectorRef, public loadout: SchematicRef) {}
}

export class SchematicCreateEvent {
  constructor(public schematic: SchematicRef) {}
}

export class ClientPreConnectEvent {
  constructor(public host: HostRef) {}
}

export class ClientServerConnectEvent {
  constructor(public ip: string, public port: number) {}
}

/** Consider using Menus.registerMenu instead. */
export class MenuOptionChooseEvent {
  constructor(public player: PlayerRef, public menuId: number, public option: number) {}
}

/** Consider using Menus.registerTextInput instead. */
export class TextInputEvent {
  constructor(public player: PlayerRef, public textInputId: number, public text: string | null) {}
}

export class PlayerChatEvent {
  constructor(public player: PlayerRef, public message: string) {}
}

/** Called when the client sends a chat message. This only fires clientside! */
export class ClientChatEvent {
  constructor(public message: string) {}
}

/** Called when a sector is conquered, e.g. a boss or base is defeated. */
export class SectorCaptureEvent {
  constructor(public sector: SectorRef, public initialCapture: boolean) {}
}

/** Called when the player withdraws items from a block. */
export class WithdrawEvent {
  constructor(public tile: BuildingRef, public player: PlayerRef, public item: ItemRef, public amount: number) {}
}

/** Called when a player deposits items to a block. */
export class DepositEvent {
  constructor(public tile: BuildingRef, public player: PlayerRef, public item: ItemRef, public amount: number) {}
}

/** Called when a specific building has its configuration changed. */
export class ConfigEvent {
  constructor(public tile: BuildingRef, public player: PlayerRef | null, public value: unknown) {}
}

/** Called when a player taps any tile. */
export class TapEvent {
  constructor(public player: PlayerRef, public tile: TileRef) {}
}

export class PickupEvent {
  constructor(public carrier: UnitRef, public unit: UnitRef | null, public build: BuildingRef | null) {}
}

export class PayloadDropEvent {
  constructor(public carrier: UnitRef, public unit: UnitRef | null, public build: BuildingRef | null) {}
}

export class UnitControlEvent {
  constructor(public player: PlayerRef, public unit: UnitRef | null) {}
}

export class BuildingCommandEvent {
  constructor(public player: PlayerRef, public building: BuildingRef, public position: { x: number; y: number }) {}
}

export class GameOverEvent {
  constructor(public winner: TeamLike) {}
}

/**
 * Called when a bullet damages a building. May not be called for all damage events!
 * This event is re-used! Never do anything to re-raise this event in the listener.
 */
export class BuildDamageEvent {
  build: BuildingRef | null = null;
  source: BulletRef | null = null;
  set(build: BuildingRef, source: BulletRef): this {
    this.build = build;
    this.source = source;
    return this;
  }
}

/**
 * Called *before* a tile has changed.
 * WARNING! This event is special: its instance is reused! Do not cache or use with a timer.
 */
export class TilePreChangeEvent {
  tile: TileRef | null = null;
  set(tile: TileRef): this {
    this.tile = tile;
    return this;
  }
}

/**
 * Called *after* a tile has changed.
 * WARNING! This event is special: its instance is reused! Do not cache or use with a timer.
 */
export class TileChangeEvent {
  tile: TileRef | null = null;
  set(tile: TileRef): this {
    this.tile = tile;
    return this;
  }
}

/** Called when a tile changes its floor. Do not cache or use with a timer. */
export class TileFloorChangeEvent {
  tile: TileRef | null = null;
  previous: FloorRef | null = null;
  floor: FloorRef | null = null;
  set(tile: TileRef, previous: FloorRef, floor: FloorRef): this {
    this.tile = tile;
    this.previous = previous;
    this.floor = floor;
    return this;
  }
}

/** Called when a tile changes its overlay. Do not cache or use with a timer. */
export class TileOverlayChangeEvent {
  tile: TileRef | null = null;
  previous: FloorRef | null = null;
  overlay: FloorRef | null = null;
  set(tile: TileRef, previous: FloorRef, overlay: FloorRef): this {
    this.tile = tile;
    this.previous = previous;
    this.overlay = overlay;
    return this;
  }
}

/** Called after a building's team changes. Event object is reused, do not nest! */
export class BuildTeamChangeEvent {
  previous: TeamLike | null = null;
  build: BuildingRef | null = null;
  set(previous: TeamLike, build: BuildingRef): this {
    this.build = build;
    this.previous = previous;
    return this;
  }
}

/** Called when a core block is placed/removed or its team is changed. */
export class CoreChangeEvent {
  constructor(public core: BuildingRef) {}
}

export class StateChangeEvent {
  constructor(public from: State, public to: State) {}
}

export class UnlockEvent {
  constructor(public content: UnlockableContent) {}
}

export class ResearchEvent {
  constructor(public content: UnlockableContent) {}
}

/** Called when block building begins by placing down the ConstructBlock. */
export class BlockBuildBeginEvent {
  constructor(public tile: TileRef, public team: TeamLike, public unit: UnitRef | null, public breaking: boolean) {}
}

export class BlockBuildEndEvent {
  constructor(
    public tile: TileRef,
    public unit: UnitRef | null,
    public team: TeamLike,
    public breaking: boolean,
    public config: unknown
  ) {}
}

export class BuildRotateEvent {
  constructor(public build: BuildingRef, public unit: UnitRef | null, public previous: number) {}
}

/** Called when a player or drone begins building something. */
export class BuildSelectEvent {
  constructor(public tile: TileRef, public team: TeamLike, public builder: UnitRef, public breaking: boolean) {}
}

/** Called right before a block is destroyed. The building of the tile in this event cannot be null when this happens. */
export class BlockDestroyEvent {
  constructor(public tile: TileRef) {}
}

/** Called when a neoplasia (or other pressure-based block, from mods) reactor explodes due to pressure. */
export class GeneratorPressureExplodeEvent {
  constructor(public build: BuildingRef) {}
}

/** Called when a building is directly killed by a bullet. May not fire in all circumstances. */
export class BuildingBulletDestroyEvent {
  constructor(public build: BuildingRef | null = null, public bullet: BulletRef | null = null) {}
}

export class UnitDestroyEvent {
  constructor(public unit: UnitRef) {}
}

/** Called when a unit is directly killed by a bullet. May not fire in all circumstances. */
export class UnitBulletDestroyEvent {
  constructor(public unit: UnitRef | null = null, public bullet: BulletRef | null = null) {}
}

/**
 * Called when a unit is hit by a bullet.
 * This event is REUSED, do not nest invocations of it (e.g. damage units in its event handler).
 */
export class UnitDamageEvent {
  unit: UnitRef | null = null;
  bullet: BulletRef | null = null;
  set(unit: UnitRef, bullet: BulletRef): this {
    this.unit = unit;
    this.bullet = bullet;
    return this;
  }
}

export class UnitDrownEvent {
  constructor(public unit: UnitRef) {}
}

/** Called when a unit is created in a reconstructor, factory or other unit. */
export class UnitCreateEvent {
  constructor(public unit: UnitRef, public spawner: BuildingRef | null, public spawnerUnit: UnitRef | null = null) {}
}

/** Called when a unit is spawned by wave. */
export class UnitSpawnEvent {
  constructor(public unit: UnitRef) {}
}

/** Called when a unit is dumped from any payload block. */
export class UnitUnloadEvent {
  constructor(public unit: UnitRef) {}
}

export class UnitChangeEvent {
  constructor(public player: PlayerRef, public unit: UnitRef) {}
}

/** Called when a connection is established to a client. */
export class ConnectionEvent {
  constructor(public connection: NetConnectionRef) {}
}

/** Called when a player sends a connection packet. */
export class ConnectPacketEvent {
  constructor(public connection: NetConnectionRef, public packet: ConnectPacketRef) {}
}

/** Called after player confirmed it has received world data and is ready to play. */
export class PlayerConnectionConfirmed {
  constructor(public player: PlayerRef) {}
}

/** Called after connecting; when a player receives world data and is ready to play. Fired only once, after initial connection. */
export class PlayerJoin {
  constructor(public player: PlayerRef) {}
}

/** Called when a player connects, but has not joined the game yet. */
export class PlayerConnect {
  constructor(public player: PlayerRef) {}
}

/** Called before a player leaves the game. */
export class PlayerLeave {
  constructor(public player: PlayerRef) {}
}

export class PlayerBanEvent {
  constructor(public player: PlayerRef | null, public uuid: string) {}
}

export class PlayerUnbanEvent {
  constructor(public player: PlayerRef | null, public uuid: string) {}
}

export class PlayerIpBanEvent {
  constructor(public ip: string) {}
}

export class PlayerIpUnbanEvent {
  constructor(public ip: string) {}
}

/** AdminAction: mindustry.net.Administration.AdminAction. */
export type AdminAction = 'ban' | 'kick' | 'admin';

export class AdminRequestEvent {
  constructor(public player: PlayerRef, public other: PlayerRef | null, public action: AdminAction) {}
}

/**
 * Structural type for mindustry.game.Team in event payloads (the real Team
 * class from teams.ts is structurally assignable to this; used here to keep
 * this module free of runtime imports).
 */
export interface TeamLike {
  id: number;
  name: string;
  [key: string]: any;
}

// ---------------------------------------------------------------------------
// Trigger — very frequent events fired as enum values (Events.run / fireTrigger)
// ---------------------------------------------------------------------------

/** Events that occur very often (mindustry.game.EventType.Trigger). */
export enum Trigger {
  shock,
  cannotUpgrade,
  openConsole,
  blastFreeze,
  impactPower,
  blastGenerator,
  shockwaveTowerUse,
  forceProjectorBreak,
  thoriumReactorOverheat,
  neoplasmReact,
  fireExtinguish,
  acceleratorUse,
  newGame,
  tutorialComplete,
  flameAmmo,
  resupplyTurret,
  turretCool,
  enablePixelation,
  exclusionDeath,
  suicideBomb,
  openWiki,
  teamCoreDamage,
  socketConfigChanged,
  update,
  beforeGameUpdate,
  afterGameUpdate,
  unitCommandChange,
  unitCommandPosition,
  unitCommandAttack,
  unitCommandBoost,
  importMod,
  draw,
  drawOver,
  preDraw,
  postDraw,
  uiDrawBegin,
  uiDrawEnd,
  universeDrawBegin,
  universeDraw,
  universeDrawEnd,
}

/** Any event instance that can be fired through the bus. */
export type AnyEvent = object;

// ---------------------------------------------------------------------------
// Events — the bus (port of arc.Events)
// ---------------------------------------------------------------------------

/** Constructor type for an event class. */
export type EventConstructor<T> = new (...args: any[]) => T;

type Listener = (e: never) => void;

const events = new Map<unknown, Listener[]>();

export const Events = {
  /** Handle an event by class. */
  on<T>(type: EventConstructor<T>, listener: (e: T) => void): void {
    const list = events.get(type);
    if (list) {
      list.push(listener as Listener);
    } else {
      events.set(type, [listener as Listener]);
    }
  },

  /**
   * Removes a listener. Only use this method if you have the reference to the
   * exact listener object that was used (arc Events.remove).
   */
  remove<T>(type: EventConstructor<T>, listener: (e: T) => void): boolean {
    const list = events.get(type);
    if (!list) return false;
    const idx = list.indexOf(listener as Listener);
    if (idx === -1) return false;
    list.splice(idx, 1);
    return true;
  },

  /** Handle an event by enum trigger or event class, with a no-argument listener (arc Events.run). */
  run(type: Trigger | EventConstructor<unknown>, listener: () => void): void {
    const key: unknown = typeof type === 'function' ? type : Trigger[type as number];
    const list = events.get(key);
    const wrapped = (() => listener()) as Listener;
    if (list) {
      list.push(wrapped);
    } else {
      events.set(key, [wrapped]);
    }
  },

  /** Fires an event instance by its runtime class (arc Events.fire(T type)). */
  fire(event: AnyEvent): void {
    const list = events.get(event.constructor);
    if (list) {
      // iterate over a copy: listeners may add/remove during dispatch
      const items = list.slice();
      for (let i = 0; i < items.length; i++) {
        (items[i] as (e: AnyEvent) => void)(event);
      }
    }
  },

  /** Fires an enum trigger (arc Events.fire(Enum)). */
  fireTrigger(trigger: Trigger): void {
    const key: unknown = Trigger[trigger as number];
    const list = events.get(key);
    if (list) {
      const items = list.slice();
      for (let i = 0; i < items.length; i++) {
        (items[i] as () => void)();
      }
    }
  },

  /** Don't do this. */
  clear(): void {
    events.clear();
  },
};

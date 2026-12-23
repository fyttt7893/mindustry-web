/**
 * InputHandler / DesktopInput — port of mindustry.input.InputHandler +
 * mindustry.input.DesktopInput (v159.7), exposed as the `control` singleton
 * (the mindustry.core.Control input subset used by the UI).
 *
 * SOURCES:
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/input/InputHandler.java
 *     (validPlace/validBreak/tryPlaceBlock/tryBreakBlock, BuildPlan drawing,
 *      line placement, removeSelection, updateLine, command mode basics,
 *      checkConfigTap/tryTapPlayer/canTapPlayer/tryBeginMine/tryStopMine/
 *      canMine/tryRepairDerelict/tryDropItems L1968-2314 — the player tap
 *      dispatch chain of DesktopInput.java L695-740, incl. the mining beam
 *      draw (UnitType.drawMiningBeam) from the overlay pass)
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/input/DesktopInput.java
 *     (camera movement + zoom, pollInputPlayer, rotation, break mode, ESC)
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/world/Build.java
 *     (validPlaceIgnoreUnits / contactsShallows / validBreak)
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/world/blocks/ConstructBlock.java
 *     (construct/deconstruct item accounting — now in world/blocks/buildblock.ts,
 *      W11-A1; this file only drives the player unit's BuilderComp-lite)
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/entities/comp/PlayerComp.java
 *     (player unit respawn) and BuilderComp.java (plan execution)
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/entities/units/BuildPlan.java
 *
 * SIBLING CONTRACT (core/game.ts): this module binds the real ControlApi via
 * `bindControl()` — `control.pickBlock(block)`, `control.selectedBlock()`
 * (returns the Block being placed), `control.isPlacing()`,
 * `control.cancelPlace()` and `control.begin()`. The tapped Building for UI
 * config panels is `control.selectedBuild()` (this file's task contract calls
 * it selectedBlock(); the UI block bar needs the placing Block, so the
 * Building variant is renamed — see final report).
 *
 * DEVIATIONS (documented):
 * - No arc multi-processor input: the Scene stays the sole DOM input
 *   processor; this handler is POLL-based (Core.input state), like
 *   DesktopInput. The mouse wheel is captured with its own canvas listener
 *   (the arc port routes wheel events to the Scene only).
 * - Middle mouse: drag = camera pan, click (no drag) = pick block under
 *   cursor (Java: pick = mouseMiddle; pan = mouseForward/mouseBack buttons).
 * - Build plans are executed through REAL construction sites (W11-A1):
 *   a place/break plan is only a GHOST until the player unit comes within
 *   type.buildRange and the core has ≥1 of every requirement — then
 *   updateBuildPlans opens the ConstructBuild on its tile (Build.beginPlace /
 *   beginBreak → build1..16) and registers the unit as the site's builder
 *   (ONE active site at a time, like BuilderComp's single buildPlan() head;
 *   the site consumes requirements per frame at the sum of its builders'
 *   buildSpeeds — world/blocks/buildblock.ts, 1:1 ConstructBlock accounting).
 *   The old "core builder" that progressed plans without a world site was
 *   removed. The Sounds.loopBuild loop is not ported (no audio loop manager).
 * - In sandbox (infiniteResources) placement/breaking is INSTANT (task
 *   simplification; Java keeps builder latency in sandbox).
 * - ESC is NOT a placement cancel — Java Binding.deselect = mouseRight only
 *   (Binding.java L19; DesktopInput L733-738); ESC is Binding.menu → the pause
 *   menu (Control.java L743-752, owned by hud.ts). The port-only ESC cancel
 *   was removed for 1:1 (W12-A8): in vanilla, ESC while placing opens the
 *   menu and the block STAYS selected behind it.
 * - Schematic PLACEMENT is ported (useSchematic/selectPlans, W10-G17-R2):
 *   the ghosts follow the cursor (DesktopInput L596-599), click stamps them
 *   (flushPlans), scroll rotates (rotatePlans), Z/X flips (flipPlans),
 *   right-click clears (DesktopInput L736-738 — deselect = mouseRight, ESC
 *   is the menu key, see above). Drag-select CREATION of
 *   schematics from the world (DesktopInput selectSchematics L768-788) and
 *   the floating "@schematic.add" save hint are not ported.
 * - Rotation is scroll-only, like Java (Binding.rotate = scroll axis,
 *   Binding.java L27): scroll rotates the ghost / rebuilds the dragged line
 *   (DesktopInput L832-844, first notch locks the line to the drag direction,
 *   L758-765); R (Binding.rotatePlaced) held + scroll quick-rotates the
 *   placed rotate+quickRotate block under the cursor (DesktopInput L894-896
 *   → InputHandler.rotateBlock L686-702) and suppresses zoom (L478-482).
 *   (The port's former R-alone rotate/quick-rotate was a deviation, W12-A8.)
 * - Line placement follows InputHandler.iterateLine: straight lines by
 *   default, L-Ctrl (Binding.diagonalPlacement) for diagonal placement with
 *   A* conveyor pathfinding ("conveyorpathfinding" default on) and
 *   Bresenham no-diagonal lines for everything else; the first scroll notch
 *   during a dragged line locks its rotation (overrideLineRotation).
 * - The mine beam (UnitType.drawMining) is drawn in the overlay pass
 *   (Layer.overlayUI) instead of inside UnitType.draw at
 *   Layer.flyingUnit+0.1: unitrenderer.ts is outside this file's ownership
 *   and the port's batch is pass-ordered, so the beam renders above
 *   units/effects instead of just above flying units (W10-A1).
 */
import { Core } from '@/game/core';
import { KeyCode } from '@/game/arc/input/input';
import { Mathf, Vec2, Rect } from '@/game/arc/util/math'; // W17-A7: Rect — camera.bounds (selectTypedUnits/selectAllUnits)
import { Time } from '@/game/arc/util/time';
import { SystemCursor, cursor as setCursor } from '@/game/arc/graphics/cursor';
import type { Cursor } from '@/game/arc/graphics/cursor';
import { Draw, Lines, Fill } from '@/game/arc/graphics/batch';
import { getSound } from '@/game/arc/audio/audio';
import { lastViewPos } from '@/game/mindustry/io/saveio';
import { logicCutsceneState } from '@/game/mindustry/logic/env-binding'; // W12-R10 D1
import { state } from '@/game/mindustry/core/state';
import { Events, LineConfirmEvent, ResetEvent, BlockBuildBeginEvent, BuildRotateEvent, Trigger, UnitControlEvent, UnitChangeEvent, SaveLoadEvent } from '@/game/mindustry/core/events'; // W17-A7: Trigger.unitCommandChange/Position/Attack; W21-A4: possession events + SaveLoadEvent → checkUnit (Control.java L108-110)
import type { UnitRef } from '@/game/mindustry/core/events'; // W21-A4: UnitChangeEvent fires with a null unit (PlayerComp.java L318)
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';
import { content, ContentType } from '@/game/mindustry/core/content';
import { world, World } from '@/game/mindustry/world/world';
import type { FloorBlock } from '@/game/mindustry/world/tile';
import { Geometry, Point2, Tile } from '@/game/mindustry/world/tile';
import { ConveyorBuild, ConduitBuild, drawAutotilerPlanRegion } from '@/game/mindustry/world/blocks/distribution';
// W17-A4: AutotilerPlan — the structural plan shape getTiling/drawPlanRegion
// need (no import cycle: distribution.ts never imports this module).
import type { AutotilerPlan } from '@/game/mindustry/world/blocks/distribution';
// W11-A1c B2: the line-placement junction pass needs the transport block
// families (Conveyor/Conduit getReplacement — Java Conveyor.java L112-121 /
// Conduit.java L123-131).
import { ConveyorBlock, ConduitBlock, GenericDrill, JunctionBlock, LiquidJunctionBlock, BaseTurretBlock, PowerNodeBlock, BeamNodeBlock, LightBlockDef, ItemBridgeBlock, DirectionBridgeBlock, DuctBridgeBlock, StackConveyorBlock, DuctBlock, FloorBlock as FloorBlockDef, OverlayFloorBlock } from '@/game/mindustry/content/blocks-def'; // W13-R2b D1 + W15-F7 line-mode families + W15-P1 (F8b) floor placement branch
// W11-A1b ConstructBlock (build sites): the plan queue drives REAL world
// construction sites — updateBuildPlans opens one lazily when the player unit
// is in range (Build.beginPlace/beginBreak); the site owns the consumption
// accounting (moved out of this file) and this handler registers the unit as
// its builder (one active site at a time, like BuilderComp's plan head).
import {
  ConstructBuild,
  constructFinish,
  deconstructFinish,
  placeBlockSite,
  deconstructSite,
  flipSiteToDeconstruct,
  flipSiteToConstruct,
  setConstructTapHandler,
} from '@/game/mindustry/world/blocks/buildblock';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Liquids } from '@/game/mindustry/content/liquids';
import { CoreBlockDef } from '@/game/mindustry/content/blocks-def';
import { BuildVisibility } from '@/game/mindustry/world/block';
import type { Block } from '@/game/mindustry/world/block';
import type { Building } from '@/game/mindustry/world/building';
import { UnitTypes } from '@/game/mindustry/content/units';
import type { UnitType } from '@/game/mindustry/content/units';
import { Groups, Angles2 } from '@/game/mindustry/entities/groups';
import type { Unit, BuildPlanView } from '@/game/mindustry/entities/unit';
// W17-A6 (R9-6a/R9-6b): the player unit's BuilderComp surface (Java keeps
// plans ON player.unit(); this port keeps them on the input handler — the
// probe bridges unit.activelyBuilding()/buildPlan() to impl).
import { setPlayerBuilderProbe } from '@/game/mindustry/entities/unit';
import { Fx, Pal } from '@/game/mindustry/entities/effects';
import { Layer } from '@/game/mindustry/graphics/layer';
import { findRegion } from '@/game/mindustry/world/blocks/behavior-bridge';
// W12-A8: the ghost's block.drawPlace call (Java DesktopInput.java L211) —
// Drill/BeamDrill/Pump placement previews (production.ts dispatch, W12-A4);
// production does not import this module, so no cycle.
import { drawBlockPlace, drillDrawPlanConfig } from '@/game/mindustry/world/blocks/production';
import { drawPowerNodePlanConfigTop } from '@/game/mindustry/world/blocks/powerblocks'; // W12-A3c P4
import { Drawf } from '@/game/mindustry/graphics/drawf'; // W12-F1 R6: canonical selected/dashLineDst
import { renderer } from '@/game/mindustry/graphics/renderer';
import { blockConfig, planConfig } from '@/game/mindustry/ui/blockconfig';
import { blockInv } from '@/game/mindustry/ui/blockinv';
// G17 (schematic placement): the tagged .msch config → runtime-value
// converter + the Schematic type. dialogs-schematics already imports
// `control` from this module (runtime-only, callback-deferred — see its
// import note there), so this edge adds no new cycle: inputhandler → ui/ui
// → dialogs-schematics → inputhandler exists either way, and schemConfigValue
// is a hoisted function declaration that is only CALLED at runtime (never at
// module init) — safe in both module evaluation orders.
import { schemConfigValue, createSchematicFromWorld, effectiveMaxSchematicSize } from '@/game/mindustry/ui/dialogs-schematics';
import type { Schematic } from '@/game/mindustry/ui/dialogs-schematics';
import { bindControl } from '@/game/mindustry/core/game';
import { MobileInput } from '@/game/mindustry/input/mobileinput'; // W14-M1: Control.java L371-375 mobile branch
import { chatfrag, minimapfrag } from '@/game/mindustry/ui/hud';
// W23-DR — Java DesktopInput.java L233-234 Tab player list toggle. Static
// import is cycle-safe (dialogs-players' module body reads no inputhandler
// bindings at init; same discipline as the hud edge above).
import { playerlist, playerListNetActive, playerListToggleAllowed } from '@/game/mindustry/ui/dialogs-players';
// (chatfrag/minimapfrag: hud.ts is already in this module's transitive import
// graph via core/game → ui/ui → ui/hud, so these direct imports add no new
// cycle; both are only read at runtime, never at module init.)
import { UI } from '@/game/mindustry/ui/ui';
// W24-1: the Binding.console (F8, Binding.java L107) dispatch that used to
// live here was REMOVED — Java handles this keybind in ConsoleFragment's own
// visible() supplier (ConsoleFragment.java L42-61), which the fragment's
// scene-ROOT attachment (build(), L87-89) keeps polled in EVERY app state.
// The old placement after this module's `if (!state.isGame) return` early
// exit starved the main menu (root cause of the menu F8 deadness). Keeping
// exactly ONE F8 handler per frame, inside ui/console.
import { settings } from '@/game/arc/settings';
import { Color } from '@/game/arc/graphics/color';
import { Interval } from '@/game/mindustry/world/building'; // W21-A4: InputHandler.controlInterval (L86)
import { contentUnlockedNow, placementUnlocked } from '@/game/mindustry/game/research';
import { fogControl } from '@/game/mindustry/game/fogcontrol'; // W14-FOG3 G4: Build.validPlace static-fog term
import { getOrAssignCommandAI, getUnitAI, isUnitCommandable, CommandAI, CommandGroup, UnitCommands, collisionLayer } from '@/game/mindustry/ai'; // W10-C4b-R2 Diff A: command mode → CommandAI (W18-A6: isUnitCommandable — UnitComp.isCommandable)
import type { UnitCommandDef } from '@/game/mindustry/ai'; // W21-A4: PlayerComp.lastCommand (possession)
// W17-A7: drawCommanded ground/flying passes queue at the renderer's static-Z
// boundaries (blockrenderer queueZDraw flushes at Layer.groundUnit / bullet).
import { queueZDraw } from '@/game/mindustry/graphics/blockrenderer';
import type { Teamc } from '@/game/mindustry/ai/aicontroller'; // W12-R4 D9: commandTap attack target (Unit | Building)

const tilesize = Vars.tilesize;

/** Java InputHandler.java L55 — playerSelectRange (desktop; mobile is 17). */
const playerSelectRange = 11;

/** Java PlaceMode (subset used by DesktopInput + the two MobileInput-only
 *  selection modes, MobileInput.java L539/L581/L590). */
export enum PlaceMode {
  none,
  placing,
  breaking,
  /** MobileInput schematic drag-capture (long-press drag in schematic mode). */
  schematicSelect,
  /** MobileInput rubble-rebuild drag (rebuildArea not ported yet). */
  rebuildSelect,
}

// ---------------------------------------------------------------------------
// BuildPlan (mindustry.entities.units.BuildPlan)
// ---------------------------------------------------------------------------

/** A minimal rect (arc Rect equivalent) for placement-bounds math. */
export interface BoundsRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A build plan — either a place plan (block != null) or a break plan. */
export class BuildPlan {
  x: number;
  y: number;
  rotation: number;
  block: Block | null;
  breaking: boolean;
  config: unknown = null;

  /** Java BuildPlan.worldContext (BuildPlan.java): true in gameplay (only the
   * schematic-icon FBO render sets false, Schematics.java L269) — getTiling's
   * checkWorld flag for autotiler ghost blending. W17-A4. */
  worldContext = true;

  /** Last progress (0..1 for place plans; 1..0 for break plans). */
  progress = 0;
  /** Whether construction has started for this plan. */
  initialized = false;
  stuck = false;

  /** Java BuildPlan.animScale (BuildPlan.java L33, default 0): the visual
   *  scale used only for rendering — MobileInput lerps it 0→1 for newly
   *  tapped select plans (the pop-in) and →0 for cancelled ones (the
   *  shrink-out); Block.drawPlan multiplies Draw.scl by it (Block.java
   *  L834-837). W18-A1 item 34. */
  animScale = 0;

  /** ConstructBuild accounting state. */
  acc: number[] = [];
  totalAcc: number[] = [];
  itemsLeft: number[] = [];

  constructor(x: number, y: number, rotation?: number, block?: Block | null, config?: unknown) {
    this.x = x;
    this.y = y;
    if (block !== undefined && block !== null) {
      this.rotation = rotation ?? 0;
      this.block = block;
      this.breaking = false;
      this.config = config ?? null;
    } else {
      // remove plan
      this.rotation = -1;
      const tile = world.tile(x, y);
      this.block = tile !== null ? tile.block : Blocks.air;
      this.breaking = true;
    }
  }

  /** Java BuildPlan.isDone (BuildPlan.java L150-161): a place plan is done
   * when its tile already holds the same block at the same rotation; a break
   * plan when the tile is air/floor. Read by the plan-config fragment's
   * update guard (PlanConfigFragment.java L65). */
  isDone(): boolean {
    const tile = world.tile(this.x, this.y);
    if (tile === null) return true;
    const tblock = tile.block;
    if (this.breaking) {
      return tblock === Blocks.air || tblock === tile.floor;
    }
    return tblock === this.block && (tile.build === null || tile.build.rotation === this.rotation);
  }

  /** Sets up the ConstructBlock-style accounting arrays for the requirements. */
  initAccumulators(): void {
    const reqs = this.block?.requirements ?? [];
    this.acc = new Array<number>(reqs.length).fill(0);
    this.totalAcc = new Array<number>(reqs.length).fill(0);
    // Java: setConstruct fills itemsLeft with the full requirement amounts
    // (ConstructBlock.java L456); setDeconstruct ZERO-initializes it (L472) —
    // the finish-pass refund is `target - itemsLeft`, so break plans must
    // start at 0 or refunds are never paid.
    this.itemsLeft = this.breaking
      ? new Array<number>(reqs.length).fill(0)
      : reqs.map((s) => Math.round(s.amount * state.rules.buildCostMultiplier));
  }

  tile(): Tile | null {
    return world.tile(this.x, this.y);
  }

  /** Java BuildPlan.isRotation (BuildPlan.java L71-75): this plan only rotates
   *  an own-team block of the same type that is already placed (quickRotate
   *  resolves it in placeAt — it needs no resources and no site). */
  isRotation(team: Team): boolean {
    if (this.breaking) return false;
    const tile = this.tile();
    return tile !== null && tile.team() === team && tile.block === this.block &&
      tile.build !== null && tile.build.rotation !== this.rotation;
  }

  /** Java BuildPlan.isDerelictRepair (BuildPlan.java L77-81): this plan
   *  repairs a derelict-team building of the same type (Build.beginPlace
   *  L95-118 — instant, no resources). */
  isDerelictRepair(): boolean {
    if (this.breaking || !state.rules.derelictRepair) return false;
    const tile = this.tile();
    return tile !== null && tile.team() === Team.derelict && tile.block === this.block && tile.build !== null;
  }

  /** Java BuildPlan.bounds (BuildPlan.java L125-131): breaking → a zero-size
   *  rect far away (never overlaps anything); place → the block's CENTERED
   *  footprint rect (Block.bounds — Block.java L1010-1012 uses setCenter;
   *  the port's Block.bounds sets the rect CORNER at the center instead —
   *  a block.ts defect outside this file's ownership, so the Java-exact
   *  centering lives here; see the W11-A1c report for the block.ts patch). */
  bounds(out: BoundsRect): BoundsRect {
    if (this.breaking || this.block === null) {
      out.x = -100;
      out.y = -100;
      out.w = 0;
      out.h = 0;
      return out;
    }
    const s = this.block.size * tilesize;
    out.x = this.x * tilesize + this.block.offset - s / 2;
    out.y = this.y * tilesize + this.block.offset - s / 2;
    out.w = s;
    out.h = s;
    return out;
  }
}

/** Java Block.bounds (Block.java L1010-1012) — centered footprint rect. */
function blockCenterBounds(block: Block, x: number, y: number, out: BoundsRect): BoundsRect {
  const s = block.size * tilesize;
  out.x = x * tilesize + block.offset - s / 2;
  out.y = y * tilesize + block.offset - s / 2;
  out.w = s;
  out.h = s;
  return out;
}

/** Module-level scratch rects (Java Tmp.r1/Tmp.r2 convention). */
const tmpBounds1: BoundsRect = { x: 0, y: 0, w: 0, h: 0 };
const tmpBounds2: BoundsRect = { x: 0, y: 0, w: 0, h: 0 };

/**
 * Java Build.java L262: `type.bounds(tile.x, tile.y, Tmp.r1).grow(0.01f)
 * .contains(check.block.bounds(check.centerX(), check.centerY(), Tmp.r2))` —
 * arc Rect.grow(0.01) expands 0.005 per side and Rect.contains(Rect) is
 * STRICT (open interval on all four edges: both of the other rect's edges
 * must lie strictly inside this one).
 */
function boundsGrowContains(type: Block, x: number, y: number, check: Tile): boolean {
  const a = blockCenterBounds(type, x, y, tmpBounds1);
  const b = blockCenterBounds(check.block, check.centerX(), check.centerY(), tmpBounds2);
  const g = 0.005; // grow(0.01) — 0.005 per side
  return (
    b.x > a.x - g && b.x < a.x + a.w + g &&
    b.x + b.w > a.x - g && b.x + b.w < a.x + a.w + g &&
    b.y > a.y - g && b.y < a.y + a.h + g &&
    b.y + b.h > a.y - g && b.y + b.h < a.y + a.h + g
  );
}

/** A point on the placement line with its rotation. */
type LinePoint = {
  x: number;
  y: number;
  rotation: number;
};

/**
 * Payload-block control-select surface (world/blocks/payloads.ts builds). The
 * base Building declares canControlSelect but not onControlSelect, so the
 * input-side hook duck-types the pickup method.
 */
type PayloadControlBuild = Building & { onControlSelect(player: Unit): void };

// ---------------------------------------------------------------------------
// InputHandler + DesktopInput
// ---------------------------------------------------------------------------

/** PlayerComp.deathDelay — ticks before respawn. */
const deathDelay = 60;

class InputHandlerImpl {
  /** The block currently selected for placement (Java `block`). */
  block: Block | null = null;
  /** Current rotation for placement. */
  rotation = 1;
  /** Whether building plans are being processed (Binding.pauseBuilding). */
  isBuilding = true;
  /** DesktopInput mode. */
  mode: PlaceMode = PlaceMode.none;

  /** Player build plans (Java player.unit().plans). */
  plans: BuildPlan[] = [];
  /** Line placement preview plans. */
  linePlans: BuildPlan[] = [];
  /** Line placement start (-1 = not placing a line). */
  selectX = -1;
  selectY = -1;
  lastLineX = -1;
  lastLineY = -1;

  /** Java InputHandler.java L103 selectPlans — the schematic placement ghosts. */
  selectPlans: BuildPlan[] = [];
  /**
   * Java DesktopInput.java L46-47 schematicX/Y — the tile the ghosts are
   * centered on; each frame the plans shift by the raw-cursor delta
   * (DesktopInput.java L596-599) so the schematic follows the cursor.
   */
  private schematicX = -1;
  private schematicY = -1;

  /**
   * Java DesktopInput.java L52-53 schemX/Y — schematic drag-selection start
   * tile (-1 = no drag in progress). Set by F (schematicSelect) or by the
   * break-drag origin when F is held (DesktopInput L613-616/L740-744).
   */
  private schemX = -1;
  private schemY = -1;
  /** Java InputHandler.java L2327-2351 intSet — the tile-pos dedup set shared
   * by rebuildArea/drawRebuildSelection (W23-A2: the B-key rubble rebuild). */
  private readonly rebuildIntSet = new Set<number>();
  /** Java InputHandler.java L97 lastSchematic — the schematic made by the last
   * drag-selection (the floating "@schematic.add" save hint is not ported).
   * W14-M1: public — MobileInput.hasSchematic() reads it (L274-276). */
  lastSchematic: Schematic | null = null;

  /**
   * Java DesktopInput.java L43/45/63 (W12-F2 D8): the grabbed own plan being
   * dragged (splan — armed by tapping an uninitialized plan, L711-715),
   * whether it has been moved (movedPlan — suppresses the release
   * move-to-front, L685), whether a break-plan delete hold is armed
   * (deleting, L717/L749-756), and the mouse→plan grab offsets
   * (buildPlanMouseOffsetX/Y keep the cursor anchored where it grabbed).
   */
  private splan: BuildPlan | null = null;
  private movedPlan = false;
  private deleting = false;
  private buildPlanMouseOffsetX = 0;
  private buildPlanMouseOffsetY = 0;

  /** Break-mode selection start. */
  breakX = -1;
  breakY = -1;

  /** RTS command mode. */
  commandMode = false;
  commandRect = false;
  commandRectX = 0;
  commandRectY = 0;
  selectedUnits: Unit[] = [];
  // W17-A7 — Java InputHandler.java L113 `tappedOne` (a completed TAP gesture,
  // set in tap(), cleared at every select press) + L52 commandBuildings.
  tappedOne = false;
  commandBuildings: Building[] = [];
  // W17-A7 — GestureDetector(20, 0.5f, 0.3f, 0.15f, this) tap emulation
  // (InputHandler.java L2242; arc GestureDetector.java L173-198). The port's
  // desktop input is poll-based, so the tap-rectangle/count state lives here:
  // press screen pos, last-tap millis/x/y and the consecutive-tap count.
  private cmdPressX = 0;
  private cmdPressY = 0;
  private cmdTapCount = 0;
  private cmdLastTapMillis = 0;
  private cmdLastTapX = 0;
  private cmdLastTapY = 0;
  // W18-A6 — Java InputHandler.java L115-116 `controlGroups` (unit-id groups
  // bound to blockSelect01-10, num1..num9/num0) + DesktopInput.java L54-56
  // `lastCtrlGroup`/`lastCtrlGroupSelectMillis` (double-tap camera center).
  // reset() clears the groups (InputHandler.java L924 Arrays.fill(null)).
  controlGroups: (number[] | null)[] = new Array<number[] | null>(10).fill(null);
  private lastCtrlGroup = -1;
  private lastCtrlGroupSelectMillis = 0;
  /** Java InputHandler.java L65-76 controlGroupBindings — Binding.blockSelect01
   *  .. blockSelect10 (num1..num9, num0 — Binding.java L75-84), in order. */
  private static readonly ControlGroupKeys: readonly KeyCode[] = [
    KeyCode.num1, KeyCode.num2, KeyCode.num3, KeyCode.num4, KeyCode.num5,
    KeyCode.num6, KeyCode.num7, KeyCode.num8, KeyCode.num9, KeyCode.num0,
  ];

  /** Java DesktopInput.java L32-33 — current cursor type. */
  cursorType: Cursor = SystemCursor.arrow;
  /** Java DesktopInput.java L64 — whether a non-arrow cursor is currently applied. */
  private changedCursor = false;

  /** The tapped building (UI config panels). */
  selected: Building | null = null;

  /** Player respawn state (PlayerComp). */
  deathTimer = 0;
  playerUnitRef: Unit | null = null;

  /** Java DesktopInput.java L49 — millis of the last select tap (double-tap mine window). */
  private selectMillis = 0;
  /** Java DesktopInput.java L50-51 — previously tapped tile. */
  private prevSelected: Tile | null = null;
  /** Java InputHandler.java L90 — tapping the player unit starts an item drop. */
  private droppingItem = false;
  /** Java InputHandler.java L91 — item deposit cooldown in seconds (counts down). */
  private itemDepositCooldown = 0;

  // W21-A4 — possession state (Java InputHandler.java L94-95 + L86 Interval):
  /** Java InputHandler.controlledType — the last player-unit type; while the
   *  player is dead, the closest unit of this type is auto-re-controlled
   *  instead of respawning at the core (InputHandler.java L1000-1016). */
  controlledType: UnitType | null = null;
  /** Java InputHandler.recentRespawnTimer — ~1s lockout after a control
   *  switch (counts down by Time.delta/70, InputHandler.java L1002). */
  recentRespawnTimer = 0;
  /** Java InputHandler.controlInterval — once-per-70t auto-control attempts
   *  (InputHandler.java L86, used L1011). */
  private controlInterval = new Interval(1);
  /** Java PlayerComp.lastCommand — the possessed unit's last command, restored
   *  when the player leaves it (PlayerComp.java L290-292/L298-300). */
  private playerLastCommand: UnitCommandDef | null = null;
  /** W21-A4 — suppresses shooting on the possession frame: Java sets the
   *  DesktopInput.shouldShoot FIELD to false (DesktopInput.java L429); the
   *  port recomputes shouldShoot() per tap, so this frame flag carries the
   *  same one-frame suppression. */
  private suppressShootTap = false;

  /**
   * PlayerComp.shooting mirror (DesktopInput drives it as STATE, not polled
   * input): set true on an unconsumed left tap, cleared on release — in
   * update(), NOT pollInputPlayer — so hovering UI elements while/after a
   * click can never leave the weapons stuck firing (the "stray shooting"
   * bug: pollInputPlayer is skipped while the cursor is over the HUD, so a
   * mount.shoot that was set there stayed true forever).
   * W14-M1: public — the mobile updateMovement drives it as the player's
   * shooting STATE (MobileInput.java L1086/L1089/L1111).
   */
  playerShooting = false;

  /** middle-mouse drag panning state. */
  private panDrag = false;
  /** Java DesktopInput.java L45 `panning`: camera detached from the player
   * (minimap panCamera / middle-drag); the follow-lerp is skipped while true
   * and movement input re-attaches it (L265-268). */
  private panning = false;
  private midMoved = false;
  private midDownX = 0;
  private midDownY = 0;
  private panLastX = 0;
  private panLastY = 0;

  private movement = new Vec2();
  private overlaysRegistered = false;
  private wheelAttached = false;
  private wheelHandler: ((e: WheelEvent) => void) | null = null;

  /** W14-M1: the mobile input controller (Java Control.java L371-375 —
   *  `mobile ? new MobileInput() : new DesktopInput()`). Created in begin()
   *  when Vars.mobile; while non-null it owns update() and the gesture
   *  handlers, and the DesktopInput poll chain below is skipped. The mode is
   *  fixed per page load (?device= param / UA detection — reload to switch). */
  mobileInput: MobileInput | null = null;

  constructor() {
    Events.on(ResetEvent, () => this.reset());
    // W21-A4: Java Control.java L108-110 — Events.on(SaveLoadEvent, e ->
    // input.checkUnit()): re-control the last unit type after a save load.
    Events.on(SaveLoadEvent, () => this.checkUnit());
  }

  // -- lifecycle --------------------------------------------------------------

  /** Called after a world load (control.begin): reset input + spawn player. */
  begin(): void {
    // W19-A5 (A7 handoff): lazy player-builder-probe registration — see
    // registerPlayerBuilderProbe() near the end of this file.
    registerPlayerBuilderProbe();
    Vars.player.team = state.rules.defaultTeam;
    this.block = null;
    this.mode = PlaceMode.none;
    this.playerShooting = false;
    this.plans.length = 0;
    this.activeSite = null; // stale site of the previous world (world reset)
    this.linePlans.length = 0;
    this.selectPlans.length = 0;
    this.selectX = this.selectY = this.breakX = this.breakY = -1;
    this.schematicX = this.schematicY = -1;
    this.lastSchematic = null;
    this.selectedUnits.length = 0;
    this.commandMode = false;
    this.commandRect = false;
    this.selected = null;
    this.deathTimer = 0;
    this.droppingItem = false;
    this.itemDepositCooldown = 0;
    this.prevSelected = null;
    this.selectMillis = 0;
    this.isBuilding = true;
    // Java clears a half-dragged splan via the menu transition
    // (DesktopInput.updateState L958); begin() ≙ that transition here.
    this.splan = null;
    this.movedPlan = false;
    this.deleting = false;
    // W21-A5 (Issue 5): capture the player binding a save load just restored
    // BEFORE clearUnit() wipes it. Unit.read (entities region) re-binds the
    // player to the unit restored from the save — Java TypeIO.readController
    // type 0 (TypeIO.java L724-732: Groups.player.getByID) + UnitComp.controller
    // (UnitComp.java L455-457). setPlayerUnit keeps playerUnitRef and
    // Vars.player.unit in sync, so the two can ONLY diverge when a load set
    // the binding — a stale binding from the previous run is always identical
    // to playerUnitRef (Java clears it in logic.reset → player.reset(),
    // PlayerComp.java L162-165, BEFORE the save is read — same ordering).
    const loadedBinding = Vars.player.unit as Unit | null;
    const restoredUnit = loadedBinding !== null && loadedBinding !== this.playerUnitRef
      ? loadedBinding
      : null;
    this.clearUnit();

    // W11-A1: resume build sites loaded from the save (ConstructBuild.write/
    // read persists them) — re-queue the player's plans for every own site so
    // the player unit can finish them (Java player plans are not serialized;
    // the web port restores the queue from the sites so mid-construction
    // saves continue — documented deviation)
    for (const build of world.builds()) {
      if (build instanceof ConstructBuild && build.team === Vars.player.team && build.plan !== null) {
        this.plans.push(build.plan);
      }
    }

    // W12-R7 D1: Java SaveVersion L168-171 restores the save's viewpos into
    // the player position and camera ("Tmp.v1.tryFromString(map.get("viewpos"));
    // Core.camera.position.set(Tmp.v1); player.set(Tmp.v1);"); Control.java
    // L97-107 only falls back to the best core when the player position is
    // still zero. Ground Zero starts at tile (103,46) — near the world
    // processors + lead field — NOT at the core (129,55).
    const view = lastViewPos;
    const hasView = view !== null && (view.x !== 0 || view.y !== 0);
    const core = this.bestCore();
    const cx = hasView ? view!.x : (core !== null ? core.x : world.unitWidth() / 2);
    const cy = hasView ? view!.y : (core !== null ? core.y : world.unitHeight() / 2);
    renderer.camera.position.set(cx, cy);
    renderer.clamp();
    renderer.camera.update();

    // W21-A5 (Issue 5): Java NEVER spawns a new player unit when loading a
    // save — the player re-binds to the unit restored from the save's
    // entities region (TypeIO.readController type 0, TypeIO.java L724-732;
    // fallback: SaveLoadEvent → input.checkUnit, Control.java L109-111 /
    // InputHandler.java L1019-1034 — both bind only, never create). A new
    // unit is only ever created by CoreBlock.playerSpawn (CoreBlock.java
    // L94-121, at the core) via PlayerComp.update's delayed respawn
    // (PlayerComp.java L233-241). The previous unconditional respawnAt()
    // here spawned a SECOND unit on top of the restored one — the reported
    // duplicate core unit on sector re-entry. Restored binding wins;
    // otherwise (fresh entry, or a save whose player was dead at save time —
    // viewpos (0,0), Java: requestSpawn at the core) keep the port's
    // established spawn-at-(cx,cy) behavior.
    if (restoredUnit !== null && restoredUnit.added && !restoredUnit.dead) {
      this.setPlayerUnit(restoredUnit);
    } else if (core !== null) {
      this.respawnAt(core, cx, cy);
    }

    // W14-M1: the wheel handler (zoom/rotate, DesktopInput L478-482/L832-844)
    // is desktop-only — MobileInput zooms by pinch gesture instead.
    if (!Vars.mobile) this.attachWheel();
    this.registerOverlays();

    // W14-M1 (mode-selection section): Java Control.java L371-375 — mobile
    // builds drive the game with MobileInput instead of DesktopInput. The
    // mobile controller owns update() from the next frame on; the desktop
    // wheel handler (zoom/rotate) is DesktopInput-only (MobileInput has no
    // wheel handling — pinch zoom is a gesture).
    if (Vars.mobile) {
      if (this.mobileInput === null) this.mobileInput = new MobileInput(this);
      this.mobileInput.begin();
    }
  }

  reset(): void {
    this.block = null;
    this.mode = PlaceMode.none;
    this.plans.length = 0;
    this.linePlans.length = 0;
    this.selectPlans.length = 0;
    this.schematicX = this.schematicY = -1;
    this.lastSchematic = null;
    this.selectedUnits.length = 0;
    // Java clears a half-dragged splan via the menu transition
    // (DesktopInput.updateState L958); reset() ≙ that transition here.
    this.splan = null;
    this.movedPlan = false;
    this.deleting = false;
    this.commandMode = false;
    this.commandRect = false;
    // W18-A6: Java InputHandler.java L921 — reset() also drops the selected
    // commandable buildings; L924 nulls every control group.
    this.commandBuildings.length = 0;
    this.controlGroups.fill(null);
    this.lastCtrlGroup = -1;
    this.selected = null;
    this.playerShooting = false;
    this.droppingItem = false;
    this.itemDepositCooldown = 0;
    this.clearUnit();
    // W14-M1: full reset also drops the mobile gesture state (Java
    // MobileInput.reset L756-759).
    this.mobileInput?.reset();
  }

  /** DesktopInput.updateState (L948-958) + the base InputHandler.updateState
   *  (L1078-1084): menu clears placing state. */
  updateState(): void {
    if (state.isMenu) {
      this.block = null;
      this.mode = PlaceMode.none;
      this.selectX = this.selectY = -1;
      this.breakX = this.breakY = -1;
      this.commandMode = false;
      this.commandRect = false;
      this.selected = null;
      this.selectedUnits.length = 0;
      this.selectPlans.length = 0;
      // Java DesktopInput.java L950-958: the menu also drops the schematic
      // bookkeeping, any item-drop gesture (W12-R4 D12 — without this, a unit
      // dying mid-drop left droppingItem stuck, blocking canShoot until the
      // next drop gesture) and a half-dragged plan (splan = null, L958).
      this.lastSchematic = null;
      this.droppingItem = false;
      this.splan = null;
      // Java DesktopInput.java:469-470 — menu stops shooting
      if (Core.input === null || !Core.input.keyDown(KeyCode.mouseLeft)) {
        this.playerShooting = false;
      }
    }
  }

  // -- per-frame update (ClientLauncher: input.update()) ----------------------

  update(): void {
    // W19-A5 (A7 handoff): lazy player-builder-probe registration (runs before
    // the first unit update so BuilderComp-side queries never see a missing
    // probe) — see registerPlayerBuilderProbe() near the end of this file.
    registerPlayerBuilderProbe();
    this.updateState();

    // Java InputHandler.java:949 — the deposit cooldown counts down every frame
    this.itemDepositCooldown -= Time.delta / 60;

    // Java InputHandler.java:954-956 — a stale commandRect dies the frame
    // command mode is off (a mid-drag mode flip must not leave the rect
    // armed) (W12-R4 D12).
    if (!this.commandMode) {
      this.commandRect = false;
    }

    // W21-A4 — one-frame possession shoot suppression (Java recomputes the
    // DesktopInput.shouldShoot FIELD every frame at L298 BEFORE the Ctrl+click
    // block zeroes it at L429; the port's shouldShoot() reads this flag).
    this.suppressShootTap = false;

    // Java InputHandler.java:982-984 — a dead player drops any item-drop
    // gesture (droppingItem stuck true would block canShoot forever).
    const puEarly = this.playerUnit();
    if (puEarly === null || puEarly.dead) {
      this.droppingItem = false;
    }

    const input = Core.input;
    const scene = Core.scene;

    if (input === null) {
      return;
    }

    // W14-M1 (mode-selection/event-routing section): in mobile mode the
    // ENTIRE DesktopInput chain below (camera follow/WASD, keyboard
    // keybinds, mouse pollInputPlayer, cursor state machine) is replaced by
    // MobileInput.update() (Java Control.java L371-375). The controller also
    // runs the shared tails (updatePlayer/updateBuildPlans/selectedUnits
    // validation) itself, so nothing after this branch must run.
    if (this.mobileInput !== null) {
      this.mobileInput.update();
      return;
    }

    if (!state.isGame) {
      return;
    }

    // Java DesktopInput.java L233-234 — the FIRST statement of update():
    // net.active() && keyTap(Binding.playerList = TAB) && (focus null or
    // inside the list's own content / the minimap element) → ui.listfrag
    // .toggle(). playerListNetActive() is the mock-aware net.active() stand-in
    // (offline acceptance work), and playerListToggleAllowed() is the focus
    // gate (listfrag.content || minimapfrag.elem descendants allowed).
    if (playerListNetActive() && input.keyTap(KeyCode.tab) && playerListToggleAllowed()) {
      playerlist.toggle();
    }

    const camSpeed = (input.keyDown(KeyCode.shiftLeft) ? 15 : 4.5) * Time.delta;
    const hasField = scene !== null && (scene.hasField() || scene.hasDialog());

    // dialog open: stop shooting + drop placing/breaking modes
    // (Java DesktopInput.java:469-475)
    if (scene !== null && scene.hasDialog()) {
      if (!input.keyDown(KeyCode.mouseLeft)) this.playerShooting = false;
      if (this.mode === PlaceMode.breaking && !input.keyDown(KeyCode.mouseRight)) this.mode = PlaceMode.none;
      if (this.mode === PlaceMode.placing && !input.keyDown(KeyCode.mouseLeft)) this.mode = PlaceMode.none;
    }

    // Java DesktopInput.java L449-467 — global keybinds, gated exactly like
    // Java on `state.isGame() && !scene.hasDialog() && !scene.hasField()`
    // (`hasField` above combines the two scene checks; isGame was verified).
    // (W10-R1 M4 subset; Binding.schematicMenu = T is not ported —
    // schematics wave — T currently opens the chat, see W10-R1 L9.)
    if (!hasField) {
      // Binding.minimap (M) → ui.minimapfrag.toggle()
      if (input.keyTap(KeyCode.m)) minimapfrag.toggle();
      // Binding.planetMap (N) → ui.planet.toggle() — campaign only
      if (input.keyTap(KeyCode.n) && state.isCampaign) UI.campaign.toggle();
      // Binding.research (J) → ui.research.toggle() — campaign only
      if (input.keyTap(KeyCode.j) && state.isCampaign) UI.research.toggle();

      // Binding.toggleBlockStatus (F6): flip "blockstatus" + re-apply.
      // (Java Renderer.update applies settings every frame; the port pushes
      // them — dialogs.ts applyGraphicsSettings is module-private, so the
      // one affected field is mirrored here.)
      if (input.keyTap(KeyCode.f6)) {
        settings.putBool('blockstatus', !settings.getBool('blockstatus', false));
        renderer.drawStatus = settings.getBool('blockstatus', false);
      }

      // Binding.togglePowerLines (F5): lasersopacity 0 ⇄ preferred value.
      if (input.keyTap(KeyCode.f5)) {
        if (settings.getInt('lasersopacity', 100) === 0) {
          settings.putInt('lasersopacity', settings.getInt('preferredlaseropacity', 100));
        } else {
          settings.putInt('preferredlaseropacity', settings.getInt('lasersopacity', 100));
          settings.putInt('lasersopacity', 0);
        }
        renderer.laserOpacity = settings.getInt('lasersopacity', 100) / 100;
      }
    }

    // -- camera -------------------------------------------------------------
    const unit = this.playerUnit();
    const playerAlive = unit !== null && !unit.dead && unit.added;

    // Java DesktopInput.java L1009: player.boosting = keyDown(Binding.boost)
    // (desktop default LEFT_SHIFT) — consumed by Unit.updatePlayerBoosting.
    Vars.player.boosting = playerAlive && input.keyDown(KeyCode.shiftLeft);

    // middle-mouse drag state machine (press → move 6px → pan)
    if (input.keyTap(KeyCode.mouseMiddle)) {
      this.midDownX = input.mouseX;
      this.midDownY = input.mouseY;
      this.midMoved = false;
      this.panDrag = false;
    }
    if (input.keyDown(KeyCode.mouseMiddle) && !this.midMoved) {
      if (Mathf.dst2(input.mouseX, input.mouseY, this.midDownX, this.midDownY) > 36) {
        this.midMoved = true;
        this.panDrag = true;
      }
    }

    // Java InputHandler.java L85 inputLocks + locked(): ALL camera motion is
    // gated while a cutscene (renderer or logic) runs (DesktopInput L276-296)
    // — otherwise the follow-camera fights the cutscene pan every frame
    // (W12-R10 D1).
    const camLocked = this.locked();
    if (camLocked) {
      // InputHandler L991-993: locked input clears ONLY the selected block
      // (not the mode), each frame.
      this.block = null;
    }
    if (!camLocked && this.panDrag && input.keyDown(KeyCode.mouseMiddle)) {
      const sc = this.screenToWorldScale();
      renderer.camMove(-(input.mouseX - this.panLastX) * sc, (input.mouseY - this.panLastY) * sc);
      // Java DesktopInput.java L261-263: manual pan detaches the camera from
      // the player (panning = true) so it stays where it was dragged
      this.panning = true;
    } else if (!camLocked && playerAlive && !state.isPaused && !this.panning) {
      // camera follows the player unit (DesktopInput smooth camera;
      // Java DesktopInput.java L283-290 — no field/dialog guard: the camera
      // keeps following while a dialog/chat is open. W10-R1 L5.)
      const lerp = Math.min(1, 0.08 * Time.delta);
      renderer.camera.position.x += (unit.x - renderer.camera.position.x) * lerp;
      renderer.camera.position.y += (unit.y - renderer.camera.position.y) * lerp;
      renderer.clamp();
      renderer.camera.update();
    } else if (!camLocked && !hasField) {
      // WASD (+ arrows — PORT DEVIATION: Java's moveX/moveY axis is WASD
      // only, Binding.java L10-11; arrows are directional block-select keys
      // in PlacementFragment.gridUpdate, not ported) pan the camera when
      // dead/paused.
      let mx = 0;
      let my = 0;
      if (input.keyDown(KeyCode.a) || input.keyDown(KeyCode.left)) mx -= 1;
      if (input.keyDown(KeyCode.d) || input.keyDown(KeyCode.right)) mx += 1;
      if (input.keyDown(KeyCode.s) || input.keyDown(KeyCode.down)) my -= 1;
      if (input.keyDown(KeyCode.w) || input.keyDown(KeyCode.up)) my += 1;
      if (mx !== 0 || my !== 0) {
        const len = Math.hypot(mx, my);
        renderer.camMove((mx / len) * camSpeed, (my / len) * camSpeed);
      }
    }

    // Java DesktopInput.java L265-270: movement input re-attaches the camera
    // to the player (panning = false), so it resumes following after a pan.
    // (Java checks the moveX/moveY axis inside the !hasField && !hasDialog
    // block; arrows kept for the port's arrow-pan deviation above.)
    if (this.panning && !hasField && (input.keyDown(KeyCode.w) || input.keyDown(KeyCode.up)
      || input.keyDown(KeyCode.s) || input.keyDown(KeyCode.down)
      || input.keyDown(KeyCode.a) || input.keyDown(KeyCode.left)
      || input.keyDown(KeyCode.d) || input.keyDown(KeyCode.right))) {
      this.panning = false;
    }

    this.panLastX = input.mouseX;
    this.panLastY = input.mouseY;

    // -- keyboard controls ----------------------------------------------------
    // (space = pause toggle is owned by the HUD fragment — the faithful
    //  Control.java L731-737 port in hud.ts. It was ALSO handled here before,
    //  and since keyTap() is true for the whole frame both handlers ran and
    //  cancelled each other out (W10-R1 H3).)

    // Java: every player keybind lives inside DesktopInput.update/
    // pollInputPlayer, which early-returns while a menu/dialog is open
    // (DesktopInput.java L469-475) or a text field has keyboard focus
    // (L583 `if(scene.hasField()) return;`) — typing in chat must never
    // rotate, clear plans or toggle command mode (W10-R1 H2). `hasField`
    // above already combines hasField() || hasDialog().
    // (ESC is deliberately NOT handled here: Java DesktopInput has no
    // ESC placement cancel — Binding.deselect = mouseRight, ESC = menu.)

    if (!hasField) {
      // E = pause/resume building, Q = clear plans (Bindings)
      // Java DesktopInput.java:667-674 — resuming building also stops shooting
      if (input.keyTap(KeyCode.e)) {
        this.isBuilding = !this.isBuilding;
        if (this.isBuilding) this.playerShooting = false;
      }
      // Java DesktopInput.java:610-612 — clearBuilding (Q) drops the build
      // queue AND the schematic ghosts + lastSchematic
      if (input.keyTap(KeyCode.q)) {
        this.plans.length = 0;
        this.selectPlans.length = 0;
        this.lastSchematic = null;
      }

      // Java DesktopInput.java:643-649 — schematic flips while ghosts are
      // active (Binding.schematicFlipX = Z, schematicFlipY = X)
      if (this.selectPlans.length > 0) {
        if (input.keyTap(KeyCode.z)) this.flipPlans(this.selectPlans, true);
        if (input.keyTap(KeyCode.x)) this.flipPlans(this.selectPlans, false);
      }

      // shift = command mode (Binding.commandMode = shiftLeft, Binding.java L39)
      // Java DesktopInput.java:300-310 — command mode can only activate while
      // input is NOT locked (cutscene), no block is selected for placement
      // and the unit does not boost on the same key; otherwise it is forced
      // OFF (and closed dialogs/fields turn it off too). L300-302 also
      // disable the mode when the live unit can boost AND commandMode shares
      // its key with boost (both shiftLeft, Binding.java L15/L39) — boosting
      // wins. W12-R9b N1: the !locked() half of the gate.
      // W18-A6 1:1 fix: L303-307 — the "commandmodehold" setting (default
      // TRUE, SettingsMenuDialog.java L417 checkPref) makes the mode a HOLD:
      // commandMode = keyDown(commandMode) EVERY frame, so the mode lives
      // exactly as long as shift is held; only when the user disables the
      // setting does it become a tap toggle. Exiting the mode does NOT clear
      // selectedUnits on desktop (Java L308-310 only assigns commandMode —
      // MobileInput L802-805 is the variant that clears, and the port's
      // mobile handler already does).
      const boostUnit = this.playerUnit();
      const boostConflict = boostUnit !== null && !boostUnit.dead && boostUnit.type.canBoost;
      if (!this.locked() && this.block === null && !boostConflict) {
        if (settings.getBool('commandmodehold', true)) {
          this.commandMode = input.keyDown(KeyCode.shiftLeft);
        } else if (input.keyTap(KeyCode.shiftLeft)) {
          this.commandMode = !this.commandMode;
        }
      } else if (this.commandMode) {
        this.commandMode = false; // Java L308-310 (desktop keeps the selection)
      }

      // W17-A7: Java DesktopInput.java L312-329 — validate the commanding
      // units every frame (L313: !allowCommand || !isValid() || wrong team;
      // W18-A6: allowCommand → ai/index.ts isUnitCommandable, see below)
      // then selectAllUnits: G (Binding.selectAllUnits, Binding.java L43)
      // selects every commandable controlSelectGlobal unit; Alt held
      // (selectAcrossScreen, L46) limits the box to the camera bounds instead.
      for (let i = this.selectedUnits.length - 1; i >= 0; i--) {
        const su = this.selectedUnits[i]!;
        // W18-A6: !allowCommand() = !isCommandable() in v159.7 (UnitComp.java
        // L498-506 — both `controller instanceof CommandAI`); the port's
        // registry equivalent is isUnitCommandable (ai/index.ts).
        if (!isUnitCommandable(su) || !su.isValid() || su.team !== Vars.player.team) {
          this.selectedUnits.splice(i, 1);
        }
      }
      // W18-A6: the whole select/stance key block is gated by commandMode &&
      // !hasField() && !hasDialog() in Java (L315) — hasField/hasDialog are
      // this block's enclosing guards.
      if (this.commandMode) {
        if (input.keyTap(KeyCode.g)) {
          this.selectedUnits.length = 0;
          this.commandBuildings.length = 0;
          if (input.keyDown(KeyCode.altLeft)) {
            const r = renderer.camera.bounds(new Rect());
            for (const su of this.selectedCommandUnits(r.x, r.y, r.width, r.height)) {
              if (su.type.controlSelectGlobal) this.selectedUnits.push(su);
            }
          } else {
            for (const su of Vars.player.team.data().units) {
              // W18-A6: Java L324 `unit.isCommandable()` — the registry
              // equivalent (UnitComp.java L504-506).
              if (isUnitCommandable(su as Unit) && su.isValid() && su.type.controlSelectGlobal) {
                this.selectedUnits.push(su as Unit);
              }
            }
          }
        }

        // W18-A6: Java DesktopInput.java L346-358 — selectAllUnitFactories
        // (H, Binding.java L44): select EVERY own commandable building;
        // Alt held (selectAcrossScreen) retains only the ones overlapping
        // the camera bounds (Rect.overlaps(x, y, w, h) — the building box is
        // centered on its position with its hitSize).
        if (input.keyTap(KeyCode.h)) {
          this.selectedUnits.length = 0;
          this.commandBuildings.length = 0;
          for (const build of Vars.player.team.data().buildings) {
            if (build.isCommandable()) this.commandBuildings.push(build as Building);
          }
          if (input.keyDown(KeyCode.altLeft)) {
            const r = renderer.camera.bounds(new Rect());
            // retainAll(b -> r.overlaps(b.x - hs/2, b.y - hs/2, hs, hs))
            for (let bi = this.commandBuildings.length - 1; bi >= 0; bi--) {
              const b = this.commandBuildings[bi]!;
              const hs = b.hitSize();
              if (!(r.x < b.x - hs / 2 + hs && r.x + r.width > b.x - hs / 2
                && r.y < b.y - hs / 2 + hs && r.y + r.height > b.y - hs / 2)) {
                this.commandBuildings.splice(bi, 1);
              }
            }
          }
        }

        // W18-A6: Java DesktopInput.java L360-420 — control groups: the ten
        // blockSelect01-10 bindings (num1..num9, num0 — Binding.java L75-84)
        // recall a saved unit-id group; Ctrl held (createControlGroup =
        // controlLeft, L41) re-records the current selection into the group
        // instead (distinctcontrolgroups default true removes the ids from
        // every other group). A group recall within 400ms of the same key
        // centers the camera on the group's centroid (panning = true).
        for (let gi = 0; gi < InputHandlerImpl.ControlGroupKeys.length; gi++) {
          if (!input.keyTap(InputHandlerImpl.ControlGroupKeys[gi]!)) continue;

          // create control group if it doesn't exist yet (L363-364)
          if (this.controlGroups[gi] == null) this.controlGroups[gi] = [];
          const group = this.controlGroups[gi]!;
          const creating = input.keyDown(KeyCode.controlLeft);

          // L370-383: take the current selection
          if (creating) {
            group.length = 0;
            const selectedUnitIds = this.selectedUnits.map((u) => u.id);
            if (settings.getBool('distinctcontrolgroups', true)) {
              for (const cg of this.controlGroups) {
                if (cg == null) continue;
                for (const id of selectedUnitIds) {
                  const idx = cg.indexOf(id);
                  if (idx !== -1) cg.splice(idx, 1);
                }
              }
            }
            group.push(...selectedUnitIds);
          }

          // L385-392: remove invalid units (Java L388 !u.isCommandable() —
          // W18-A6: the registry equivalent, ai/index.ts isUnitCommandable)
          for (let j = group.length - 1; j >= 0; j--) {
            const u = Groups.unit.all.find((g) => g.id === group[j]);
            if (u == null || !isUnitCommandable(u) || !u.isValid()) group.splice(j, 1);
          }

          // L394-418: replace the selection with the group
          if (group.length > 0 && !creating) {
            this.selectedUnits.length = 0;
            this.commandBuildings.length = 0;
            for (const id of group) {
              const unit = Groups.unit.all.find((g) => g.id === id);
              if (unit != null) this.selectedUnits.push(unit);
            }

            // double tap to center camera (L406-415)
            if (this.lastCtrlGroup === gi && Time.timeSinceMillis(this.lastCtrlGroupSelectMillis) < 400) {
              let totalX = 0, totalY = 0;
              for (const unit of this.selectedUnits) {
                totalX += unit.x;
                totalY += unit.y;
              }
              this.panning = true;
              renderer.camera.position.set(
                totalX / this.selectedUnits.length,
                totalY / this.selectedUnits.length,
              );
            }
            this.lastCtrlGroup = gi;
            this.lastCtrlGroupSelectMillis = Time.millis();
          }
        }
      }
    }

    // -- possession (Java DesktopInput.java L423-436) — W21-A4 ----------------
    // Ctrl (Binding.control = controlLeft, Binding.java L17) + select tap:
    // possess the own AI unit under the cursor (Call.unitControl). Gated on
    // !scene.hasMouse() && !locked() && rules.possessionAllowed exactly like
    // Java. The `else buildingControlSelect` branch (L431-434) is not ported:
    // the port has no ControlBlock player-ridden buildings (W10-A2); payload
    // blocks already control-select via tileTapped (see there).
    if (scene !== null && !scene.hasMouse() && !this.locked() && state.rules.possessionAllowed) {
      if (input.keyDown(KeyCode.controlLeft) && input.keyTap(KeyCode.mouseLeft)) {
        const on = this.selectedUnit();
        if (on !== null) {
          this.unitControl(on);
          this.suppressShootTap = true; // Java L429: shouldShoot = false
          this.recentRespawnTimer = 1;  // Java L430
        }
      }
    }

    // -- player unit movement + respawn -------------------------------------
    // W21-A4: Java DesktopInput.java L441-446 — Binding.respawn (V,
    // Binding.java L16): respawn / dock back into a core unit
    // (Call.unitClear → InputHandler.unitClear L819-873). Gate 1:1: alive +
    // !paused + !scene.hasField() + !locked (NOT hasDialog — this block runs
    // before the dialog early-return in Java).
    if (playerAlive && !state.isPaused && !(scene !== null && scene.hasField())
      && !this.locked() && input.keyTap(KeyCode.v)) {
      this.controlledType = null;
      this.recentRespawnTimer = 1;
      this.droppingItem = false;
      this.unitClear();
    }

    this.updatePlayer();

    // DesktopInput.java:438-439 — movement + weapon control run EVERY frame
    // the player is alive (NOT gated on scene.hasMouse(): hovering HUD
    // elements must not freeze mount.shoot).
    // W26-A (Issue 1 输入冻结根因): Java gates on `!scene.hasField()` —
    // arc Scene.hasField() = keyboardFocus instanceof TextField ONLY
    // (decompiled Scene.java L129-131; Mindustry.jar v160.8). It does NOT
    // include hasDialog(): in Java, WASD keeps moving the player while ANY
    // modal dialog is open. The port's combined `hasField` local
    // (hasField() || hasDialog()) gated movement on dialogs too — any
    // leftover/hidden dialog in the scene (e.g. the one-shot host/join
    // info dialogs that outlive their parent) then froze ALL canvas
    // movement. 1:1 fix: gate on the TextField check only.
    const trueField = scene !== null && scene.hasField();
    const pUnit = this.playerUnit();
    if (pUnit !== null && !pUnit.dead && pUnit.added && !state.isPaused && !trueField) {
      this.updateMovement(pUnit);
    }

    // Java DesktopInput.java:512-514 — release always clears the shooting
    // state, regardless of what the cursor hovers (was inside
    // pollInputPlayer before, which is skipped over UI → stuck shooting).
    if (input.keyRelease(KeyCode.mouseLeft)) {
      this.playerShooting = false;
    }

    // -- mouse input ---------------------------------------------------------
    const cursorX = this.cursorTileX();
    const cursorY = this.cursorTileY();
    const overUI = scene !== null && scene.hasMouse();

    // Java DesktopInput.java:469-475 + 503-510 — with a menu/dialog open,
    // update() EARLY-RETURNS before the poll chain (the mode-reset block
    // above is that early return's body; the port keeps the rest of update()
    // running — camera, cursor, build plans — as its established structure).
    // Past that, the poll chain is gated ONLY on player.dead() (and input
    // locks, which don't exist here): NOT on state.isPaused() and NOT on
    // scene.hasMouse(). Every individual TAP carries its own
    // !scene.hasMouse() check (L695/L739); RELEASES do not — releasing LMB
    // over the HUD must still flush a dragged line/selection (W12-R4 D6: the
    // old !overUI && !isPaused gate left drags armed when the release
    // happened over the HUD, froze schematic ghosts over the HUD and made
    // paused plan-queuing impossible — vanilla allows both).
    if (!(scene !== null && scene.hasDialog())) {
      // Java DesktopInput.java L503-510: while input-locked (cutscene) the
      // poll chain is skipped entirely — cursor goes arrow and NO player
      // taps/grabs/placements run (W12-R12 3a); pollInputNoPlayer only when
      // dead AND unlocked.
      if (this.locked()) {
        this.cursorType = SystemCursor.arrow;
      } else if (!playerAlive) {
        this.pollInputNoPlayer();
      } else {
        this.pollInputPlayer(cursorX, cursorY);
      }
    }

    // -- cursor state machine (Java DesktopInput.java L503-525) ----------------
    this.updateCursorType();
    if (!overUI && !minimapfrag.shown()) {
      // Java L517-518: apply every frame while the scene doesn't own the
      // mouse (Graphics.cursor dedupes by identity).
      setCursor(this.cursorType);
      this.changedCursor = this.cursorType !== SystemCursor.arrow;
    } else {
      // Java L519-524: the scene/minimap owns the mouse — reset to arrow once.
      this.cursorType = SystemCursor.arrow;
      if (this.changedCursor) {
        setCursor(SystemCursor.arrow);
        this.changedCursor = false;
      }
    }

    // build plans progress (Java: the player unit's BuilderComp)
    this.updateBuildPlans();

    // validate selected units (Java removes invalid ones) — filter IN PLACE:
    // `control.selectedUnits` exports this exact array reference. W17-A7: the
    // !allowCommand half of Java DesktopInput.java L313 (player-possessed
    // units have no CommandAI) is folded in here too.
    for (let i = this.selectedUnits.length - 1; i >= 0; i--) {
      const u = this.selectedUnits[i];
      if (u.player != null || !u.isValid() || u.team !== Vars.player.team) {
        this.selectedUnits.splice(i, 1);
      }
    }

    // W17-A7: Java Renderer.java L368 `control.input.drawCommanded()` —
    // queues the three Draw.draw passes of InputHandler.drawCommanded
    // (L1208-1220): Layer.groundUnit-1 (ground rings, UNDER ground units),
    // Layer.plans (flying rings, over darkness) and Layer.overlayUI (the
    // attack-target markers — kept in draw() below). The port's inputhandler
    // update runs BEFORE renderer.draw each frame (launcher.ts L487 → L502),
    // so queueing here lands the passes at the renderer's static-Z flush
    // boundaries (queueZDraw 59 flushes at flushStaticZ(Layer.groundUnit),
    // 85 at flushStaticZ(Layer.bullet) — Java order darkness(80) < plans(85)
    // < bullet(100); flyingUnitLow(90) is a documented two-queue residual).
    if (this.commandMode && !state.isMenu) {
      this.drawCommanded();
    }
  }

  // -- cursor (DesktopInput cursor state machine; A5 owns this section) -------

  /**
   * DesktopInput cursor resolution — the pollInputPlayer tail
   * (DesktopInput.java L846-892) plus the dead/locked branch (L503-507).
   * Lives here and not inside pollInputPlayer because the port skips
   * pollInputPlayer while the cursor is over UI or the game is paused, while
   * Java resolves cursorType every frame the player is alive; the apply gate
   * in update() then resets to arrow whenever the scene owns the mouse
   * (Java L516-525), so the visible result is identical.
   */
  private updateCursorType(): void {
    const unit = this.playerUnit();
    // Java DesktopInput.java L503-507: player.dead() || locked -> arrow
    // (W12-R12 3b completes R10-D1's landing).
    if (unit === null || unit.dead || this.locked()) {
      this.cursorType = SystemCursor.arrow;
      return;
    }

    const cursor = this.cursorTile();

    // Java DesktopInput.java L848 — reset first, then the condition chain.
    this.cursorType = SystemCursor.arrow;

    if (cursor !== null) {
      // Java L851-853: interactable building -> its cursor.
      if (cursor.build !== null && cursor.build.interactable(Vars.player.team)) {
        this.cursorType = this.buildCursor(cursor.build);
      }

      // Java L855-857: derelict repair (canRepairDerelict already checks the
      // player is alive; !player.dead() && player.unit().canBuild() here).
      if (this.canRepairDerelict(cursor) && unit.canBuild()) {
        this.cursorType = UI.repairCursor ?? SystemCursor.arrow;
      }

      // Java L859-861: placing a block (player.isBuilder() = unit.canBuild(),
      // PlayerComp.java L107-109) or stamping a schematic.
      if ((this.isPlacing() && unit.canBuild()) || this.selectPlans.length > 0) {
        this.cursorType = SystemCursor.hand;
      }

      // Java L863-865: mineable tile (canMine checks !scene.hasMouse()
      // itself, InputHandler.java L2084).
      if (!this.isPlacing() && this.canMine(cursor)) {
        this.cursorType = UI.drillCursor ?? SystemCursor.arrow;
      }

      // Java L867-884: command mode attack target — an enemy building (in
      // sight, not fogged) or a targetable enemy unit under the mouse.
      if (this.commandMode && this.selectedUnits.length > 0) {
        // Java DesktopInput L869: !cursor.build.inFogTo(player.team()) term.
        let canAttack = cursor.build !== null && !cursor.build.inFogTo(Vars.player.team)
          && cursor.build.team !== Vars.player.team;
        if (!canAttack) {
          const mouse = this.mouseWorld();
          const enemy = this.selectedEnemyUnit(mouse.x, mouse.y);
          if (enemy !== null) {
            // Java UnitComp.canTarget (UnitComp.java L508-510):
            // enemy.checkTarget(sel.type.targetAir, sel.type.targetGround).
            canAttack = this.selectedUnits.some((u) => enemy.checkTarget(u.type.targetAir, u.type.targetGround));
          }
        }
        if (canAttack) {
          this.cursorType = UI.targetCursor ?? SystemCursor.arrow;
        }
      }

      // Java L886-888: hovering one of the player's build plans.
      if (this.getPlan(cursor.x, cursor.y) !== null && this.mode === PlaceMode.none) {
        this.cursorType = SystemCursor.hand;
      }

      // Java L890-892: item-carrying player unit under the mouse.
      const tapMouse = this.mouseWorld();
      if (this.canTapPlayer(tapMouse.x, tapMouse.y)) {
        this.cursorType = UI.unloadCursor ?? SystemCursor.arrow;
      }
    }
  }

  /**
   * Java BuildingComp.getCursor (BuildingComp.java L1689-1691) — hand over
   * configurable interactable buildings — with the per-block overrides that
   * exist in the port: ConstructBuild (ConstructBlock.java L198-200 — always
   * hand when interactable). Other vanilla overrides (Door L138-140,
   * MessageBlock L167-169, LogicBlock L467-469, Reconstructor L193-195 and
   * the unported campaign blocks LandingPad/Accelerator/LaunchPad) can be
   * added by their Building subclasses via the optional getCursor() hook.
   */
  private buildCursor(build: Building): Cursor {
    const hook = (build as { getCursor?: () => Cursor }).getCursor;
    if (typeof hook === 'function') return hook.call(build);
    if (build instanceof ConstructBuild) {
      return build.interactable(Vars.player.team) ? SystemCursor.hand : SystemCursor.arrow;
    }
    const block = build.block;
    return block !== null && block.configurable && build.interactable(Vars.player.team)
      ? SystemCursor.hand
      : SystemCursor.arrow;
  }

  /**
   * Java InputHandler.selectedEnemyUnit(x, y) (InputHandler.java L2182-2194):
   * the enemy unit inside the 4x4 world-unit box at (x, y), nearest by
   * dst - hitSize/2. Java queries each enemy team's unit quadtree; the port
   * iterates the unit group (no per-team trees) and skips the fog filter
   * (no fog of war).
   */
  private selectedEnemyUnit(x: number, y: number): Unit | null {
    const rad = 4;
    let best: Unit | null = null;
    let bestScore = 0;
    for (const u of Groups.unit.all) {
      if (u.team === Vars.player.team || u.dead) continue;
      if (u.x < x - rad / 2 || u.x > x + rad / 2 || u.y < y - rad / 2 || u.y > y + rad / 2) continue;
      const score = Mathf.dst(u.x, u.y, x, y) - u.hitSize / 2;
      if (best === null || score < bestScore) {
        best = u;
        bestScore = score;
      }
    }
    return best;
  }

  /** Java InputHandler.getPlan(x, y) (InputHandler.java L1634-1636). */
  getPlan(x: number, y: number): BuildPlan | null {
    return this.getPlanRect(x, y, 1, null);
  }

  /**
   * Java InputHandler.getPlan(x, y, size, skip) (InputHandler.java
   * L1638-1669): the first player plan (then selectPlan) whose block rect
   * overlaps the size×size tile rect centered on tile (x, y).
   * W14-M1: public — MobileInput's flushSelectPlans/confirm use it (Java
   * InputHandler.flushSelectPlans L1798-1812).
   */
  getPlanRect(x: number, y: number, size: number, skip: BuildPlan | null): BuildPlan | null {
    // Java: r2.setSize(tilesize * size); r2.setCenter(x*ts + offset, y*ts + offset)
    const offset = ((size + 1) % 2) * tilesize / 2;
    const cx = x * tilesize + offset;
    const cy = y * tilesize + offset;
    const half = (tilesize * size) / 2;

    const test = (plan: BuildPlan): boolean => {
      if (plan === skip) return false;
      const other = plan.tile();
      if (other === null) return false;

      // Java: r1 — the plan's block rect (breaking plans use the CURRENT
      // block on the tile).
      let bx = 0;
      let by = 0;
      let bw = 0;
      if (!plan.breaking) {
        const b = plan.block!;
        bw = b.size * tilesize;
        bx = other.worldx() + b.offset - bw / 2;
        by = other.worldy() + b.offset - bw / 2;
      } else {
        const b = other.block;
        bw = b.size * tilesize;
        bx = other.worldx() + b.offset - bw / 2;
        by = other.worldy() + b.offset - bw / 2;
      }

      // Java: r2.overlaps(r1).
      return cx + half > bx && cx - half < bx + bw && cy + half > by && cy - half < by + bw;
    };

    const unit = this.playerUnit();
    if (unit !== null && !unit.dead) {
      for (const plan of this.plans) {
        if (test(plan)) return plan;
      }
    }

    for (const plan of this.selectPlans) {
      if (test(plan)) return plan;
    }
    return null;
  }

  // -- mouse handling (DesktopInput.pollInputPlayer subset) -------------------

  private pollInputNoPlayer(): void {
    const input = Core.input;
    const scene = Core.scene;
    if (input === null) return;
    // Java DesktopInput.java:565-580 — dead player: a left tap (not over UI)
    // starts a command drag in command mode, otherwise taps the tile's
    // building (tileAt = world.tile(tileX, tileY), InputHandler.java L2093).
    if (input.keyTap(KeyCode.mouseLeft) && !(scene !== null && scene.hasMouse())) {
      // W17-A7: Java DesktopInput.java L566-567 — every select press clears
      // tappedOne; the press position feeds the tap-rectangle test on release.
      this.tappedOne = false;
      this.cmdPressX = input.mouseX;
      this.cmdPressY = input.mouseY;
      const selected = world.tile(this.cursorTileX(), this.cursorTileY());
      if (this.commandMode) {
        this.commandRect = true;
        this.commandRectX = this.mouseWorld().x;
        this.commandRectY = this.mouseWorld().y;
      } else if (selected !== null) {
        this.tileTapped(selected.build);
      }
    }
  }

  private pollInputPlayer(cursorX: number, cursorY: number): void {
    const input = Core.input;
    const scene = Core.scene;
    if (input === null) return;
    // Java DesktopInput.java:583 — a focused text field swallows every player
    // tap (dialogs are already handled by the update() hasField gate).
    if (scene !== null && scene.hasField()) return;
    const overUI = scene !== null && scene.hasMouse();

    const unit = this.playerUnit();
    // Java DesktopInput.java:588 — the RAW cursor tile (no block-offset snap;
    // used by the schematic follow/capture branches below).
    const rawCursorX = World.toTile(this.mouseWorld().x);
    const rawCursorY = World.toTile(this.mouseWorld().y);

    // Java DesktopInput.java:596-599 — schematic ghosts follow the raw cursor
    // tile: the plans (and the origin) shift by the cursor delta each frame.
    if (this.selectPlans.length > 0) {
      const shiftX = rawCursorX - this.schematicX;
      const shiftY = rawCursorY - this.schematicY;
      if (shiftX !== 0 || shiftY !== 0) {
        for (const s of this.selectPlans) {
          s.x += shiftX;
          s.y += shiftY;
        }
        this.schematicX += shiftX;
        this.schematicY += shiftY;
      }
    }

    // Java DesktopInput.java:653-661 — the grabbed plan (splan) follows the
    // mouse every frame: tile = round((mouseWorld + grabOffset) / tilesize);
    // any tile change flags movedPlan (suppresses the release move-to-front).
    if (this.splan !== null) {
      const sx = Math.round((this.mouseWorld().x + this.buildPlanMouseOffsetX) / tilesize);
      const sy = Math.round((this.mouseWorld().y + this.buildPlanMouseOffsetY) / tilesize);
      if (this.splan.x !== sx || this.splan.y !== sy) {
        this.splan.x = sx;
        this.splan.y = sy;
        this.movedPlan = true;
      }
    }

    // Java DesktopInput.java:663-665 — line plans die the moment placement
    // ends, every frame (W12-R4 D4c: without this, a UI deselect mid-drag
    // leaves stale line ghosts forever — only cancelPlace/begin/release
    // cleared them before).
    if (this.block === null || this.mode !== PlaceMode.placing) {
      this.linePlans.length = 0;
    }

    if (this.mode === PlaceMode.placing && this.isPlacing() && this.selectX !== -1 &&
      (cursorX !== this.lastLineX || cursorY !== this.lastLineY ||
        input.keyTap(KeyCode.mouseLeft) ||
        // Java DesktopInput:676 — a diagonal-placement key tap/release re-does the line
        input.keyTap(KeyCode.controlLeft) || input.keyRelease(KeyCode.controlLeft))) {
      this.updateLinePlans();
      this.lastLineX = cursorX;
      this.lastLineY = cursorY;
    }

    // Java DesktopInput.java:608-610 — right-click drops the mining target
    // when not placing, the build queue is empty and not in command mode.
    // (Java also requires !ui.minimapfrag.shown(); the port's minimap is a
    // HUD element already excluded by the hasMouse gate on this handler.)
    if (input.keyTap(KeyCode.mouseRight) && !this.isPlacing() && this.plans.length === 0 && !this.commandMode) {
      if (unit !== null && !unit.dead) unit.mineTile = null;
    }

    // W17-A7: Java DesktopInput.java L920-929 (touchDown) — Binding.commandQueue
    // (mouseMiddle, Binding.java L40) taps a QUEUED command while commanding.
    // (The keyTap variant L881-883 only fires for non-mouse rebinds — default
    // is a mouse key, so touchDown is the live path.)
    if (input.keyTap(KeyCode.mouseMiddle) && this.commandMode && !(scene !== null && scene.hasMouse())) {
      const m = this.mouseWorld();
      this.commandTap(m.x, m.y, true);
    }

    // Java DesktopInput.java:616-619 — F (Binding.schematicSelect, Binding.java
    // L34) OR B (Binding.rebuildSelect, Binding.java L33) taps arm the shared
    // schem drag at the raw cursor (not while breaking). B arms the SAME
    // drag for its rubble-rebuild release below (W23-A2).
    if ((input.keyTap(KeyCode.f) || input.keyTap(KeyCode.b)) && !(scene !== null && scene.hasKeyboard()) && this.mode !== PlaceMode.breaking) {
      this.schemX = rawCursorX;
      this.schemY = rawCursorY;
    }

    // Java DesktopInput.java:626-645 — F/B release (no line-placement drag in
    // progress): F (schematicSelect) captures the dragged world area as a
    // schematic and enters schematic placement with it (an empty capture
    // leaves lastSchematic null); B (rebuildSelect) rebuilds the area
    // (InputHandler.rebuildArea L2327-2351, W23-A2). The drag stays armed
    // while the OTHER key is still held (Java L633-636/L640-643 — the F→B /
    // B→F chained drag over the same rect).
    if (!(scene !== null && scene.hasKeyboard()) && this.selectX === -1 && this.selectY === -1 &&
      this.schemX !== -1 && this.schemY !== -1) {
      if (input.keyRelease(KeyCode.f)) {
        this.lastSchematic = createSchematicFromWorld(this.schemX, this.schemY, rawCursorX, rawCursorY);
        this.useSchematic(this.lastSchematic);
        if (this.selectPlans.length === 0) {
          this.lastSchematic = null;
        }
        if (!input.keyDown(KeyCode.b)) {
          this.schemX = -1;
          this.schemY = -1;
        }
      } else if (input.keyRelease(KeyCode.b)) {
        this.rebuildArea(this.schemX, this.schemY, rawCursorX, rawCursorY);
        if (!input.keyDown(KeyCode.f)) {
          this.schemX = -1;
          this.schemY = -1;
        }
      }
    }

    // left press
    if (input.keyTap(KeyCode.mouseLeft) && !overUI) {
      // Java DesktopInput.java:697 — the tapped plan (used by the splan/deleting
      // branches below).
      const tapPlan = this.getPlan(cursorX, cursorY);
      if (input.keyDown(KeyCode.mouseRight)) {
        // both buttons: cancel (Java DesktopInput line 699)
        this.mode = PlaceMode.none;
        this.overrideLineRotation = false;
      } else if (this.selectPlans.length > 0) {
        // Java DesktopInput.java:701-703 — click STAMPS the schematic: every
        // valid ghost is queued (flushPlans) and the ghosts STAY active, so
        // the schematic can be placed repeatedly until deselected. movedPlan
        // = true keeps the release from also re-queueing a plan to the front.
        this.flushPlans(this.selectPlans);
        this.movedPlan = true;
      } else if (this.isPlacing()) {
        // begin line placement
        this.selectX = cursorX;
        this.selectY = cursorY;
        this.lastLineX = cursorX;
        this.lastLineY = cursorY;
        this.mode = PlaceMode.placing;
        this.updateLinePlans();
      } else if (tapPlan !== null && !tapPlan.breaking && this.mode === PlaceMode.none &&
        !tapPlan.initialized && tapPlan.progress <= 0) {
        // Java DesktopInput.java:711-715 — tap an own UNSTARTED plan (mode
        // none, not yet initialized, no progress) → grab it for dragging
        // (splan); the grab offsets anchor the cursor where it grabbed.
        this.splan = tapPlan;
        this.movedPlan = false;
        this.buildPlanMouseOffsetX = tapPlan.x * tilesize - this.mouseWorld().x;
        this.buildPlanMouseOffsetY = tapPlan.y * tilesize - this.mouseWorld().y;
      } else if (tapPlan !== null && tapPlan.breaking) {
        // Java DesktopInput.java:716-717 — tapped a BREAK plan: holding the
        // button deletes it (see the deleting hold below).
        this.deleting = true;
      } else if (this.commandMode) {
        // W17-A7: Java DesktopInput.java L696 + L718-721 — the select press
        // clears tappedOne and arms the command rect at the mouse world pos.
        this.tappedOne = false;
        this.cmdPressX = input.mouseX;
        this.cmdPressY = input.mouseY;
        this.commandRect = true;
        this.commandRectX = this.mouseWorld().x;
        this.commandRectY = this.mouseWorld().y;
      } else {
        // Java DesktopInput.java:722-730 — the FULL cursor-event tap dispatch
        // (order 1:1): config tap → derelict repair → tap the player (item
        // drop) → tile tap → building guard → drop guard → stop/begin mine
        // (double-tap setting) → keyboard guard; only then begin shooting.
        const selected = world.tile(cursorX, cursorY);
        if (!this.checkConfigTap() && selected !== null && !this.tryRepairDerelict(selected)) {
          const mouse = this.mouseWorld();
          if (
            !this.tryTapPlayer(mouse.x, mouse.y) &&
            !this.tileTapped(selected.build) &&
            !(unit !== null && this.playerActivelyBuilding()) &&
            !this.droppingItem &&
            !(
              this.tryStopMine(selected) ||
              ((!this.doubleTapMine() || (selected === this.prevSelected && Time.timeSinceMillis(this.selectMillis) < 500)) &&
                this.tryBeginMine(selected))
            ) &&
            !(scene !== null && scene.hasKeyboard())
          ) {
            // only begin shooting if there's no cursor event
            this.playerShooting = this.shouldShoot();
          }
        } else if (!(scene !== null && scene.hasKeyboard())) {
          // Java DesktopInput.java:728 — out of bounds (or consumed by a
          // config/derelict tap): shooting is just fine
          this.playerShooting = this.shouldShoot();
        }
      }
      // Java DesktopInput.java:731-732 — EVERY select tap remembers its tile
      // + timestamp (for the double-tap-mine window), whichever branch
      // consumed it (placing, command mode or the cursor-event chain).
      this.selectMillis = Time.millis();
      this.prevSelected = world.tile(cursorX, cursorY);
    } else if (input.keyRelease(KeyCode.mouseLeft)) {
      // Java DesktopInput.java:682-693 — on select release (not over UI), a
      // TAPPED (not dragged) own plan under the cursor moves to the FRONT of
      // the build queue (movedPlan is set by splan drags and schematic
      // stamps). Runs before the flush below, like Java's standalone block.
      if (!overUI) {
        const frontPlan = this.getPlan(cursorX, cursorY);
        if (frontPlan !== null && !this.movedPlan) {
          const fi = this.plans.indexOf(frontPlan);
          if (fi !== -1) {
            this.plans.splice(fi, 1);
            this.plans.unshift(frontPlan);
          }
        }
      }
      // shooting state is cleared in update() (DesktopInput.java:512-514);
      // updateMovement pushes it into the weapons every frame
      if (this.mode === PlaceMode.placing && this.isPlacing()) {
        // place everything in the line
        this.flushLinePlans();
        this.linePlans.length = 0;
        Events.fire(new LineConfirmEvent());
      }
      this.selectX = -1;
      this.selectY = -1;
      this.overrideLineRotation = false;

      // W17-A7: GestureDetector tap emulation — arc GestureDetector.java
      // L173-198 (tap rectangle half-size 20px, count interval 0.5s; detector
      // params from InputHandler.java L2242) + Java DesktopInput.tap
      // (L901-917): a select press+release inside the tap rectangle and not
      // over UI is a TAP — tappedOne is set (selectUnitsRect then skips the
      // box select), a second tap within the window double-selects the type,
      // a single tap toggles the tapped unit / building.
      if (this.commandMode && this.commandRect) {
        const tapX = input.mouseX;
        const tapY = input.mouseY;
        if (Math.abs(tapX - this.cmdPressX) < 20 && Math.abs(tapY - this.cmdPressY) < 20
          && !(scene !== null && scene.hasMouse())) {
          this.tappedOne = true;
          if (Time.millis() - this.cmdLastTapMillis > 500
            || Math.abs(tapX - this.cmdLastTapX) >= 20 || Math.abs(tapY - this.cmdLastTapY) >= 20) {
            this.cmdTapCount = 0;
          }
          this.cmdTapCount++;
          this.cmdLastTapMillis = Time.millis();
          this.cmdLastTapX = tapX;
          this.cmdLastTapY = tapY;
          if (this.cmdTapCount >= 2) {
            this.selectTypedUnits();
          } else {
            this.tapCommandUnit();
          }
        }
      }

      if (this.commandRect) {
        this.selectUnitsRect();
      }
      this.mode = PlaceMode.none;

      // Java DesktopInput.java:794 — select-release deposits/drops the
      // carried stack after tapping the player unit
      const selTile = world.tile(cursorX, cursorY);
      const dropMouse = this.mouseWorld();
      this.tryDropItems(selTile !== null ? selTile.build : null, dropMouse.x, dropMouse.y);

      // Java DesktopInput.java:796-810 (the select half of the combined
      // L773 release block) — finalizing a dragged plan (splan): dropped
      // onto another plan → the dragged one is REMOVED from the queue (the
      // red brackets in the draw pass preview exactly this).
      this.finalizeSplan();
    }

    // Java DesktopInput.java:749-756 — holding select after tapping a BREAK
    // plan (deleting armed by the tap) removes that break plan from the
    // queue; any other state disarms deleting for the next frame.
    if (input.keyDown(KeyCode.mouseLeft) && this.mode === PlaceMode.none && !this.isPlacing() && this.deleting) {
      const delPlan = this.getPlan(cursorX, cursorY);
      if (delPlan !== null && delPlan.breaking) {
        const di = this.plans.indexOf(delPlan);
        if (di !== -1) this.plans.splice(di, 1);
      }
    } else {
      this.deleting = false;
    }

    // right press: cancel placement OR begin breaking / command order
    if (input.keyTap(KeyCode.mouseRight) && !overUI) {
      if (this.isPlacing()) {
        this.cancelPlace();
      } else if (this.selectPlans.length > 0) {
        // Java DesktopInput.java:736-738 — deselect clears the schematic
        // ghosts AND lastSchematic (a later plain right-drag break must not
        // re-enter placement with the STALE schematic)
        this.selectPlans.length = 0;
        this.lastSchematic = null;
      } else if (this.commandMode) {
        this.commandTap(this.mouseWorld().x, this.mouseWorld().y);
      } else {
        this.mode = PlaceMode.breaking;
        this.breakX = cursorX;
        this.breakY = cursorY;
        // Java DesktopInput.java:740-744 — the break-drag origin doubles as
        // the schematic origin when F (schematicSelect) is held on release
        this.schemX = cursorX;
        this.schemY = cursorY;
      }
    }

    if (input.keyRelease(KeyCode.mouseRight)) {
      // Java DesktopInput.java:773/789 — EITHER release (select OR breakBlock)
      // deposits/drops the carried stack after a tap on the player unit
      // (W12-R4 D17: the port only handled the left release).
      {
        const selTile = world.tile(cursorX, cursorY);
        const dropMouse = this.mouseWorld();
        this.tryDropItems(selTile !== null ? selTile.build : null, dropMouse.x, dropMouse.y);
      }

      // Java DesktopInput.java:779-783 — releasing the break drag with F held
      // captures the dragged area as a schematic before anything breaks
      if (this.mode === PlaceMode.breaking && input.keyDown(KeyCode.f)) {
        this.lastSchematic = createSchematicFromWorld(this.schemX, this.schemY, rawCursorX, rawCursorY);
        this.schemX = -1;
        this.schemY = -1;
      }
      if (this.mode === PlaceMode.breaking) {
        // Java DesktopInput.java:785 — break everything in the selection,
        // clamped to maxSchematicSize instead of maxLength while F is held.
        // W27-C3: the runtime Vars value (Hooks.java L85 — mdtx slider, 64
        // default, Infinity = 257 “无限制”) replaces the hardcoded 64.
        this.removeSelection(this.breakX, this.breakY, cursorX, cursorY,
          input.keyDown(KeyCode.f) ? effectiveMaxSchematicSize() : InputHandlerImpl.maxLength);
        // Java DesktopInput.java:787-791 — then enter placement with the
        // captured schematic (a copy-drag: break + re-place elsewhere)
        if (this.lastSchematic !== null) {
          this.useSchematic(this.lastSchematic);
          this.lastSchematic = null;
        }
        this.mode = PlaceMode.none;
      }
      this.breakX = -1;
      this.breakY = -1;

      // Java DesktopInput.java:796-810 (the breakBlock half of the combined
      // L773 release block) — finalizing a dragged plan (splan) on the
      // right-button release too.
      this.finalizeSplan();
    }

    // (Middle-click PICK is owned by the build bar: Java routes the
    // eyedropper through PlacementFragment.updatePick, called from the
    // fragment's per-frame gridUpdate (PlacementFragment.java L180-182/
    // L744-748, ported in ui/hud.ts W12-A8) — it re-selects the block AND
    // its config, and switches the bar to the picked block's category.
    // Middle-click DRAG stays here (camera pan, port deviation.)
    if (input.keyRelease(KeyCode.mouseMiddle)) {
      this.panDrag = false;
      this.midMoved = false;
    }

    // Java DesktopInput.java:821-823 — `player.shooting && !canShoot()`
    // clears the shooting state. canShoot() here is the INPUT-HANDLER chain
    // (InputHandler.java L2267-2270: no shooting while placing / dropping
    // items / actively building / MINING / in command mode; onConfigurable()
    // is false on desktop, L2272-2274) plus the port's unit-disarm check.
    if (this.playerShooting && (!this.canShoot() || (unit !== null && !unit.canShoot()))) {
      this.playerShooting = false;
    }
  }

  /**
   * Java DesktopInput.java:796-810 — the splan finalize half of the combined
   * L773 release block (fires on select OR breakBlock release): a dragged
   * plan dropped onto another plan (getPlan with itself skipped) is REMOVED
   * from the queue (delete-on-collision); ctrl+drop opens the PLAN config
   * table (PlanConfigFragment.showConfig — W18-A13 port in ui/blockconfig.ts;
   * Java L803-805 inv.hide + config.hideConfig + planConfig.showConfig);
   * without ctrl the plan config hides. splan is cleared either way.
   * Seq.remove(splan, true) = identity remove (indexOf).
   */
  private finalizeSplan(): void {
    if (this.splan === null) return;
    if (this.splan.block !== null &&
      this.getPlanRect(this.splan.x, this.splan.y, this.splan.block.size, this.splan) !== null) {
      const si = this.plans.indexOf(this.splan);
      if (si !== -1) this.plans.splice(si, 1);
    }
    const input = Core.input;
    if (input !== null && input.ctrl()) {
      // Java L803-805: ctrl+drop → configure the UNPLACED plan pre-placement.
      blockInv.hide();
      blockConfig.hideConfig();
      planConfig.showConfig(this.splan);
    } else {
      // Java L806-807.
      planConfig.hide();
    }
    this.splan = null;
  }

  /**
   * Java InputHandler.canShoot (L2267-2270): shooting is suppressed while a
   * block is selected for placement, an item drop is in progress, the player
   * is actively building, the unit is MINING, or command mode is on.
   * (Java also excludes flying Mechc units — none exist in this port — and
   * onConfigurable(), which only MobileInput overrides to true.)
   */
  private canShoot(): boolean {
    const unit = this.playerUnit();
    return this.block === null &&
      !this.droppingItem &&
      !(unit !== null && this.playerActivelyBuilding()) &&
      !(unit !== null && unit.mining()) &&
      !this.commandMode;
  }

  /**
   * Java DesktopInput.java:298 — `shouldShoot = !scene.hasMouse() && !locked
   * && !state.isEditor()` (W12-R9b N1: the locked() half landed with R10-D1's
   * inputLocks — cutscenes must not start shooting).
   */
  private shouldShoot(): boolean {
    const scene = Core.scene;
    // W21-A4: !this.suppressShootTap — the possession frame's shouldShoot =
    // false (Java DesktopInput.java L429).
    return !(scene !== null && scene.hasMouse()) && !this.locked() && !state.isEditor && !this.suppressShootTap;
  }

  /**
   * Java UnitComp.prefRotation (L194-202) — preferred facing when not aiming
   * at the cursor: the plan being built (rotateToBuilding types, e.g. mechs —
   * W12-R4 D15: the port's builders faced their movement instead of the
   * site), else mining target, else movement heading (omni), else keep.
   */
  prefRotation(unit: Unit): number {
    if (this.playerActivelyBuilding() && unit.type.rotateToBuilding) {
      // Java angleTo(buildPlan()) — the plan under construction: the ACTIVE
      // SITE, else the queue head (plan drawx = x·ts + block.offset).
      if (this.activeSite !== null) {
        return unit.angleTo(this.activeSite.x, this.activeSite.y);
      }
      const plan = this.plans[0];
      if (plan != null) {
        const off = plan.block !== null ? plan.block.offset : 0;
        return unit.angleTo(plan.x * tilesize + off, plan.y * tilesize + off);
      }
    }
    if (unit.mineTile != null) {
      return unit.angleTo(unit.mineTile.worldx(), unit.mineTile.worldy());
    }
    if (unit.vel.len() > 0.01 && unit.type.omniMovement) {
      return unit.vel.angle();
    }
    return unit.rotation;
  }

  /** DesktopInput.updateMovement (L971-1012) — WASD steering + aim to cursor. */
  updateMovement(unit: Unit): void {
    const input = Core.input;
    if (input === null) return;

    const omni = unit.type.omniMovement;
    const speed = unit.speed();
    let xa = 0;
    let ya = 0;
    if (input.keyDown(KeyCode.a)) xa -= 1;
    if (input.keyDown(KeyCode.d)) xa += 1;
    if (input.keyDown(KeyCode.s)) ya -= 1;
    if (input.keyDown(KeyCode.w)) ya += 1;

    this.movement.set(xa, ya);
    if (!this.movement.isZero()) {
      this.movement.nor().scl(speed);
    }
    // Java DesktopInput.java:990-992 — Binding.mouseMove (mouseBack) steers
    // toward the cursor while held: movement += (mouse − player)·(speed/25),
    // capped at speed (arc Vec2.limit, W12-R4 D17).
    if (input.keyDown(KeyCode.mouseBack)) {
      const m = this.mouseWorld();
      this.movement.x += (m.x - unit.x) * (speed / 25);
      this.movement.y += (m.y - unit.y) * (speed / 25);
      const ml = this.movement.len();
      if (ml > speed) {
        this.movement.x = (this.movement.x / ml) * speed;
        this.movement.y = (this.movement.y / ml) * speed;
      }
    }

    const mouse = this.mouseWorld();
    const mouseAngle = Angles2.angle(unit.x, unit.y, mouse.x, mouse.y);
    // Java: aimCursor = omni && player.shooting && hasWeapons && faceTarget
    // && !boosted (no boosting player units in this port). While NOT shooting,
    // omni units face their movement/mining heading instead of the cursor.
    const aimCursor = omni && this.playerShooting && unit.hasWeapons() && unit.type.faceTarget;

    if (aimCursor) {
      unit.lookAt(mouseAngle);
    } else {
      unit.lookAt(this.prefRotation(unit));
    }

    unit.movePref(this.movement);

    unit.aim(mouse.x, mouse.y);
    // shooting is STATE (PlayerComp.shooting), not keyDown — see playerShooting
    unit.controlWeapons(true, this.playerShooting);
  }

  // -- placement API (Control contract) ---------------------------------------

  /** Selects a block for placement (InputHandler.block = block). */
  pickBlock(block: Block | null): void {
    this.block = block;
    this.mode = block === null ? PlaceMode.none : PlaceMode.placing;
    if (block !== null) {
      this.commandMode = false;
      // Java DesktopInput.java:610-612 (clearBuilding || isPlacing()) — picking
      // a block clears the schematic ghosts + lastSchematic
      this.selectPlans.length = 0;
      this.lastSchematic = null;
    }
  }

  isPlacing(): boolean {
    return this.block !== null;
  }

  cancelPlace(): void {
    this.block = null;
    this.mode = PlaceMode.none;
    this.linePlans.length = 0;
    this.selectPlans.length = 0;
    this.selectX = this.selectY = -1;
  }

  // -- schematic placement (InputHandler.useSchematic + Schematics.toPlans) ----

  /**
   * Java DesktopInput.useSchematic (DesktopInput.java L529-537): enter
   * schematic placing mode — `block` is cleared and every schematic tile
   * becomes a ghost plan (selectPlans) centered on the cursor tile. Click
   * stamps (flushPlans), right-click/ESC clears (DesktopInput L736-738),
   * scroll rotates and Z/X flips the ghosts (DesktopInput L643-649/L841-842).
   * (Java tileX(mouseX) vs rawCursorX are the same here: the port has no
   * build-plan cursor snapping, so cursorTile == rawCursor.)
   */
  useSchematic(schem: Schematic, checkHidden = true): void {
    this.block = null;
    this.schematicX = this.cursorTileX();
    this.schematicY = this.cursorTileY();
    this.selectPlans.length = 0;
    this.selectPlans.push(...this.toPlans(schem, this.schematicX, this.schematicY, checkHidden));
    this.mode = PlaceMode.none;
  }

  /** Java InputHandler.isUsingSchematic (InputHandler.java L910-912). */
  isUsingSchematic(): boolean {
    return this.selectPlans.length > 0;
  }

  /**
   * Java Schematics.toPlans (Schematics.java L294-302): the schematic's tiles
   * as BuildPlans centered on (x, y) — `t.x + x - width/2` (int division) —
   * dropping invisible blocks (cores excepted: a schematic's core always
   * places) and locked ones (unlockedNow), sorted by descending
   * block.schematicPriority (cores first). The tagged .msch config is
   * converted to the runtime config value (what the plan's playerPlaced/
   * configure chain expects) via dialogs-schematics' schemConfigValue — the
   * TypeIO.readObject equivalent of the Java SchematicTile.config.
   */
  private toPlans(schem: Schematic, x: number, y: number, checkHidden: boolean): BuildPlan[] {
    const out: BuildPlan[] = [];
    for (const t of schem.tiles) {
      out.push(new BuildPlan(
        t.x + x - Math.trunc(schem.width / 2),
        t.y + y - Math.trunc(schem.height / 2),
        t.rotation,
        t.block,
        schemConfigValue(t.config),
      ));
    }
    return out
      .filter((plan) => {
        const b = plan.block!;
        // Java: removeAll(s -> (checkHidden && !s.block.isVisible()
        //   && !(s.block instanceof CoreBlock)) || !s.block.unlockedNow())
        return !((checkHidden && !b.isVisible() && !(b instanceof CoreBlockDef)) || !contentUnlockedNow(b));
      })
      .sort((a, b) => b.block!.schematicPriority - a.block!.schematicPriority);
  }

  /**
   * Java BuildPlan.pointConfig (BuildPlan.java, static pointConfig):
   * transforms POSITIONAL configs (Point2 / Point2[] — e.g. power-node link
   * lists) with the rotate/flip cons. The Block.pointConfig hook is not
   * ported (no vanilla block overrides it for schematic configs); other
   * config types pass through unchanged.
   */
  private pointConfig(config: unknown, cons: (p: Point2) => void): unknown {
    if (config instanceof Point2) {
      const copy = config.cpy();
      cons(copy);
      return copy;
    }
    if (Array.isArray(config) && (config.length === 0 || config[0] instanceof Point2)) {
      return config.map((p) => {
        const copy = (p as Point2).cpy();
        cons(copy);
        return copy;
      });
    }
    return config;
  }

  /**
   * Java InputHandler.rotatePlans (InputHandler.java L1558-1583): rotate
   * every ghost 90° × direction around the RAW cursor tile (schemOriginX/Y =
   * rawTileX/Y), rotating positional configs and per-plan rotation with it.
   */
  rotatePlans(plans: BuildPlan[], direction: number): void {
    const ox = this.cursorTileX();
    const oy = this.cursorTileY();

    for (const plan of plans) {
      if (plan.breaking || plan.block === null) continue;
      const block = plan.block;

      // Java: even-sized blocks rotate their config points about -0.5
      const off = block.size % 2 === 0 ? -0.5 : 0;
      plan.config = this.pointConfig(plan.config, (p) => {
        const cx = p.x + off;
        const cy = p.y + off;
        const lx = cx;
        let nx: number;
        let ny: number;
        if (direction >= 0) {
          nx = -cy;
          ny = lx;
        } else {
          nx = cy;
          ny = -lx;
        }
        p.set(Mathf.floor(nx - off), Mathf.floor(ny - off));
      });

      // rotate the actual plan, centered on its multiblock position
      let wx = (plan.x - ox) * tilesize + block.offset;
      let wy = (plan.y - oy) * tilesize + block.offset;
      const x = wx;
      if (direction >= 0) {
        wx = -wy;
        wy = x;
      } else {
        wx = wy;
        wy = -x;
      }
      plan.x = World.toTile(wx - block.offset) + ox;
      plan.y = World.toTile(wy - block.offset) + oy;
      plan.rotation = block.planRotation(Mathf.mod(plan.rotation + direction, 4));
    }
  }

  /**
   * Java InputHandler.flipPlans (InputHandler.java L1596-1616): mirror the
   * ghosts across the cursor's x (or y) axis — position, positional configs
   * and rotation (Java Block.flipRotation: +180° when the plan faces along
   * the flip axis, modulo invertFlip).
   */
  flipPlans(plans: BuildPlan[], x: boolean): void {
    const origin = (x ? this.cursorTileX() : this.cursorTileY()) * tilesize;

    for (const plan of plans) {
      if (plan.breaking || plan.block === null) continue;
      const block = plan.block;

      const value = -((x ? plan.x : plan.y) * tilesize - origin + block.offset) + origin;

      if (x) {
        plan.x = Math.trunc((value - block.offset) / tilesize);
      } else {
        plan.y = Math.trunc((value - block.offset) / tilesize);
      }

      plan.config = this.pointConfig(plan.config, (p) => {
        if (x) {
          if (block.size % 2 === 0) p.x--;
          p.x = -p.x;
        } else {
          if (block.size % 2 === 0) p.y--;
          p.y = -p.y;
        }
      });

      // Java Block.flipRotation (Block.java)
      if ((x === (plan.rotation % 2 === 0)) !== block.invertFlip) {
        plan.rotation = block.planRotation(Mathf.mod(plan.rotation + 2, 4));
      }
    }
  }

  /** The block currently selected for placement (UI block bar). */
  selectedBlock(): Block | null {
    return this.block;
  }

  /** The tapped building (UI config panels). */
  selectedBuild(): Building | null {
    return this.selected;
  }

  /**
   * Places the current block (or the given one) at tile coords (Java
   * DesktopInput click → flushPlans → player.unit().addBuild(plan) — the
   * construction SITE is created lazily by updateBuildPlans when the builder
   * is in range, like BuilderComp L163-189). Sandbox instant-finish goes
   * through the SAME plan queue (Java BuilderComp L101-104: instant =
   * rules.instantBuild && rules.infiniteResources processes every plan per
   * frame; each site finishes in its first updateTile — infinite resources
   * finish immediately, ConstructBlock.java L308). Only instantBuild BLOCKS
   * (floors/environment) skip the site entirely (Build.beginPlace L129-134)
   * — plus the port-only editor shortcut (the editor skips the building
   * update pass, so a site would never progress).
   */
  placeAt(x: number, y: number, block: Block | null = this.block, rotation = this.rotation): void {
    if (block === null) return;
    // Java flushPlans/flushPlansReverse (L1814/L1825) validate with
    // validPlace(x, y, block, rotation, null, TRUE) — unit overlap is skipped
    // when flushing a drag (units standing on the line must not block the
    // queue); the own-plans check still applies.
    if (!this.validPlace(x, y, block, rotation, null, true)) return;

    const team = Vars.player.team;
    const tile = world.tile(x, y);
    if (tile === null) return;

    // quick-rotate existing same block (Java Build.beginPlace L82-92 — note:
    // no `rotate` conjunct; a same-block placement of a quickRotate block is
    // a rotation, never a site)
    if (tile.team() === team && tile.block === block && tile.build !== null && block.quickRotate) {
      const prevRotation = tile.build.rotation;
      tile.build.rotation = Mathf.mod(rotation, 4);
      tile.build.updateProximity();
      tile.build.noSleep();
      Fx.rotateBlock.at(tile.build.x, tile.build.y, block.size);
      Events.fire(new BuildRotateEvent(tile.build, null, prevRotation));
      getSound('blockRotate').play(1, 0, 1 + Mathf.range(0.1));
      return;
    }

    // Java Build.beginPlace L129-134: instantBuild BLOCKS complete
    // immediately — begin event + placeBegan + constructFinish, no site.
    // (Port-only: state.isEditor — see the method comment.)
    if (block.instantBuild || state.isEditor) {
      Events.fire(new BlockBuildBeginEvent(tile, team, null, false));
      block.placeBegan(tile, tile.block);
      constructFinish(new BuildPlan(x, y, rotation, block), team);
      return;
    }

    // queue the plan (Java player.unit().addBuild — BuildPlan already on this
    // tile replaces the old one; a duplicate for the same tile+block is not
    // re-queued)
    const plan = new BuildPlan(x, y, rotation, block);
    if (!this.plans.some((p) => p.x === x && p.y === y && !p.breaking && p.block === block)) {
      this.plans.push(plan);
    }
  }

  /**
   * Breaks the building at tile coords (Java queues a BREAK plan — the
   * deconstruction site is created lazily by updateBuildPlans when the
   * builder is in range: Build.beginBreak; sandbox deconstruction finishes
   * instantly in the site's first updateTile, like Java).
   */
  breakAt(x: number, y: number): void {
    if (!this.validBreak(x, y)) return;
    const tile = world.tileBuilding(x, y);
    if (tile === null) return;
    const team = Vars.player.team;

    // port-only: the editor skips the building update pass (logic.ts), so a
    // deconstruction site would never progress — break directly there.
    if (state.isEditor) {
      deconstructFinish(tile.x, tile.y, team);
      return;
    }

    const plan = new BuildPlan(tile.x, tile.y);
    if (!this.plans.some((p) => p.x === tile.x && p.y === tile.y && p.breaking)) {
      this.plans.push(plan);
    }
  }

  /** InputHandler.tryBreakBlock. */
  tryBreakBlock(x: number, y: number): void {
    if (this.validBreak(x, y)) this.breakAt(x, y);
  }

  /**
   * Java InputHandler.rotateBlock (L686-702, the Call.rotateBlock remote) —
   * quick-rotate a placed building in place: rotation ±1, proximity update,
   * wake, FX + sound, BuildRotateEvent. Triggered by R (Binding.rotatePlaced)
   * held + a scroll notch over an own rotate+quickRotate building
   * (DesktopInput.java L894-896).
   */
  rotateBlockPlaced(build: Building, direction: boolean): void {
    if (build == null) return;
    const previous = build.rotation;
    build.rotation = Mathf.mod(build.rotation + (direction ? 1 : -1), 4);
    build.updateProximity();
    build.noSleep();
    Fx.rotateBlock.at(build.x, build.y, build.block!.size);
    getSound('blockRotate').play(1, 0, 1 + Mathf.range(0.1));
    Events.fire(new BuildRotateEvent(build, this.playerUnit(), previous));
  }

  // -- placement validity (Build.validPlaceIgnoreUnits subset) -----------------

  /** Build.validPlace (L168-175): validPlaceIgnoreUnits + checkNoUnitOverlap.
   * (Java drawBuildPlans L1453 validates queued plans with the STATIC
   * Build.validPlace — WITHOUT InputHandler's own-queued-plans check — so the
   * queued ghost tint is this, not the full validPlace below. Java
   * BuildTurret.java L163/L209 uses the static form too — defense.ts callers
   * should use this (W12-F2 report patch).) */
  buildValidPlace(x: number, y: number, type: Block, rotation: number): boolean {
    return this.validPlaceIgnoreUnits(x, y, type, rotation) && this.checkNoUnitOverlap(type, x, y);
  }

  /** Java InputHandler.validPlace(x, y, type, rotation, ignore, ignoreUnits)
   * (L2349-2387): Build.validPlace (or the ignoreUnits variant when flushing
   * line/schematic plans, L1814/L1825/L1798) + the own-queued-plans overlap
   * check (L2365-2385, W12-R4 D5): with plans queued, a non-breaking plan
   * whose block rect overlaps the new footprint invalidates the placement
   * UNLESS the new type can replace it at the exact same tile (vpPredicate
   * L2360-2363). Affects the ghost tint, line/schematic previews and
   * flushPlans — the port showed valid where vanilla shows red. */
  validPlace(x: number, y: number, type: Block, rotation: number, ignore: BuildPlan | null = null, ignoreUnits = false): boolean {
    // Java Build.validPlace = validPlaceIgnoreUnits && checkNoUnitOverlap
    if (!(ignoreUnits
      ? this.validPlaceIgnoreUnits(x, y, type, rotation)
      : this.buildValidPlace(x, y, type, rotation))) {
      return false;
    }

    const unit = this.playerUnit();
    if (unit !== null && unit.canBuild() && this.plans.length > 0) {
      const s = type.size * tilesize;
      const fx = x * tilesize + type.offset - s / 2;
      const fy = y * tilesize + type.offset - s / 2;
      for (const plan of this.plans) {
        // vpPredicate (L2360-2363): plan != ignore (the DRAGGED plan passes
        // itself as ignore — DesktopInput L157) && !plan.breaking &&
        // !(canReplace(plan.block) && same tile)
        if (plan === ignore || plan.breaking || plan.block === null) continue;
        if (type.canReplace(plan.block) && plan.x === x && plan.y === y) continue;
        plan.bounds(tmpBounds1);
        const r = tmpBounds1;
        // arc QuadTree.find → Rect.overlaps (strict)
        if (r.x < fx + s && r.x + r.w > fx && r.y < fy + s && r.y + r.h > fy) return false;
      }
    }

    return true;
  }

  /** Build.validPlaceIgnoreUnits — the shared body of validPlace (BuilderComp
   *  L164 re-validates placement WITHOUT unit overlap before beginPlace;
   *  units are checked separately so a blocked site can rotate its plan to
   *  the back of the queue instead of dropping it). */
  private validPlaceIgnoreUnits(x: number, y: number, type: Block, rotation: number): boolean {
    if (type === null) return false;
    const team = Vars.player.team;

    // visibility + banned blocks (Java checkVisible branch — Build.java
    // L194-196: !type.environmentBuildable() also refuses placement, e.g.
    // erekir-only blocks on serpulo maps. W15-P1 (F8b patch #3).)
    if (!state.rules.editor) {
      const visible = type.buildVisibility !== BuildVisibility.hidden || state.rules.revealedBlocks.has(type.name);
      if (!visible || !type.environmentBuildable() || state.rules.isBannedBlock(type.name)) return false;
    }

    // enemy core build radius (Java checkCoreRadius / anyEnemyCoresWithinBuildRadius)
    if (!state.rules.editor) {
      const wx = x * tilesize + type.offset;
      const wy = y * tilesize + type.offset;
      const r2 = state.rules.enemyCoreBuildRadius * state.rules.enemyCoreBuildRadius;
      for (const data of state.teams.getActive()) {
        if (data.team === team || data.team === Team.derelict) continue;
        for (const core of data.cores as Building[]) {
          if (Mathf.dst2(wx, wy, core.x, core.y) < r2) return false;
        }
      }
    }

    const tile = world.tile(x, y);
    if (tile === null) return false;

    if (!type.canPlaceOn(tile, team, rotation)) return false;

    // Java Build.java L224-227: floors have different checks — an overlay
    // replaces the overlay layer, other floors the floor layer; the same
    // floor already being there → invalid (early return skips the building
    // checks below). Port: isFloor()/isOverlay() are block.ts stubs, so
    // instanceof the blocks-def classes (NOT a block.ts↔blocks-def import
    // cycle). W15-P1 (F8b patch #1).
    if (type instanceof FloorBlockDef) {
      return type instanceof OverlayFloorBlock ? tile.overlay !== type : tile.floor !== type;
    }

    // darkness check
    if (!type.ignoreBuildDarkness && world.getDarkness(x, y) >= 3) return false;

    if (!type.requiresWater && !this.contactsShallows(tile.x, tile.y, type) && !type.placeableLiquid) return false;

    // check limits for non-AI teams (Java validPlaceIgnoreUnits)
    if (type.isOverPlacementLimit(team)) return false;

    const offsetx = -Math.trunc((type.size - 1) / 2);
    const offsety = -Math.trunc((type.size - 1) / 2);

    for (let dx = 0; dx < type.size; dx++) {
      for (let dy = 0; dy < type.size; dy++) {
        const wx = dx + offsetx + tile.x;
        const wy = dy + offsety + tile.y;

        const check = world.tile(wx, wy);
        if (
          check === null || // nothing there
          (type.size === 2 && world.getDarkness(wx, wy) >= 3) ||
          // Java Build.java L252: can't build in undiscovered static fog
          // (W14-FOG3 G4; false when the fog rule is off → unchanged).
          (state.rules.staticFog && state.rules.fog && !fogControl.isDiscovered(team, wx, wy)) ||
          ((check.floor as FloorBlock).isDeep?.() === true && !type.floating && !type.requiresWater && !type.placeableLiquid) || // deep water
          (!state.rules.derelictRepair && check.team() === Team.derelict && check.build !== null) ||
          (type === check.block && check.build !== null && rotation === check.build.rotation && type.rotate) || // same block, same rotation
          !check.interactable(team) || // cannot interact
          (!check.floor.placeableOn && !type.ignoreBuildDarkness) || // solid floor
          !( // Java Build.java L260-262: (can-replace OR can-be-replaced OR
            // derelict-same-type OR same-type-in-construction) AND the placed
            // block's (grown) bounds contain the existing block's bounds
            (
              type.canReplace(check.block) ||
              (check.build !== null && check.build.canBeReplaced(type)) ||
              check.block.isAir() || check.block.alwaysReplace ||
              (type === check.block && team !== Team.derelict && check.team() === Team.derelict) || // replace derelict block of same type
              // "same type in construction" — re-dragging/re-placing over an
              // in-progress site of the SAME block is valid (extends a
              // conveyor line through its own site, re-queues a stalled one)
              (check.build instanceof ConstructBuild && check.build.current === type &&
                check.centerX() === tile.x && check.centerY() === tile.y)
            ) &&
            boundsGrowContains(type, tile.x, tile.y, check)
          ) || // no replacement
          (type.requiresWater && (check.floor as FloorBlock).liquidDrop !== Liquids.water) // requires water but none found
        ) {
          return false;
        }
      }
    }

    // Java: Build.java L268-271 — placeRangeCheck rules (erekir) forbid
    // placement within an enemy building's placeOverlapRange + 4 (the red
    // brackets drawOverlapCheck already draws). checkCoreRadius is always
    // true here (the core-radius block above runs unconditionally ≙ Java's
    // validPlace passing checkCoreRadius=true).
    if (state.rules.placeRangeCheck && !state.isEditor && this.getEnemyOverlap(type, team, x, y) !== null) {
      return false;
    }

    return true;
  }

  /**
   * Build.checkNoUnitOverlap + Units.anyEntities(ground) + Hitboxc.hitboxTile:
   * solid placements are blocked by grounded, non-leg units standing on them
   * (a unit's "tile" hitbox is min(hitSize * 0.66, 7.8) wide).
   */
  private checkNoUnitOverlap(type: Block, x: number, y: number): boolean {
    if (!type.solid && !type.solidifes) return true;

    const bx = x * tilesize + type.offset - (type.size * tilesize) / 2;
    const by = y * tilesize + type.offset - (type.size * tilesize) / 2;
    const bw = type.size * tilesize;
    const bh = type.size * tilesize;

    for (const u of Groups.unit.all) {
      if (u.dead || !u.added) continue;
      // Java anyEntityLambda: (isGrounded() && !type.allowLegStep) == ground
      if (!(u.isGrounded() && u.type != null && !u.type.allowLegStep)) continue;
      const size = Math.min(u.hitSize * 0.66, 7.8);
      const hx = u.x - size / 2;
      const hy = u.y - size / 2;
      if (hx < bx + bw && hx + size > bx && hy < by + bh && hy + size > by) return false;
    }
    return true;
  }

  /** Build.contactsShallows. */
  contactsShallows(x: number, y: number, block: Block): boolean {
    if (block.isMultiblock()) {
      for (const point of block.getInsideEdges()) {
        const tile = world.tile(x + point.x, y + point.y);
        if (tile !== null && (tile.floor as FloorBlock).isDeep?.() !== true) return true;
      }

      for (const point of block.getEdges()) {
        const tile = world.tile(x + point.x, y + point.y);
        if (tile !== null && (tile.floor as FloorBlock).isDeep?.() !== true) return true;
      }
    } else {
      for (const point of Geometry.d4) {
        const tile = world.tile(x + point.x, y + point.y);
        if (tile !== null && (tile.floor as FloorBlock).isDeep?.() !== true) return true;
      }
      const tile = world.tile(x, y);
      return tile !== null && (tile.floor as FloorBlock).isDeep?.() !== true;
    }
    return false;
  }

  /** Build.validBreak. */
  validBreak(x: number, y: number): boolean {
    const tile = world.tile(x, y);
    return tile !== null && !tile.block.isAir() &&
      tile.block.canBreak(tile) &&
      (tile.breakable() || state.rules.allowEnvironmentDeconstruct) &&
      tile.interactable(Vars.player.team);
  }

  // -- line placement (Placement + InputHandler.iterateLine) ------------------
  //
  // Java updateLine → iterateLine (InputHandler.java:2428):
  //  - diagonal (Binding.diagonalPlacement = L-Ctrl) + block.allowDiagonal:
  //    Placement.upgradeLine (existing conveyor/duct chain) or
  //    Placement.pathfindLine (A* for conveyorPlacement blocks with the
  //    "conveyorpathfinding" setting on — default TRUE; Bresenham2
  //    lineNoDiagonal otherwise),
  //  - allowRectanglePlacement → Placement.normalizeRectangle,
  //  - else Placement.normalizeLine (dominant axis straight line).
  //  - per-point rotation faces the NEXT point; the last point of a conveyor
  //    line keeps the previous direction; when the line end is a chained
  //    building whose predecessor is not chained, the end takes that
  //    building's rotation (endRotation).
  //  - overrideLineRotation (set by scrolling while a line is dragged,
  //    DesktopInput.java:758) freezes the whole line to `this.rotation`.

  /** InputHandler.overrideLineRotation (DesktopInput scroll-during-line lock). */
  private overrideLineRotation = false;

  updateLinePlans(): void {
    this.linePlans.length = 0;
    if (this.block === null || this.selectX === -1) return;
    const cursorX = this.cursorTileX();
    const cursorY = this.cursorTileY();

    for (const l of this.iterateLine(this.selectX, this.selectY, cursorX, cursorY)) {
      const plan = new BuildPlan(l.x, l.y, l.rotation, this.block, this.block.nextConfig());
      this.linePlans.push(plan);
      // Java updateLine: rotation follows the last placed line piece
      this.rotation = l.rotation;
    }

    // Java InputHandler.updateLine L1952-1961 (the "blockreplace" setting,
    // default ON, registered by the settings dialog — dialogs.ts checkPref):
    // per plan, block.getReplacement(plan, linePlans) — a conveyor/conduit
    // line crossing a PERPENDICULAR existing line at a position with line
    // plans continuing on both sides becomes a JUNCTION (Ducts never replace
    // in v159.7 — the junctionReplacement assignment is commented out,
    // Duct.java L69) — and then block.handlePlacementLine(linePlans), the
    // per-family bridge pass (W15-F7: calculateBridges + the ItemBridge link
    // configs, see handlePlacementLine below).
    if (settings.getBool('blockreplace', true)) {
      for (const plan of this.linePlans) {
        const replace = this.lineReplacement(plan);
        if (replace !== null && replace !== plan.block && contentUnlockedNow(replace)) {
          plan.block = replace;
        }
      }
      this.handlePlacementLine();
    }
  }

  /**
   * Block.getReplacement (Block.java L790-792) returns `this` by default;
   * the vanilla overrides are Conveyor.getReplacement (Conveyor.java
   * L112-121) and Conduit.getReplacement (Conduit.java L123-131). The
   * junctionReplacement field + this logic live on the block classes in
   * Java; the port's block defs are outside this file's ownership, so the
   * dispatch is here (exact Java logic, same conditions):
   *   cont(d4(req.rotation)) && cont(d4(req.rotation - 2)) &&
   *   the tile's existing block is a conveyor/conduit rotated PERPENDICULAR
   *   (mod(existingBuild.rotation - req.rotation, 2) == 1)
   * where cont(p) = a line plan exists at the neighbor position (the Java
   * instanceof conjunct is on req.block — constant true per family).
   */
  private lineReplacement(plan: BuildPlan): Block | null {
    const block = plan.block;
    if (block === null) return null;
    const conveyor = block instanceof ConveyorBlock;
    const conduit = !conveyor && block instanceof ConduitBlock;
    if (!conveyor && !conduit) return block; // Java default: `this`

    // Java Conveyor.init L67 / Conduit.init L64 (reinforced-conduit overrides
    // it in Blocks.java L2425; ducts have none — Duct.java L69).
    const junction: Block | null = conveyor
      ? Blocks.junction
      : (block as ConduitBlock & { junctionReplacement?: Block | null }).junctionReplacement ?? Blocks.liquidJunction;
    if (junction == null) return block;

    // cont(p): any line plan at the neighbor position (Java: the plan set is
    // checked with req.block's family as a constant conjunct)
    const cont = (rot: number): boolean => {
      const p = Geometry.d4[Mathf.mod(rot, 4)];
      return this.linePlans.some((o) => o.x === plan.x + p.x && o.y === plan.y + p.y);
    };
    if (!cont(plan.rotation) || !cont(plan.rotation - 2)) return block;

    // the EXISTING block must be a perpendicular conveyor/conduit
    const tile = world.tile(plan.x, plan.y);
    if (tile === null || tile.build === null) return block;
    const existing = conveyor
      ? tile.block instanceof ConveyorBlock
      : tile.block instanceof ConduitBlock;
    if (!existing) return block;
    return Mathf.mod(tile.build.rotation - plan.rotation, 2) === 1 ? junction : block;
  }

  /** InputHandler.iterateLine. */
  private iterateLine(startX: number, startY: number, endX: number, endY: number): LinePoint[] {
    const block = this.block;
    const input = Core.input;
    let diagonal = input !== null && input.keyDown(KeyCode.controlLeft);
    // Java InputHandler.iterateLine L2432-2434: the mobile "swapdiagonal"
    // setting flips diagonal mode (SettingsMenuDialog.java L567 forces the
    // setting off on desktop, so this only ever fires on mobile).
    if (Vars.mobile && settings.getBool('swapdiagonal', false)) diagonal = !diagonal;
    if (block !== null && block.swapDiagonalPlacement) diagonal = !diagonal;

    let endRotation = -1;
    const startBuild = world.build(startX, startY);
    const endBuild = world.build(endX, endY);

    let points: { x: number; y: number }[];
    if (diagonal && (block === null || block.allowDiagonal)) {
      // Placement.upgradeLine (Java InputHandler.java L2443-2445: start AND end
      // are ChainedBuildings — NOT "have a next": dragging along a chain to
      // its TIP (end has no next) still upgrades, W12-R4 D14) + canReplace on
      // both ends.
      if (
        block !== null && this.isChained(startBuild) && this.isChained(endBuild) &&
        endBuild!.block !== null && startBuild!.block !== null &&
        block.canReplace(endBuild!.block!) && block.canReplace(startBuild!.block!)
      ) {
        points = this.upgradeLine(startX, startY, endX, endY);
      } else {
        points = this.pathfindLine(block !== null && block.conveyorPlacement, startX, startY, endX, endY);
      }
    } else if (block !== null && block.allowRectanglePlacement) {
      points = this.normalizeRectangle(startX, startY, endX, endY, block.size);
    } else {
      points = this.normalizeLine(startX, startY, endX, endY);
    }

    // Java L2455-2460: endRotation = end.rotation when the second-to-last
    // point is not a chained building (isChained, not chainNext).
    if (points.length > 1 && this.isChained(endBuild)) {
      const secondToLast = points[points.length - 2];
      const prevBuild = world.build(secondToLast.x, secondToLast.y);
      if (!this.isChained(prevBuild)) {
        endRotation = endBuild!.rotation;
      }
    }

    // Java InputHandler.iterateLine L2462-2464: block.changePlacementPath(points,
    // rotation, diagonal) — the per-block line path transform (W15-F7). Vanilla
    // overrides: power nodes / beam nodes / lights / bridges place SPARSELY
    // (Placement.calculateNodes) instead of filling every tile of the line.
    if (block !== null) {
      this.changePlacementPath(points, block, this.rotation, diagonal);
    }

    const angle = Angles2.angle(startX, startY, endX, endY);
    let baseRotation = this.rotation;
    if (!this.overrideLineRotation || diagonal) {
      baseRotation = (startX === endX && startY === endY) ? this.rotation : Math.trunc((angle + 45) / 90) % 4;
    }

    const out: LinePoint[] = [];
    // last placed point's coverage rect (multiblock de-overlap, Java Tmp.r3)
    let lastX = -1, lastY = -1, lastW = 0, lastH = 0;

    for (let i = 0; i < points.length; i++) {
      const point = points[i];

      if (block !== null) {
        const s = block.size * tilesize;
        const px = point.x * tilesize + block.offset - s / 2;
        const py = point.y * tilesize + block.offset - s / 2;
        if (px < lastX + lastW && px + s > lastX && py < lastY + lastH && py + s > lastY) {
          continue; // overlaps a previously placed line piece
        }
        lastX = px; lastY = py; lastW = s; lastH = s;
      }

      const next = i === points.length - 1 ? null : points[i + 1];
      let rotation = baseRotation;
      // Java L2484: `!ignoreLineRotation || mobile` — on mobile even
      // ignoreLineRotation blocks (turrets, BeamDrill, WallCrafter) keep the
      // per-segment line rotation; the ignore applies on desktop only.
      if ((!this.overrideLineRotation || diagonal) && !(block !== null && block.ignoreLineRotation && !Vars.mobile)) {
        let result = baseRotation;
        if (next !== null) {
          result = Tile.relativeToCoords(point.x, point.y, next.x, next.y);
        } else if (endRotation !== -1) {
          result = endRotation;
        } else if (block !== null && block.conveyorPlacement && i > 0) {
          const prev = points[i - 1];
          result = Tile.relativeToCoords(prev.x, prev.y, point.x, point.y);
        }
        if (result !== -1) rotation = result;
      } else {
        rotation = this.rotation;
      }

      out.push({ x: point.x, y: point.y, rotation });
    }
    return out;
  }

  /**
   * Java InputHandler.iterateLine L2462-2464 → block.changePlacementPath(points,
   * rotation, diagonal) dispatch (W15-F7). Vanilla overrides:
   * - PowerNode.java L179-181: Placement.calculateNodes with
   *   overlaps(world.tile(p), world.tile(o)) — PowerNode.overlaps(Tile, Tile)
   *   (L216-219). A power node drag places SPARSELY LINKED nodes, not a solid
   *   line (round-8 item 10).
   * - BeamNode.java L108-112: same, but ONLY when !diagonal, with a Chebyshev
   *   range + size - 1 predicate.
   * - LightBlock.java L55-58: circle with placeRadius2 = pow(radius*0.7/ts, 2)*3.
   * - ItemBridge.java L193-195 and DirectionBridge.java L90-92 (duct bridges,
   *   DuctBridge extends DirectionBridge): Chebyshev <= range — bridge drags
   *   place only the two ends + intermediate nodes that can span the gaps.
   * All other blocks keep the raw normalized line (Block.changePlacementPath
   * is a no-op).
   */
  private changePlacementPath(points: { x: number; y: number }[], block: Block, rotation: number, diagonal: boolean): void {
    if (block instanceof PowerNodeBlock) {
      // PowerNode.overlaps(Tile, Tile) — circle(src.worldx()+offset,
      // src.worldy()+offset, laserRange*ts) vs rect centered
      // other.worldx()+offset with THIS block's size (Java L218 quirk: the
      // other node's rect uses the placed block's size/offset, not its own);
      // a null tile on either side counts as overlapping (L217).
      const range = block.laserRange * tilesize;
      const size = block.size * tilesize;
      this.calculateNodes(points, block, rotation, (p, o) => {
        if (world.tile(p.x, p.y) === null || world.tile(o.x, o.y) === null) return true;
        return circleRectOverlap(
          p.x * tilesize + block.offset, p.y * tilesize + block.offset, range,
          o.x * tilesize + block.offset - size / 2, o.y * tilesize + block.offset - size / 2, size, size
        );
      });
    } else if (block instanceof BeamNodeBlock) {
      // Java BeamNode: `if(!diagonal)` — a Ctrl-drag keeps the raw line.
      if (!diagonal) {
        const range = block.range + block.size - 1;
        this.calculateNodes(points, block, rotation, (p, o) => Math.max(Math.abs(p.x - o.x), Math.abs(p.y - o.y)) <= range);
      }
    } else if (block instanceof LightBlockDef) {
      const placeRadius2 = Math.pow((block.radius * 0.7) / tilesize, 2) * 3;
      this.calculateNodes(points, block, rotation, (p, o) => {
        const dx = p.x - o.x, dy = p.y - o.y;
        return dx * dx + dy * dy <= placeRadius2;
      });
    } else if (block instanceof DirectionBridgeBlock) {
      // DirectionBridge.java L31 `public int range = 4;` — the Java class
      // default; the port's ItemBridgeBlock base inits range = 0 and the
      // duct-bridge def does not override it, so the class default is applied
      // here (Java DuctBridge inherits 4).
      const range = block.range > 0 ? block.range : 4;
      this.calculateNodes(points, block, rotation, (p, o) => Math.max(Math.abs(p.x - o.x), Math.abs(p.y - o.y)) <= range);
    } else if (block instanceof ItemBridgeBlock) {
      // ItemBridge family: bridge-conveyor / phase-conveyor / bridge-conduit /
      // phase-conduit (all set `range` in their defs). DirectionBridge is a
      // separate Java hierarchy (handled above).
      const range = block.range;
      this.calculateNodes(points, block, rotation, (p, o) => Math.max(Math.abs(p.x - o.x), Math.abs(p.y - o.y)) <= range);
    }
  }

  /**
   * Placement.calculateNodes (Placement.java L92-125) — "calculates optimal
   * node placement for nodes with spacing. Used for bridges and power nodes."
   * Keeps the first/last points and any validPlace point of the line, then
   * greedily links each kept node to the FURTHEST later node that overlaps it.
   * Mutates `points` in place (Java clears + refills the same Seq).
   */
  private calculateNodes(points: { x: number; y: number }[], block: Block, rotation: number,
    overlapper: (point: { x: number; y: number }, other: { x: number; y: number }) => boolean): void {
    // Java L96: base.selectFrom(points, p == first || p == peek || validPlace)
    const base = points.filter(
      (p) => p === points[0] || p === points[points.length - 1] || this.validPlace(p.x, p.y, block, rotation)
    );
    const result: { x: number; y: number }[] = [];
    let addedLast = false;

    let i = 0;
    outer: while (i < base.length) {
      const point = base[i];
      result.push(point);
      if (i === base.length - 1) addedLast = true;

      // find the furthest node that overlaps this one (Java L106-115)
      for (let j = base.length - 1; j > i; j--) {
        if (overlapper(point, base[j])) {
          // add node to list and start searching for node that overlaps the next one
          i = j;
          continue outer;
        }
      }

      // if it got here, that means nothing was found. try to proceed to the next node anyway
      i++;
    }

    if (!addedLast && base.length > 0) result.push(base[base.length - 1]);

    points.length = 0;
    points.push(...result);
  }

  /** Placement.isSidePlace (Placement.java L127-129). */
  private isSidePlace(plans: BuildPlan[]): boolean {
    return plans.length > 1 &&
      Mathf.mod(Tile.relativeToCoords(plans[0].x, plans[0].y, plans[1].x, plans[1].y) - plans[0].rotation, 2) === 1;
  }

  /**
   * Java ItemBridge.positionsValid (ItemBridge.java L157-164; DirectionBridge
   * L198-206 — identical bodies): same row/column and within the bridge's
   * range. `range` here follows the Java class defaults (DirectionBridge
   * fields default to 4, ItemBridge to its per-block value).
   */
  private bridgePositionsValid(bridge: Block, x1: number, y1: number, x2: number, y2: number): boolean {
    const range = bridge instanceof DirectionBridgeBlock ? (bridge.range > 0 ? bridge.range : 4) : (bridge as ItemBridgeBlock).range;
    if (x1 === x2) {
      return Math.abs(y1 - y2) <= range;
    } else if (y1 === y2) {
      return Math.abs(x1 - x2) <= range;
    }
    return false;
  }

  /**
   * The shared placeable predicate of Placement.calculateBridges (ItemBridge
   * variant L143-145, DirectionBridge variant L218-220): a plan is placeable
   * when validPlace (or the same block is already there — "don't count the
   * same block as inaccessible") AND it is not a mis-rotated avoid-family
   * building (everything except the first plan).
   */
  private bridgePlaceable(plans: BuildPlan[], plan: BuildPlan, avoid: (b: Block) => boolean): boolean {
    const tile = plan.tile();
    const build = world.build(plan.x, plan.y);
    return (
      (this.validPlace(plan.x, plan.y, plan.block!, plan.rotation) || (tile !== null && tile.block === plan.block)) &&
      !(plan !== plans[0] && build !== null && build.rotation !== plan.rotation && avoid(tile!.block))
    );
  }

  /**
   * Placement.calculateBridges(plans, ItemBridge bridge, hasJunction, avoid)
   * (Placement.java L131-208) — converts the unplaceable stretches of a
   * dragged conveyor/conduit line into bridge-conveyor links: both gap ends
   * become the bridge block and the near end (or far end, `rotated`) carries
   * the relative Point2 link config. Mutates `plans` in place (plans.set).
   */
  private calculateBridges(plans: BuildPlan[], bridge: ItemBridgeBlock, hasJunction: boolean, avoid: (b: Block) => boolean): void {
    if (this.isSidePlace(plans) || plans.length === 0) return;

    // check for orthogonal placement + unlocked state (Java L138-141)
    if (!(plans[0].x === plans[plans.length - 1].x || plans[0].y === plans[plans.length - 1].y) || !contentUnlockedNow(bridge)) {
      return;
    }

    const placeable = (plan: BuildPlan): boolean => this.bridgePlaceable(plans, plan, avoid);

    const result: BuildPlan[] = [];

    // Java L148: the first plan's tile faces the LAST plan (relative +2) →
    // the FAR end gets the link config instead of the near one.
    const firstTile = plans[0].tile();
    const rotated = firstTile !== null &&
      firstTile.absoluteRelativeTo(plans[plans.length - 1].x, plans[plans.length - 1].y) === Mathf.mod(plans[0].rotation + 2, 4);

    let i = 0;
    outer: while (i < plans.length) {
      const cur = plans[i];
      result.push(cur);

      // gap found (Java L156)
      if (i < plans.length - 1 && placeable(cur) && !placeable(plans[i + 1])) {
        let wereSame = true;

        // find the closest valid position within range
        for (let j = i + 1; j < plans.length; j++) {
          const other = plans[j];

          // out of range now, set to current position and keep scanning forward for next occurrence
          if (!this.bridgePositionsValid(bridge, cur.x, cur.y, other.x, other.y)) {
            // add 'missed' conveyors
            for (let k = i + 1; k < j; k++) {
              result.push(plans[k]);
            }
            i = j;
            continue outer;
          } else if (placeable(other)) {
            if (wereSame && hasJunction) {
              // the gap is fake, it's just conveyors that can be replaced with junctions
              i++;
              continue outer;
            } else {
              // found a link, assign bridges
              cur.block = bridge;
              other.block = bridge;
              if (rotated) {
                other.config = new Point2(cur.x - other.x, cur.y - other.y);
              } else {
                cur.config = new Point2(other.x - cur.x, other.y - cur.y);
              }

              i = j;
              continue outer;
            }
          }

          if (other.tile() !== null && !avoid(other.tile()!.block)) {
            wereSame = false;
          }
        }

        // if it got here, that means nothing was found. this likely means there's a bunch of stuff at the end; add it and bail out
        for (let j = i + 1; j < plans.length; j++) {
          result.push(plans[j]);
        }
        break;
      } else {
        i++;
      }
    }

    plans.length = 0;
    plans.push(...result);
  }

  /**
   * Placement.calculateBridges(plans, DirectionBridge bridge, hasJunction,
   * avoid) (Placement.java L210-276) — the duct-bridge variant: same gap
   * scan, but the linked plans only become the bridge block (duct bridges
   * auto-link by rotation; no config assignment, no `rotated` case).
   */
  private calculateBridgesDirection(plans: BuildPlan[], bridge: DirectionBridgeBlock, hasJunction: boolean, avoid: (b: Block) => boolean): void {
    if (this.isSidePlace(plans) || plans.length === 0) return;

    // check for orthogonal placement + unlocked state (Java L213-216)
    if (!(plans[0].x === plans[plans.length - 1].x || plans[0].y === plans[plans.length - 1].y) || !contentUnlockedNow(bridge)) {
      return;
    }

    const placeable = (plan: BuildPlan): boolean => this.bridgePlaceable(plans, plan, avoid);

    const result: BuildPlan[] = [];

    let i = 0;
    outer: while (i < plans.length) {
      const cur = plans[i];
      result.push(cur);

      // gap found (Java L230)
      if (i < plans.length - 1 && placeable(cur) && !placeable(plans[i + 1])) {
        let wereSame = true;

        // find the closest valid position within range
        for (let j = i + 1; j < plans.length; j++) {
          const other = plans[j];

          // out of range now, set to current position and keep scanning forward for next occurrence
          if (!this.bridgePositionsValid(bridge, cur.x, cur.y, other.x, other.y)) {
            // add 'missed' conveyors
            for (let k = i + 1; k < j; k++) {
              result.push(plans[k]);
            }
            i = j;
            continue outer;
          } else if (placeable(other)) {
            if (wereSame && hasJunction) {
              // the gap is fake, it's just conveyors that can be replaced with junctions
              i++;
              continue outer;
            } else {
              // found a link, assign bridges
              cur.block = bridge;
              other.block = bridge;
              i = j;
              continue outer;
            }
          }

          if (other.tile() !== null && !avoid(other.tile()!.block)) {
            wereSame = false;
          }
        }

        // if it got here, that means nothing was found. this likely means there's a bunch of stuff at the end; add it and bail out
        for (let j = i + 1; j < plans.length; j++) {
          result.push(plans[j]);
        }
        break;
      } else {
        i++;
      }
    }

    plans.length = 0;
    plans.push(...result);
  }

  /**
   * Java InputHandler.updateLine L1960 → block.handlePlacementLine(linePlans)
   * dispatch (W15-F7). Vanilla overrides:
   * - Conveyor.java L94-98 (incl. ArmoredConveyor; StackConveyor extends Block
   *   in Java — no pass): bridges = itemBridge, junction = junction →
   *   calculateBridges(itemBridge, hasJunction, avoid = Conveyor).
   * - Duct.java L123-127 (duct/large-duct; OverflowDuct extends Block — no
   *   pass): bridge = ductBridge, junctionReplacement is commented out in
   *   v159.7 → hasJunction FALSE, avoid = Duct | StackConveyor | Conveyor.
   * - Conduit.java L140-148: rotBridge (reinforced-bridge-conduit, a
   *   DirectionBridge) when set, else bridgeConduit; hasJunction TRUE, avoid
   *   = Conduit.
   * - ItemBridge.java L182-190 (bridge-conveyor / phase-conveyor /
   *   bridge-conduit / phase-conduit): consecutive in-range plans get the
   *   relative Point2 link config. DirectionBridge (duct bridges) has NO
   *   handlePlacementLine in Java — they auto-link by rotation.
   */
  private handlePlacementLine(): void {
    const block = this.block;
    const plans = this.linePlans;
    if (block === null || plans.length === 0) return;

    if (block instanceof ConveyorBlock) {
      // Java Conveyor.init L67-68: junctionReplacement = Blocks.junction,
      // bridgeReplacement = Blocks.itemBridge; hasJunctionReplacement =
      // junctionReplacement != null → true.
      this.calculateBridges(plans, Blocks.itemBridge, true, (b) => b instanceof ConveyorBlock);
    } else if (block instanceof DuctBlock) {
      // Java Duct.init L68: bridgeReplacement = Blocks.ductBridge; Duct.java
      // L125: hasJunction = junctionReplacement != null && ... → false.
      this.calculateBridgesDirection(plans, Blocks.ductBridge, false,
        (b) => b instanceof DuctBlock || b instanceof StackConveyorBlock || b instanceof ConveyorBlock);
    } else if (block instanceof ConduitBlock) {
      // Java Conduit.java L143-147: the rotBridge (reinforced conduit only,
      // wired in blocks.ts) when it is a DirectionBridge, else the plain
      // bridgeReplacement (init L65 → bridgeConduit); hasJunction hardcoded
      // true; avoid = Conduit.
      const rot = (block as ConduitBlock & { rotBridgeReplacement?: Block | null }).rotBridgeReplacement ?? null;
      if (rot instanceof DirectionBridgeBlock) {
        this.calculateBridgesDirection(plans, rot, true, (b) => b instanceof ConduitBlock);
      } else {
        this.calculateBridges(plans, Blocks.bridgeConduit, true, (b) => b instanceof ConduitBlock);
      }
    } else if (block instanceof ItemBridgeBlock && !(block instanceof DirectionBridgeBlock)) {
      // Java ItemBridge.handlePlacementLine L182-190.
      for (let i = 0; i < plans.length - 1; i++) {
        const cur = plans[i];
        const next = plans[i + 1];
        if (this.bridgePositionsValid(block, cur.x, cur.y, next.x, next.y)) {
          cur.config = new Point2(next.x - cur.x, next.y - cur.y);
        }
      }
    }
  }

  /** Placement.normalizeLine — two points into one straight line, no diagonals. */
  private normalizeLine(startX: number, startY: number, endX: number, endY: number): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];
    if (Math.abs(startX - endX) > Math.abs(startY - endY)) {
      const sign = Mathf.signum(endX - startX);
      for (let i = 0; i <= Math.abs(startX - endX); i++) {
        points.push({ x: startX + i * sign, y: startY });
      }
    } else {
      const sign = Mathf.signum(endY - startY);
      for (let i = 0; i <= Math.abs(startY - endY); i++) {
        points.push({ x: startX, y: startY + i * sign });
      }
    }
    return points;
  }

  /** Placement.normalizeRectangle. */
  private normalizeRectangle(startX: number, startY: number, endX: number, endY: number, blockSize: number): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];
    const minX = Math.min(startX, endX), minY = Math.min(startY, endY);
    const maxX = Math.max(startX, endX), maxY = Math.max(startY, endY);

    for (let y = 0; y <= maxY - minY; y += blockSize) {
      for (let x = 0; x <= maxX - minX; x += blockSize) {
        points.push({ x: startX + x * Mathf.signum(endX - startX), y: startY + y * Mathf.signum(endY - startY) });
      }
    }
    return points;
  }

  /** Placement.pathfindLine — A* for conveyors (setting on), Bresenham no-diagonal otherwise. */
  private pathfindLine(conveyors: boolean, startX: number, startY: number, endX: number, endY: number): { x: number; y: number }[] {
    // "conveyorpathfinding" defaults to true (SettingsMenuDialog.checkPref)
    const conveyorPathfinding = true;
    if (conveyors && conveyorPathfinding) {
      const found = this.astar(startX, startY, endX, endY);
      if (found !== null) return found;
      return this.normalizeLine(startX, startY, endX, endY);
    }
    return this.lineNoDiagonal(startX, startY, endX, endY);
  }

  /** Bresenham2.lineNoDiagonal (arc) — orthogonal staircase line. */
  private lineNoDiagonal(startX: number, startY: number, endX: number, endY: number): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];
    const xDist = Math.abs(endX - startX);
    const yDist = -Math.abs(endY - startY);
    const xStep = startX < endX ? 1 : -1;
    const yStep = startY < endY ? 1 : -1;
    let error = xDist + yDist;
    let x = startX, y = startY;

    points.push({ x, y });
    while (x !== endX || y !== endY) {
      if (2 * error - yDist > xDist - 2 * error) {
        error += yDist;
        x += xStep;
      } else {
        error += xDist;
        y += yStep;
      }
      points.push({ x, y });
    }
    return points;
  }

  /** Java `instanceof ChainedBuilding` — the chained block family of the
   *  port (ConveyorBuild + ConduitBuild; DuctBuild is NOT chained,
   *  Conduit.java L155 vs Duct.java L130 — W11-R2b B5). A TYPE test only:
   *  it does not require a next building to exist (unlike chainNext). */
  private isChained(build: Building | null): boolean {
    return build instanceof ConveyorBuild || build instanceof ConduitBuild;
  }

  /** Placement.upgradeLine (Placement.java L77-89) — follow an existing
   *  chained conveyor/duct line. */
  private upgradeLine(startX: number, startY: number, endX: number, endY: number): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];
    let build = world.build(startX, startY);
    points.push({ x: startX, y: startY });
    const closed = new Set<number>();
    // Java L83: `build instanceof ChainedBuilding && (tile != end) &&
    // closed.add(id)` — the next-null check is INSIDE the loop (L84): a broken
    // chain falls back to pathfinding, reaching the TIP returns the points.
    while (
      this.isChained(build) && build!.tile !== null &&
      (build!.tile.x !== endX || build!.tile.y !== endY) && !closed.has(build!.id)
    ) {
      closed.add(build!.id);
      if (this.chainNext(build) === null) {
        return this.pathfindLine(true, startX, startY, endX, endY);
      }
      build = this.chainNext(build);
      if (build === null || build.tile === null) break;
      points.push({ x: build.tile.x, y: build.tile.y });
      if (points.length > 500) break;
    }
    if (build === null || build.tile === null || build.tile.x !== endX || build.tile.y !== endY) {
      return this.pathfindLine(true, startX, startY, endX, endY);
    }
    return points;
  }

  /** ChainedBuilding.next() — the chained continuation of a conveyor/conduit. */
  private chainNext(build: Building | null): Building | null {
    // Java ChainedBuilding family (iterateLine upgradeLine/endRotation):
    // ConveyorBuild and ConduitBuild implement it; DuctBuild does NOT
    // (Conduit.java L155 vs Duct.java L130 — W11-R2b B5: the old code had
    // them swapped, leaving the conduit line-chain dead).
    if (build instanceof ConveyorBuild) return build.nextc;
    if (build instanceof ConduitBuild) {
      // Java ConduitBuild.next() (Conduit.java L261-267): the faced building
      // if it is a ConduitBuild — NO team check (W12-R4 D14).
      if (build.tile === null) return null;
      const d = Geometry.d4[build.rotation];
      const front = world.build(build.tile.x + d.x, build.tile.y + d.y);
      return front instanceof ConduitBuild ? front : null;
    }
    return null;
  }

  /** Placement.tileHeuristic. */
  private astarTileHeuristic(tile: Tile, other: Tile, parents: Map<number, number>): number {
    const block = this.block;
    const otherBlock = other.block;
    const floor = other.floor as FloorBlock;
    if ((!otherBlock.alwaysReplace && !(block !== null && block.canReplace(otherBlock))) || floor.isDeep?.() === true) {
      return 20;
    }
    const parentPos = parents.get(tile.pos());
    if (parentPos !== undefined) {
      const prev = world.tile(parentPos);
      if (prev !== null && Tile.relativeToCoords(tile.x, tile.y, prev.x, prev.y) !== Tile.relativeToCoords(other.x, other.y, tile.x, tile.y)) {
        return 8;
      }
    }
    return 1;
  }

  /** Placement.validNode. */
  private astarValidNode(other: Tile): boolean {
    const block = this.block;
    if (block !== null && block.canReplace(other.block)) return true;
    return other.block.alwaysReplace;
  }

  /** Placement.astar — A* over tiles with the conveyor heuristics; null = no path. */
  private astar(startX: number, startY: number, endX: number, endY: number): { x: number; y: number }[] | null {
    const start = world.tile(startX, startY);
    const end = world.tile(endX, endY);
    if (start === end || start === null || end === null) return null;

    const nodeLimit = 1000;
    const costs = new Map<number, number>();
    const parents = new Map<number, number>();
    const closed = new Set<number>();

    // binary min-heap of (pos, f) — f is fixed at insertion (costs never mutate)
    const heap: { pos: number; f: number }[] = [];
    const push = (pos: number, f: number): void => {
      heap.push({ pos, f });
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p].f <= heap[i].f) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = (): { pos: number; f: number } | undefined => {
      if (heap.length === 0) return undefined;
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = 2 * i + 2;
          let m = i;
          if (l < heap.length && heap[l].f < heap[m].f) m = l;
          if (r < heap.length && heap[r].f < heap[m].f) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };

    const h = (t: Tile): number => Math.abs(t.x - end.x) + Math.abs(t.y - end.y);
    push(start.pos(), h(start));

    let found = false;
    let totalNodes = 0;
    let endPos = -1;
    while (heap.length > 0 && totalNodes++ < nodeLimit) {
      const next = pop()!;
      const npos = next.pos;
      const baseCost = costs.get(npos) ?? 0;
      const ntile = world.tile(npos);
      if (ntile === end) {
        found = true;
        endPos = npos;
        break;
      }
      closed.add(npos);
      if (ntile === null) continue;
      for (const point of Geometry.d4) {
        const newx = ntile.x + point.x, newy = ntile.y + point.y;
        const child = world.tile(newx, newy);
        if (child !== null && this.astarValidNode(child)) {
          if (!closed.has(child.pos())) {
            closed.add(child.pos());
            parents.set(child.pos(), npos);
            costs.set(child.pos(), this.astarTileHeuristic(ntile, child, parents) + baseCost);
            push(child.pos(), (costs.get(child.pos()) ?? 0) + h(child));
          }
        }
      }
    }

    if (!found) return null;

    const points: { x: number; y: number }[] = [];
    points.push({ x: endX, y: endY });
    let currentPos = endPos;
    let total = 0;
    while (currentPos !== start.pos() && total++ < nodeLimit) {
      const parentPos = parents.get(currentPos);
      if (parentPos === undefined) return null;
      points.push({ x: Point2.x(parentPos), y: Point2.y(parentPos) });
      currentPos = parentPos;
    }
    points.reverse();
    return points;
  }

  private flushLinePlans(): void {
    // Java DesktopInput: shift (boost) held on release → flushPlansReverse
    const input = Core.input;
    const reverse = input !== null && input.keyDown(KeyCode.shiftLeft);
    const plans = reverse ? [...this.linePlans].reverse() : this.linePlans;
    for (const plan of plans) {
      this.placeAt(plan.x, plan.y, plan.block, plan.rotation);
    }
  }

  /**
   * Java InputHandler.flushPlans (InputHandler.java L1823-1832): queue every
   * VALID plan of the schematic ghosts as a copy — the ghosts themselves stay
   * active (Java keeps selectPlans; the schematic can be stamped repeatedly
   * until deselected). Affordability is enforced by the plan queue itself
   * (Java BuilderComp: plans wait for core items — the hasAll/stuck pass in
   * updateBuildPlans here). Port deviation shared with placeAt: a duplicate
   * plan for the same tile+block is not re-queued.
   */
  private flushPlans(plans: BuildPlan[]): void {
    for (const plan of plans) {
      if (plan.block === null) continue;
      // Java flushSelectPlans/flushPlans (L1798/L1825): ignoreUnits = true.
      if (!this.validPlace(plan.x, plan.y, plan.block, plan.rotation, null, true)) continue;
      const copy = new BuildPlan(plan.x, plan.y, plan.rotation, plan.block, plan.config);
      if (!this.plans.some((p) => p.x === copy.x && p.y === copy.y && !p.breaking && p.block === copy.block)) {
        this.plans.push(copy);
      }
    }
  }

  // -- remove selection (InputHandler.removeSelection) -------------------------

  /** InputHandler.maxLength — the break-selection rectangle is clamped to this. */
  private static readonly maxLength = 100;

  /** Placement.normalizeArea (snap=false): clamp the drag to maxLength per axis. */
  private clampSelection(x1: number, y1: number, x2: number, y2: number, maxLength: number): { x1: number; y1: number; x2: number; y2: number } {
    if (Math.abs(x2 - x1) > maxLength) x2 = Mathf.signum(x2 - x1) * maxLength + x1;
    if (Math.abs(y2 - y1) > maxLength) y2 = Mathf.signum(y2 - y1) * maxLength + y1;
    return { x1, y1, x2, y2 };
  }

  /** Java InputHandler.removeSelection (L1870-1921): break every breakable
   * building in the (per-axis clamped) drag rectangle and drop overlapping
   * place plans. DesktopInput passes maxSchematicSize while a schematic
   * drag (F held) is armed. flush=true (the boolean overload, L1875-1877 —
   * used by MobileInput's line-break release, MobileInput.java L577) does
   * NOT break instantly: it queues breaking BuildPlans into selectPlans for
   * the mobile confirm-✓ flow (MobileInput.java L251-253 breaks them via
   * tryBreakBlock) and additionally drops overlapping PLACE plans from
   * selectPlans (L1911-1920 — desktop flush=false never touches selectPlans
   * there). W17-A13. */
  removeSelection(x1: number, y1: number, x2: number, y2: number, maxLength: number = InputHandlerImpl.maxLength, flush = false): void {
    ({ x1, y1, x2, y2 } = this.clampSelection(x1, y1, x2, y2, maxLength));
    // Java normalizeArea L446-455: swap to min-corner (W12-R4 D1)
    if (x2 < x1) { const t = x2; x2 = x1; x1 = t; }
    if (y2 < y1) { const t = y2; y2 = y1; y1 = t; }
    const minX = x1, maxX = x2, minY = y1, maxY = y2;

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        if (!flush) {
          // Java L1891-1892: desktop breaks instantly (tryBreakBlock itself
          // re-checks validBreak, InputHandler.java L2342-2346)
          if (this.validBreak(x, y)) {
            this.tryBreakBlock(x, y);
          }
        } else {
          // W17-A13 — Java L1887-1895: world.tileBuilding resolves a
          // multi-block building to its ORIGIN tile; a breaking BuildPlan is
          // queued at the origin unless one is already queued on that exact
          // tile (identity compare, like Java's r.tile() == tile).
          const tile = world.tileBuilding(x, y);
          if (tile === null) continue;
          if (this.validBreak(tile.x, tile.y)
            && !this.selectPlans.some((r) => r.tile() === tile)) {
            this.selectPlans.push(new BuildPlan(tile.x, tile.y));
          }
        }
      }
    }

    // remove overlapping place plans (Java InputHandler.removeSelection
    // L1899-1920): a plan is dropped when its BLOCK-BOUNDS rect overlaps the
    // selection rect — 1x1 queued plans one tile OUTSIDE the break-drag
    // survive, ≥3x3 partially-overlapping plans do not (the old ±1-tile
    // point window got both wrong).
    // Java Placement.normalizeArea (L446-455) SWAPS the endpoints so x≤x2,
    // y≤y2 before InputHandler reads them — the rect is always a
    // positive-extent min-corner rect (W12-R4 D1; the old "vanilla quirk"
    // comment misread normalizeArea and kept negative extents, letting
    // reversed drags skip plans vanilla cancels).
    const selX = Math.min(x1, x2) * tilesize;
    const selY = Math.min(y1, y2) * tilesize;
    const selW = Math.abs(x2 - x1) * tilesize;
    const selH = Math.abs(y2 - y1) * tilesize;
    for (let i = this.plans.length - 1; i >= 0; i--) {
      const plan = this.plans[i];
      if (plan.breaking || plan.block === null) continue;
      plan.bounds(tmpBounds1);
      const r = tmpBounds1;
      // arc Rect.overlaps (strict)
      if (r.x < selX + selW && r.x + r.w > selX && r.y < selY + selH && r.y + r.h > selY) {
        this.plans.splice(i, 1);
      }
    }

    // W17-A13 — Java L1911-1920: while flushing, overlapping PLACE plans are
    // also dropped from the PENDING selectPlans queue (the breaking plans
    // queued above are `breaking` and survive); desktop (flush=false) never
    // touches selectPlans here — "don't remove plans on desktop, where
    // flushing is false".
    if (flush) {
      for (let i = this.selectPlans.length - 1; i >= 0; i--) {
        const sp = this.selectPlans[i];
        if (sp.breaking || sp.block === null) continue;
        sp.bounds(tmpBounds1);
        const r2 = tmpBounds1;
        if (r2.x < selX + selW && r2.x + r2.w > selX && r2.y < selY + selH && r2.y + r2.h > selY) {
          this.selectPlans.splice(i, 1);
        }
      }
    }

    // Java L1925-1935: drop overlapping TEAM rebuild plans (ghost blocks;
    // block.bounds(plan.x, plan.y) — the centered form).
    {
      const data = Vars.player.team.data();
      for (let i = data.plans.length - 1; i >= 0; i--) {
        const bp = data.plans[i];
        const b = bp.block as Block | null;
        if (b === null) continue;
        const r = blockCenterBounds(b, bp.x, bp.y, tmpBounds2);
        if (r.x < selX + selW && r.x + r.w > selX && r.y < selY + selH && r.y + r.h > selY) {
          bp.removed = true;
          data.plans.splice(i, 1);
        }
      }
    }
  }

  /** Java InputHandler.rebuildArea (L2327-2351) — the B (Binding.rebuildSelect,
   * Binding.java L33) release action (DesktopInput.java L637-643, W23-A2):
   * normalize the drag rect (Placement.normalizeArea x1,y1,x2,y2,rotation,
   * false, 999999999 — no snap, effectively unclamped), queue a build plan
   * for every TEAM rebuild plan (destroyed-block BlockPlan) whose footprint
   * overlaps it, then try repairing every derelict building inside the rect
   * (deduped by tile pos). */
  rebuildArea(x1: number, y1: number, x2: number, y2: number): void {
    ({ x1, y1, x2, y2 } = this.clampSelection(x1, y1, x2, y2, 999999999));
    // normalizeArea L446-455: swap to min-corner (x ≤ x2, y ≤ y2)
    if (x2 < x1) { const t = x2; x2 = x1; x1 = t; }
    if (y2 < y1) { const t = y2; y2 = y1; y1 = t; }
    // Java Tmp.r1: the rect in WORLD units — note NO ±tilesize/2 margin here
    // (raw normalizeArea, unlike normalizeDrawArea)
    const selX = x1 * tilesize;
    const selY = y1 * tilesize;
    const selW = (x2 - x1) * tilesize;
    const selH = (y2 - y1) * tilesize;

    // player.unit() — Java would NPE on a dead unit; the port guards
    const unit = this.playerUnit();
    if (unit === null || unit.dead) return;

    for (const plan of Vars.player.team.data().plans) {
      const block = plan.block as Block | null;
      if (block === null) continue;
      // arc Rect.overlaps (strict) — block.bounds(plan.x, plan.y, Tmp.r2)
      const r = blockCenterBounds(block, plan.x, plan.y, tmpBounds2);
      if (r.x < selX + selW && r.x + r.w > selX && r.y < selY + selH && r.y + r.h > selY) {
        // W26-C: BuildPlan satisfies BuildPlanLike structurally at runtime
        // (addBuild reads x/y only; the port's BuildPlan lacks Java's set()),
        // so a local double-cast — no import-block edit while W26-A works in
        // this file. (NOTE: the cast must stay on the new-expression's line —
        // TS1005 parses a newline-separated `as` as a new argument.)
        unit.addBuild(new BuildPlan(plan.x, plan.y, plan.rotation, block, plan.config) as unknown as import('../logic/logic').BuildPlanLike);
      }
    }

    this.rebuildIntSet.clear();
    for (let x = x1; x <= x2; x++) {
      for (let y = y1; y <= y2; y++) {
        const tile = world.tileBuilding(x, y);
        if (tile !== null && tile.build !== null && this.rebuildIntSet.add(tile.pos())) {
          this.tryRepairDerelict(tile);
        }
      }
    }
  }

  // -- build plan progress (Java BuilderComp.updateBuildLogic) ------------------

  /** The construction site the player builder is currently working (Java
   *  BuilderComp's active plan — updateBuildPlans rotates to it each frame).
   *  W17-A6: public — the player-builder probe (setPlayerBuilderProbe at the
   *  bottom of this file) reads it for unit.activelyBuilding()/buildPlan(). */
  activeSite: ConstructBuild | null = null;

  /**
   * Java BuilderComp.validatePlans (L57-74): drop plans whose target is gone
   * or already satisfied (break plan on air / place plan whose block is
   * already there with the requested rotation).
   */
  private validatePlans(): void {
    for (let i = this.plans.length - 1; i >= 0; i--) {
      const plan = this.plans[i];
      const tile = world.tile(plan.x, plan.y);
      const block = plan.breaking ? null : plan.block;
      if (
        tile === null ||
        (plan.breaking && tile.block.isAir()) ||
        (block !== null && tile.block === block &&
          (!block.rotate || (tile.build !== null && tile.build.rotation === plan.rotation)))
      ) {
        this.plans.splice(i, 1);
      }
    }
  }

  /**
   * Java BuilderComp.shouldSkip (L246-251): whether this plan should be
   * passed over in favor of a later one — it is STUCK (progress not moving
   * AND the core lacks the full requirements) or the core holds under
   * min(amount, 15) of a requirement that still costs something. Rotation
   * and derelict-repair plans need no resources — never skipped (Java
   * plan.isRotation(team) / plan.isDerelictRepair()).
   */
  private shouldSkip(plan: BuildPlan, core: Building): boolean {
    if (state.rules.infiniteResources || state.rules.editor || plan.breaking || plan.block === null ||
      plan.isRotation(Vars.player.team) || plan.isDerelictRepair()) return false;
    const items = core.items;
    if (items === null) return false;
    const reqs = plan.block.requirements;
    // Java: plan.stuck && !core.items.has(plan.block.requirements) (the
    // ItemStack[] overload = has ALL of them)
    if (plan.stuck && !reqs.every((r) => items.has(r.item, r.amount))) return true;
    // Java: !core.items.has(i.item, Math.min(i.amount, 15)) &&
    //       Mathf.round(i.amount * buildCostMultiplier) > 0
    return reqs.some((r) =>
      !items.has(r.item, Math.min(r.amount, 15)) &&
      Math.round(r.amount * state.rules.buildCostMultiplier) > 0);
  }

  /** Drop a plan from the queue (Java plans.removeFirst()/remove(plan)). */
  /**
   * Java InputHandler.java L91 + isDroppingItem() — public state read by the
   * mobile pan gesture (MobileInput.java L952: panning is blocked while an
   * item-drop gesture is armed). W14-M1.
   */
  isDroppingItem(): boolean {
    return this.droppingItem;
  }

  private removePlan(plan: BuildPlan): void {
    const i = this.plans.indexOf(plan);
    if (i !== -1) this.plans.splice(i, 1);
  }

  /**
   * Create/match the construction site for ONE plan (Java BuilderComp
   * L163-218 — one iteration of the build loop). Returns the site the builder
   * should work on, or null (unusable plans are dropped from the queue; a
   * plan waiting for resources stays queued).
   */
  private workPlan(plan: BuildPlan, team: Team, core: Building | null, infinite: boolean): ConstructBuild | null {
    const tile = world.tile(plan.x, plan.y);
    if (tile === null) {
      this.removePlan(plan); // (validatePlans removed these; defensive)
      return null;
    }

    const site = tile.build instanceof ConstructBuild ? tile.build : null;

    if (site === null) {
      // -- no site yet: create it (Java Call.beginPlace / Call.beginBreak)
      if (plan.breaking) {
        if (!plan.initialized && this.validBreak(plan.x, plan.y)) {
          const made = deconstructSite(plan.x, plan.y, team);
          if (made !== null) {
            plan.initialized = true;
            return made;
          }
          // instantDeconstruct consumed the plan's target — drop it
          this.removePlan(plan);
          return null;
        }
        // Java L192-194: not a valid break → drop the plan
        this.removePlan(plan);
        return null;
      }

      const block = plan.block;
      if (block === null || plan.initialized) {
        // the site was destroyed mid-build — nothing left to build
        this.removePlan(plan);
        return null;
      }

      // Java L161 allowBuildCurrent: unlocked + placeable (the editor and
      // the wave team bypass this)
      const allow = state.rules.editor || placementUnlocked(block);
      // Java L164: validPlaceIgnoreUnits (re-validate the CURRENT tile)
      if (!allow || !this.validPlaceIgnoreUnits(plan.x, plan.y, block, plan.rotation)) {
        this.removePlan(plan);
        return null;
      }

      // Java L165: a unit standing on the footprint blocks the site —
      // rotate the plan to the BACK of the queue (L184-189)
      if (!this.checkNoUnitOverlap(block, plan.x, plan.y)) {
        this.removePlan(plan);
        this.plans.push(plan);
        return null;
      }

      // Java L166-172: hasAll — infinite, a rotation plan (quickRotate is
      // resolved in placeAt, but one can still arrive via schematics), a
      // DERELICT REPAIR (Build.beginPlace L95-118 — no items needed), or the
      // core has at least 1 of every requirement
      // (Math.min(round(amount * buildCostMultiplier), 1))
      const hasAll = infinite || plan.isRotation(team) ||
        (tile.team() === Team.derelict && tile.block === block && tile.build !== null &&
          block.allowDerelictRepair && state.rules.derelictRepair) ||
        core === null || core.items === null || block.requirements.every((s) =>
        core.items!.has(s.item, Math.min(Math.round(s.amount * state.rules.buildCostMultiplier), 1)));

      if (!hasAll) {
        plan.stuck = true; // Java L181-183: wait for resources, try next plan
        return null;
      }
      plan.stuck = false;

      const made = placeBlockSite(plan, team);
      if (made !== null) {
        plan.initialized = true;
        return made;
      }
      this.removePlan(plan);
      return null;
    }

    // -- site exists: match it against the plan
    if (site.team !== team && site.team !== Team.derelict) {
      // Java L196: enemy site → useless plan (a DERELICT site stays workable)
      this.removePlan(plan);
      return null;
    }
    if (!plan.breaking && site.deconstruct) {
      if (site.current === plan.block) {
        // Java L196 lets a place plan through when cb.current == current.block:
        // placing the SAME block over its own deconstruction site RESUMES
        // construction (ConstructBuild.construct flips the mode — see
        // flipSiteToConstruct; the accumulators are kept)
        flipSiteToConstruct(site, plan);
        plan.initialized = true;
      } else {
        // a different block's decon site — nothing left to build
        this.removePlan(plan);
        return null;
      }
    } else if (plan.breaking && !site.deconstruct) {
      // breaking a build SITE reverses it (refund what was consumed) —
      // Java: the builder calls entity.deconstruct, whose wasConstructing
      // branch resets the accumulators (flipSiteToDeconstruct)
      flipSiteToDeconstruct(site);
      plan.initialized = true;
    } else if (!plan.breaking && site.plan !== null && site.plan.block !== plan.block) {
      // Java L196: cb.current != current.block — a different block's site
      this.removePlan(plan);
      return null;
    }

    // this is the plan the builder works on this tick (Java: buildPlan())
    return site;
  }

  /**
   * Java BuilderComp.updateBuildLogic (L76-223): the plan queue is the player
   * unit's; construction SITES (ConstructBuild) do the requirement accounting
   * in their own updateTile (world/blocks/buildblock.ts). This pass:
   *  - validates plans (validatePlans above),
   *  - picks the first plan that is within type.buildRange and NOT shouldSkip
   *    (Java L114-146 rotates the queue; when EVERY plan is skippable the
   *    CLOSEST in-range one is worked anyway — Java rotates bestIndex to the
   *    head and processes it),
   *  - creates the site LAZILY when the core has at least 1 of every
   *    requirement (Java L163-189: hasAll → Call.beginPlace/beginBreak —
   *    before that the plan is only a ghost),
   *  - registers the player unit as builder of exactly ONE site per frame —
   *    a single builder works one block at a time (Java processes buildPlan()
   *    — the head — once per tick; the port's per-frame amount is delta-
   *    scaled in the site's updateTile, matching Java's buildCounter loop).
   */
  updateBuildPlans(): void {
    const unit = this.playerUnit();
    const clearActive = (): void => {
      if (this.activeSite !== null) {
        if (unit !== null && !unit.dead) this.activeSite.removeBuilder(unit);
        this.activeSite = null;
      }
    };

    if (this.plans.length === 0) {
      clearActive();
      return;
    }

    this.validatePlans();
    if (this.plans.length === 0) {
      clearActive();
      return;
    }

    // Java L90: !updateBuilding || !canBuild() → return (E toggles isBuilding)
    if (!this.isBuilding) {
      clearActive();
      return;
    }
    if (unit === null || unit.dead || !unit.added || !unit.canBuild()) {
      this.activeSite = null; // the site's own prune drops dead/removed units
      return;
    }

    const team = unit.team;
    const infinite = state.rules.infiniteResources || state.rules.editor;
    const core = team.data().core() as Building | null;

    // Java L108: no core to build with (and not infinite) → nothing to do.
    if (core === null && !infinite) return;

    // Java L101-104: sandbox instant-build (rules.instantBuild &&
    // rules.infiniteResources — Gamemode.sandbox sets both) processes the
    // ENTIRE queue in one update (maxPerFrame = plans.size): every site opens
    // now and finishes in its own updateTile this same frame (infinite →
    // construct/deconstruct finish on the first tick, ConstructBlock.java
    // L308/L382). Non-instant pacing is the single-plan pass below (per
    // frame — the port's buildCounter equivalent).
    if (state.rules.instantBuild && state.rules.infiniteResources) {
      for (const plan of [...this.plans]) {
        if (this.plans.includes(plan)) this.workPlan(plan, team, core, infinite);
      }
      // sites finish without builders in infinite mode — drop any stale
      // registration (validatePlans cleans the consumed plans next frame)
      clearActive();
      return;
    }

    // Java L94: infinite resources → every plan is "in range".
    const range = infinite ? Number.POSITIVE_INFINITY : unit.type.buildRange;
    let next: ConstructBuild | null = null;
    let nextPlan: BuildPlan | null = null;

    // Java L114-146: the closest in-range plan (bestIndex) is the fallback
    // when every plan is shouldSkip.
    let best: BuildPlan | null = null;
    let bestDst = Number.POSITIVE_INFINITY;

    for (let i = 0; i < this.plans.length; i++) {
      const plan = this.plans[i];

      // Java L123-124: dst = plan.dst2(this); within = dst <= finalPlaceDst²
      // (the plan's draw position includes block.offset — BuildPlan.drawx
      // L142-147; break plans carry the target block, BuildPlan ctor L55-60)
      const off = plan.block !== null ? plan.block.offset : 0;
      const dst = Mathf.dst2(unit.x, unit.y, plan.x * tilesize + off, plan.y * tilesize + off);
      if (!infinite && !(dst <= range * range)) continue; // Java L155

      if (dst < bestDst) {
        bestDst = dst;
        best = plan;
      }

      // Java L126: within && shouldSkip → keep the plan, try the next
      if (!infinite && !plan.breaking && core !== null && this.shouldSkip(plan, core)) continue;

      const site = this.workPlan(plan, team, core, infinite);
      if (site !== null) {
        next = site;
        nextPlan = plan;
        break;
      }
    }

    // all plans were skippable/out-of-supply: work the closest in-range one
    // anyway (Java L139-145 rotates bestIndex to the head, then processes it)
    if (next === null && best !== null && this.plans.includes(best)) {
      const site = this.workPlan(best, team, core, infinite);
      if (site !== null) {
        next = site;
        nextPlan = best;
      }
    }

    // Java L220-221: current.stuck = progress didn't move this tick;
    // current.progress = entity.progress (shouldSkip input for next frame)
    if (next !== null && nextPlan !== null) {
      nextPlan.stuck = Mathf.equal(nextPlan.progress, next.progressv);
      nextPlan.progress = next.progressv;
    }

    // register/unregister the player as the site's builder (the site consumes
    // at the sum of its builders' speeds in updateTile)
    if (next !== this.activeSite) {
      clearActive();
      if (next !== null) {
        next.addBuilder(unit);
        this.activeSite = next;
      }
    }
  }

  // -- tile tap (InputHandler.tileTapped) -------------------------------------

  /**
   * Java InputHandler.tileTapped (L1973-2028): dispatch a left-tap on a
   * tile's building. Returns whether the tap was CONSUMED — the DesktopInput
   * tap chain (L722-730) only begins shooting when every cursor-event
   * handler returned false, so a tap on a plain own building (conveyor,
   * wall, …) is NOT consumed here and falls through to shooting, exactly
   * like the original.
   *
   * Port notes (documented deviations):
   * - `planConfig.hide()` (L1974) is not ported (no plan-config UI);
   *   commandBuildings.clear() (L1978) IS ported (W17-A7).
   * - `this.selected` (+ the accent square in drawOverlays) is a port-only
   *   bookkeeping of the last interactable tap; Java has no equivalent field.
   * - The synthetic-block item inventory `inv.showFor` (L2016-2022) IS ported
   *   (W15-F6): ui/blockinv.ts BlockInventoryFragment.
   */
  tileTapped(build: Building | null): boolean {
    // Java L1975-1979: ONLY a null build hides the fragments and consumes
    // nothing (plus commandBuildings.clear() — W17-A7). A NON-interactable
    // build (enemy building) falls through the chain below — a shown config
    // fragment still consumes the tap (L1996-2005), it just never shows a
    // new one (W12-R4 D11: the old combined guard hid the config panel on
    // enemy-building taps where vanilla keeps it).
    if (build === null) {
      // Java L1974-1978: planConfig.hide() (W18-A13) + inv.hide() +
      // config.hideConfig() + commandBuildings.clear().
      this.selected = null;
      this.commandBuildings.length = 0; // W17-A7 (Java L1978)
      planConfig.hide();
      blockInv.hide();
      blockConfig.hideConfig();
      return false;
    }
    const interactable = build.interactable(Vars.player.team);
    this.selected = interactable ? build : null;
    const blk = build.block;

    let consumed = false;

    // Java InputHandler.buildingControlSelect (L749-766) →
    // unitBuildingControlSelect (L763-767): payload blocks pick the player
    // unit up when it stands on them (W10-B2 follow-up #2). The port has no
    // Ctrl+click possession (DesktopInput.java L423-434), so the tap itself
    // control-selects; rules.possessionAllowed gates it like Java.
    // canControlSelect rejects core-spawned units, so the default respawned
    // player unit is never picked up by accident.
    const pu = this.playerUnit();
    if (pu !== null && blk !== null && state.rules.possessionAllowed &&
      blk.acceptsUnitPayloads && build.canControlSelect(pu) &&
      typeof (build as PayloadControlBuild).onControlSelect === 'function') {
      (build as PayloadControlBuild).onControlSelect(pu);
      return true;
    }

    // Java L1984-1986: select building for commanding.
    if (build.isCommandable() && this.commandMode) {
      consumed = true;
    } else if (blk !== null && blk.configurable && interactable) {
      // Java L1987-1995 (`build.block.configurable && build.interactable(...)`):
      // configurable buildings always consume the tap; the config fragment is
      // shown when hidden, or when the currently shown
      // building 'agrees' to switch to the tapped one (onConfigureBuildTapped).
      consumed = true;
      if ((!blockConfig.isShown() && build.shouldShowConfigure(Vars.player)) ||
        (blockConfig.isShown() && blockConfig.getSelected()?.onConfigureBuildTapped(build) === true &&
          build.shouldShowConfigure(Vars.player))) {
        // Java L1992: block.configureSound.at(build.x, build.y, 1f, 1f, uiBus)
        if (blk.configureSound !== null && blk.configureSound !== 'none') {
          getSound(blk.configureSound).play(1, 0, 1);
        }
        blockConfig.showConfig(build);
      }
    } else if (!blockConfig.hasConfigMouse()) {
      // Java L1996-2005: a shown config fragment consumes taps anywhere else;
      // its building may agree to hide (config tile switching).
      if (blockConfig.isShown() && blockConfig.getSelected()?.onConfigureBuildTapped(build) === true) {
        consumed = true;
        blockConfig.hideConfig();
      }
      if (blockConfig.isShown()) {
        consumed = true;
      }
    }

    // Java L2009-2011: call the tapped event on non-consumed INTERACTABLE
    // taps only.
    if (!consumed && interactable) {
      build.tapped();
    }

    // Java L2014-2026: consume the tap if the block consumes taps; otherwise
    // an interactable SYNTHETIC block with items (core/factory/drill/
    // conveyor/...) shows the BlockInventoryFragment — unless the tap was
    // already consumed by a config fragment and the block doesn't allow
    // inventory-while-configured (allowConfigInventory). Both guards include
    // `interactable` in Java (L2014/L2016) — the previous port dropped it
    // from the consumesTap branch (W15-F6 restore).
    let showedInventory = false;
    if (interactable && blk !== null && blk.consumesTap) {
      consumed = true;
    } else if (interactable && blk !== null && blk.synthetic() && (!consumed || blk.allowConfigInventory)) {
      if (blk.hasItems && build.items !== null && build.items.total > 0) {
        blockInv.showFor(build);
        consumed = true;
        showedInventory = true;
      }
    }

    if (!showedInventory) {
      blockInv.hide();
    }

    return consumed;
  }

  // -- player tap / mining / item drop (InputHandler.java L1968-2314) -----------

  /** Java InputHandler.checkConfigTap (L1968-1970). */
  checkConfigTap(): boolean {
    const sel = blockConfig.getSelected();
    const mouse = this.mouseWorld();
    return blockConfig.isShown() && sel !== null && sel.onConfigureTapped(mouse.x, mouse.y);
  }

  /**
   * Java InputHandler.tryTapPlayer (L2032-2038): tapping the player unit
   * starts an item-drop gesture (deposited/dropped on release — see
   * tryDropItems, called from the select-release handler).
   */
  tryTapPlayer(x: number, y: number): boolean {
    if (this.canTapPlayer(x, y)) {
      this.droppingItem = true;
      return true;
    }
    return false;
  }

  /**
   * Java InputHandler.canTapPlayer (L2040-2042): the local player is within
   * playerSelectRange (desktop 11 — InputHandler.java L55), alive, carrying
   * items, and no block is selected for placement.
   */
  canTapPlayer(x: number, y: number): boolean {
    const unit = this.playerUnit();
    // Java InputHandler.java L55: playerSelectRange = mobile ? 17 : 11 (W14-M1).
    return unit !== null && !unit.dead && unit.added &&
      unit.within(x, y, Vars.mobile ? 17 : playerSelectRange) &&
      unit.stack.amount > 0 &&
      this.block === null;
  }

  /** Java InputHandler.tryBeginMine (L2044-2051). */
  tryBeginMine(tile: Tile | null): boolean {
    const unit = this.playerUnit();
    if (unit !== null && !unit.dead && this.canMine(tile)) {
      unit.mineTile = tile;
      return true;
    }
    return false;
  }

  /**
   * Java InputHandler.tryStopMine (L2053-2068), both overloads: with a tile,
   * mining stops only when that tile is the current mine target (the desktop
   * tap chain); without one, any active mining stops (the mobile chain).
   */
  tryStopMine(tile?: Tile | null): boolean {
    const unit = this.playerUnit();
    if (unit === null || unit.dead) return false;
    if (tile === undefined) {
      if (unit.mining()) {
        unit.mineTile = null;
        return true;
      }
      return false;
    }
    if (unit.mineTile === tile) {
      unit.mineTile = null;
      return true;
    }
    return false;
  }

  /**
   * Java InputHandler.canMine (L2083-2090): a tap may begin mining when the
   * cursor is over the world, the player is alive, the unit can actually mine
   * the tile (range + mineable result + accepts the result) and the
   * floor/overlay is player-mineable — unmineable floors without an ore
   * overlay, and unmineable wall-ore overlays, only become mineable with the
   * doubletapmine setting on.
   */
  canMine(tile: Tile | null): boolean {
    const scene = Core.scene;
    const unit = this.playerUnit();
    if (tile === null || unit === null || unit.dead) return false;
    if (scene !== null && scene.hasMouse()) return false;
    if (!unit.validMine(tile)) return false;
    // Java: acceptsItem(getMineResult(tile)) — validMine already guarantees a
    // non-null result (validMine = getMineResult != null + range check)
    const result = unit.getMineResult(tile);
    if (result === null || !unit.acceptsItem(result)) return false;
    const doubleTap = this.doubleTapMine();
    return !(!doubleTap && tile.floor.playerUnmineable && tile.overlay.itemDrop == null)
      && !(!doubleTap && tile.overlay.playerUnmineable && tile.overlay.itemDrop != null);
  }

  /**
   * Core.settings.getBool("doubletapmine") — default false (registered by the
   * settings dialog, Java SettingsMenuDialog.java L416
   * `game.checkPref("doubletapmine", false)`).
   */
  private doubleTapMine(): boolean {
    return Core.settings !== null && Core.settings.getBool('doubletapmine', false);
  }

  /**
   * Java BuilderComp.activelyBuilding (BuilderComp.java L301-310): plans
   * exist, building is enabled (updateBuilding) and the builder is within
   * buildRange of the active plan — editor / infinite resources are always "in
   * range" (Java passes Float.MAX_VALUE). Port: the ACTIVE SITE (the plan
   * updateBuildPlans is working on this frame) is always in range; otherwise
   * fall back to the queue head like Java's buildPlan().
   * W17-A6: public — the player-builder probe forwards to it.
   */
  playerActivelyBuilding(): boolean {
    if (!this.isBuilding) return false;
    if (this.activeSite !== null) return true;
    if (this.plans.length === 0) return false;
    if (state.isEditor || state.rules.infiniteResources) return true;
    const unit = this.playerUnit();
    if (unit === null || unit.dead) return false;
    const plan = this.plans[0];
    // Java: within(plan, buildRange) — the PLAN's draw position (drawx =
    // x*ts + block.offset; break plans carry the target block)
    const off = plan.block !== null ? plan.block.offset : 0;
    return unit.within(plan.x * tilesize + off, plan.y * tilesize + off, unit.type.buildRange);
  }

  /** Java InputHandler.tryRepairDerelict (L2070-2076): queue a rebuild plan. */
  tryRepairDerelict(tile: Tile | null): boolean {
    if (tile === null || !this.canRepairDerelict(tile)) return false;
    const build = tile.build!;
    const plan = new BuildPlan(build.tile!.x, build.tile!.y, build.rotation, build.block, build.config());
    this.plans.push(plan);
    return true;
  }

  /** Java InputHandler.canRepairDerelict (L2078-2081). */
  private canRepairDerelict(tile: Tile | null): boolean {
    if (tile === null || tile.build === null) return false;
    const block = tile.build.block;
    if (block === null) return false;
    const unit = this.playerUnit();
    if (unit === null || unit.dead) return false;
    const build = tile.build;
    return !state.rules.editor &&
      Vars.player.team !== Team.derelict &&
      build.team === Team.derelict &&
      contentUnlockedNow(block) &&
      this.validPlace(build.tile!.x, build.tile!.y, block, build.rotation);
  }

  /**
   * Java InputHandler.tryDropItems (L2284-2306) — select-release after
   * tapping the player unit: deposit the carried stack into the building
   * under the cursor when it accepts it (within itemTransferRange, via
   * transferInventory L512-530), else drop it on the ground (Java dropItem
   * L673-683: Fx.dropItem + clearItem — v159.7 spawns no pickup entity).
   */
  tryDropItems(build: Building | null, x: number, y: number): void {
    const unit = this.playerUnit();
    if (unit === null || unit.dead) return; // Java: player.dead() → return

    if (!this.droppingItem || unit.stack.amount <= 0 || this.canTapPlayer(x, y) || state.isPaused) {
      this.droppingItem = false;
      return;
    }

    this.droppingItem = false;

    const stack = unit.stack;
    if (build !== null && build.block !== null && build.acceptStack(stack.item, stack.amount, unit) > 0 &&
      build.interactable(Vars.player.team) && build.block.hasItems && unit.stack.amount > 0 &&
      unit.within(build.x, build.y, Vars.itemTransferRange)) {
      // allowDeposit — BuildingComp.java L744-745
      const allowDeposit = build.block.alwaysAllowDeposit || !state.rules.onlyDepositCore;
      if (allowDeposit && this.canDepositItem(build)) {
        // Call.transferInventory → InputHandler.transferInventory (L512-530):
        // accepted = acceptStack(item, amount); transferItemTo(unit, item,
        // accepted, unit.x, unit.y, build) → build.handleStack + stack-accepted
        const accepted = build.acceptStack(stack.item, stack.amount, unit);
        if (accepted > 0) {
          build.handleStack(stack.item, accepted, unit);
          unit.stack.amount = Math.max(unit.stack.amount - accepted, 0);
        }
        this.itemDepositCooldown = state.rules.itemDepositCooldown;
      }
    } else {
      // Java InputHandler.dropItem (L673-683)
      Fx.dropItem.at(unit.x, unit.y, unit.angleTo(x, y), Color.white, unit.item());
      unit.clearItem();
    }
  }

  /** Java InputHandler.canDepositItem (L2308-2314). */
  private canDepositItem(build: Building): boolean {
    const block = build.block!;
    if (block.depositCooldown >= 0) {
      return this.itemDepositCooldown - state.rules.itemDepositCooldown <= -block.depositCooldown;
    }
    return this.itemDepositCooldown <= 0;
  }

  // -- command mode (InputHandler subset) — W17-A7 1:1 pass ---------------------

  /** Java InputHandler.selectedCommandUnits (L2209-2215): the player-team
   *  unit tree intersect grown by rad=4/side (x-2 … x+w+6) minus
   *  !isCommandable units. Port: unit-group iteration; isCommandable (Java:
   *  controller instanceof CommandAI) maps to ai/index.ts isUnitCommandable —
   *  no controller installed (the port installs a unit's CommandAI lazily on
   *  its first order, getOrAssignCommandAI) or an installed CommandAI, but
   *  NOT an installed hard non-CommandAI controller (evoke/manifold/prebuild
   *  all-team provs). */
  selectedCommandUnits(x: number, y: number, w: number, h: number, pred?: (u: Unit) => boolean): Unit[] {
    const out: Unit[] = [];
    const x0 = x - 2, y0 = y - 2, x1 = x + w + 6, y1 = y + h + 6;
    for (const u of Groups.unit.all) {
      if (u.team !== Vars.player.team || !u.isValid() || !isUnitCommandable(u)) continue;
      if (u.x < x0 || u.x > x1 || u.y < y0 || u.y > y1) continue;
      if (pred !== undefined && !pred(u)) continue;
      out.push(u);
    }
    return out;
  }

  /** Java InputHandler.selectedCommandUnit (L2174-2180): nearest commandable
   *  own unit inside the 4x4 world box at (x, y), min by dst - hitSize/2. */
  private selectedCommandUnit(x: number, y: number): Unit | null {
    let best: Unit | null = null;
    let bestScore = 0;
    for (const u of Groups.unit.all) {
      if (u.team !== Vars.player.team || !u.isValid() || !isUnitCommandable(u)) continue;
      if (u.x < x - 2 || u.x > x + 2 || u.y < y - 2 || u.y > y + 2) continue;
      const score = Mathf.dst(u.x, u.y, x, y) - u.hitSize / 2;
      if (best === null || score < bestScore) {
        best = u;
        bestScore = score;
      }
    }
    return best;
  }

  /** Java InputHandler.selectedCommandBuildings (L2196-2207): own-team
   *  commandable buildings inside the (grown) rect. Port: world.builds(). */
  private selectedCommandBuildings(x: number, y: number, w: number, h: number): Building[] {
    const out: Building[] = [];
    const x0 = x - 2, y0 = y - 2, x1 = x + w + 6, y1 = y + h + 6;
    for (const b of world.builds()) {
      if (b.team !== Vars.player.team || !b.isCommandable()) continue;
      if (b.x < x0 || b.x > x1 || b.y < y0 || b.y > y1) continue;
      out.push(b);
    }
    return out;
  }

  /** Java InputHandler.selectUnitsRect (L1092-1112): finalize the command
   *  drag — box-select own units (multiUnitSelect() is false → the list is
   *  cleared first, L1096-1101); when NO units match, commandable BUILDINGS
   *  in the rect are selected instead (L1106-1108). A completed TAP
   *  (tappedOne, set by the GestureDetector emulation) skips the selection. */
  selectUnitsRect(): void {
    if (this.commandMode && this.commandRect) {
      if (!this.tappedOne) {
        const mouse = this.mouseWorld();
        this.selectedUnits.length = 0;
        const units = this.selectedCommandUnits(this.commandRectX, this.commandRectY,
          mouse.x - this.commandRectX, mouse.y - this.commandRectY);
        this.commandBuildings.length = 0;
        for (const u of units) this.selectedUnits.push(u);
        if (this.selectedUnits.length === 0) {
          const builds = this.selectedCommandBuildings(this.commandRectX, this.commandRectY,
            mouse.x - this.commandRectX, mouse.y - this.commandRectY);
          for (const b of builds) this.commandBuildings.push(b);
        }
        Events.fireTrigger(Trigger.unitCommandChange);
      }
      this.commandRect = false;
    }
  }

  /** Java InputHandler.selectTypedUnits (L1115-1125): double-click — select
   *  every on-screen unit of the tapped unit's TYPE. */
  selectTypedUnits(): void {
    if (this.commandMode) {
      const mouse = this.mouseWorld();
      const unit = this.selectedCommandUnit(mouse.x, mouse.y);
      if (unit != null) {
        this.selectedUnits.length = 0;
        const r = renderer.camera.bounds(new Rect());
        const units = this.selectedCommandUnits(r.x, r.y, r.width, r.height, (u) => u.type === unit.type);
        for (const u of units) this.selectedUnits.push(u);
        Events.fireTrigger(Trigger.unitCommandChange);
      }
    }
  }

  /** Java InputHandler.tapCommandUnit (L1127-1156): single tap — toggle the
   *  tapped unit in the selection; tapping a non-unit toggles own
   *  commandable BUILDINGS (commandBuildings) and clears the unit selection. */
  tapCommandUnit(): void {
    if (this.commandMode) {
      const mouse = this.mouseWorld();
      const unit = this.selectedCommandUnit(mouse.x, mouse.y);
      const build = world.buildWorld(mouse.x, mouse.y);
      if (unit != null) {
        const idx = this.selectedUnits.indexOf(unit);
        if (idx === -1) {
          this.selectedUnits.push(unit);
        } else {
          this.selectedUnits.splice(idx, 1);
        }
        this.commandBuildings.length = 0;
      } else {
        // deselect
        this.selectedUnits.length = 0;
        if (build !== null && build.team === Vars.player.team && build.isCommandable()) {
          const bi = this.commandBuildings.indexOf(build);
          if (bi !== -1) {
            this.commandBuildings.splice(bi, 1);
          } else {
            this.commandBuildings.push(build);
          }
        } else {
          this.commandBuildings.length = 0;
        }
      }
      Events.fireTrigger(Trigger.unitCommandChange);
    }
  }

  /** commandTap: move/attack order for the selected units.
   *  Java InputHandler.commandTap (L1158-1198) — right-click / mobile order
   *  tap; `queue` (Binding.commandQueue) appends to the command queue instead
   *  of replacing the order. */
  commandTap(x: number, y: number, queue = false): void {
    if (!this.commandMode) return;

    // Java L1169-1191 (W12-R4 D9): attack-target priority — the enemy
    // BUILDING under the tap first (world.buildWorld), then the
    // selectedEnemyUnit box; a null or same-team building falls through to
    // the unit search.
    if (this.selectedUnits.length > 0) {
      let attack: Teamc | null = world.buildWorld(x, y);
      if (attack === null || attack.team === Vars.player.team) {
        attack = this.selectedEnemyUnit(x, y);
      }
      this.commandUnits(this.selectedUnits, attack, new Vec2(x, y), queue);
    }

    // Java L1194-1196: Call.commandBuilding — commanding selected factories.
    if (this.commandBuildings.length > 0) {
      this.commandBuilding(this.commandBuildings, new Vec2(x, y));
    }
  }

  /** Java InputHandler.commandUnits (L309-405, the @Remote body — one batch,
   *  the port has no 200-unit chunking): every selected unit gets a
   *  CommandAI order — a valid enemy target becomes commandTarget /
   *  commandQueue, a position commandPosition / commandQueue; multi-unit
   *  non-queued orders get a formation group per physics layer (L369-397). */
  private commandUnits(selected: Unit[], teamTarget: Teamc | null, posTarget: Vec2, queueCommand: boolean): void {
    // W18-A6: Java L313-315 validates `u.allowCommand()` inside the loop —
    // the registry equivalent (UnitComp.java L499-501).
    const units = selected.filter((u) => u.isValid() && isUnitCommandable(u));
    if (units.length === 0) return;

    // Java L323-327
    if (teamTarget != null) {
      Events.fireTrigger(Trigger.unitCommandAttack);
    } else {
      Events.fireTrigger(Trigger.unitCommandPosition);
    }

    const groups = new Map<number, CommandGroup>();
    let anyCommandedTarget = false;

    for (const u of units) {
      const ai = getOrAssignCommandAI(u);
      if (ai == null) continue;
      u.controller = 'ai'; // tick through the ai/ registry (Java controller prov)

      // implicitly order it to move (Java L333-337)
      if (ai.command == null || ai.command.switchToMove) {
        ai.commandWith(UnitCommands.move);
      }

      // Java L339-356: an enemy target only sticks when this unit can target
      // it — UnitComp.canTarget(u) for units, targetGround for buildings;
      // otherwise (or for positions) the order becomes a move/queue entry.
      const targetIsUnit = (teamTarget as unknown as { type?: unknown } | null)?.type !== undefined;
      const canAttackTarget = teamTarget != null && teamTarget.team !== Vars.player.team
        && !(targetIsUnit && !(teamTarget as Unit).checkTarget(u.type.targetAir, u.type.targetGround))
        && !(!targetIsUnit && !u.type.targetGround);

      if (canAttackTarget) {
        anyCommandedTarget = true;
        if (queueCommand) {
          ai.commandQueuePush(teamTarget);
        } else {
          ai.commandQueue.length = 0;
          ai.commandTargetTo(teamTarget);
        }
      } else if (posTarget != null) {
        if (queueCommand) {
          ai.commandQueuePush(posTarget);
        } else {
          ai.commandQueue.length = 0;
          ai.commandPositionTo(posTarget);
        }
      }

      if (ai.commandQueue.length <= 0) ai.group = null; // Java L359-361
    }

    // Java L369-390 (finalBatch): one group per collision layer, only for
    // NON-queued multi-unit orders.
    for (const u of units) {
      const ai = getUnitAI(u);
      if (ai instanceof CommandAI && ai.commandQueue.length === 0 && units.length > 1) {
        let layer = collisionLayer(u);
        if (layer === -1) layer = 0;
        let group = groups.get(layer);
        if (group == null) { group = new CommandGroup(); groups.set(layer, group); }
        group.units.push(u);
        ai.group = group;
      }
    }

    // Java L392-397 — formation dest = the target (attack target or position).
    const targetAsVec = teamTarget != null ? new Vec2(teamTarget.x, teamTarget.y) : posTarget;
    for (const [layer, group] of groups) {
      if (group.units.length > 0) group.calculateFormation(targetAsVec, layer);
    }

    // Java L400-406: local player + not paused → the command click effect.
    if (!state.isPaused) {
      if (anyCommandedTarget && teamTarget != null) {
        Fx.attackCommand.at(teamTarget.x, teamTarget.y);
      } else {
        Fx.moveCommand.at(posTarget.x, posTarget.y);
      }
    }
  }

  /** Java InputHandler.commandBuilding (L469-493, the @Remote body):
   *  commanding selected commandable buildings (unit factories /
   *  reconstructors) sets their rally point (build.onCommand → commandPos). */
  private commandBuilding(buildings: Building[], target: Vec2): void {
    for (const build of buildings) {
      if (build == null || build.team !== Vars.player.team || !build.isCommandable()) continue;

      // Java UnitFactoryBuild/ReconstructorBuild.onCommand (UnitFactory.java
      // L259-261): commandPos = target — the port's rally-point fields
      // (units.ts commandX/Y/Set) are set via structural duck-typing so this
      // stays inside the command region (units.ts is not this task's file).
      const cb = build as unknown as {
        onCommand?: (t: Vec2) => void;
        commandSet?: boolean; commandX?: number; commandY?: number;
      };
      if (typeof cb.onCommand === 'function') {
        cb.onCommand(target);
      } else if (typeof cb.commandX === 'number') {
        cb.commandX = target.x;
        cb.commandY = target.y;
        cb.commandSet = true;
      }

      if (!state.isPaused) {
        Fx.moveCommand.at(target.x, target.y);
      }
      // Java L490: Events.fire(new BuildingCommandEvent(...)) — no listener
      // in the port, skipped.
    }
  }

  // -- possession: InputHandler.unitControl/unitClear + PlayerComp.unit — W21-A4

  /**
   * Java UnitComp.playerControllable (UnitComp.java L553-554):
   * `type.playerControllable && !(controller instanceof LogicAI ai && ai.controller != null
   * && ai.controller.block.privileged)` — world-processor-controlled units
   * cannot be possessed (logic units from a plain micro-processor CAN).
   */
  private unitPlayerControllable(u: Unit): boolean {
    if (!u.type.playerControllable) return false;
    const ctrl = u.controller() as {
      isLogicAI?: boolean;
      controller?: { block?: { privileged?: boolean } } | null;
    } | null;
    if (ctrl?.isLogicAI === true && ctrl.controller != null && ctrl.controller.block?.privileged === true) {
      return false;
    }
    return true;
  }

  /**
   * Java InputHandler.selectedUnit (L2148-2164): the own AI unit under the
   * cursor — the closest one within 40f of the mouse that isAI() &&
   * playerControllable(), accepted only when its hitbox grown by 6f contains
   * the mouse. (The ControlBlock fallback L2158-2161 — riding a block unit —
   * is not ported: no control blocks, W10-A2.)
   */
  selectedUnit(): Unit | null {
    const mouse = this.mouseWorld();
    const unit = Groups.unit.closest(Vars.player.team, mouse.x, mouse.y, 40,
      (u) => u.isAI() && this.unitPlayerControllable(u));
    if (unit !== null) {
      // Java: unit.hitbox(Tmp.r1); Tmp.r1.grow(6f); Tmp.r1.contains(mouseWorld())
      const rad = unit.hitSize / 2 + 6;
      if (mouse.x >= unit.x - rad && mouse.x <= unit.x + rad
        && mouse.y >= unit.y - rad && mouse.y <= unit.y + rad) {
        return unit;
      }
    }
    return null;
  }

  /**
   * Java PlayerComp.unit(next) (PlayerComp.java L281-319), single-player
   * subset: un-control the previous unit (resetController + restore its last
   * command), take the new one (player controller + block selection reset)
   * and fire UnitChangeEvent. The justSwitchFrom/To net guard (L283-285) is
   * net-client-only state and is not ported.
   */
  private switchPlayerUnit(next: Unit | null): void {
    const prev = this.playerUnitRef;
    if (prev === next) return;

    // save last command this unit had (L290-292)
    if (prev !== null) {
      const prevAi = getUnitAI(prev);
      if (prevAi instanceof CommandAI) this.playerLastCommand = prevAi.command;
    }

    if (prev !== null) {
      // un-control the old unit (L296: resetController)
      prev.player = null;
      prev.resetController();

      // restore last command issued before it was controlled (L298-300);
      // resume the registry CommandAI if one exists (its state — targetPos,
      // queue — survives the possession, a benign port deviation).
      const ai = getUnitAI(prev);
      if (this.playerLastCommand != null && ai instanceof CommandAI) {
        ai.commandWith(this.playerLastCommand);
        prev.controller = 'ai';
      }
    }

    this.setPlayerUnit(next);

    if (next !== null) {
      // Java L303-305: unit.team(team) — always the player team here
      // (unitControl validates); unit.controller(this) → the player drives it.
      next.player = Vars.player;
      next.controller = 'idle';
      // reset selected block when switching units (L313-315)
      this.block = null;
    }

    // Java L318: Events.fire(new UnitChangeEvent(self(), unit)) — unit may be
    // null (un-control); the port's event field is non-null EntityLike.
    Events.fire(new UnitChangeEvent(Vars.player, next as UnitRef));
  }

  /**
   * Java InputHandler.unitControl (L770-817, the @Remote body — the
   * net.server() admin check and net.client() branches are not ported):
   * possess an own AI unit. The previous CORE-spawned unit despawns
   * (Call.unitDespawn → Units.java L97-101: effect + remove) and its type is
   * remembered as the new unit's dockedType so V (unitClear) can dock back.
   */
  unitControl(unit: Unit | null): void {
    if (unit === null) {
      // Java L780-782: just clear the unit
      this.switchPlayerUnit(null);
      Events.fire(new UnitControlEvent(Vars.player, null));
      return;
    }

    // Java L783: make sure the player is allowed to control the unit
    if (unit.isAI() && unit.team === Vars.player.team && !unit.dead && this.unitPlayerControllable(unit)) {
      const before = this.playerUnit();

      this.switchPlayerUnit(unit);

      if (before !== null && before !== unit) {
        const dock = before as { dockedType?: UnitType | null };
        if (before.spawnedByCore) {
          // Java L795-796: unit.dockedType = before.type
          (unit as { dockedType?: UnitType | null }).dockedType = before.type;
        } else if (dock.dockedType != null && dock.dockedType.coreUnitDock) {
          // Java L797-800: direct dock transfer
          (unit as { dockedType?: UnitType | null }).dockedType = dock.dockedType;
        }

        // Java L802-804: Call.unitDespawn(before) — the old CORE unit
        // despawns (Units.java L97-101: Fx.unitDespawn + remove).
        if (before.spawnedByCore && !before.isPlayer()) {
          Fx.unitDespawn.at(before.x, before.y, 0, before);
          before.remove();
        }
      }

      // Java L807-810: possession effects — unitControl lands after
      // Fx.unitSpirit.lifetime ticks at the new unit; unitSpirit fires at the
      // OLD player position (PlayerComp.set(unit) only applies next update).
      Time.run(Fx.unitControl.lifetime, () => { Fx.unitControl.at(unit.x, unit.y, 0, unit); });
      if (this.playerUnit() !== null) {
        Fx.unitSpirit.at((Vars.player as { x?: number }).x ?? unit.x,
          (Vars.player as { y?: number }).y ?? unit.y, 0, unit);
      }
    }

    // Java L816: Events.fire(new UnitControlEvent(player, unit))
    Events.fire(new UnitControlEvent(Vars.player, unit));
  }

  /**
   * Java InputHandler.unitClear (L819-873, the @Remote body): the respawn-key
   * (V) body. A possessed non-core unit docks back into a fresh CORE unit at
   * the player position (dockedType → Fx.spawn → create → controller(player)
   * → spawnedByCore); otherwise the standard respawn clears the player unit
   * (the old unit is un-controlled and becomes AI — it is NOT removed) and
   * flags an instant core respawn.
   */
  unitClear(): void {
    const unit = this.playerUnit();

    if (unit !== null && !unit.spawnedByCore) {
      // Java L829-838: docked = unit.dockedType, else the best core's
      // CoreBlock.unitType
      let docked: UnitType | null = (unit as { dockedType?: UnitType | null }).dockedType ?? null;
      if (docked == null) {
        const core = this.bestCore();
        const typeName = core != null ? ((core.block as { unitType?: string | null }).unitType ?? null) : null;
        docked = typeName != null ? content.getByName<UnitType>(ContentType.unit, typeName) : null;
      }

      // Java L840-862: spawn the docking core unit AT the player position
      if (docked != null && docked.coreUnitDock) {
        Fx.spawn.at(unit.x, unit.y);

        const nu = docked.spawn(Vars.player.team, unit.x, unit.y);
        // Java L848-852: translate backwards so it doesn't spawn stuck in the
        // old unit (both flying) — Tmp.v1.trns(rotation+180, hs/2 + hs/2).
        if (unit.type.flying && nu.type.flying) {
          const dist = unit.hitSize / 2 + nu.hitSize / 2;
          nu.x += Angles2.trnsx(unit.rotation + 180, dist);
          nu.y += Angles2.trnsy(unit.rotation + 180, dist);
        }
        nu.rotation = unit.rotation;
        this.switchPlayerUnit(nu); // Java L856: unit.controller(player)
        nu.spawnedByCore = true;   // Java L857
        // skip standard respawn code (Java L861-862)
        return;
      }
    }

    // Java L866-872: standard respawn — the current unit (if any) is
    // un-controlled and becomes AI; the player respawns at the core.
    Fx.spawn.at((Vars.player as { x?: number }).x ?? 0, (Vars.player as { y?: number }).y ?? 0);
    this.switchPlayerUnit(null);  // Java L870: player.clearUnit()
    this.deathTimer = deathDelay + 1; // Java L872: instant respawn (PlayerComp.checkSpawn next tick)
  }

  /**
   * Java InputHandler.checkUnit (L1019-1034) — called on save load
   * (Control.java L108-110, Events.on(SaveLoadEvent)): re-control the closest
   * unit of the last controlled type. controlledType is not serialized (Java
   * too — InputHandler state is transient), so this is a no-op on a fresh
   * load; kept 1:1 for the structure.
   */
  checkUnit(): void {
    if (this.controlledType !== null && this.controlledType.playerControllable) {
      const px = (Vars.player as { x?: number }).x ?? 0;
      const py = (Vars.player as { y?: number }).y ?? 0;
      const unit = Groups.unit.closest(Vars.player.team, px, py, 1e9,
        (u) => !u.isPlayer() && u.type === this.controlledType && !u.dead);
      // Java L1022-1024: the UnitTypes.block ControlBlock branch — not ported.
      if (unit != null) {
        // single player: unit.controller(player) (Java L1029-1031)
        this.switchPlayerUnit(unit);
      }
    }
  }

  // -- player unit (PlayerComp subset) ------------------------------------------

  playerUnit(): Unit | null {
    return this.playerUnitRef;
  }

  private setPlayerUnit(unit: Unit | null): void {
    this.playerUnitRef = unit;
    Vars.player.unit = unit;
  }

  private clearUnit(): void {
    if (this.playerUnitRef !== null && this.playerUnitRef.added && !this.playerUnitRef.dead) {
      this.playerUnitRef.remove();
    }
    this.setPlayerUnit(null);
  }

  /** bestCore: largest core wins (PlayerComp.bestCore subset). */
  /** Java InputHandler.java L85 inputLocks: renderer cutscene + logic
   * cutscene lock ALL camera motion + block selection (W12-R10 D1). */
  private readonly inputLocks: Array<() => boolean> = [
    () => renderer.isCutscene(),
    () => logicCutsceneState.active,
  ];

  /** Java InputHandler.locked() (L86-88). */
  locked(): boolean {
    return this.inputLocks.some((l) => l());
  }

  bestCore(): Building | null {
    const cores = state.teams.playerCores() as Building[];
    if (cores.length === 0) return null;
    let best = cores[0];
    for (const core of cores) {
      if (core.block!.size > best.block!.size) best = core;
    }
    return best;
  }

  /** PlayerComp.update subset: respawn after deathDelay at the core.
   *  W21-A4: + InputHandler.update L1000-1016 — controlledType tracking and
   *  the dead-player auto re-control of the closest same-type unit. */
  updatePlayer(): void {
    if (!state.isGame) return;

    const unit = this.playerUnitRef;

    if (unit !== null && !unit.dead && unit.added) {
      (Vars.player as { x?: number }).x = unit.x;
      (Vars.player as { y?: number }).y = unit.y;
      this.deathTimer = 0;

      // W21-A4: Java InputHandler.java L1002-1004 — remember the controlled
      // type once the ~1s respawn lockout expires. (The justSwitchFrom guard
      // is net-client-only state — PlayerComp.java L283-285/L784-787 — and
      // is not ported.)
      if ((this.recentRespawnTimer -= Time.delta / 70) <= 0) {
        this.controlledType = unit.type;
      }
      return;
    }

    // W21-A4: Java InputHandler.java L1006-1016 — dead: try to re-control the
    // closest playerControllable unit of the last controlled type (at most
    // once per 70t) before falling back to the core respawn.
    if (this.controlledType !== null && this.controlledType.playerControllable) {
      const px = (Vars.player as { x?: number }).x ?? 0;
      const py = (Vars.player as { y?: number }).y ?? 0;
      // Java Units.closest(team, x, y, filter) — NO range (infinite); the
      // port's closest() square query passes with a huge range.
      const found = Groups.unit.closest(Vars.player.team, px, py, 1e9,
        (u) => !u.isPlayer() && u.type === this.controlledType && !u.dead && this.unitPlayerControllable(u));
      if (found !== null && this.controlInterval.get(70)) {
        this.recentRespawnTimer = 1; // Java L1012
        this.unitControl(found);     // Java L1013: Call.unitControl(player, unit)
        return;
      }
    }

    if (unit !== null) {
      this.setPlayerUnit(null);
    }

    const core = this.bestCore();
    if (core !== null) {
      this.deathTimer += Time.delta;
      if (this.deathTimer >= deathDelay) {
        this.deathTimer = 0;
        this.respawnAt(core);
      }
    }
  }

  /** Spawn the player unit at a core (CoreBlock.requestSpawn semantics).
   *  Optional x/y overrides the spawn position (viewpos loads — W12-R7 D1). */
  respawnAt(core: Building, x: number = core.x, y: number = core.y): void {
    const block = core.block as Block & { unitType?: string | null };
    const typeName = block.unitType ?? 'alpha';
    const type = content.getByName<UnitType>(ContentType.unit, typeName) ?? UnitTypes.alpha;
    if (type == null) return;

    const unit = type.spawn(Vars.player.team, x, y);
    unit.spawnedByCore = true;
    unit.player = Vars.player;
    unit.controller = 'idle';
    this.setPlayerUnit(unit);

    // Java CoreBlock.playerSpawn L94-100: Fx.spawn ONLY when core.wasVisible
    // (ever seen by the player team — set by the renderer's visible-frame
    // pass, W14-F6 B1) — NO sound. The coreLand play was a port addition
    // doubling the landing cutscene's own coreLand.ogg (removed — W14-A3b P2).
    if (core.wasVisible) {
      Fx.spawn.at(x, y);
    }
  }

  // -- mouse helpers --------------------------------------------------------------

  mouseWorld(): Vec2 {
    const input = Core.input;
    const graphics = Core.graphics;
    if (input === null || graphics === null) return new Vec2(world.unitWidth() / 2, world.unitHeight() / 2);

    const app = Core.app as unknown as { canvas?: HTMLCanvasElement | null } | null;
    const canvas = app?.canvas ?? null;
    const cssW = canvas !== null && canvas.clientWidth > 0 ? canvas.clientWidth : graphics.width;
    const cssH = canvas !== null && canvas.clientHeight > 0 ? canvas.clientHeight : graphics.height;
    const sx = input.mouseX * (graphics.width / Math.max(cssW, 1));
    const sy = input.mouseY * (graphics.height / Math.max(cssH, 1));
    return renderer.screenToWorld(sx, sy);
  }

  /** Java arc Input.mouseWorld(x, y) (arc-core/src/arc/Input.java L36-44) —
   *  screen coords → world WITHOUT reading the tracked mouse.
   *  W15-P2 (W15-R3b MED #7): MobileInput gesture handlers must use the
   *  EVENT coords (Java MobileInput.java L526/558/570/608/679 pass screenX/
   *  screenY through); WebInput only tracks the PRIMARY pointer, so a
   *  second-finger tap/touchUp would otherwise run at the other finger's
   *  position. CSS-px local coords (gesturedetector localCoords) — same
   *  space as input.mouseX/mouseY. */
  mouseWorldAt(x: number, y: number): Vec2 {
    const graphics = Core.graphics;
    if (graphics === null) return new Vec2(world.unitWidth() / 2, world.unitHeight() / 2);
    const app = Core.app as unknown as { canvas?: HTMLCanvasElement | null } | null;
    const canvas = app?.canvas ?? null;
    const cssW = canvas !== null && canvas.clientWidth > 0 ? canvas.clientWidth : graphics.width;
    const cssH = canvas !== null && canvas.clientHeight > 0 ? canvas.clientHeight : graphics.height;
    const sx = x * (graphics.width / Math.max(cssW, 1));
    const sy = y * (graphics.height / Math.max(cssH, 1));
    return renderer.screenToWorld(sx, sy);
  }

  /** Java InputHandler.tileX(cursorX)/tileY(cursorY) (L2105-2118) — event-coord
   *  variants of cursorTileX/Y (same selectedBlock offset logic). */
  tileXAt(x: number): number {
    const off = this.block !== null && this.mode !== PlaceMode.breaking ? this.block.offset : 0;
    return World.toTile(this.mouseWorldAt(x, 0).x - off);
  }

  /** Java InputHandler.tileY(cursorY) — see tileXAt. */
  tileYAt(y: number): number {
    const off = this.block !== null && this.mode !== PlaceMode.breaking ? this.block.offset : 0;
    return World.toTile(this.mouseWorldAt(0, y).y - off);
  }

  /** Java InputHandler.tileAt(x, y) (L2092-2094): world.tile(tileX(x), tileY(y)). */
  cursorTileAt(x: number, y: number): Tile | null {
    return world.tile(this.tileXAt(x), this.tileYAt(y));
  }

  /** world units per CSS pixel (middle-drag pan scale). */
  private screenToWorldScale(): number {
    const graphics = Core.graphics;
    const app = Core.app as unknown as { canvas?: HTMLCanvasElement | null } | null;
    const canvas = app?.canvas ?? null;
    const cssW = canvas !== null && canvas.clientWidth > 0 ? canvas.clientWidth : (graphics?.width ?? 1);
    return renderer.camera.width / Math.max(cssW, 1);
  }

  /**
   * Java InputHandler.panCamera (InputHandler.java L2122-2126) + the
   * DesktopInput override (DesktopInput.java L963-969): force the camera to a
   * position AND set `panning` so the player-follow lerp doesn't pull it
   * straight back. Java gates both on !locked() (W12-R12 3c: minimap clicks
   * no longer fight the cutscene camera).
   */
  panCamera(x: number, y: number): void {
    if (this.locked()) return;
    this.panning = true;
    renderer.camera.position.set(x, y);
    renderer.clamp();
    renderer.camera.update();
  }

  /** Java InputHandler.tileX (L2105-2110): while a block is selected for
   *  placement (selectedBlock() = isPlacing() && mode != breaking,
   *  DesktopInput L935-937) the cursor subtracts block.offset — for
   *  even-size blocks (offset = ts/2, Block.java L761) the ghost lattice is
   *  shifted half a tile (W12-R4 D7: 2x2/4x4 ghosts, line previews and
   *  place-tap coords now snap like vanilla). Everything else — schematic
   *  use (block == null), rotate/flip plans, break mode — is the raw tile,
   *  matching Java's rawTileX/rawTileY (L2097-2103). */
  cursorTileX(): number {
    const off = this.block !== null && this.mode !== PlaceMode.breaking ? this.block.offset : 0;
    return World.toTile(this.mouseWorld().x - off);
  }

  /** Java InputHandler.tileY (L2112-2118) — see cursorTileX. */
  cursorTileY(): number {
    const off = this.block !== null && this.mode !== PlaceMode.breaking ? this.block.offset : 0;
    return World.toTile(this.mouseWorld().y - off);
  }

  cursorTile(): Tile | null {
    return world.tile(this.cursorTileX(), this.cursorTileY());
  }

  // -- wheel (zoom + rotate ghost) -------------------------------------------------

  private attachWheel(): void {
    if (this.wheelAttached) return;
    const app = Core.app as unknown as { canvas?: HTMLCanvasElement | null } | null;
    const canvas = app?.canvas ?? null;
    if (canvas === null || typeof canvas.addEventListener !== 'function') return;

    this.wheelHandler = (e: WheelEvent): void => {
      if (!state.isGame) return;
      const scene = Core.scene;
      if (scene !== null && scene.hasDialog()) return;

      const input = Core.input;
      const delta = e.deltaY > 0 ? -1 : 1; // Java axisTap(scroll): up = +1
      // Java DesktopInput L478-482 — zoom == rotate (both are the scroll
      // axis, Binding.java L27/L86), so the camera zoom gate is the exact
      // Java conjunction: never while a scroll-focused widget has the wheel
      // (the build-menu pane) unless the diagonal-placement key is held,
      // never in chat, never while R (Binding.rotatePlaced) is held, and only
      // when NOT placing a rotatable block / stamping schematic ghosts
      // (those consume the notch as rotation below — Java L832-844).
      const diagonal = input !== null && input.keyDown(KeyCode.controlLeft);
      const rotatePlacedHeld = input !== null && input.keyDown(KeyCode.r);
      if (
        (scene === null || !scene.hasScroll() || diagonal) &&
        !chatfrag.shown() &&
        !rotatePlacedHeld &&
        (diagonal || ((!this.isPlacing() || this.block === null || !this.block.rotate) && this.selectPlans.length === 0))
      ) {
        renderer.scaleCamera(delta); // Java DesktopInput L481 → Renderer L508-510: +1 = ×1.25, −1 = ×0.75 (W12-R4 D3)
      }

      const cursorX = this.cursorTileX();
      const cursorY = this.cursorTileY();

      // Java DesktopInput.pollInputPlayer L583: `if(scene.hasField()) return;`
      // — everything below (the drag-rotation lock, the rotate-axis bump and
      // the R+scroll rotateBlockPlaced) lives inside pollInputPlayer, so a
      // focused text field (chat input, search boxes) suppresses all of it
      // (W15-F7). The zoom gate above is in update() and only checks chat /
      // console fragments, so it stays.
      const hasField = scene !== null && scene.hasField();

      // Java DesktopInput.java:758-765 — the first scroll notch during a
      // dragged line locks the line rotation to the drag direction (further
      // notches rotate the whole line manually; reset on release). Java's
      // `mode == placing` only ever holds DURING a press-drag (mode is none
      // until the select tap); the port's pickBlock pre-sets mode = placing,
      // so the drag state is `mode === placing && selectX !== -1` here —
      // without the selectX guard a scroll right after selecting a block
      // computed the angle from (-1,-1) and snapped the ghost to garbage
      // (W12-A8 fix).
      if (!hasField && this.mode === PlaceMode.placing && this.block !== null && this.selectX !== -1) {
        if (
          !this.overrideLineRotation && !diagonal &&
          (this.selectX !== cursorX || this.selectY !== cursorY)
        ) {
          const angle = Angles2.angle(this.selectX, this.selectY, cursorX, cursorY);
          this.rotation = Math.trunc((angle + 45) / 90) % 4;
          this.overrideLineRotation = true;
        }
      }

      // Java DesktopInput.java:832-844 — the rotate axis (scroll) bumps the
      // global rotation (the ghost reads it; NOT gated on block.rotate in
      // Java), rebuilds the dragged line, or rotates the schematic ghosts.
      if (!hasField && !diagonal) {
        this.rotation = Mathf.mod(this.rotation + delta, 4);
        // Java DesktopInput.java L832-837: the same wheel bump also rotates
        // the DRAGGED plan (W12-R12 1) — rotation during drag-move.
        if (this.splan !== null) this.splan.rotation = Mathf.mod(this.splan.rotation + delta, 4);
        if (this.isPlacing() && this.mode === PlaceMode.placing && this.selectX !== -1) {
          this.updateLinePlans();
        } else if (this.selectPlans.length > 0 && !chatfrag.shown()) {
          this.rotatePlans(this.selectPlans, delta);
        }
      }

      // Java DesktopInput.java:894-896 — R (Binding.rotatePlaced) held +
      // scroll over an own rotatable quickRotate building (not placing)
      // rotates it in place (Call.rotateBlock). Also inside pollInputPlayer
      // → suppressed while a text field is focused.
      if (!hasField && !this.isPlacing() && rotatePlacedHeld) {
        const placed = world.build(cursorX, cursorY);
        if (
          placed !== null && placed.interactable(Vars.player.team) &&
          placed.block !== null && placed.block.rotate && placed.block.quickRotate
        ) {
          this.rotateBlockPlaced(placed, delta > 0);
        }
      }
    };
    canvas.addEventListener('wheel', this.wheelHandler, { passive: true });
    this.wheelAttached = true;
  }

  // -- drawing (renderer.drawOverlays callbacks; world pass, y-up) -----------------

  private registerOverlays(): void {
    if (this.overlaysRegistered) return;
    this.overlaysRegistered = true;
    renderer.drawOverlays.push(() => this.drawOverlays());
  }

  drawOverlays(): void {
    if (!state.isGame || Draw.batch === null) return;

    // Java DesktopInput.drawTop L125-126: the cursor resets to arrow as soon
    // as the scene has the mouse (draw runs after update in the frame).
    if (this.cursorType !== SystemCursor.arrow && Core.scene !== null && Core.scene.hasMouse()) {
      setCursor((this.cursorType = SystemCursor.arrow));
    }

    // build plan ghosts (Java InputHandler.drawBuildPlans L1438-1457): every
    // queued plan draws with its live validity (validPlace || the same
    // block's site already on the tile), EXCEPT plans that already progressed
    // (> 0.01) and the plan of the ACTIVE site — the site renders those.
    // W17-A4: Java drawBuildPlans passes `plan` + `allPlans` to every ghost
    // draw (L1455) — cached per frame for the autotiler drawPlanRegion path.
    const ghostPlans = this.allGhostPlans();
    for (const plan of this.plans) {
      const site = world.build(plan.x, plan.y);
      // Java drawBuildPlans L1449: the ACTIVE plan is skipped only when
      // initialized AND within buildRange (or editor) — the site renders
      // those; an out-of-range active plan still ghosts (W12-R4 D17).
      {
        const u = this.playerUnit();
        const isCurrent = u !== null && site !== null && site === this.activeSite;
        if (plan.progress > 0.01 || (isCurrent && plan.initialized &&
          (u!.within(plan.x * tilesize, plan.y * tilesize, u!.type.buildRange) || state.isEditor))) continue;
      }
      if (plan.breaking) {
        this.drawBreaking(plan);
      } else {
        // Java drawBuildPlans L1453 validates with the STATIC Build.validPlace
        // — no own-plans overlap check (that check is on the ghost/line
        // previews, not on already-queued plans).
        const valid = this.buildValidPlace(plan.x, plan.y, plan.block!, plan.rotation) ||
          (site instanceof ConstructBuild && site.current === plan.block);
        this.drawPlan(plan.x, plan.y, plan.block!, plan.rotation, valid, { plan, list: ghostPlans });
      }
    }

    // Java drawBuildPlans 2nd pass (InputHandler.java L1460-1474): config overlays
    // (power-node link lasers) for non-breaking plans, searched in plans+selectPlans.
    // W12-A3c P4a.
    {
      const all = [...this.plans, ...this.selectPlans];
      for (const plan of this.plans) {
        if (plan.progress > 0.01 || plan.breaking) continue;
        // Java L1468-1469: the queue pass calls drawPlanConfigTop directly with
        // the fixed WHITE mixcol (no valid tint — drawOverPlan is not used
        // here); the list is allRenderPlansConfig = queue + select (L886).
        // W19-A5 (#12): dispatching to all blocks now (was power-node only).
        Draw.mixcol(Color.white, 0.24 + Mathf.absin(Time.globalTime, 6, 0.28));
        this.drawPlanConfigTop(plan, all);
        Draw.reset();
      }
    }

    // Java OverlayRenderer.drawBottom L84-88: drawBuildPlans (queued ghosts +
    // config-top, drawn above) runs BEFORE input.drawBottom's splan block — the
    // dragged plan paints OVER queued ghosts so its delete-preview brackets stay
    // visible on overlap (W12-R12 2; F5/R9b's "drawn FIRST" was a misreading).
    // rotation arrow + ghost with its own validity (the dragged plan is
    // skipped in the own-plans overlap check — validPlace's ignore arg), then
    // the corner brackets in accent, or remove-red when the release will
    // DELETE it (it overlaps another plan — see finalizeSplan). Drawn FIRST,
    // before the queued-plan ghosts, like Java. (W12-F2 D8.)
    const splan = this.splan;
    const sblock = splan !== null ? splan.block : null;
    if (splan !== null && sblock !== null) {
      const valid = this.validPlace(splan.x, splan.y, sblock, splan.rotation, splan);
      if (sblock.rotate && sblock.drawArrow) {
        this.drawArrow(sblock, splan.x, splan.y, splan.rotation, valid);
      }
      this.drawPlan(splan.x, splan.y, sblock, splan.rotation, valid, { plan: splan, list: this.allGhostPlans() });
      this.drawSelected(splan.x, splan.y, sblock,
        this.getPlanRect(splan.x, splan.y, sblock.size, splan) !== null ? Pal.remove : Pal.accent);
    }

    // Java DesktopInput.drawBottom L168-173 — hovering one of the player's
    // plans (mode none, not placing) marks it with the accent brackets
    // (breaking plans bracket the CURRENT block on their tile).
    if (this.mode === PlaceMode.none && !this.isPlacing()) {
      const plan = this.getPlan(this.cursorTileX(), this.cursorTileY());
      if (plan !== null) {
        if (plan.breaking) {
          const tile = plan.tile();
          if (tile !== null && !tile.block.isAir()) {
            this.drawSelected(plan.x, plan.y, tile.block, Pal.accent);
          }
        } else if (plan.block !== null) {
          this.drawSelected(plan.x, plan.y, plan.block, Pal.accent);
        }
      }
    }

    // placement line preview (Java DesktopInput.drawBottom L194-202: the
    // loop is gated on `mode == placing && block != null` — during a drag
    // ONLY the line draws; each plan with its own validPlace tint, and the
    // LAST plan of a rotatable block's line gets the rotation arrow with
    // Java's `block` (L197-198, not plan.block — differs only for
    // junction-replaced tails). W12-R4 D4b/D17.)
    if (this.mode === PlaceMode.placing && this.block !== null) {
      // W17-A4: the line-preview ghost pass gets plan+allPlans like Java
      // (DesktopInput.drawBottom L194-202 → InputHandler.drawPlan(plan)).
      const lineGhostPlans = this.allGhostPlans();
      for (let i = 0; i < this.linePlans.length; i++) {
        const plan = this.linePlans[i];
        if (i === this.linePlans.length - 1 && plan.block !== null && plan.block.rotate && plan.block.drawArrow) {
          this.drawArrow(this.block, plan.x, plan.y, plan.rotation);
        }
        this.drawPlan(plan.x, plan.y, plan.block!, plan.rotation,
          this.validPlace(plan.x, plan.y, plan.block!, plan.rotation), { plan, list: lineGhostPlans });
      }

      // Java DesktopInput L199 → drawOverPlan (L1838-1844): config overlays
      // for line plans, valid/invalid tinted; the list is allSelectLines =
      // select + line (L885). W12-A3c P4b → W19-A5: full block dispatch (#12
      // drag bridge-chain preview).
      for (const plan of this.linePlans) {
        const valid = this.validPlace(plan.x, plan.y, plan.block!, plan.rotation);
        this.drawOverPlan(plan, [...this.selectPlans, ...this.linePlans], valid);
      }
    }

    // schematic placement ghosts. Desktop: Java DesktopInput.drawBottom
    // L174-186 — each selectPlan is drawn with its own validPlace tint; the
    // drawOverPlan config-top overlay pass follows below. Mobile (W18-A1
    // item 34): Java MobileInput.drawOverSelect L414-448 — breaking select
    // plans draw Pal.remove brackets (the drawPlan override L465-474 draws
    // the CURRENT tile block's brackets, never a place ghost), non-breaking
    // plans lerp animScale (0→1 pop-in for newly tapped plans, BuildPlan
    // default 0 — BuildPlan.java L33) and draw at Draw.scl *= animScale
    // (Block.drawPlan L834-837) followed by the Pal.accent brackets.
    {
      // W17-A4: Java drawPlan(plan) → plan.block.drawPlan(plan, allPlans, …).
      const selectGhostPlans = this.allGhostPlans();
      const mi = this.mobileInput;
      for (const plan of this.selectPlans) {
        if (mi !== null) {
          // Java MobileInput.drawOverSelect L417-418: tile() null (out of
          // bounds after a shift-drag) skips the plan entirely.
          const mtile = plan.tile();
          if (mtile === null) continue;
          if (plan.breaking) {
            // Java MobileInput.drawPlan override L466-469: `if(plan.breaking)
            // drawSelected(plan.x, plan.y, plan.tile().block(), Pal.remove)`.
            // (Desktop never queues breaking select plans — removeSelection
            // flush=false breaks instantly, InputHandler.java L1891-1892.)
            if (!mtile.block.isAir()) {
              this.drawSelected(plan.x, plan.y, mtile.block, Pal.remove);
            }
            continue;
          }
          if (plan.block === null) continue;
          // Java L418-423: the valid/invalid animScale lerp (1 @0.2 / 0.6
          // @0.1), then the drawPlan override's SECOND lerp to 1 (L468) —
          // the vanilla double-lerp sequence, kept exactly (an invalid plan
          // settles ≈0.81, a valid one pops 0→1 in ~0.3s).
          const mvalid = this.validPlace(plan.x, plan.y, plan.block, plan.rotation);
          plan.animScale = Mathf.lerpDelta(plan.animScale, mvalid ? 1 : 0.6, mvalid ? 0.2 : 0.1);
          plan.animScale = Mathf.lerpDelta(plan.animScale, 1, 0.1);
          // Block.drawPlan L834-837: prevScale = Draw.scl; Draw.scl *=
          // plan.animScale; …; Draw.scl = prevScale.
          const prevScl = Draw.scl;
          Draw.scl = prevScl * plan.animScale;
          this.drawPlan(plan.x, plan.y, plan.block, plan.rotation, mvalid, { plan, list: selectGhostPlans });
          Draw.scl = prevScl;
          // Java MobileInput.drawPlan override L473: every non-breaking
          // select plan carries the accent corner brackets.
          this.drawSelected(plan.x, plan.y, plan.block, Pal.accent);
          continue;
        }
        const valid = this.validPlace(plan.x, plan.y, plan.block!, plan.rotation);
        this.drawPlan(plan.x, plan.y, plan.block!, plan.rotation, valid, { plan, list: selectGhostPlans });
      }
    }

    // Java DesktopInput L177-187: schematic plans draw the over-config pass
    // too (drawOverPlan → drawPlanConfigTop, list = allSelectLines).
    // W12-A3c P4c → W19-A5: full block dispatch.
    for (const plan of this.selectPlans) {
      const valid = this.validPlace(plan.x, plan.y, plan.block!, plan.rotation);
      this.drawOverPlan(plan, [...this.selectPlans, ...this.linePlans], valid);
    }

    // Java OverlayRenderer.draw L153-157: the config-selected building draws its
    // configure overlay (PowerNode link lines + linkable squares, transport2, ...).
    // W12-A3c P2.
    if (blockConfig.isShown()) {
      const sel = blockConfig.getSelected();
      if (sel !== null) sel.drawConfigure();
    }

    // ghost under cursor (Java DesktopInput.drawBottom L203-223 — the ELSE
    // branch of the line-plan gate: the ghost only draws when NO line drag is
    // armed (selectX == -1, W12-R4 D4a — with A8's pickBlock pre-setting
    // mode = placing, the ghost used to draw DURING drags: double ghost + a
    // double drawBlockPlace under the cursor): rotation arrow, the plan
    // sprite with valid/invalid pulse, then the block's own drawPlace preview
    // — dashed drill lines, potential links, ranges. NO selection square here
    // in Java: brackets only mark placed/tapped buildings and hovered queue
    // plans; the old port bracket was removed.)
    // W14-M1: desktop-only — MobileInput has NO cursor ghost (its placement
    // preview is the selectPlans ghost queue, MobileInput.drawOverSelect
    // L414-448, drawn by the selectPlans loop above).
    if (this.mobileInput === null && this.isPlacing() && this.block !== null && this.mode !== PlaceMode.breaking && this.selectX === -1) {
      const rot = this.block.planRotation(this.rotation);
      const cx = this.cursorTileX();
      const cy = this.cursorTileY();
      if (this.block.rotate && this.block.drawArrow) {
        this.drawArrow(this.block, cx, cy, rot);
      }
      Draw.color();
      const valid = this.validPlace(cx, cy, this.block, rot);
      // W17-A4: no real plan here — Java uses the bplan scratch + allPlans
      // (InputHandler.drawPlan L1855-1862); drawPlan's fallback does both.
      this.drawPlan(cx, cy, this.block, rot, valid);
      drawBlockPlace(this.block, cx, cy, rot, valid);

      // Java DesktopInput L213-220 (W12-R4 D10): a saveConfig block's ghost
      // also draws its plan-config overlay with the pulsing mixcol (bplan =
      // a scratch plan carrying block.lastConfig; allPlans = player plans +
      // selectPlans, InputHandler.allPlans L906-908). The per-block
      // drawPlanConfig hook is duck-typed — no ported block implements it yet.
      if (this.block.saveConfig) {
        const hook = (this.block as { drawPlanConfig?: (plan: BuildPlan, all: BuildPlan[]) => void }).drawPlanConfig;
        if (typeof hook === 'function') {
          Draw.mixcol(!valid ? Pal.breakInvalid : Color.white, (!valid ? 0.4 : 0.24) + Mathf.absin(Time.globalTime, 6, 0.28));
          const bplan = new BuildPlan(cx, cy, rot, this.block);
          bplan.config = this.block.lastConfig;
          hook.call(this.block, bplan, [...this.plans, ...this.selectPlans]);
          bplan.config = null;
          Draw.reset();
        }
      }

      // Java DesktopInput L222: after the ghost + drawPlace + saveConfig pass —
      // brackets the enemy building whose no-build radius invalidates the
      // placement (placeRangeCheck maps only — W12-F1 R6).
      this.drawOverlapCheck(this.block, cx, cy, valid);
    }

    // Java UnitType.draw (UnitType.java L1477-1479): every mining unit draws
    // its mine beam (drawMining L1597-1605 → drawMiningBeam L1607-1628); the
    // local player's target tile additionally gets the rotating accent
    // square. Java draws this at Layer.flyingUnit+0.1 inside the unit pass;
    // the port's batch is pass-ordered, so it runs in this overlay pass
    // instead (see the header DEVIATIONS note).
    for (const u of Groups.unit.all) {
      if (u.dead || !u.added || !u.mining() || !u.type.drawMineBeam) continue;
      // Java: focusLen = mineBeamOffset + Mathf.absin(Time.time, 1.1f, 0.5f)
      const focusLen = u.type.mineBeamOffset + Mathf.absin(Time.time, 1.1, 0.5);
      const px = u.x + Angles2.trnsx(u.rotation, focusLen);
      const py = u.y + Angles2.trnsy(u.rotation, focusLen);
      this.drawMiningBeam(u, px, py);
    }

    // W17-A6 (R9-6b): the build beam moved to unitrenderer.drawBuildBeams —
    // Java UnitType.draw L1473 `unit.drawBuilding()` per builder unit at
    // Layer.buildBeam (122), called from renderer.ts after this overlay pass.
    // (The old player-only overlay block — site-position beam with a
    // hardcoded alpha pulse — was superseded by the full BuilderComp
    // drawBuilding/drawBuildingBeam port incl. buildAlpha fade + lastActive
    // continuation + AI-unit beams.)

    // break selection (Java DesktopInput.java:134-137 — the preview clamps to
    // maxSchematicSize while an F schematic-drag is armed, maxLength
    // otherwise; useSelectPlans = false on desktop: schematic ghosts are NOT
    // bracketed by the break preview)
    if (this.mode === PlaceMode.breaking && this.breakX !== -1) {
      const bInput = Core.input;
      const schemDrag = bInput !== null && bInput.keyDown(KeyCode.f) && this.schemX !== -1 && this.schemY !== -1;
      // W27-C3: maxSchematicSize is the runtime Vars value (Hooks.java L85
      // — mdtx slider; 64 = vanilla default) instead of the hardcoded 64.
      this.drawBreakSelection(this.breakX, this.breakY, this.cursorTileX(), this.cursorTileY(),
        schemDrag ? effectiveMaxSchematicSize() : InputHandlerImpl.maxLength, false);
    }

    // schematic/rebuild drag-selection preview (Java DesktopInput.java
    // L138-144: F held + drag armed + not breaking → InputHandler.drawSelection
    // L1766-1803; ELSE B held → InputHandler.drawRebuildSelection L1733-1760.
    // W23-A2: the rebuild branch was missing)
    {
      const sInput = Core.input;
      const sScene = Core.scene;
      if (sInput !== null && !(sScene !== null && sScene.hasKeyboard()) && this.mode !== PlaceMode.breaking) {
        if (sInput.keyDown(KeyCode.f) && this.schemX !== -1 && this.schemY !== -1) {
          this.drawSchematicSelection(this.schemX, this.schemY, this.cursorTileX(), this.cursorTileY());
        } else if (sInput.keyDown(KeyCode.b)) {
          this.drawRebuildSelection(this.schemX, this.schemY, this.cursorTileX(), this.cursorTileY());
        }
      }
    }

    // W17-A7: Java InputHandler.drawUnitSelection (L1350-1375, called from
    // OverlayRenderer.drawTop at Layer.overlayUI) — while dragging the
    // command rect every candidate unit (building, when no units match)
    // gets its drawCommand hexagon preview and the rect is FILLED
    // (Fill.crect Pal.accent α0.3 — no outline); when merely hovering in
    // command mode, the hovered unit gets a hexagon unless it is the only
    // selected one.
    if (this.commandRect && this.commandMode) {
      const mouse = this.mouseWorld();
      const x2 = mouse.x, y2 = mouse.y;
      const units = this.selectedCommandUnits(this.commandRectX, this.commandRectY,
        x2 - this.commandRectX, y2 - this.commandRectY);
      for (const u of units) {
        this.drawCommand(u);
      }
      if (units.length === 0) {
        const builds = this.selectedCommandBuildings(this.commandRectX, this.commandRectY,
          x2 - this.commandRectX, y2 - this.commandRectY);
        for (const b of builds) {
          this.drawCommandBuilding(b);
        }
      }

      Draw.color(Pal.accent, 0.3);
      Fill.crect(this.commandRectX, this.commandRectY, x2 - this.commandRectX, y2 - this.commandRectY);
      Draw.reset();
    }

    if (this.commandMode && !this.commandRect) {
      const mouse = this.mouseWorld();
      const sel = this.selectedCommandUnit(mouse.x, mouse.y);
      // Java L1371: !(!multiUnitSelect() && size==1 && contains) —
      // multiUnitSelect() is false (L1088-1090).
      if (sel !== null && !(this.selectedUnits.length === 1 && this.selectedUnits.includes(sel))) {
        this.drawCommand(sel);
      }
    }

    // Java drawCommanded (InputHandler.java L1210-1218): the ground/flying
    // ring passes queue at their Draw.draw layers from update() (W17-A7);
    // the overlayUI pass — drawCommandedTargets (L1222-1233) — stays here.
    this.drawCommandedTargets();

    // (No bracket for the last tapped building: Java DesktopInput draws
    // drawSelected ONLY for hovered/moved build plans and schematics — the
    // config table itself is the only tap feedback. The old port-only accent
    // square on `this.selected` was removed for 1:1, W12-A8; the field stays
    // as the selectedBuild() UI bookkeeping.)

    // Java OverlayRenderer.draw L214-232: hovering one of the player's
    // buildings (no placement block selected, mouse not over UI) draws its
    // drawSelect overlay (PowerNode range circle, ConstructBuild
    // requirements table, ...). W12-A3c P3 (replaces the ConstructBuild-only
    // subset; drawDisabled when the block is disabled).
    if (this.block === null && Core.scene !== null && !Core.scene.hasMouse()) {
      const hovered = world.build(this.cursorTileX(), this.cursorTileY());
      if (hovered !== null && hovered.team === Vars.player.team) {
        hovered.drawSelect();
        if (!hovered.enabled && hovered.block !== null && hovered.block.drawDisabled) hovered.drawDisabled();
      }
    }

    Draw.reset();
  }

  /**
   * W17-A4: Java InputHandler.bplan (L1856 `bplan.set(x, y, rotation, block)`)
   * — the scratch plan for ghost draws that have no real plan object
   * (the desktop cursor ghost). Reused instance, like Java's field; created
   * lazily (inputhandler is instantiated at module load, before some
   * content bindings initialize).
   */
  private ghostScratchPlan: BuildPlan | null = null;

  /** W17-A4: populate the scratch ghost plan (Java bplan.set). */
  scratchPlan(x: number, y: number, block: Block, rotation: number): BuildPlan {
    let p = this.ghostScratchPlan;
    if (p === null) {
      p = new BuildPlan(0, 0, 0, block);
      this.ghostScratchPlan = p;
    }
    p.x = x;
    p.y = y;
    p.rotation = rotation;
    p.block = block;
    p.breaking = false;
    p.config = null;
    return p;
  }

  /**
   * W17-A4: Java `allPlans` (InputHandler.createPlanLists L876-885) — every
   * player plan that can contribute directionals to ghost tiling: the queue
   * (playerPlanTree), the drag line (linePlans) and the schematic ghosts
   * (selectPlanTree override), in Java query order. Rebuilt on demand; the
   * draw passes cache it per frame.
   */
  allGhostPlans(): BuildPlan[] {
    return [...this.plans, ...this.linePlans, ...this.selectPlans];
  }

  /**
   * Java InputHandler.drawPlan(int x, int y, Block, int rotation) (L1855-1862)
   * → Block.drawPlan (Block.java L830-838) + drawDefaultPlanRegion
   * (L856-859): reset → white/red PULSING mixcol (valid ghosts pulse white
   * 0.24→0.52, invalid red 0.4→0.68 — the old fixed 0.6 alpha + invalid-only
   * tint was a deviation) → the full icon, rotated only when the block both
   * rotates and rotateDraws.
   *
   * W17-A4 (R9-31/R9-14/R9-11): `planCtx` supplies the BuildPlan + the
   * player's plan list for the autotiler families — Java always passes both
   * (InputHandler.java L1851 `plan.block.drawPlan(plan, allPlans, valid)`;
   * allPlans = queue + line + select plans, createPlanLists L876-885); without
   * a plan object a scratch plan is used (Java `bplan.set(...)` L1856).
   */
  drawPlan(x: number, y: number, block: Block, rotation: number, valid: boolean, planCtx?: { plan: BuildPlan; list: BuildPlan[] }): void {
    // Java Turret.drawPlanRegion (Turret.java L228-229) → DrawTurret.drawPlan
    // (DrawTurret.java L65-71): base UNROTATED, preview/top at
    // rotation*90−90 (turret sprites face UP; the generic rotation*90
    // fullIcon path assumes right-facing icons and is 90° off for turrets —
    // W13-R2b D1). Preview fallback = block.region (DrawTurret L148).
    if (block instanceof BaseTurretBlock) {
      Draw.color();
      Draw.mixcol(!valid ? Pal.breakInvalid : Color.white, (!valid ? 0.4 : 0.24) + Mathf.absin(Time.globalTime, 6, 0.28));
      const wx = x * tilesize + block.offset, wy = y * tilesize + block.offset;
      // Java DrawTurret.load L168-169 — base fallback is basePrefix +
      // "block-" + size (erekir: reinforced-block-N), NOT the serpulo block-N.
      const basePrefix = (block as unknown as { basePrefix?: string }).basePrefix ?? '';
      const base = findRegion(`${block.name}-base`) ?? findRegion(`${basePrefix}block-${block.size}`);
      if (base !== null) Draw.rect(base, wx, wy);
      const rot = block.rotate ? rotation * 90 - 90 : 0;
      const preview = findRegion(`${block.name}-preview`) ?? findRegion(block.name);
      if (preview !== null) Draw.rect(preview, wx, wy, rot);
      const top = findRegion(`${block.name}-top`);
      if (top !== null) Draw.rect(top, wx, wy, rot);
      Draw.reset();
      return;
    }

    // W17-A4 — Java drawPlanRegion overrides for the autotiler families
    // (Duct.java L73-84, Conveyor.java L72-79, Conduit.java L107-120,
    // DuctRouter.java L60-63): the ghost picks the SAME blend variant the
    // placed block would — getTiling over the plan list (directionals) + the
    // world (worldContext), including the scl flips. Replaces the old fixed
    // straight-sprite approximation (W15-P1).
    // W19-F1 (#14/#31, A2 handoff): the W19-A2 drawAutotilerPlanRegion
    // dispatch also handles duct-bridge (DirectionBridge.java L55-58,
    // P2-10), duct-unloader (DirectionalUnloader.java L65-69, P1-3) and the
    // stack conveyors (StackConveyor.java L90-103, P2-8) — without the names
    // here those ghosts fell through to the generic rotated-fullIcon path
    // (duct-bridge/stack-conveyor ghost rendered rotated base+merged icon =
    // the "weird preview"). These were "inert until the inputhandler
    // isAutotiler name list adds these (A5)" — now added.
    {
      const gname = block.name;
      const isAutotiler = gname === 'duct' || gname === 'armored-duct' ||
        gname === 'conveyor' || gname === 'titanium-conveyor' || gname === 'armored-conveyor' ||
        gname === 'conduit' || gname === 'plated-conduit' || gname === 'reinforced-conduit' ||
        gname === 'duct-router' ||
        // W19-F1: A2 P2-10 duct-bridge, P1-3 duct-unloader, P2-8 stack conveyors
        gname === 'duct-bridge' || gname === 'duct-unloader' ||
        gname === 'plastanium-conveyor' || gname === 'surge-conveyor';
      if (isAutotiler) {
        // Java Block.drawPlan (Block.java L830-838): reset, pulsing mixcol, alpha 1.
        Draw.reset();
        Draw.mixcol(!valid ? Pal.breakInvalid : Color.white, (!valid ? 0.4 : 0.24) + Mathf.absin(Time.globalTime, 6, 0.28));
        const plan = planCtx?.plan ?? this.scratchPlan(x, y, block, rotation);
        const list = planCtx?.list ?? this.allGhostPlans();
        drawAutotilerPlanRegion(plan as AutotilerPlan, list as AutotilerPlan[]);
        Draw.reset();
        return;
      }
    }

    // Java Block.drawDefaultPlanRegion (L856-868): Draw.rect(getPlanRegion(...))
    // — the once-resolved fullIcon (loadIcon chain, W14-A7d), NOT the raw
    // "block-<name>-full" name (missing for beam-node/power-node/walls/…).
    const region = Drawf.planRegion(block);
    if (region === null) return;

    Draw.color();
    Draw.mixcol(!valid ? Pal.breakInvalid : Color.white, (!valid ? 0.4 : 0.24) + Mathf.absin(Time.globalTime, 6, 0.28));
    Draw.rect(region, x * tilesize + block.offset, y * tilesize + block.offset,
      !block.rotate || !block.rotateDraw ? 0 : rotation * 90);

    // Java Block.drawDefaultPlanRegion (Block.java L856-868) ends with the
    // drawPlanConfig(plan, list) dispatch (L867). Only Drill/BurstDrill
    // override it (Drill.java L100-111): the ghost shows the mine item tint
    // (Draw.tint keeps the pulsing mixcol above — W12-F1 R5).
    if (block instanceof GenericDrill) {
      drillDrawPlanConfig(block, x, y);
    }

    Draw.reset();
  }

  /**
   * Java InputHandler.drawArrow (L2399-2426) — the rotation-direction arrow:
   * TWO passes (back color at y-1, then the main color). The 4-arg overload
   * receives validity; the 3-arg one computes validPlace itself (L2399-2401).
   */
  drawArrow(block: Block, x: number, y: number, rotation: number, valid = this.validPlace(x, y, block, rotation)): void {
    const region = findRegion('place-arrow');
    if (region === null) return;

    const trns = (block.size / 2) * tilesize;
    const dx = Geometry.d4[rotation].x;
    const dy = Geometry.d4[rotation].y;
    const offsetx = x * tilesize + block.offset + dx * trns;
    const offsety = y * tilesize + block.offset + dy * trns;

    Draw.color(!valid ? Pal.removeBack : Pal.accentBack);
    Draw.rect(region, offsetx, offsety - 1, region.width * Draw.scl, region.height * Draw.scl, rotation * 90 - 90);

    Draw.color(!valid ? Pal.remove : Pal.accent);
    Draw.rect(region, offsetx, offsety, region.width * Draw.scl, region.height * Draw.scl, rotation * 90 - 90);
    Draw.reset();
  }

  /**
   * Java InputHandler.drawOverPlan(plan, valid) (InputHandler.java
   * L1838-1844): the pulsing mixcol wrapper around the virtual
   * `plan.block.drawPlanConfigTop(plan, list)` (Block.java — base empty;
   * overrides: PowerNode.java L326-352, ItemBridge.java L82-93,
   * DirectionBridge.java L73-82). W19-A5 (#12, B1 §6 handoff): the
   * drag-line CHAIN PREVIEW — the visual half the port was missing. Dragging
   * a conveyor/duct line over an obstacle turns the gap ends into bridge
   * plans (Placement.calculateBridges, ported above); this pass draws the
   * bridge span between the two linked ghost plans while the line is still
   * held, like vanilla.
   */
  drawOverPlan(plan: BuildPlan, list: readonly BuildPlan[], valid: boolean): void {
    // (No breaking guard: Java's drawOverPlan has none — the per-block
    // drawPlanConfigTop overrides no-op naturally for breaking plans, e.g.
    // ItemBridge's Point2 config check; the queue pass above skips breaking
    // itself, Java L1465.)
    Draw.reset();
    Draw.mixcol(!valid ? Pal.breakInvalid : Color.white, (!valid ? 0.4 : 0.24) + Mathf.absin(Time.globalTime, 6, 0.28));
    Draw.alpha(1);
    this.drawPlanConfigTop(plan, list);
    Draw.reset();
  }

  /**
   * The virtual `Block.drawPlanConfigTop` dispatch (Java: every drawOverPlan
   * call site). The port's block classes do not carry the override yet (B1
   * P1-4/P2-10 hand the block-side hooks to A2), so the dispatch is: ① a
   * duck-typed per-block hook (lights up automatically once distribution.ts
   * adds it), else ② the port substitutes below — PowerNode (W12-A3c) and,
   * W19-A5, the two bridge families.
   */
  private drawPlanConfigTop(plan: BuildPlan, list: readonly BuildPlan[]): void {
    const block = plan.block;
    if (block === null) return;
    const hook = (block as { drawPlanConfigTop?: (plan: BuildPlan, list: readonly BuildPlan[]) => void }).drawPlanConfigTop;
    if (typeof hook === 'function') {
      hook.call(block, plan, list);
      return;
    }
    if (block instanceof PowerNodeBlock) {
      drawPowerNodePlanConfigTop(plan, list);
    } else if (block instanceof DirectionBridgeBlock) {
      this.drawDirectionBridgePlanConfigTop(plan, list);
    } else if (block instanceof ItemBridgeBlock) {
      this.drawItemBridgePlanConfigTop(plan, list);
    }
  }

  /**
   * ItemBridge.drawPlanConfigTop (ItemBridge.java L82-93): when the plan
   * carries a relative Point2 link config (set by calculateBridges / the
   * ItemBridge handlePlacementLine pass) that is axis-aligned and in range,
   * find the other ghost plan at the link target (planFinder L79: same
   * block, different plan, exact tile) and draw the bridge span to it.
   */
  private drawItemBridgePlanConfigTop(plan: BuildPlan, list: readonly BuildPlan[]): void {
    const cfg = plan.config;
    if (!(cfg instanceof Point2)) return;
    const block = plan.block as ItemBridgeBlock;
    const range = block.range > 0 ? block.range : 4; // Java: set per-block in Blocks.java
    // Java L83: |p.x| <= range && |p.y| <= range && (p.x == 0 || p.y == 0)
    if (!(Math.abs(cfg.x) <= range && Math.abs(cfg.y) <= range && (cfg.x === 0 || cfg.y === 0))) return;

    const fx = plan.x + cfg.x;
    const fy = plan.y + cfg.y;
    let other: BuildPlan | null = null;
    for (const p of list) {
      // Java planFinder (L79): other.block == currentPlan.block && currentPlan != other
      // && currentFindX == other.x && currentFindY == other.y
      if (p !== plan && p.x === fx && p.y === fy && p.block === plan.block) {
        other = p;
        break;
      }
    }
    if (other !== null) {
      this.drawItemBridgePlanBridge(plan, other.x * tilesize + (other.block?.offset ?? 0), other.y * tilesize + (other.block?.offset ?? 0));
    }
  }

  /**
   * ItemBridge.drawBridge (ItemBridge.java L95-114) — the GHOST variant:
   * textured bridge span inset half a tile at both ends + the direction
   * arrow at the midpoint (flip 0). The port has no textured Lines, but the
   * span is axis-aligned (positionsValid), so it is a stretched quad — the
   * same approach as the placed-bridge draw (distribution.ts ItemBridgeBuild).
   */
  private drawItemBridgePlanBridge(plan: BuildPlan, ox: number, oy: number): void {
    if (Mathf.zero(renderer.bridgeOpacity)) return; // Java L96
    const block = plan.block as ItemBridgeBlock;
    const px = plan.x * tilesize + block.offset;
    const py = plan.y * tilesize + block.offset;

    Draw.alpha(renderer.bridgeOpacity);
    // Java L101: Tmp.v1.set(ox, oy).sub(drawx, drawy).setLength(tilesize/2) —
    // axis-aligned → the sign step of the span direction.
    const dx = Mathf.signum(ox - px);
    const dy = Mathf.signum(oy - py);
    const x1 = px + dx * (tilesize / 2), y1 = py + dy * (tilesize / 2);
    const x2 = ox - dx * (tilesize / 2), y2 = oy - dy * (tilesize / 2);
    const width = block.bridgeWidth > 0 ? block.bridgeWidth : 6.5; // Java L38 default
    const bridge = findRegion(`${block.name}-bridge`);
    if (bridge !== null) {
      Draw.rect(bridge, (x1 + x2) / 2, (y1 + y2) / 2, Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)), width, Angles2.angle(px, py, ox, oy));
    } else {
      Lines.stroke(width);
      Lines.line(x1, y1, x2, y2);
    }

    // Java L111-112: arrow at the span midpoint, rotated to the span angle (+flip 0)
    const arrow = findRegion(`${block.name}-arrow`);
    if (arrow !== null) {
      Draw.rect(arrow, (px + ox) / 2, (py + oy) / 2, Angles2.angle(px, py, ox, oy));
    }
    Draw.reset();
  }

  /**
   * DirectionBridge.drawPlanConfigTop (DirectionBridge.java L73-82): duct
   * bridges auto-link by rotation (no config), so the preview scans the plan
   * list for the NEAREST same-block ghost in the plan's rotation direction
   * (planFinder L61-70: offset clamped to ±1 equals d4(rotation), distance
   * <= range, keep the closest) and draws the duct bridge span to it.
   */
  private drawDirectionBridgePlanConfigTop(plan: BuildPlan, list: readonly BuildPlan[]): void {
    const block = plan.block as DirectionBridgeBlock;
    const range = block.range > 0 ? block.range : 4; // Java DirectionBridge.java L31 default 4
    let otherPlan: BuildPlan | null = null;
    let otherDst = range;
    for (const other of list) {
      if (other.block !== block || other === plan) continue;
      // Java L62: clamp(other.x - currentPlan.x, -1, 1) == d4x(rotation) && …y…
      if (Mathf.clamp(other.x - plan.x, -1, 1) === Geometry.d4xi(plan.rotation) &&
          Mathf.clamp(other.y - plan.y, -1, 1) === Geometry.d4yi(plan.rotation)) {
        const dst = Math.max(Math.abs(other.x - plan.x), Math.abs(other.y - plan.y));
        if (dst <= otherDst) {
          otherPlan = other;
          otherDst = dst;
        }
      }
    }
    if (otherPlan !== null) {
      this.drawDirectionBridgePlanBridge(block, plan.rotation,
        plan.x * tilesize + block.offset, plan.y * tilesize + block.offset,
        otherPlan.x * tilesize + (otherPlan.block?.offset ?? 0), otherPlan.y * tilesize + (otherPlan.block?.offset ?? 0));
    }
  }

  /**
   * DirectionBridge.drawBridge (DirectionBridge.java L166-196) — the GHOST
   * variant of DirectionBridgeBuild.drawBridge (distribution.ts): span +
   * bottom tint + the direction arrows, all under bridgeOpacity.
   */
  private drawDirectionBridgePlanBridge(block: Block, rotation: number, x1: number, y1: number, x2: number, y2: number): void {
    Draw.alpha(renderer.bridgeOpacity);
    const angle = Angles2.angle(x1, y1, x2, y2);
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const len = Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2)) - block.size * tilesize;

    const bridge = findRegion(`${block.name}-bridge`);
    if (bridge !== null) Draw.rect(bridge, cx, cy, len, bridge.height * Draw.scl, angle);

    const bridgeBot = findRegion(`${block.name}-bridge-bottom`);
    if (bridgeBot !== null) {
      Draw.color(0.4, 0.4, 0.4, 0.4 * renderer.bridgeOpacity);
      Draw.rect(bridgeBot, cx, cy, len, bridgeBot.height * Draw.scl, angle);
      Draw.reset();
      Draw.alpha(renderer.bridgeOpacity);
    }

    // Java L188-193: arrows under Lod.l1 — active at every normal zoom level
    // (the placed-draw twin in distribution.ts draws them unconditionally too).
    const arrow = findRegion(`${block.name}-arrow`);
    if (arrow !== null) {
      for (let i = 6; i <= len + block.size * tilesize - 5; i += 5) {
        Draw.rect(arrow, x1 + Geometry.d4xi(rotation) * i, y1 + Geometry.d4yi(rotation) * i, angle);
      }
    }

    Draw.reset();
  }

  /**
   * Java Drawf.selected(int x, int y, Block, Color) (Drawf.java L338-348):
   * the four corner sprites of "block-select", one per d8edge direction
   * (i*90° rotations, offset −max(size−1,0)/2·tilesize per axis) — the old
   * hand-drawn rect + bracket lines were a port deviation (W12-A8).
   */
  drawSelected(x: number, y: number, block: Block, color = Pal.accent): void {
    const region = findRegion('block-select');
    if (region === null) return;

    Draw.color(color);
    const offset = -Math.max(block.size - 1, 0) / 2 * tilesize;
    for (let i = 0; i < 4; i++) {
      const p = Geometry.d8edge[i];
      Draw.rect(region,
        x * tilesize + block.offset + offset * p.x,
        y * tilesize + block.offset + offset * p.y, i * 90);
    }
    Draw.reset();
  }

  /**
   * Java InputHandler.drawBreaking(BuildPlan) (L1491-1498): a queued BREAK
   * plan brackets the CURRENT block on its tile (drawBreaking(x, y)); a
   * non-breaking plan (own place plan / selectPlan overlapping a break drag)
   * brackets the plan's own block — both via drawSelected in Pal.remove
   * (W12-R4 D2: the old translucent red square was a different rendering
   * system than Java's block-select corner sprites).
   */
  drawBreaking(plan: BuildPlan): void {
    if (plan.breaking) {
      this.drawBreakingTile(plan.x, plan.y);
    } else if (plan.block !== null) {
      this.drawSelected(plan.x, plan.y, plan.block, Pal.remove);
    }
  }

  /** Java InputHandler.drawBreaking(int x, int y) (L1520-1526):
   *  drawSelected with the tile's CURRENT block in Pal.remove. */
  private drawBreakingTile(x: number, y: number): void {
    const tile = world.tile(x, y);
    if (tile === null) return;
    this.drawSelected(x, y, tile.block, Pal.remove);
  }

  /**
   * Java InputHandler.drawOverlapCheck (InputHandler.java L1499-1513): when a
   * placement is invalid AND placeRangeCheck rules are on (erekir — serpulo's
   * ruleSetter sets placeRangeCheck=false, Planets.java L143), brackets the
   * enemy building whose no-build radius blocks the placement and draws the
   * dashed Pal.remove line from the ghost's edge to the blocker's edge
   * (Tmp.v1 = normalized cursor→blocker direction, L1504). Inert everywhere
   * else (W12-F1 R6).
   */
  drawOverlapCheck(block: Block, cursorX: number, cursorY: number, valid: boolean): void {
    if (!valid && state.rules.placeRangeCheck) {
      const blocker = this.getEnemyOverlap(block, Vars.player.team, cursorX, cursorY);
      if (blocker !== null && blocker.wasVisible) {
        // Drawf.selected(blocker, Pal.remove) → the 4-arg tile form (Drawf.java
        // L330-336 Building/Tile overloads).
        Drawf.selected(blocker.tileX, blocker.tileY, blocker.block!, Pal.remove);
        // Tmp.v1 (L1504): (cursorWorld + block.offset − blocker) × −1, normalized
        // — the unit vector from the ghost center toward the blocker (arc
        // Vec2.nor: a zero-length vector stays zero).
        const vx = blocker.x - (cursorX * tilesize + block.offset);
        const vy = blocker.y - (cursorY * tilesize + block.offset);
        const len = Math.hypot(vx, vy);
        const nx = len > 0 ? vx / len : 0;
        const ny = len > 0 ? vy / len : 0;
        Drawf.dashLineDst(Pal.remove,
          cursorX * tilesize + block.offset + (nx * block.size * tilesize) / 2,
          cursorY * tilesize + block.offset + (ny * block.size * tilesize) / 2,
          blocker.x + (nx * -blocker.block!.size * tilesize) / 2,
          blocker.y + (ny * -blocker.block!.size * tilesize) / 2,
        );
      }
    }
  }

  /**
   * Java Build.getEnemyOverlap (Build.java L275-277):
   * `indexer.findEnemyTile(team, x*tilesize + block.size, y*tilesize +
   * block.size, block.placeOverlapRange + 4f, b -> b.team.rules()
   * .checkPlacement)` — the search center/`block.size` (NOT offset) is Java's
   * literal expression, kept 1:1. The quadtree findEnemyTile is approximated
   * with the port's standard buildings scan (turrets.ts findEnemyBuilding
   * convention: skip own team + derelict, targetable only, dst − hitSize/2 <
   * range, priority-then-closest — BlockIndexer.java L456-524 with
   * UnitSorts.buildingDefault = b.block.priority; isDiscovered is always true
   * in the port — fog wave not implemented).
   */
  private getEnemyOverlap(block: Block, team: Team, x: number, y: number): Building | null {
    const range = block.placeOverlapRange + 4; // Build.java L276
    const wx = x * tilesize + block.size;
    const wy = y * tilesize + block.size;

    let best: Building | null = null;
    let bestDst = 0;
    let bestPriority = 0;
    for (const b of world.builds()) {
      if (b.dead || !b.isValid()) continue;
      if (b.team === team) continue;
      if (b.team === Team.derelict && !state.rules.coreCapture) continue;
      if (!b.team.rules().checkPlacement) continue; // the pred
      if (!b.block!.targetable) continue; // findTile L510 (source == null)

      const dx = b.x - wx, dy = b.y - wy;
      const bdst = Math.sqrt(dx * dx + dy * dy) - b.hitSize() / 2;
      if (bdst >= range) continue;

      const priority = b.block!.priority;
      // Java findTile: closer AND at least equal priority, or higher priority
      if (best === null || (bdst < bestDst && bestPriority <= priority) || bestPriority < priority) {
        best = b;
        bestDst = bdst;
        bestPriority = priority;
      }
    }
    return best;
  }

  /** InputHandler.drawSelection (L1757-1795, the schematic-drag variant): a
   * double-stroke rectangle (accentBack 1px below + accent) over the drag
   * area, per-axis clamped to maxSchematicSize. Java also draws a "WxH
   * (area)" size label with the outline font — not ported (no world-space
   * font pass in the overlay renderer). */
  drawSchematicSelection(x1: number, y1: number, x2: number, y2: number): void {
    // W27-C3: the per-axis clamp uses the runtime Vars.maxSchematicSize
    // (Hooks.java L85 — mdtx slider; 64 = vanilla default, Infinity = 257
    // “无限制” → clamp never fires).
    ({ x1, y1, x2, y2 } = this.clampSelection(x1, y1, x2, y2, effectiveMaxSchematicSize()));
    const minX = Math.min(x1, x2);
    const minY = Math.min(y1, y2);
    const w = (Math.abs(x2 - x1) + 1) * tilesize;
    const h = (Math.abs(y2 - y1) + 1) * tilesize;
    const x = minX * tilesize - tilesize / 2;
    const y = minY * tilesize - tilesize / 2;

    Lines.stroke(2);
    Draw.color(Pal.accentBack);
    Lines.rect(x, y - 1, w, h);
    Draw.color(Pal.accent);
    Lines.rect(x, y, w, h);
    Draw.reset();
  }

  /** Java InputHandler.drawRebuildSelection (L1733-1760) — the B
   * (Binding.rebuildSelect) drag preview (W23-A2): the drag rect in sap
   * colors (drawSelection L1770-1778 with maxLength 0 = UNclamped —
   * Placement.normalizeArea L461 only clamps when maxLength > 0), then every
   * team rebuild plan (BlockPlan) and repairable derelict building inside
   * the rect highlighted (drawSelected, Pal.sapBullet). */
  drawRebuildSelection(x1: number, y1: number, x2: number, y2: number): void {
    // drawSelection(x1, y1, x2, y2, 0, sapBulletBack, sapBullet, false):
    // normalizeDrawArea rect — min corner − ts/2, size (Δ+1)·ts (no clamp)
    const minX = Math.min(x1, x2);
    const minY = Math.min(y1, y2);
    const w = (Math.abs(x2 - x1) + 1) * tilesize;
    const h = (Math.abs(y2 - y1) + 1) * tilesize;
    const x = minX * tilesize - tilesize / 2;
    const y = minY * tilesize - tilesize / 2;

    Lines.stroke(2);
    Draw.color(Pal.sapBulletBack);
    Lines.rect(x, y - 1, w, h);
    Draw.color(Pal.sapBullet);
    Lines.rect(x, y, w, h);
    Draw.reset();

    // Tmp.r1 — the normalized draw rect (world units) for overlap tests
    const overlapsSel = (r: BoundsRect): boolean =>
      r.x < x + w && r.x + r.w > x && r.y < y + h && r.y + r.h > y;

    for (const plan of Vars.player.team.data().plans) {
      const block = plan.block as Block | null;
      if (block === null) continue;
      if (overlapsSel(blockCenterBounds(block, plan.x, plan.y, tmpBounds2))) {
        this.drawSelected(plan.x, plan.y, block, Pal.sapBullet);
      }
    }

    // normalizeArea(x1, y1, x2, y2, rotation, false, 999999999) + tile loop:
    // dedupe by tile pos, highlight repairable derelicts (canRepairDerelict)
    const nx1 = Math.min(x1, x2), nx2 = Math.max(x1, x2);
    const ny1 = Math.min(y1, y2), ny2 = Math.max(y1, y2);
    this.rebuildIntSet.clear();
    for (let tx = nx1; tx <= nx2; tx++) {
      for (let ty = ny1; ty <= ny2; ty++) {
        const tile = world.tileBuilding(tx, ty);
        if (tile !== null && this.rebuildIntSet.add(tile.pos()) && this.canRepairDerelict(tile)) {
          this.drawSelected(tile.x, tile.y, tile.block, Pal.sapBullet);
        }
      }
    }
  }

  /** InputHandler.drawBreakSelection (L1671-1673, 5-arg → useSelectPlans
   *  = true). DesktopInput's drawTop call site (DesktopInput.java L134-137)
   *  passes FALSE — the desktop break-drag preview brackets own plans and
   *  team AI plans, not the schematic ghosts. */
  drawBreakSelection(x1: number, y1: number, x2: number, y2: number, maxLength: number = InputHandlerImpl.maxLength, useSelectPlans = true): void {
    // Java InputHandler.drawBreakSelection (L1674-1722, W12-R4 D2): per
    // BUILDING drawBreaking corner brackets (multiblock-deduped via
    // world.tileBuilding), brackets on every own plan and team AI BlockPlan
    // overlapping the drag rect, then the 2px double border. The rect comes
    // from Placement.normalizeDrawArea(Blocks.air, …, 1f) (Placement.java
    // L375-398 with the L446-455 min-corner swap): min corner − ts/2, size
    // (Δ+1)·ts.
    ({ x1, y1, x2, y2 } = this.clampSelection(x1, y1, x2, y2, maxLength));
    if (x2 < x1) { const t = x2; x2 = x1; x1 = t; }
    if (y2 < y1) { const t = y2; y2 = y1; y1 = t; }

    // tile loop (Java dresult): one bracket per BUILDING, not per tile.
    for (let x = x1; x <= x2; x++) {
      for (let y = y1; y <= y2; y++) {
        const tile = world.tileBuilding(x, y);
        if (tile === null || !this.validBreak(tile.x, tile.y)) continue;
        this.drawBreakingTile(tile.x, tile.y);
      }
    }

    // Tmp.r1 — the normalized draw rect (world units).
    const selX = x1 * tilesize - tilesize / 2;
    const selY = y1 * tilesize - tilesize / 2;
    const selW = (x2 - x1 + 1) * tilesize;
    const selH = (y2 - y1 + 1) * tilesize;
    const overlapsSel = (r: BoundsRect): boolean =>
      r.x < selX + selW && r.x + r.w > selX && r.y < selY + selH && r.y + r.h > selY;

    Draw.color(Pal.remove);
    Lines.stroke(1);

    // pass 1 (Java L1693-1697): own queued place plans overlapping the rect.
    const unit = this.playerUnit();
    if (unit !== null && !unit.dead) {
      for (const plan of this.plans) {
        if (plan.breaking || plan.block === null) continue;
        if (overlapsSel(plan.bounds(tmpBounds1))) this.drawBreaking(plan);
      }
    }

    // pass 2 (Java L1699-1707): schematic ghost plans (skipped on desktop —
    // DesktopInput passes useSelectPlans = false).
    if (useSelectPlans) {
      for (const plan of this.selectPlans) {
        if (plan.breaking || plan.block === null) continue;
        if (overlapsSel(plan.bounds(tmpBounds1))) this.drawBreaking(plan);
      }
    }

    // pass 3 (Java L1709-1714): team AI rebuild plans (BlockPlans) — the
    // ghost blocks the drag would cancel.
    {
      const data = Vars.player.team.data();
      for (const bp of data.plans) {
        const b = bp.block as Block | null;
        if (b === null) continue;
        if (overlapsSel(blockCenterBounds(b, bp.x, bp.y, tmpBounds2))) {
          this.drawSelected(bp.x, bp.y, b, Pal.remove);
        }
      }
    }

    // 2px double border (Java L1716-1721).
    Lines.stroke(2);
    Draw.color(Pal.removeBack);
    Lines.rect(selX, selY - 1, selW, selH);
    Draw.color(Pal.remove);
    Lines.rect(selX, selY, selW, selH);
    Draw.reset();
  }

  // W17-A7: drawSelectionRect removed — Java drawUnitSelection (L1364-1366)
  // FILLS the command rect (Fill.crect Pal.accent α0.3), it does not outline
  // it (drawSelection is the break/schematic box, a different method).

  /** Java InputHandler.drawCommand (L1200-1202) via Drawf.poly (Drawf.java
   *  L452-458): a 6-side hexagon, 3px gray underlay + 1px main color, radius
   *  hitSize/unitSelectRadScl + absin(4, 1) (unitSelectRadScl = 1, L56) —
   *  selected units in Pal.remove, others accent (W12-R4 D13: the old port
   *  drew a Pal.command circle). */
  drawCommand(unit: Unit): void {
    const radius = unit.hitSize + Mathf.absin(4, 1);
    const color = this.selectedUnits.includes(unit) ? Pal.remove : Pal.accent;
    Lines.stroke(3, Pal.gray);
    Lines.poly(unit.x, unit.y, 6, radius + 1, 0);
    Lines.stroke(1, color);
    Lines.poly(unit.x, unit.y, 6, radius + 1, 0);
    Draw.reset();
  }

  /** W17-A7: Java InputHandler.drawCommand(Building) (L1204-1206) — the
   *  building variant of the hexagon: a 4-side poly (diamond), radius
   *  hitSize()/1.4 + 0.5 + absin(4, 1), Pal.remove when in
   *  commandBuildings, Pal.accent otherwise (via Drawf.poly). */
  drawCommandBuilding(build: Building): void {
    const radius = build.hitSize() / 1.4 + 0.5 + Mathf.absin(4, 1);
    const color = this.commandBuildings.includes(build) ? Pal.remove : Pal.accent;
    Lines.stroke(3, Pal.gray);
    Lines.poly(build.x, build.y, 4, radius + 1, 0);
    Lines.stroke(1, color);
    Lines.poly(build.x, build.y, 4, radius + 1, 0);
    Draw.reset();
  }

  /** W17-A7: Java Drawf.limitLine (Drawf.java L205-213) — a line from
   *  start+dir*len1 to dest-dir*len2 (nothing when already within
   *  len1+len2), via Drawf.line (L236-243: 3px gray at color.a + 1px color). */
  private drawLimitLine(x1: number, y1: number, x2: number, y2: number, len1: number, len2: number, color: Color): void {
    if (Mathf.dst(x1, y1, x2, y2) < len1 + len2) return; // Position.within
    const dx = x2 - x1, dy = y2 - y1;
    const d = Mathf.len(dx, dy);
    const v1x = (dx / d) * len1, v1y = (dy / d) * len1;
    const v2x = -(dx / d) * len2, v2y = -(dy / d) * len2;
    // Drawf.line
    Lines.stroke(3);
    Draw.color(Pal.gray, color.a);
    Lines.line(x1 + v1x, y1 + v1y, x2 + v2x, y2 + v2y);
    Lines.stroke(1, color);
    Lines.line(x1 + v1x, y1 + v1y, x2 + v2x, y2 + v2y);
    Draw.reset();
  }

  /** W17-A7: Java Drawf.square(x, y, radius, color) (Drawf.java L476-478 →
   *  L426-440) — a 45°-rotated diamond outline, 3px gray underlay at
   *  color.a + 1px color, radius + 1. */
  private drawSquareMarker(x: number, y: number, radius: number, color: Color): void {
    Lines.stroke(3);
    Draw.color(Pal.gray, color.a);
    Lines.squareRot(x, y, radius + 1, 45);
    Lines.stroke(1, color);
    Lines.squareRot(x, y, radius + 1, 45);
    Draw.reset();
  }

  /** W17-A7: Java InputHandler.drawCommanded (L1208-1220) — queues the three
   *  Draw.draw passes. The port queues the two ring passes on the renderer's
   *  static-Z queue from update() (see the registration there); the
   *  overlayUI pass (drawCommandedTargets) runs in draw(). */
  drawCommanded(): void {
    // Java: Draw.draw(Layer.plans, () -> drawCommanded(true))
    queueZDraw(Layer.plans, () => this.drawCommandedPass(true));
    // Java: Draw.draw(Layer.groundUnit - 1, () -> drawCommanded(false))
    queueZDraw(Layer.groundUnit - 1, () => this.drawCommandedPass(false));
    // Java: Draw.draw(Layer.overlayUI, this::drawCommandedTargets) — called
    // from the overlay draw pass (drawUnitSelection block).
  }

  /** W17-A7 — draw pass scratch colors (Java Tmp.c1/c2/c3). */
  private static readonly cmdC1 = new Color();
  private static readonly cmdC2 = new Color();
  private static readonly cmdC3 = new Color();

  /** W17-A7: Java InputHandler.drawCommanded(boolean flying) (L1236-1348):
   *  hexagon rings around every commanded unit (glow inner + 1px outline),
   *  the command target line (Drawf.limitLine + square at the destination)
   *  and the queued-command waypoint lines (limitLine + square/target per
   *  queue entry). The flying pass additionally marks the commanded
   *  buildings (L1330-1343). */
  private drawCommandedPass(flying: boolean): void {
    const lineLimit = 6.5;
    const sides = 6;
    const alpha = 0.5;

    if (this.commandMode) {
      // happens sometimes (Java L1242-1244): drop non-commandable selections
      // — !allowCommand() = !isCommandable() (W18-A6, UnitComp.java L498-506).
      for (let i = this.selectedUnits.length - 1; i >= 0; i--) {
        const u = this.selectedUnits[i]!;
        if (!isUnitCommandable(u) || !u.isValid() || u.team !== Vars.player.team) {
          this.selectedUnits.splice(i, 1);
        }
      }

      for (const unit of this.selectedUnits) {
        // Java L1247: LogicAI units get the malis team color — the port has
        // no logic-controlled player units, so every ring is Pal.accent.
        const color = Pal.accent;
        const ai = getUnitAI(unit);

        let lastPos: { x: number; y: number } | null = null;

        if (ai instanceof CommandAI) {
          const cmd = ai.currentCommand();
          lastPos = ai.attackTarget != null ? ai.attackTarget : ai.targetPos;

          // Java L1255: ground rings under ground units, flying rings above.
          if ((unit.isFlying() || unit.type.allowLegStep) !== flying) continue;

          // draw target line (Java L1258-1274)
          if (ai.targetPos != null && cmd.drawTarget) {
            const lineDest = ai.attackTarget != null ? ai.attackTarget : ai.targetPos;
            const c1 = InputHandlerImpl.cmdC1.set(color.r, color.g, color.b, color.a * alpha);
            this.drawLimitLine(unit.x, unit.y, lineDest.x, lineDest.y, unit.hitSize + 1, lineLimit, c1);

            if (ai.attackTarget == null) {
              this.drawSquareMarker(lineDest.x, lineDest.y, 3.5, c1);

              // Java L1265-1272: enterPayload — building under the
              // destination gets Drawf.selected, else a remove cross. No
              // port unit supports payload commands (typeCommands), dead code
              // kept 1:1 via the name check.
              if (cmd === UnitCommands.enterPayload) {
                const build = world.buildWorld(lineDest.x, lineDest.y);
                if (build != null && (build as unknown as { acceptsUnitPayloads?: boolean }).acceptsUnitPayloads
                  && build.team === unit.team) {
                  Draw.color(color);
                  Lines.squareRot(build.x, build.y, 1, 0); // Drawf.selected ≈ size-1 marker
                  Draw.reset();
                } else {
                  // Drawf.cross (Drawf.java L442-449)
                  Lines.stroke(3);
                  Draw.color(Pal.gray, 1);
                  Lines.lineAngleCenter(lineDest.x, lineDest.y, 45, 7 + 1);
                  Lines.lineAngleCenter(lineDest.x, lineDest.y, 135, 7 + 1);
                  Lines.stroke(1, Pal.remove);
                  Lines.lineAngleCenter(lineDest.x, lineDest.y, 45, 7 + 1);
                  Lines.lineAngleCenter(lineDest.x, lineDest.y, 135, 7 + 1);
                  Draw.reset();
                }
              }
            }
          }
        }

        // Java L1277-1293: the hexagon ring — a lightInner glow (inner
        // radius rad*0.8, center α0 → edge α0.7) + a 1px outline at rad+0.5.
        const rad = unit.hitSize + 1;
        Fill.lightInner(unit.x, unit.y, sides, Math.max(0, rad * 0.8), rad, 0,
          InputHandlerImpl.cmdC2.set(color.r, color.g, color.b, 0),
          InputHandlerImpl.cmdC3.set(color.r, color.g, color.b, 0.7));

        Lines.stroke(1);
        Draw.color(color);
        Lines.poly(unit.x, unit.y, sides, rad + 0.5);
        Draw.reset();

        if (lastPos == null) {
          lastPos = unit;
        }

        if (ai instanceof CommandAI) {
          // draw command queue (Java L1301-1312)
          if (ai.currentCommand().drawTarget && ai.commandQueue.length > 0) {
            for (const next of ai.commandQueue) {
              const nx = next.x, ny = next.y;
              const c1 = InputHandlerImpl.cmdC1.set(color.r, color.g, color.b, color.a * alpha);
              this.drawLimitLine(lastPos.x, lastPos.y, nx, ny, lineLimit, lineLimit, c1);
              lastPos = next;

              const isVec = (next as unknown as { team?: unknown }).team === undefined;
              if (isVec) {
                this.drawSquareMarker(nx, ny, 3.5, c1);
              } else {
                this.drawTargetMarker(nx, ny);
              }
            }
          }

          // Java L1314-1326: loopPayload transfer icons — no port unit is a
          // Payloadc, unreachable; skipped (see typeCommands, command-ai.ts).
        }
      }

      if (flying) {
        // Java L1330-1343: commanded buildings — accent square + the
        // command-position line (Building.getCommandPosition = the factory
        // rally point, duck-typed from units.ts commandX/Y/Set fields).
        const color = Pal.accent;
        for (const commandBuild of this.commandBuildings) {
          if (commandBuild == null) continue;
          // Drawf.square(x, y, hitSize/1.4 + 1) — accent diamond
          Lines.stroke(3, Pal.gray);
          Lines.squareRot(commandBuild.x, commandBuild.y, commandBuild.hitSize() / 1.4 + 1 + 1, 45);
          Lines.stroke(1, color);
          Lines.squareRot(commandBuild.x, commandBuild.y, commandBuild.hitSize() / 1.4 + 1 + 1, 45);

          const cb = commandBuild as unknown as {
            commandSet?: boolean; commandX?: number; commandY?: number;
            getCommandPosition?: () => { x: number; y: number } | null;
          };
          const cx = cb.commandSet === true ? cb.commandX : undefined;
          const cy = cb.commandSet === true ? cb.commandY : undefined;
          const cpos = typeof cb.getCommandPosition === 'function'
            ? cb.getCommandPosition()
            : typeof cx === 'number' && typeof cy === 'number'
              ? { x: cx, y: cy }
              : null;

          if (cpos != null) {
            const c1 = InputHandlerImpl.cmdC1.set(color.r, color.g, color.b, color.a * alpha);
            this.drawLimitLine(commandBuild.x, commandBuild.y, cpos.x, cpos.y,
              commandBuild.hitSize() / 2, lineLimit, c1);
            this.drawSquareMarker(cpos.x, cpos.y, 3.5, c1);
          }
          Draw.reset();
        }
      }
    }

    Draw.reset();
  }

  /** W17-A7: Java Drawf.target(x, y, 6f, Pal.remove) (Drawf.java L275-289) —
   *  shared by drawCommandedTargets and the queue-line target markers. */
  private drawTargetMarker(x: number, y: number): void {
    const rad = 6;
    const rot = Time.time * 1.5;
    Lines.stroke(3);
    Draw.color(Pal.gray);
    Lines.poly(x, y, 4, rad, rot);
    Lines.spikes(x, y, (3 / 7) * rad, (6 / 7) * rad, 4, rot);
    Lines.stroke(1);
    Draw.color(Pal.remove);
    Lines.poly(x, y, 4, rad, rot);
    Lines.spikes(x, y, (3 / 7) * rad, (6 / 7) * rad, 4, rot);
    Draw.reset();
  }

  /** W17-A7 (was W12-R4 D13): Java InputHandler.drawCommandedTargets
   *  (L1222-1233) — the Layer.overlayUI pass of drawCommanded: every
   *  selected unit's attack target gets a Drawf.target marker. */
  private drawCommandedTargets(): void {
    if (!this.commandMode) return;
    for (const unit of this.selectedUnits) {
      const ai = getUnitAI(unit);
      if (!(ai instanceof CommandAI)) continue;
      const cmd = ai.currentCommand();
      if (ai.attackTarget != null && cmd.drawTarget) {
        this.drawTargetMarker(ai.attackTarget.x, ai.attackTarget.y);
      }
    }
  }

  /** Java UnitType.drawMiningBeam (UnitType.java L1607-1628). */
  private drawMiningBeam(unit: Unit, px: number, py: number): void {
    const tile = unit.mineTile;
    if (tile === null) return;
    const swingScl = 12;
    const swingMag = tilesize / 8;
    const flashScl = 0.3;

    // Java: UnitType.java L1612-1613 — Mathf.sin(Time.time + 48, swingScl, swingMag),
    // and +2f scl for y. arc arg order (x, scl, mag) — W10-M1 math fix.
    const ex = tile.worldx() + Mathf.sin(Time.time + 48, swingScl, swingMag);
    const ey = tile.worldy() + Mathf.sin(Time.time + 48, swingScl + 2, swingMag);

    // Java: Draw.z(Layer.flyingUnit + 0.1f) — this port draws in the overlay
    // pass instead (pass-ordered batch; see the header DEVIATIONS note)
    Draw.colorLerp(Color.lightGray, Color.white, 1 - flashScl + Mathf.absin(Time.time, 0.5, flashScl));
    Draw.alpha(renderer.unitLaserOpacity);

    // Java: Drawf.laser(mineLaserRegion, mineLaserEndRegion, px, py, ex, ey, 0.75f)
    this.drawLaser(px, py, ex, ey, 0.75);

    if (unit.isPlayer()) {
      // Java: unit.isLocal() — only the local player marks the target tile
      Lines.stroke(1, Pal.accent);
      Lines.poly(tile.worldx(), tile.worldy(), 4, (tilesize / 2) * Math.SQRT2, Time.time);
    }

    Draw.color();
  }

  /**
   * Java Drawf.laser(line, edge, x, y, x2, y2, scale) (Drawf.java L521-541)
   * with the "minelaser"/"minelaser-end" regions (UnitType.java L1172-1173):
   * edge caps at both ends (start rotated +180°) and a 12*scale-wide
   * textured line between them, inset by the cap size. (No LOD pass or
   * dynamic light — neither exists in this port.)
   */
  private drawLaser(x: number, y: number, x2: number, y2: number, scale: number): void {
    const atlas = Core.atlas;
    if (atlas === null) return;
    const line = atlas.opt('minelaser');
    const edge = atlas.opt('minelaser-end');
    if (line === null || edge === null) return;

    const scl = 8 * scale * Draw.scl;
    const rot = Mathf.angleDeg(x2 - x, y2 - y);
    const vx = Mathf.cosDeg(rot) * scl;
    const vy = Mathf.sinDeg(rot) * scl;

    Draw.rect(edge, x, y, edge.width * scale * Draw.scl, edge.height * scale * Draw.scl, rot + 180);
    Draw.rect(edge, x2, y2, edge.width * scale * Draw.scl, edge.height * scale * Draw.scl, rot);

    Lines.stroke(12 * scale);
    Lines.lineRegion(line, x + vx, y + vy, x2 - vx, y2 - vy, false);
    Lines.stroke(1);
  }
}

// ---------------------------------------------------------------------------
// control singleton (mindustry.core.Control input subset)
// ---------------------------------------------------------------------------

/**
 * Java Intersector.overlaps(Circle, Rect) (arc Intersector.java — circle vs
 * axis-aligned rect via the closest-point clamp). W15-F7: used by the
 * PowerNode changePlacementPath drag predicate (PowerNode.overlaps(Tile, Tile),
 * PowerNode.java L216-219). Local copy — powerblocks.ts has a private
 * circleOverlapsRect with the same body.
 */
function circleRectOverlap(cx: number, cy: number, r: number, rx: number, ry: number, rw: number, rh: number): boolean {
  const closestX = cx < rx ? rx : cx > rx + rw ? rx + rw : cx;
  const closestY = cy < ry ? ry : cy > ry + rh ? ry + rh : cy;
  const dx = cx - closestX;
  const dy = cy - closestY;
  // arc L659: STRICT < (not <=)
  return dx * dx + dy * dy < r * r;
}

const impl = new InputHandlerImpl();

// W18-A13: the plan-config fragment's update guard reads the input state
// (Java PlanConfigFragment.java L65: control.input.selectPlans.contains(plan)
// || player.dead() || player.unit().plans().contains(plan)). Bound here —
// blockconfig.ts cannot import inputhandler at runtime (cycle).
planConfig.inputSource = {
  plans: impl.plans,
  selectPlans: impl.selectPlans,
  playerDead(): boolean {
    const unit = impl.playerUnit();
    return unit === null || unit.dead;
  },
};

// Java ConstructBuild.tapped (ConstructBlock.java L203-211) — tapping an
// unfinished site re-queues its plan at the FRONT of the builder's queue
// (addBuild(plan, false)), resuming construction (e.g. after a reload, which
// does not persist plans, or a Q queue clear). Registered here to avoid a
// buildblock → inputhandler control-import cycle.
setConstructTapHandler((site, block): void => {
  const plan = new BuildPlan(site.tile!.x, site.tile!.y, site.rotation, block, site.plan?.config ?? null);
  plan.progress = site.progressv;
  // Java addBuild L280-289: a plan already on this tile is replaced
  for (let i = 0; i < impl.plans.length; i++) {
    if (impl.plans[i].x === plan.x && impl.plans[i].y === plan.y) {
      impl.plans.splice(i, 1);
      break;
    }
  }
  impl.plans.unshift(plan); // tail = false → addFirst
  impl.isBuilding = true;   // Java: buildWasAutoPaused → isBuilding = true
});

// ---------------------------------------------------------------------------
// W17-A6 (R9-6a/R9-6b): player-builder probe — the unit-side BuilderComp
// surface (entities/unit.ts activelyBuilding/buildPlan/updateBuildVisual)
// bridged to this handler's plan state. Java keeps Queue<BuildPlan> on
// player.unit() itself (BuilderComp); this port's queue lives here.
// ---------------------------------------------------------------------------

/** BuildPlan → BuildPlanView (Java BuildPlan.drawx/drawy, BuildPlan.java
 *  L142-147; drawBuildingBeam L362's breaking size = the tile's block). */
const playerPlanView = (p: BuildPlan): BuildPlanView => {
  const tile = world.tile(p.x, p.y);
  const size = p.breaking
    ? (tile !== null ? tile.block.size : (p.block !== null ? p.block.size : 1))
    : (p.block !== null ? p.block.size : 1);
  const off = p.block !== null ? p.block.offset : 0;
  return { x: p.x, y: p.y, breaking: p.breaking, size, drawx: p.x * tilesize + off, drawy: p.y * tilesize + off };
};

// W19-A5 (A7 handoff, TDZ cycle cure): this registration used to run at
// MODULE SCOPE, i.e. during inputhandler.ts's own evaluation — which, in the
// unit.ts → world → generators → blocks → defense → inputhandler.ts import
// cycle, can execute while unit.ts is still mid-evaluation (A7 band-aided the
// resulting "Cannot access 'playerBuilderProbe' before initialization" crash
// by declaring the unit.ts binding a bare `var`). Registering LAZILY at first
// begin()/update() — both only ever run from the launcher frame loop, long
// after every module body has finished — removes the dependency on module
// evaluation order entirely (the definitive fix; unit.ts's `var` stays as a
// harmless belt-and-suspenders).
let playerBuilderProbeRegistered = false;
const registerPlayerBuilderProbe = (): void => {
  if (playerBuilderProbeRegistered) return;
  playerBuilderProbeRegistered = true;
  setPlayerBuilderProbe({
    // Java BuilderComp.activelyBuilding (L301-310) via playerActivelyBuilding.
    activelyBuilding: (unit): boolean => impl.playerUnit() === unit && impl.playerActivelyBuilding(),
    // Java updateBuildLogic L148-153: the plan WORKED this frame (the active
    // site's plan) — lastActive/buildAlpha=1 snapshot material.
    workedPlan: (unit): BuildPlanView | null => {
      if (impl.playerUnit() !== unit) return null;
      const site = impl.activeSite;
      return site !== null && site.isValid() && site.plan !== null ? playerPlanView(site.plan) : null;
    },
    // Java buildPlan() (L312-314) — the queue head; the port prefers the active
    // site's plan (the port does not rotate the queue like Java L134-145).
    currentPlan: (unit): BuildPlanView | null => {
      if (impl.playerUnit() !== unit) return null;
      const site = impl.activeSite;
      if (site !== null && site.isValid() && site.plan !== null) return playerPlanView(site.plan);
      const head = impl.plans[0];
      return head != null ? playerPlanView(head) : null;
    },
  });
};

/**
 * The control singleton. The UI calls pickBlock/isPlacing/cancelPlace/
 * selectedBlock; the launcher calls control.update() every frame and
 * control.begin() after a world load (logic.beginRun does both).
 */
export const control = {
  /** The InputHandler implementation (Java `control.input`). */
  input: impl,

  /** Called after a world is loaded (input reset, camera positioning, player spawn). */
  begin(): void {
    impl.begin();
  },

  /** Per-frame input update (camera, placement, player control). */
  update(): void {
    impl.update();
  },

  /** Selects a block for placement (null cancels). */
  pickBlock(block: Block | null): void {
    impl.pickBlock(block);
  },

  /** The block currently selected for placement (null = none). */
  selectedBlock(): Block | null {
    return impl.selectedBlock();
  },

  /** The tapped building (UI config panels). */
  selectedBuild(): Building | null {
    return impl.selectedBuild();
  },

  /** Alias of selectedBuild(). */
  selectedBuilding(): Building | null {
    return impl.selectedBuild();
  },

  isPlacing(): boolean {
    return impl.isPlacing();
  },

  cancelPlace(): void {
    impl.cancelPlace();
  },

  /** Places the current block at tile coords (validated). */
  placeAt(x: number, y: number): void {
    impl.placeAt(x, y);
  },

  /** Removes the building at tile coords (refund in sandbox). */
  breakAt(x: number, y: number): void {
    impl.breakAt(x, y);
  },

  /** The player's controlled unit (null while dead/respawning). */
  playerUnit(): Unit | null {
    return impl.playerUnit();
  },

  /**
   * Java InputHandler.panCamera (InputHandler.java L2122-2126) + the
   * DesktopInput override (DesktopInput.java L963-969): force the camera to a
   * position AND set `panning` so the player-follow lerp doesn't pull it
   * straight back. Both gate on !locked() — impl.panCamera returns early
   * while a cutscene holds the input locks (W12-R12 3c; stale-comment fix
   * W12-R9b N2).
   */
  panCamera(x: number, y: number): void {
    impl.panCamera(x, y);
  },

  /** The local player (Vars.player: name, team, unit). */
  player: Vars.player,

  /** Command-mode selected units. */
  selectedUnits: impl.selectedUnits,

  /** W14-M1: the active MobileInput controller (null = desktop mode) — the
   *  M2 mobile-UI contract point (hud.ts reads mode flags + action methods
   *  from here; Java ui builds read `control.input` the same way). */
  get mobileInput(): MobileInput | null {
    return impl.mobileInput;
  },
};

// install the real ControlApi for the UI (core/game.ts contract)
bindControl({
  pickBlock: (block) => control.pickBlock(block),
  selectedBlock: () => control.selectedBlock(),
  isPlacing: () => control.isPlacing(),
  cancelPlace: () => control.cancelPlace(),
  begin: () => control.begin(),
  panCamera: (x: number, y: number) => control.input.panCamera(x, y),
});

// (PlaceMode/BuildPlan already exported at declaration; InputHandlerImpl aliased below)
export type { InputHandlerImpl as InputHandler };

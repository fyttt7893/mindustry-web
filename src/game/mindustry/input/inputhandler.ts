/**
 * InputHandler / DesktopInput — port of mindustry.input.InputHandler +
 * mindustry.input.DesktopInput (v159.7), exposed as the `control` singleton
 * (the mindustry.core.Control input subset used by the UI).
 *
 * SOURCES:
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/input/InputHandler.java
 *     (validPlace/validBreak/tryPlaceBlock/tryBreakBlock, BuildPlan drawing,
 *      line placement, removeSelection, updateLine, command mode basics)
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/input/DesktopInput.java
 *     (camera movement + zoom, pollInputPlayer, rotation, break mode, ESC)
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/world/Build.java
 *     (validPlaceIgnoreUnits / contactsShallows / validBreak)
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/world/blocks/ConstructBlock.java
 *     (construct/deconstruct item accounting, inlined in the plan updater)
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
 * - Build plans are executed by the "core builder" (this handler) instead of
 *   physical builder units: progress, item accounting and refunds follow
 *   ConstructBlock.construct/deconstruct exactly, with
 *   `rules.buildSpeedMultiplier` and the plan-range check (buildRange).
 * - In sandbox (infiniteResources) placement/breaking is INSTANT (task
 *   simplification; Java keeps builder latency in sandbox).
 * - ESC only cancels placement/breaking/command mode — the pause menu is
 *   owned by the HUD fragment (hud.ts handles the menu binding).
 * - Schematic selection/flips are not ported (schematics wave).
 * - R quick-rotates a placed block directly (Java: R held + scroll notch —
 *   DesktopInput.java:894); plain scroll rotates the ghost, like Java.
 * - Line placement follows InputHandler.iterateLine: straight lines by
 *   default, L-Ctrl (Binding.diagonalPlacement) for diagonal placement with
 *   A* conveyor pathfinding ("conveyorpathfinding" default on) and
 *   Bresenham no-diagonal lines for everything else; the first scroll notch
 *   during a dragged line locks its rotation (overrideLineRotation).
 */
import { Core } from '@/game/core';
import { KeyCode } from '@/game/arc/input/input';
import { Mathf, Vec2 } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { getSound } from '@/game/arc/audio/audio';
import { state, State } from '@/game/mindustry/core/state';
import { Events, LineConfirmEvent, ResetEvent, BlockBuildBeginEvent, BlockBuildEndEvent } from '@/game/mindustry/core/events';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';
import { content, ContentType } from '@/game/mindustry/core/content';
import { world, World } from '@/game/mindustry/world/world';
import type { FloorBlock } from '@/game/mindustry/world/tile';
import { Geometry, Point2, Tile } from '@/game/mindustry/world/tile';
import { ConveyorBuild, DuctBuild } from '@/game/mindustry/world/blocks/distribution';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Liquids } from '@/game/mindustry/content/liquids';
import { BuildVisibility } from '@/game/mindustry/world/block';
import type { Block } from '@/game/mindustry/world/block';
import type { Building } from '@/game/mindustry/world/building';
import { UnitTypes } from '@/game/mindustry/content/units';
import type { UnitType } from '@/game/mindustry/content/units';
import { Groups, Angles2 } from '@/game/mindustry/entities/groups';
import type { Unit } from '@/game/mindustry/entities/unit';
import { Fx, Pal } from '@/game/mindustry/entities/effects';
import { findRegion } from '@/game/mindustry/world/blocks/behavior-bridge';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { blockConfig } from '@/game/mindustry/ui/blockconfig';
import { bindControl } from '@/game/mindustry/core/game';

const tilesize = Vars.tilesize;

/** Java PlaceMode (subset used by DesktopInput). */
export enum PlaceMode {
  none,
  placing,
  breaking,
}

// ---------------------------------------------------------------------------
// BuildPlan (mindustry.entities.units.BuildPlan)
// ---------------------------------------------------------------------------

/** A build plan — either a place plan (block != null) or a break plan. */
export class BuildPlan {
  x: number;
  y: number;
  rotation: number;
  block: Block | null;
  breaking: boolean;
  config: unknown = null;

  /** Last progress (0..1 for place plans; 1..0 for break plans). */
  progress = 0;
  /** Whether construction has started for this plan. */
  initialized = false;
  stuck = false;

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
}

/** A point on the placement line with its rotation. */
type LinePoint = {
  x: number;
  y: number;
  rotation: number;
};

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

  /** Break-mode selection start. */
  breakX = -1;
  breakY = -1;

  /** RTS command mode. */
  commandMode = false;
  commandRect = false;
  commandRectX = 0;
  commandRectY = 0;
  selectedUnits: Unit[] = [];

  /** The tapped building (UI config panels). */
  selected: Building | null = null;

  /** Player respawn state (PlayerComp). */
  deathTimer = 0;
  playerUnitRef: Unit | null = null;

  /**
   * PlayerComp.shooting mirror (DesktopInput drives it as STATE, not polled
   * input): set true on an unconsumed left tap, cleared on release — in
   * update(), NOT pollInputPlayer — so hovering UI elements while/after a
   * click can never leave the weapons stuck firing (the "stray shooting"
   * bug: pollInputPlayer is skipped while the cursor is over the HUD, so a
   * mount.shoot that was set there stayed true forever).
   */
  private playerShooting = false;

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

  constructor() {
    Events.on(ResetEvent, () => this.reset());
  }

  // -- lifecycle --------------------------------------------------------------

  /** Called after a world load (control.begin): reset input + spawn player. */
  begin(): void {
    Vars.player.team = state.rules.defaultTeam;
    this.block = null;
    this.mode = PlaceMode.none;
    this.playerShooting = false;
    this.plans.length = 0;
    this.linePlans.length = 0;
    this.selectX = this.selectY = this.breakX = this.breakY = -1;
    this.selectedUnits.length = 0;
    this.commandMode = false;
    this.commandRect = false;
    this.selected = null;
    this.deathTimer = 0;
    this.isBuilding = true;
    this.clearUnit();

    // camera to the core (Java: camera centered on the player spawn)
    const core = this.bestCore();
    const cx = core !== null ? core.x : world.unitWidth() / 2;
    const cy = core !== null ? core.y : world.unitHeight() / 2;
    renderer.camera.position.set(cx, cy);
    renderer.clamp();
    renderer.camera.update();

    // initial player unit at the core
    if (core !== null) {
      this.respawnAt(core);
    }

    this.attachWheel();
    this.registerOverlays();
  }

  reset(): void {
    this.block = null;
    this.mode = PlaceMode.none;
    this.plans.length = 0;
    this.linePlans.length = 0;
    this.selectedUnits.length = 0;
    this.commandMode = false;
    this.commandRect = false;
    this.selected = null;
    this.playerShooting = false;
    this.clearUnit();
  }

  /** DesktopInput.updateState: menu clears placing state. */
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
      // Java DesktopInput.java:469-470 — menu stops shooting
      if (Core.input === null || !Core.input.keyDown(KeyCode.mouseLeft)) {
        this.playerShooting = false;
      }
    }
  }

  // -- per-frame update (ClientLauncher: input.update()) ----------------------

  update(): void {
    this.updateState();

    const input = Core.input;
    const scene = Core.scene;

    if (input === null) {
      return;
    }

    if (!state.isGame) {
      return;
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

    // -- camera -------------------------------------------------------------
    const unit = this.playerUnit();
    const playerAlive = unit !== null && !unit.dead && unit.added;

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

    if (this.panDrag && input.keyDown(KeyCode.mouseMiddle)) {
      const sc = this.screenToWorldScale();
      renderer.camMove(-(input.mouseX - this.panLastX) * sc, (input.mouseY - this.panLastY) * sc);
      // Java DesktopInput.java L261-263: manual pan detaches the camera from
      // the player (panning = true) so it stays where it was dragged
      this.panning = true;
    } else if (playerAlive && !state.isPaused && !hasField && !this.panning) {
      // camera follows the player unit (DesktopInput smooth camera;
      // Java DesktopInput.java L283-290 — skipped while `panning`)
      const lerp = Math.min(1, 0.08 * Time.delta);
      renderer.camera.position.x += (unit.x - renderer.camera.position.x) * lerp;
      renderer.camera.position.y += (unit.y - renderer.camera.position.y) * lerp;
      renderer.clamp();
      renderer.camera.update();
    } else if (!hasField) {
      // WASD + arrows pan the camera (dead/paused; Java moveX/moveY axis)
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

    // Java DesktopInput.java L265-268: movement input re-attaches the camera
    // to the player (panning = false), so it resumes following after a pan.
    if (this.panning && (input.keyDown(KeyCode.w) || input.keyDown(KeyCode.up)
      || input.keyDown(KeyCode.s) || input.keyDown(KeyCode.down)
      || input.keyDown(KeyCode.a) || input.keyDown(KeyCode.left)
      || input.keyDown(KeyCode.d) || input.keyDown(KeyCode.right))) {
      this.panning = false;
    }

    this.panLastX = input.mouseX;
    this.panLastY = input.mouseY;

    // -- keyboard controls ----------------------------------------------------
    // space = pause toggle (ClientLauncher)
    if (input.keyTap(KeyCode.space) && !(scene !== null && scene.hasDialog())) {
      state.set(state.isPaused ? State.playing : State.paused);
    }

    // ESC cancels placement (the pause menu itself is owned by the HUD)
    if (input.keyTap(KeyCode.escape)) {
      if (this.isPlacing() || this.mode === PlaceMode.breaking || this.commandMode || this.commandRect) {
        this.cancelPlace();
        this.mode = PlaceMode.none;
        this.commandMode = false;
        this.commandRect = false;
      }
    }

    // R = rotate ghost / quick-rotate placed block (Binding.rotatePlaced)
    if (input.keyTap(KeyCode.r)) {
      const placed = world.build(this.cursorTileX(), this.cursorTileY());
      const pb = placed !== null ? placed.block : null;
      if (!this.isPlacing() && pb !== null && pb.rotate && pb.quickRotate && placed!.team === Vars.player.team) {
        placed!.rotation = Mathf.mod(placed!.rotation + 1, 4);
        placed!.updateProximity();
        placed!.noSleep();
        Fx.rotateBlock.at(placed!.x, placed!.y, pb.size);
        getSound('blockRotate').play(1, 0, 1 + Mathf.range(0.1));
      } else if (this.isPlacing()) {
        this.rotation = Mathf.mod(this.rotation + 1, 4);
        this.updateLinePlans();
      }
    }

    // E = pause/resume building, Q = clear plans (Bindings)
    // Java DesktopInput.java:667-674 — resuming building also stops shooting
    if (input.keyTap(KeyCode.e)) {
      this.isBuilding = !this.isBuilding;
      if (this.isBuilding) this.playerShooting = false;
    }
    if (input.keyTap(KeyCode.q) && this.plans.length > 0) {
      this.plans.length = 0;
    }

    // shift tap = command mode toggle (Binding.commandMode)
    if (input.keyTap(KeyCode.shiftLeft) && this.block === null) {
      this.commandMode = !this.commandMode;
      if (!this.commandMode) {
        this.commandRect = false;
        this.selectedUnits.length = 0;
      }
    }

    // -- player unit movement + respawn -------------------------------------
    this.updatePlayer();

    // DesktopInput.java:438-439 — movement + weapon control run EVERY frame
    // the player is alive (NOT gated on scene.hasMouse(): hovering HUD
    // elements must not freeze mount.shoot). hasField = no text field/dialog.
    const pUnit = this.playerUnit();
    if (pUnit !== null && !pUnit.dead && pUnit.added && !state.isPaused && !hasField) {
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

    if (!overUI && !state.isPaused) {
      this.pollInputPlayer(cursorX, cursorY);
    } else if (!overUI && state.isPaused) {
      this.pollInputNoPlayer();
    }

    // build plans progress (Java: the player unit's BuilderComp)
    this.updateBuildPlans();

    // validate selected units (Java removes invalid ones) — filter IN PLACE:
    // `control.selectedUnits` exports this exact array reference
    for (let i = this.selectedUnits.length - 1; i >= 0; i--) {
      const u = this.selectedUnits[i];
      if (!u.isValid() || u.team !== Vars.player.team) {
        this.selectedUnits.splice(i, 1);
      }
    }
  }

  // -- mouse handling (DesktopInput.pollInputPlayer subset) -------------------

  private pollInputNoPlayer(): void {
    const input = Core.input;
    if (input === null) return;
    if (input.keyTap(KeyCode.mouseLeft)) {
      this.tileTapped(world.build(this.cursorTileX(), this.cursorTileY()));
    }
  }

  private pollInputPlayer(cursorX: number, cursorY: number): void {
    const input = Core.input;
    const scene = Core.scene;
    if (input === null) return;
    const overUI = scene !== null && scene.hasMouse();

    const unit = this.playerUnit();

    if (this.mode === PlaceMode.placing && this.isPlacing() && this.selectX !== -1 &&
      (cursorX !== this.lastLineX || cursorY !== this.lastLineY ||
        input.keyTap(KeyCode.mouseLeft) ||
        // Java DesktopInput:676 — a diagonal-placement key tap/release re-does the line
        input.keyTap(KeyCode.controlLeft) || input.keyRelease(KeyCode.controlLeft))) {
      this.updateLinePlans();
      this.lastLineX = cursorX;
      this.lastLineY = cursorY;
    }

    // left press
    if (input.keyTap(KeyCode.mouseLeft) && !overUI) {
      if (input.keyDown(KeyCode.mouseRight)) {
        // both buttons: cancel (Java DesktopInput line 699)
        this.mode = PlaceMode.none;
        this.overrideLineRotation = false;
      } else if (this.isPlacing()) {
        // begin line placement
        this.selectX = cursorX;
        this.selectY = cursorY;
        this.lastLineX = cursorX;
        this.lastLineY = cursorY;
        this.mode = PlaceMode.placing;
        this.updateLinePlans();
      } else if (this.commandMode) {
        this.commandRect = true;
        this.commandRectX = this.mouseWorld().x;
        this.commandRectY = this.mouseWorld().y;
      } else {
        // select building / begin shooting (Java DesktopInput.java:722-730):
        // only begin shooting if the tap wasn't consumed by a building and no
        // text field has the keyboard; shouldShoot is false while the cursor
        // is over UI (checked at tap time) or in the editor.
        const build = world.build(cursorX, cursorY);
        const consumed = this.tileTapped(build);
        if (!consumed) {
          if (!(scene !== null && scene.hasKeyboard())) {
            this.playerShooting = this.shouldShoot();
          }
        }
      }
    } else if (input.keyRelease(KeyCode.mouseLeft)) {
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

      if (this.commandRect) {
        this.selectUnitsRect();
      }
      this.mode = PlaceMode.none;
    }

    // right press: cancel placement OR begin breaking / command order
    if (input.keyTap(KeyCode.mouseRight) && !overUI) {
      if (this.isPlacing()) {
        this.cancelPlace();
      } else if (this.commandMode) {
        this.commandTap(this.mouseWorld().x, this.mouseWorld().y);
      } else {
        this.mode = PlaceMode.breaking;
        this.breakX = cursorX;
        this.breakY = cursorY;
      }
    }

    if (input.keyRelease(KeyCode.mouseRight)) {
      if (this.mode === PlaceMode.breaking) {
        this.removeSelection(this.breakX, this.breakY, cursorX, cursorY);
        this.mode = PlaceMode.none;
      }
      this.breakX = -1;
      this.breakY = -1;
    }

    // middle click without drag: pick block under cursor
    if (input.keyTap(KeyCode.mouseMiddle) && !overUI) {
      this.pickBlockAt(this.cursorTile());
    }
    if (input.keyRelease(KeyCode.mouseMiddle)) {
      this.panDrag = false;
      this.midMoved = false;
    }

    // Java DesktopInput.java:821-823 — cannot shoot (disarmed) stops shooting
    if (this.playerShooting && unit !== null && !unit.canShoot()) {
      this.playerShooting = false;
    }
  }

  /**
   * Java DesktopInput.java:298 — `shouldShoot = !scene.hasMouse() && !locked
   * && !state.isEditor()` (no input locks exist in this port).
   */
  private shouldShoot(): boolean {
    const scene = Core.scene;
    return !(scene !== null && scene.hasMouse()) && !state.isEditor;
  }

  /**
   * Java UnitComp.prefRotation (L194-202) — preferred facing when not aiming
   * at the cursor: mining target, else movement heading (omni), else keep.
   * (The port runs build plans on the core builder, not the unit, so the
   * activelyBuilding branch never applies to the player.)
   */
  private prefRotation(unit: Unit): number {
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
    }
  }

  isPlacing(): boolean {
    return this.block !== null;
  }

  cancelPlace(): void {
    this.block = null;
    this.mode = PlaceMode.none;
    this.linePlans.length = 0;
    this.selectX = this.selectY = -1;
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
   * Places the current block (or the given one) at tile coords.
   * Sandbox (infiniteResources) places instantly; normal mode queues a
   * BuildPlan that consumes core items over time.
   */
  placeAt(x: number, y: number, block: Block | null = this.block, rotation = this.rotation): void {
    if (block === null) return;
    if (!this.validPlace(x, y, block, rotation)) return;

    const team = Vars.player.team;
    const tile = world.tile(x, y);
    if (tile === null) return;

    // quick-rotate existing same block (Build.beginPlace branch)
    if (tile.team() === team && tile.block === block && tile.build !== null && block.quickRotate && block.rotate) {
      tile.build.rotation = Mathf.mod(rotation, 4);
      tile.build.updateProximity();
      tile.build.noSleep();
      Fx.rotateBlock.at(tile.build.x, tile.build.y, block.size);
      getSound('blockRotate').play(1, 0, 1 + Mathf.range(0.1));
      return;
    }

    // break props in the way (Build.beginPlace)
    tile.getLinkedTilesAsCons(block, (t) => {
      if (!t.block.isAir() && t.block.alwaysReplace) {
        t.remove();
      }
    });

    if (this.instantBuild()) {
      this.finishPlace(new BuildPlan(x, y, rotation, block));
      return;
    }

    // queue the plan (player.unit().addBuild)
    const plan = new BuildPlan(x, y, rotation, block);
    plan.initAccumulators();
    if (!this.plans.some((p) => p.x === x && p.y === y && !p.breaking && p.block === block)) {
      this.plans.push(plan);
    }
  }

  /** Breaks the building at tile coords (refund in sandbox). */
  breakAt(x: number, y: number): void {
    if (!this.validBreak(x, y)) return;
    const tile = world.tileBuilding(x, y);
    if (tile === null) return;

    if (this.instantBuild()) {
      this.finishBreak(tile.x, tile.y);
      return;
    }

    const plan = new BuildPlan(tile.x, tile.y);
    plan.initAccumulators();
    plan.progress = 1;
    if (!this.plans.some((p) => p.x === tile.x && p.y === tile.y && p.breaking)) {
      this.plans.push(plan);
    }
  }

  private instantBuild(): boolean {
    return state.rules.infiniteResources || state.rules.instantBuild || state.isEditor;
  }

  /** InputHandler.tryBreakBlock. */
  tryBreakBlock(x: number, y: number): void {
    if (this.validBreak(x, y)) this.breakAt(x, y);
  }

  // -- placement validity (Build.validPlaceIgnoreUnits subset) -----------------

  validPlace(x: number, y: number, type: Block, rotation: number): boolean {
    if (type === null) return false;
    const team = Vars.player.team;

    // visibility + banned blocks (Java checkVisible branch)
    if (!state.rules.editor) {
      const visible = type.buildVisibility !== BuildVisibility.hidden || state.rules.revealedBlocks.has(type.name);
      if (!visible || state.rules.isBannedBlock(type.name)) return false;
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
          ((check.floor as FloorBlock).isDeep?.() === true && !type.floating && !type.requiresWater && !type.placeableLiquid) || // deep water
          (!state.rules.derelictRepair && check.team() === Team.derelict && check.build !== null) ||
          (type === check.block && check.build !== null && rotation === check.build.rotation && type.rotate) || // same block, same rotation
          !check.interactable(team) || // cannot interact
          (!check.floor.placeableOn && !type.ignoreBuildDarkness) || // solid floor
          !(type.canReplace(check.block) || (check.build !== null && check.build.canBeReplaced(type)) || check.block.isAir() || check.block.alwaysReplace) || // no replacement
          (type.requiresWater && (check.floor as FloorBlock).liquidDrop !== Liquids.water) // requires water but none found
        ) {
          return false;
        }
      }
    }

    // Java Build.validPlace = validPlaceIgnoreUnits && checkNoUnitOverlap
    if (!this.checkNoUnitOverlap(type, x, y)) return false;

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

  private updateLinePlans(): void {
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
  }

  /** InputHandler.iterateLine. */
  private iterateLine(startX: number, startY: number, endX: number, endY: number): LinePoint[] {
    const block = this.block;
    const input = Core.input;
    let diagonal = input !== null && input.keyDown(KeyCode.controlLeft);
    if (block !== null && block.swapDiagonalPlacement) diagonal = !diagonal;

    let endRotation = -1;
    const startBuild = world.build(startX, startY);
    const endBuild = world.build(endX, endY);

    let points: { x: number; y: number }[];
    if (diagonal && (block === null || block.allowDiagonal)) {
      // Placement.upgradeLine: drag along an existing conveyor/duct chain
      const chainedStart = startBuild !== null && this.chainNext(startBuild) !== null;
      if (
        block !== null && chainedStart && endBuild !== null && this.chainNext(endBuild) !== null &&
        endBuild.tile !== null && startBuild!.tile !== null &&
        block.canReplace(endBuild.block!) && block.canReplace(startBuild!.block!)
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

    if (points.length > 1 && endBuild !== null && this.chainNext(endBuild) !== null) {
      const secondToLast = points[points.length - 2];
      const prevBuild = world.build(secondToLast.x, secondToLast.y);
      if (prevBuild === null || this.chainNext(prevBuild) === null) {
        endRotation = endBuild.rotation;
      }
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
      if ((!this.overrideLineRotation || diagonal) && !(block !== null && block.ignoreLineRotation)) {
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

  /** Placement.upgradeLine — follow an existing chained conveyor/duct line. */
  private upgradeLine(startX: number, startY: number, endX: number, endY: number): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = [];
    let build = world.build(startX, startY);
    points.push({ x: startX, y: startY });
    const closed = new Set<number>();
    while (
      build !== null && this.chainNext(build) !== null && build.tile !== null &&
      (build.tile.x !== endX || build.tile.y !== endY) && !closed.has(build.id)
    ) {
      closed.add(build.id);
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

  /** ChainedBuilding.next() — the chained continuation of a conveyor/duct. */
  private chainNext(build: Building | null): Building | null {
    if (build instanceof ConveyorBuild) return build.nextc;
    if (build instanceof DuctBuild) {
      return build.next instanceof DuctBuild && build.next.team === build.team ? build.next : null;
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

  // -- remove selection (InputHandler.removeSelection) -------------------------

  /** InputHandler.maxLength — the break-selection rectangle is clamped to this. */
  private static readonly maxLength = 100;

  /** Placement.normalizeArea (snap=false): clamp the drag to maxLength per axis. */
  private clampSelection(x1: number, y1: number, x2: number, y2: number, maxLength: number): { x1: number; y1: number; x2: number; y2: number } {
    if (Math.abs(x2 - x1) > maxLength) x2 = Mathf.signum(x2 - x1) * maxLength + x1;
    if (Math.abs(y2 - y1) > maxLength) y2 = Mathf.signum(y2 - y1) * maxLength + y1;
    return { x1, y1, x2, y2 };
  }

  removeSelection(x1: number, y1: number, x2: number, y2: number): void {
    ({ x1, y1, x2, y2 } = this.clampSelection(x1, y1, x2, y2, InputHandlerImpl.maxLength));
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        if (this.validBreak(x, y)) {
          this.tryBreakBlock(x, y);
        }
      }
    }

    // remove overlapping place plans (in-place to keep the exported reference)
    for (let i = this.plans.length - 1; i >= 0; i--) {
      const plan = this.plans[i];
      if (plan.breaking) continue;
      if (plan.x >= minX - 1 && plan.x <= maxX + 1 && plan.y >= minY - 1 && plan.y <= maxY + 1) {
        this.plans.splice(i, 1);
      }
    }
  }

  // -- build plan progress (BuilderComp + ConstructBuild.construct) ------------

  updateBuildPlans(): void {
    if (!this.isBuilding || this.plans.length === 0) return;

    const team = Vars.player.team;
    const core = this.bestCore();
    const unit = this.playerUnit();
    const infinite = state.rules.infiniteResources || state.rules.editor;
    let count = 0;
    const maxPerFrame = infinite ? this.plans.length : 10;

    for (let i = 0; i < this.plans.length && count < maxPerFrame;) {
      const plan = this.plans[i];
      const tile = world.tile(plan.x, plan.y);
      count++;

      if (tile === null || plan.block === null) {
        this.plans.splice(i, 1);
        continue;
      }

      // range check (BuilderComp: the builder unit must be within buildRange)
      if (unit !== null && !unit.dead && !infinite && !state.isEditor &&
        !unit.within(plan.x * tilesize, plan.y * tilesize, unit.type.buildRange)) {
        i++;
        continue;
      }

      if (plan.breaking) {
        if (!plan.initialized) {
          if (!this.validBreak(plan.x, plan.y)) {
            this.plans.splice(i, 1);
            continue;
          }
          Events.fire(new BlockBuildBeginEvent(tile, team, null, true));
          plan.initialized = true;
        }
        // Java BuilderComp: bs = 1 / (buildTime * rules.buildCostMultiplier) * buildSpeed
        const amount = (1 / Math.max(plan.block.buildTime * state.rules.buildCostMultiplier, 1)) * state.rules.buildSpeed(team);
        this.deconstructPlan(plan, core, amount);
      } else {
        if (!plan.initialized) {
          if (!this.validPlace(plan.x, plan.y, plan.block, plan.rotation)) {
            this.plans.splice(i, 1);
            continue;
          }
          // make sure there's at least 1 item of each type first
          const hasAll = infinite || (core !== null && core.items !== null &&
            plan.block.requirements.every((s) => core.items!.has(s.item, Math.min(Math.round(s.amount * state.rules.buildCostMultiplier), 1))));
          if (!hasAll) {
            plan.stuck = true;
            i++;
            continue;
          }
          Events.fire(new BlockBuildBeginEvent(tile, team, null, false));
          plan.initialized = true;
        }
        const amount = (1 / Math.max(plan.block.buildTime * state.rules.buildCostMultiplier, 1)) * state.rules.buildSpeed(team);
        this.constructPlan(plan, core, amount);
      }

      // finished plans are removed by construct/deconstruct; otherwise advance
      if (this.plans[i] === plan) i++;
    }
  }

  /** ConstructBlock.checkRequired (v159.7). */
  private checkRequired(
    items: { get(item: { id: number }): number; remove(item: unknown, amount: number): void },
    plan: BuildPlan, amount: number, remove: boolean,
  ): number {
    let maxProgress = amount;
    const reqs = plan.block!.requirements;

    for (let i = 0; i < reqs.length; i++) {
      if (plan.itemsLeft[i] === 0) continue;

      const sclamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
      const required = Math.trunc(plan.acc[i]);

      if (items.get(reqs[i].item) === 0 && sclamount !== 0) {
        maxProgress = 0;
      } else if (required > 0) {
        const maxUse = Math.min(required, items.get(reqs[i].item));
        const fraction = required === 0 ? 0 : maxUse / required;

        maxProgress = Math.min(maxProgress, maxProgress * fraction);
        plan.acc[i] -= maxUse;

        if (remove) {
          items.remove(reqs[i].item, maxUse);
          plan.itemsLeft[i] -= maxUse;
        }
      }
    }

    return maxProgress;
  }

  /** ConstructBuild.construct. */
  private constructPlan(plan: BuildPlan, core: Building | null, amount: number): void {
    const reqs = plan.block!.requirements;
    const infinite = state.rules.infiniteResources || state.rules.editor;

    let maxProgress = (core === null || infinite) ? amount : this.checkRequired(core.items!, plan, amount, false);

    for (let i = 0; i < reqs.length; i++) {
      const reqamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
      plan.acc[i] += Math.min(reqamount * maxProgress, reqamount - plan.totalAcc[i]);
      plan.totalAcc[i] = Math.min(plan.totalAcc[i] + reqamount * maxProgress, reqamount);
    }

    if (!(core === null || infinite)) {
      maxProgress = this.checkRequired(core.items!, plan, maxProgress, true);
    }

    plan.progress = Mathf.clamp(plan.progress + maxProgress);

    if (plan.progress >= 1 || infinite) {
      let canFinish = true;

      if (!infinite && core !== null && core.items !== null) {
        for (let i = 0; i < plan.itemsLeft.length; i++) {
          if (plan.itemsLeft[i] > 0) {
            if (core.items.has(reqs[i].item, plan.itemsLeft[i])) {
              core.items.remove(reqs[i].item, plan.itemsLeft[i]);
              plan.itemsLeft[i] = 0;
            } else {
              canFinish = false;
              break;
            }
          }
        }
      }

      if (canFinish) {
        this.finishPlace(plan);
        const idx = this.plans.indexOf(plan);
        if (idx !== -1) this.plans.splice(idx, 1);
      }
    }
  }

  /** ConstructBuild.deconstruct. */
  private deconstructPlan(plan: BuildPlan, core: Building | null, amount: number): void {
    const block = plan.block!;
    const reqs = block.requirements;
    const deconstructMultiplier = state.rules.deconstructRefundMultiplier;

    const clampedAmount = Math.min(amount, plan.progress);

    for (let i = 0; i < reqs.length; i++) {
      const reqamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
      plan.acc[i] += Math.min(clampedAmount * deconstructMultiplier * reqamount, deconstructMultiplier * reqamount - plan.totalAcc[i]);
      plan.totalAcc[i] = Math.min(plan.totalAcc[i] + reqamount * clampedAmount * deconstructMultiplier, reqamount);

      const accumulated = Math.trunc(plan.acc[i]);

      if (clampedAmount > 0 && accumulated > 0) {
        if (core !== null && core.items !== null) {
          const accepting = Math.min(accumulated, core.getMaximumAccepted(reqs[i].item) - core.items.get(reqs[i].item));
          if (!state.rules.infiniteResources) core.items.add(reqs[i].item, accepting);
          plan.itemsLeft[i] += accepting;
          plan.acc[i] -= accepting;
        } else {
          plan.acc[i] -= accumulated;
        }
      }
    }

    plan.progress = Mathf.clamp(plan.progress - amount);

    if (plan.progress <= block.deconstructThreshold || state.rules.infiniteResources) {
      if (core !== null && core.items !== null && !state.rules.infiniteResources) {
        for (let i = 0; i < plan.itemsLeft.length; i++) {
          const target = Math.round(reqs[i].amount * state.rules.buildCostMultiplier * deconstructMultiplier);
          const remaining = target - plan.itemsLeft[i];
          core.items.add(reqs[i].item, Mathf.clamp(remaining, 0, core.getMaximumAccepted(reqs[i].item) - core.items.get(reqs[i].item)));
          plan.itemsLeft[i] = target;
        }
      }

      this.finishBreak(plan.x, plan.y);
      const idx = this.plans.indexOf(plan);
      if (idx !== -1) this.plans.splice(idx, 1);
    }
  }

  /** ConstructBlock.constructFinish. */
  private finishPlace(plan: BuildPlan): void {
    const block = plan.block!;
    const team = Vars.player.team;
    const tile = world.tile(plan.x, plan.y);
    if (tile === null) return;

    tile.setBlock(block, team, plan.rotation);
    // Java: ConstructBlock.constructed -> Call.constructFinish -> build.placed()
    // (+ playerPlaced(config) when the last builder is the local player) —
    // this drives PowerNode auto-linking, core registration hooks, etc.
    if (tile.build !== null) {
      tile.build.placed();
      tile.build.playerPlaced(plan.config);
    }
    Events.fire(new BlockBuildEndEvent(tile, null, team, false, plan.config));
    state.stats.placedBlockCount[block.name] = (state.stats.placedBlockCount[block.name] ?? 0) + 1;
    state.stats.buildingsBuilt++;

    Fx.placeBlock.at(tile.drawx(), tile.drawy(), block.size);
    if (block.placeSound != null) getSound(block.placeSound).play(0.8);
  }

  /** ConstructBlock.deconstructFinish. */
  private finishBreak(x: number, y: number): void {
    const team = Vars.player.team;
    const tile = world.tileBuilding(x, y);
    if (tile === null) return;
    const block = tile.block;

    tile.remove();
    Events.fire(new BlockBuildEndEvent(tile, null, team, true, null));
    state.stats.buildingsDeconstructed++;

    Fx.breakBlock.at(tile.drawx(), tile.drawy(), block.size);
    if (block.breakSound != null) getSound(block.breakSound).play(0.8);
  }

  // -- block pick (middle mouse) ------------------------------------------------

  private pickBlockAt(cursor: Tile | null): void {
    if (cursor === null) return;
    let block: Block | null = null;
    if (cursor.build !== null) {
      block = cursor.build.block;
    } else if (!cursor.block.isAir() && cursor.block.breakable && !cursor.block.isStatic()) {
      block = cursor.block;
    }
    if (block !== null && !block.isAir() && block.buildVisibility !== BuildVisibility.hidden) {
      this.pickBlock(block);
    }
  }

  // -- tile tap (InputHandler.tileTapped subset) -------------------------------

  /**
   * @return whether the tap was consumed (an interactable building was
   * tapped). Java tileTapped: only buildings the player's team can interact
   * with can be configured/selected; tapping anything else falls through to
   * shooting.
   */
  private tileTapped(build: Building | null): boolean {
    if (build === null || !build.interactable(Vars.player.team)) {
      this.selected = null;
      blockConfig.hideConfig();
      return false;
    }
    this.selected = build;
    // Java tileTapped → InputHandler.buildUI: configurable buildings open the
    // BlockConfigFragment (showConfig calls configTapped — switches toggle there).
    if (build.block?.configurable) {
      blockConfig.showConfig(build);
    } else {
      blockConfig.hideConfig();
      build.tapped();
    }
    return true;
  }

  // -- command mode (InputHandler subset) ---------------------------------------

  /** selectUnitsRect: box-select own commandable units. */
  selectUnitsRect(): void {
    if (this.commandMode && this.commandRect) {
      const mouse = this.mouseWorld();
      const x = Math.min(this.commandRectX, mouse.x);
      const y = Math.min(this.commandRectY, mouse.y);
      const w = Math.abs(mouse.x - this.commandRectX);
      const h = Math.abs(mouse.y - this.commandRectY);
      this.selectedUnits.length = 0;
      for (const u of Groups.unit.all) {
        if (u.team !== Vars.player.team || !u.isValid()) continue;
        if (u.x >= x - 4 && u.x <= x + w + 4 && u.y >= y - 4 && u.y <= y + h + 4) {
          this.selectedUnits.push(u);
        }
      }
      this.commandRect = false;
    }
  }

  /** commandTap: move/attack order for the selected units. */
  commandTap(x: number, y: number): void {
    if (this.selectedUnits.length === 0) return;

    // attack an enemy unit under the cursor if present
    let target: Unit | null = null;
    for (const u of Groups.unit.all) {
      if (u.team === Vars.player.team || u.dead) continue;
      if (Mathf.dst2(u.x, u.y, x, y) <= Math.max(u.hitSize, 12) ** 2) {
        target = u;
        break;
      }
    }

    for (const u of this.selectedUnits) {
      if (target !== null) {
        u.controller = 'attack';
        u.target = target;
      } else {
        u.controller = 'move';
        u.moveCommand = { x, y };
      }
    }
    Fx.moveCommand.at(x, y);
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
  bestCore(): Building | null {
    const cores = state.teams.playerCores() as Building[];
    if (cores.length === 0) return null;
    let best = cores[0];
    for (const core of cores) {
      if (core.block!.size > best.block!.size) best = core;
    }
    return best;
  }

  /** PlayerComp.update subset: respawn after deathDelay at the core. */
  updatePlayer(): void {
    if (!state.isGame) return;

    const unit = this.playerUnitRef;

    if (unit !== null && !unit.dead && unit.added) {
      (Vars.player as { x?: number; y?: number }).x = unit.x;
      (Vars.player as { x?: number; y?: number }).y = unit.y;
      this.deathTimer = 0;
      return;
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

  /** Spawn the player unit at a core (CoreBlock.requestSpawn semantics). */
  respawnAt(core: Building): void {
    const block = core.block as Block & { unitType?: string | null };
    const typeName = block.unitType ?? 'alpha';
    const type = content.getByName<UnitType>(ContentType.unit, typeName) ?? UnitTypes.alpha;
    if (type == null) return;

    const unit = type.spawn(Vars.player.team, core.x, core.y);
    unit.spawnedByCore = true;
    unit.player = Vars.player;
    unit.controller = 'idle';
    this.setPlayerUnit(unit);

    Fx.spawn.at(core.x, core.y);
    getSound('coreLand').play(0.6);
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
   * DesktopInput override (DesktopInput.java L965-969): force the camera to a
   * position AND set `panning` so the player-follow lerp doesn't pull it
   * straight back. (No inputLocks/locked() system in this port — always pan.)
   */
  panCamera(x: number, y: number): void {
    this.panning = true;
    renderer.camera.position.set(x, y);
    renderer.clamp();
    renderer.camera.update();
  }

  cursorTileX(): number {
    return World.toTile(this.mouseWorld().x);
  }

  cursorTileY(): number {
    return World.toTile(this.mouseWorld().y);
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
      if (this.isPlacing() && this.block !== null && this.block.rotate) {
        this.rotation = Mathf.mod(this.rotation + delta, 4);

        // Java DesktopInput:758-765 — the first scroll notch during a dragged
        // line locks the line rotation (to the drag direction); further notches
        // rotate the whole line manually. Reset when the line is released.
        const cursorX = this.cursorTileX();
        const cursorY = this.cursorTileY();
        if (
          this.mode === PlaceMode.placing && !this.overrideLineRotation &&
          !(input !== null && input.keyDown(KeyCode.controlLeft)) &&
          (this.selectX !== cursorX || this.selectY !== cursorY)
        ) {
          const angle = Angles2.angle(this.selectX, this.selectY, cursorX, cursorY);
          this.rotation = Math.trunc((angle + 45) / 90) % 4;
          this.overrideLineRotation = true;
        }

        this.updateLinePlans();
      } else {
        renderer.zoomBy(delta > 0 ? 1.25 : 0.8);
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

    // build plan ghosts (Java drawBuildPlans)
    for (const plan of this.plans) {
      if (plan.breaking) {
        this.drawBreaking(plan);
      } else {
        this.drawPlan(plan.x, plan.y, plan.block!, plan.rotation, true);
      }
    }

    // placement line preview
    for (const plan of this.linePlans) {
      this.drawPlan(plan.x, plan.y, plan.block!, plan.rotation, true);
    }

    // ghost under cursor
    if (this.isPlacing() && this.block !== null && this.mode !== PlaceMode.breaking) {
      const cx = this.cursorTileX();
      const cy = this.cursorTileY();
      const valid = this.validPlace(cx, cy, this.block, this.rotation);
      if (this.block.rotate && this.block.drawArrow) {
        this.drawArrow(this.block, cx, cy, this.rotation, valid);
      }
      this.drawPlan(cx, cy, this.block, this.rotation, valid);
      this.drawSelected(cx, cy, this.block, valid ? Pal.accent : Pal.remove);
    }

    // break selection
    if (this.mode === PlaceMode.breaking && this.breakX !== -1) {
      this.drawBreakSelection(this.breakX, this.breakY, this.cursorTileX(), this.cursorTileY());
    }

    // command mode rect + selected units
    if (this.commandMode && this.commandRect) {
      const mouse = this.mouseWorld();
      this.drawSelectionRect(this.commandRectX, this.commandRectY, mouse.x, mouse.y);
    }
    for (const u of this.selectedUnits) {
      this.drawCommand(u);
    }

    // selected building square (BlockConfigFragment accent box)
    if (this.selected !== null && this.selected.isValid()) {
      this.drawSelected(this.selected.tile!.x, this.selected.tile!.y, this.selected.block ?? this.selected.tile!.block, Pal.accent);
    }

    Draw.reset();
  }

  /** InputHandler.drawPlan — ghost with valid/invalid tint. */
  drawPlan(x: number, y: number, block: Block, rotation: number, valid: boolean): void {
    const region = findRegion(block.icon());
    if (region === null) return;

    Draw.color();
    if (!valid) {
      Draw.mixcol(Pal.breakInvalid, 0.4 + Mathf.absin(Time.globalTime, 6, 0.28));
    }
    Draw.alpha(0.6);
    Draw.rect(region, x * tilesize + block.offset, y * tilesize + block.offset, block.rotate ? rotation * 90 : 0);
    Draw.reset();
  }

  /** InputHandler.drawArrow — rotation direction arrow. */
  drawArrow(block: Block, x: number, y: number, rotation: number, valid = true): void {
    const region = findRegion('place-arrow');
    if (region === null) return;

    const trns = (block.size / 2) * tilesize;
    const dx = Geometry.d4[rotation].x;
    const dy = Geometry.d4[rotation].y;
    const offsetx = x * tilesize + block.offset + dx * trns;
    const offsety = y * tilesize + block.offset + dy * trns;

    Draw.color(valid ? Pal.accent : Pal.remove);
    Draw.rect(region, offsetx, offsety, region.width * Draw.scl, region.height * Draw.scl, rotation * 90 - 90);
    Draw.reset();
  }

  /** InputHandler.drawSelected — outline square (block-select style). */
  drawSelected(x: number, y: number, block: Block, color = Pal.accent): void {
    const trns = (block.size * tilesize) / 2;
    const bx = x * tilesize + block.offset;
    const by = y * tilesize + block.offset;

    Lines.stroke(1);
    Draw.color(color, 0.3);
    Lines.rect(bx - trns, by - trns, trns * 2, trns * 2);
    // corner brackets (full alpha, like the original select texture)
    Draw.color(color);
    const b = 3 + block.size;
    Lines.line(bx - trns, by - trns + b, bx - trns, by - trns);
    Lines.line(bx - trns, by - trns, bx - trns + b, by - trns);
    Lines.line(bx + trns - b, by + trns, bx + trns, by + trns);
    Lines.line(bx + trns, by + trns, bx + trns, by + trns - b);
    Draw.reset();
  }

  /** InputHandler.drawBreaking — red box on a break plan tile. */
  drawBreaking(plan: BuildPlan): void {
    const tile = plan.tile();
    if (tile === null) return;
    Draw.color(Pal.remove, 0.6);
    Lines.stroke(1);
    Lines.rect(tile.worldx() - tilesize / 2, tile.worldy() - tilesize / 2, tilesize, tilesize);
    Draw.reset();
  }

  /** DesktopInput.drawBreakSelection — red rects over the drag area. */
  drawBreakSelection(x1: number, y1: number, x2: number, y2: number): void {
    ({ x1, y1, x2, y2 } = this.clampSelection(x1, y1, x2, y2, InputHandlerImpl.maxLength));
    const minX = Math.min(x1, x2);
    const minY = Math.min(y1, y2);
    const maxX = Math.max(x1, x2);
    const maxY = Math.max(y1, y2);

    Draw.color(Pal.remove, 0.45);
    Lines.stroke(1);
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const tile = world.tile(x, y);
        if (tile === null) continue;
        if (tile.breakable() || state.rules.allowEnvironmentDeconstruct) {
          Lines.rect(x * tilesize - tilesize / 2, y * tilesize - tilesize / 2, tilesize, tilesize);
        }
      }
    }
    Draw.reset();
  }

  /** command-mode selection rectangle (drawSelection style). */
  drawSelectionRect(x1: number, y1: number, x2: number, y2: number): void {
    const x = Math.min(x1, x2);
    const y = Math.min(y1, y2);
    const w = Math.abs(x2 - x1);
    const h = Math.abs(y2 - y1);
    Draw.color(Pal.command, 0.35);
    Lines.stroke(1);
    Lines.rect(x, y, w, h);
    Draw.reset();
  }

  /** InputHandler.drawCommand — marker under a selected unit. */
  drawCommand(unit: Unit): void {
    Draw.color(Pal.command, 0.6);
    Lines.stroke(2);
    const r = Math.max(unit.hitSize / 2 + 3, 6);
    Lines.circle(unit.x, unit.y, r);
    Draw.reset();
  }
}

// ---------------------------------------------------------------------------
// control singleton (mindustry.core.Control input subset)
// ---------------------------------------------------------------------------

const impl = new InputHandlerImpl();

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
   * DesktopInput override (DesktopInput.java L965-969): force the camera to a
   * position AND set `panning` so the player-follow lerp doesn't pull it
   * straight back. (No inputLocks/locked() system in this port — always pan.)
   */
  panCamera(x: number, y: number): void {
    impl.panCamera(x, y);
  },

  /** The local player (Vars.player: name, team, unit). */
  player: Vars.player,

  /** Command-mode selected units. */
  selectedUnits: impl.selectedUnits,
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

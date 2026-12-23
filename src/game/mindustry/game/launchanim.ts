/**
 * launchanim.ts — the core LAUNCH / LANDING cutscene system (W14-A3).
 *
 * Java sources (v159.7):
 *   mindustry/world/blocks/LaunchAnimator.java L8-25   (LaunchAnimator interface)
 *   mindustry/world/blocks/storage/CoreBlock.java      (CoreBuild launch methods —
 *     L39-40 cloud/thruster constants, L48-64 block fields, L306-353
 *     launchDuration/beginLaunch/endLaunch, L360-438 drawLaunch, L430-486
 *     drawLanding, L489-521 thruster draws, L598-618 zoomLaunch/updateLaunch)
 *   mindustry/core/Control.java L205-266               (Events.run(Trigger.newGame):
 *     the landing sequence + prebuildBase block fly-in; L304-310 placeLandBuild)
 *   mindustry/core/Control.java L726-728               ("cannot launch while paused")
 *   mindustry/ui/dialogs/PlanetDialog.java L1390-1436 (launch trigger on sector select)
 *   mindustry/entities/comp/PlayerComp.java L36        (deathDelay = 60f)
 *
 * The renderer-side cutscene state (landTime / launching / showLanding /
 * showLaunch / getLandTimeIn / the Layer.space draw hook) lives in
 * graphics/renderer.ts (Java Renderer.java L54-71, L180-195, L256-263,
 * L407-414, L539-572).
 *
 * Deviations (documented):
 * - W15-F1 → W18-A14/W19-A0: the renderer hook registration
 *   (landedThrusterDraw) is installed at RUNTIME — lazily, from the two
 *   cutscene entry points (Trigger.newGame listener + beginLaunchSequence,
 *   via installLandedThrusterHook near the bottom of this file). The eager
 *   module-level assignment was a TDZ boot-crash hazard (W15-F1), and so was
 *   the queueMicrotask deferral (microtasks drain between bundler chunk
 *   scripts — W18-A14 R8 live repro). Registration timing is behavior-neutral
 *   (the hook is read only inside RendererImpl.draw and only ever draws cores
 *   with thrusterTime > 0, which exist only after a cutscene started by these
 *   same entry points).
 * - No sector saves: the landing fires on the FIRST arrival at each campaign
 *   sector and on every custom game / playtest beginRun. Java fires
 *   Trigger.newGame from BOTH Control.playMap (L414 — every custom game AND
 *   editor playtest) and Control.playNewSector (L586 — every fresh sector
 *   arrival; L584 creates the sector save right there), and the listener
 *   (L198-222) shows the landing whenever bestCore() != null && !pvp &&
 *   !settings skipcoreanimation (default FALSE, SettingsMenuDialog.java L559
 *   — so vanilla plays the landing on every new game too; the port exposes
 *   the same toggle, ui/dialogs.ts L1493). Vanilla's sector RE-ENTRY path
 *   (Control.java L452-551, save-load branch) never fires newGame — W15-F1
 *   reproduces that with the research bank as the save-existence proxy
 *   (logic.ts beginRun gates the event; a lost run removes the bank so lost
 *   sectors re-enter fresh, like Java's SectorDamage/hadNoCore path).
 *   Java's launch-from-menu replays the ORIGIN sector first
 *   (PlanetDialog L1434-1437)
 *   — the port has no live core in the menu, so it free-launches (core==null
 *   branch, same as Java's own no-core path).
 * - Java plays the land music through the raw Music handle on top of
 *   SoundControl (which has already faded out the previous track); the port's
 *   SoundControl-lite has no ambient scheduler, so the other tracks are
 *   stopped at the land-music start and the random game track is started when
 *   the landing cutscene ends (core/game.ts startGame's Ready stage skips it
 *   while renderer.isCutscene() — W14-A3b).
 * - The loadout dialog / launch resource costs (PlanetDialog loadouts.show,
 *   from.removeItems) are not ported (pre-existing W8-I1b deviation) — the
 *   animation sequence around them IS ported 1:1.
 * - Java draws the post-landing thruster core INSIDE CoreBuild.draw (tile
 *   order); the port queues it at Layer.block+0.05 via
 *   renderer.landedThrusterDraw (draws over all blocks — see renderer.ts).
 */
import { Time } from '@/game/arc/util/time';
import { Mathf, Vec2, Scl } from '@/game/arc/util/math';
import { Color } from '@/game/arc/graphics/color';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Texture } from '@/game/arc/graphics/texture';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Core } from '@/game/core';
import { state } from '@/game/mindustry/core/state';
import { worldLoad } from '@/game/mindustry/core/loadrenderer';
import { Events, Trigger, ResetEvent } from '@/game/mindustry/core/events';
import { Vars } from '@/game/mindustry/core/vars';
import { content, ContentType } from '@/game/mindustry/core/content';
import { world } from '@/game/mindustry/world/world';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Drawf } from '@/game/mindustry/graphics/drawf';
import { Effect, Fx, Pal, Interp } from '@/game/mindustry/entities/effects';
import { getMusic, Musics } from '@/game/arc/audio/audio';
import { playSound } from '@/game/mindustry/world/blocks/behavior-bridge';
import { control } from '@/game/mindustry/input/inputhandler';
import { announce } from '@/game/mindustry/ui/dialogs-messages';
import { bundle } from '@/game/mindustry/core/bundles';
import type { Building } from '@/game/mindustry/world/building';
import type { Block } from '@/game/mindustry/world/block';
import { Element } from '@/game/arc/scene/element';
import { CoreBuild } from '@/game/mindustry/world/blocks/storage';
import { randLenVectorsFin } from '@/game/mindustry/entities/effects';
import type { Liquid, Planet, SectorPreset } from '@/game/mindustry/type/types';
// W19-G1 (F2 handoff, urgent): UnlockableContent.emoji() = Fonts.getUnicodeStr(name)
// (UnlockableContent.java L209-211) — the port's icons.ts getUnicodeStr is the
// established equivalent (same mapping as mapobjectives.ts L79-81 /
// dialogs-info.ts L168-170). The port's UnlockableContent class has NO emoji()
// method, so calling r.emoji() on sectorResources() entries threw
// `TypeError: r.emoji is not a function` (console-proven by W19-F2), killing
// the whole "Resources:" line of the campaign land announce.
import { getUnicodeStr } from '@/game/mindustry/ui/icons';

// ===========================================================================
// LaunchAnimator — Java mindustry/world/blocks/LaunchAnimator.java L8-25
// ===========================================================================

/** Java LaunchAnimator (implemented by CoreBlock.CoreBuild + Accelerator). */
export interface LaunchAnimator {
  drawLaunch(): void;
  // default drawLaunchGlobalZ() {} — CoreBuild does not override it, so the
  // renderer-side global-z pass is omitted entirely (Java Renderer.java
  // L410-414 calls an empty default).
  beginLaunch(launching: boolean): void;
  endLaunch(): void;
  updateLaunch(): void;
  launchDuration(): number;
  zoomLaunch(): number;
}

// ===========================================================================
// local math helpers (arc ports not present in arc/util/math.ts)
// ===========================================================================

/** arc Mathf.sample(float[], float) — arc/math/Mathf.java L584-591. */
function sample(values: number[], time: number): number {
  time = Mathf.clamp(time);
  const pos = time * (values.length - 1);
  const cur = Math.min(Math.trunc(time * (values.length - 1)), values.length - 1);
  const next = Math.min(cur + 1, values.length - 1);
  const mod = pos - cur;
  return Mathf.lerp(values[cur], values[next], mod);
}

/** arc Vec2.trns(angle, amount) — sets the vector to the angle/length. */
function trns(v: Vec2, angle: number, amount: number): Vec2 {
  return v.set(amount * Mathf.cosDeg(angle), amount * Mathf.sinDeg(angle));
}

/** arc Vec2.setLength(len) — normalize + scale (Vec2.java L317-319). */
function setLength(v: Vec2, len: number): Vec2 {
  return v.nor().scl(len);
}

// ===========================================================================
// CoreBlock constants — Java CoreBlock.java L39-40, L48-64
// ===========================================================================

/** Java CoreBlock L39: cloudScaling/cfinScl/cfinOffset/calphaFinOffset/cloudAlpha. */
const cloudScaling = 1700, cfinScl = -2, cfinOffset = 0.3, calphaFinOffset = 0.25, cloudAlpha = 0.81;
/** Java CoreBlock L40. */
const cloudAlphas = [0, 0.5, 1, 0.1, 0, 0];
/** Java CoreBlock L42: thrusterSizes. */
const thrusterSizes = [0, 0, 0, 0, 0.3, 1, 1, 1, 1, 1, 1, 1, 1, 0];
/** Java CoreBlock L64: landZoomInterp/landZoomFrom/landZoomTo (no block overrides them in vanilla). */
const landZoomFrom = 0.02, landZoomTo = 4;

/** Java Vars.showSectorLandInfo (debug toggle, default true). */
const showSectorLandInfo = true;

/** Core.bundle.get(key) with a fallback (missing key → the key itself in the
 * port's bundle API; Java returns the key too, so `def` only covers unbundled
 * development states). */
const bundleGet = (key: string, def: string): string => (bundle.has(key) ? bundle.get(key) : def);

/** PlayerComp.java L36: static final float deathDelay = 60f. */
const playerDeathDelay = 60;

interface CoreBlockLaunchStats {
  thrusterLength?: number;
  thrusterOffset?: number;
  landDuration?: number;
  launchSoundVolume?: number;
  landSoundVolume?: number;
}

const tmpV1 = new Vec2();
const tmpC1 = new Color();

// ===========================================================================
// CoreLaunchAnimator — Java CoreBlock.CoreBuild launch methods
// ===========================================================================

/**
 * Wraps a CoreBuild Building with the LaunchAnimator implementation
 * (Java CoreBlock.CoreBuild L306-618). Per-animator state (cloudSeed,
 * landParticleTimer) lives here; thrusterTime lives on the CoreBuild itself
 * (world/blocks/storage.ts L54, decremented in CoreBuild.updateTile) so the
 * post-landing thruster-retract draw can read it.
 */
export class CoreLaunchAnimator implements LaunchAnimator {
  /** Java CoreBuild fields: cloudSeed / landParticleTimer. */
  private cloudSeed = 0;
  private landParticleTimer = 0;

  constructor(readonly core: Building) {}

  private get stats(): CoreBlockLaunchStats {
    return this.core.block as unknown as CoreBlockLaunchStats;
  }

  private get region(): TextureRegion {
    return Core.atlas!.find(this.core.block!.name);
  }

  /** Java CoreBlock L52-53: thrusterLength = 14f/4f, thrusterOffset = 0f. */
  private get thrusterLength(): number { return this.stats.thrusterLength ?? 14 / 4; }
  private get thrusterOffset(): number { return this.stats.thrusterOffset ?? 0; }

  /** Java CoreBlock L57: landDuration = 160f (launchDuration(), CoreBlock L306-308). */
  launchDuration(): number {
    return this.stats.landDuration ?? 160;
  }

  // -- beginLaunch (Java CoreBlock L316-353) --------------------------------

  beginLaunch(launching: boolean): void {
    // Java L317: cloudSeed = Mathf.random(1f);
    this.cloudSeed = Math.random();

    if (launching) {
      // Java L318-320: if(launching) Fx.coreLaunchConstruct.at(x, y, size);
      Fx.coreLaunchConstruct.at(this.core.x, this.core.y, this.core.block!.size);
    }

    // Java L322-323: (launching ? launchSound : landSound).at(Core.camera.position,
    //   1f, (launching ? launchSoundVolume : landSoundVolume)) — camera
    // position → pan 0, no falloff; volumes default 1f (CoreBlock L59).
    const cam = renderer.camera.position;
    playSound(launching ? 'coreLaunch' : 'coreLand', cam.x, cam.y,
      launching ? (this.stats.launchSoundVolume ?? 1) : (this.stats.landSoundVolume ?? 1), 1);

    if (renderer.isLaunching()) {
      // Java L324-341: fade-IN foreground when launching — delay
      // (launchDuration - margin)/60 s, fadeIn margin/60 s (pow2In), delay
      // 6/60 s, remove; margin = 30f.
      const margin = 30;
      FadeOverlay.fadeIn(
        (this.launchDuration() - margin) / 60,
        margin / 60,
        Interp.pow2In,
        6 / 60,
      );
    } else {
      // Java L342-352: fade-OUT when landing — opaque black fading out over
      // 35/60 s, then the delayed end-of-landing effects below.
      FadeOverlay.fadeOut(35 / 60);

      // Java L346-353: Time.run(launchDuration(), ...) — cancelable game-time
      // task (Time.clear on world reset drops it, like Java).
      Time.run(this.launchDuration(), () => {
        // Java L348: launchEffect.at(this) — CoreBlock L62: launchEffect = Fx.launch
        Fx.launch.at(this.core.x, this.core.y);
        // Java L349: Effect.shake(5f, 5f, this);
        Effect.shake(5, 5, this.core.x, this.core.y);
        // Java L350: thrusterTime = 1f (decays over 90f ticks — CoreBuild.updateTile)
        const core = this.core as Building & { thrusterTime?: number };
        core.thrusterTime = 1;
        // Java L351-353: sector land info announce
        if (state.isCampaign && showSectorLandInfo) {
          const preset = findCurrentPreset();
          if (preset === null || (preset as unknown as { showSectorLandInfo?: boolean }).showSectorLandInfo !== false) {
            // Java ui.announce — the faithful port lives in dialogs-messages
            // (black3 table, outline label, pow4In fadeOut over the full
            // duration — UI.java L636-653); ui.ts UI.announce is the legacy
            // non-1:1 variant (no background, wrong fade).
            announce(sectorLandAnnounce(), 5);
          }
        }
      });
    }
  }

  /** Java CoreBlock L354: endLaunch() {} — empty. */
  endLaunch(): void {
    // Port addition (documented deviation, file header): the SoundControl-lite
    // music system starts the random game track when the LANDING cutscene ends
    // (startGame's Ready stage skipped it while landing). Java's ambient
    // scheduler would take over only after the land track finishes. The
    // state.isGame guard covers quitting to the menu mid-landing (isMenu zeroes
    // landTime → endLaunch fires there too).
    if (!renderer.isLaunching() && state.isGame) {
      void import('@/game/mindustry/core/game').then((m) => m.playGameMusic());
    }
  }

  // -- updateLaunch (Java CoreBlock L604-618) --------------------------------

  updateLaunch(): void {
    const duration = this.launchDuration();
    // Java L606-607: in = getLandTimeIn() * launchDuration(); tsize =
    //   Mathf.sample(thrusterSizes, (in + 35f) / launchDuration());
    const tIn = renderer.getLandTimeIn() * duration;
    const tsize = sample(thrusterSizes, (tIn + 35) / duration);

    // Java L609-617: landParticleTimer += tsize * Time.delta; when >= 1, dust
    // on the core's linked tiles.
    this.landParticleTimer += tsize * Time.delta;
    if (this.landParticleTimer >= 1) {
      this.core.tile!.getLinkedTiles((t) => {
        if (Math.random() < 0.4) { // Java: Mathf.chance(0.4f)
          // Java L612-613: Fx.coreLandDust.at(worldx, worldy,
          //   angleTo(worldx, worldy) + Mathf.range(30f),
          //   Tmp.c1.set(floor.mapColor).mul(1.5f + Mathf.range(0.15f)))
          const tx = t.worldx(), ty = t.worldy();
          const ang = Mathf.angleDeg(tx - this.core.x, ty - this.core.y) + Mathf.range(30);
          Fx.coreLandDust.at(tx, ty, ang, tmpC1.setc(t.floor.mapColor).mulFloat(1.5 + Mathf.range(0.15)));
        }
      });
      this.landParticleTimer = 0;
    }
  }

  // -- zoomLaunch (Java CoreBlock L598-602) ----------------------------------

  zoomLaunch(): number {
    // Java L599: Core.camera.position.set(this);
    renderer.camera.position.set(this.core.x, this.core.y);
    // Java L600-601: landZoomInterp.apply(Scl.scl(landZoomFrom), Scl.scl(landZoomTo),
    //   renderer.getLandTimeIn()) — Interp.pow3 (L64), Scl.scl == 1 (web).
    const a = Interp.pow3(renderer.getLandTimeIn());
    return Scl.scl * landZoomFrom + (Scl.scl * landZoomTo - Scl.scl * landZoomFrom) * a;
  }

  // -- drawLaunch (Java CoreBlock L360-438) ----------------------------------

  drawLaunch(): void {
    const x = this.core.x, y = this.core.y;
    // Java L362-366
    const fin = renderer.getLandTimeIn();
    const cameraScl = renderer.getDisplayScale();
    const fout = 1 - fin;
    const scl = Scl.scl * 4 / cameraScl;
    const pfin = Interp.pow3Out(fin), pf = Interp.pow2In(fout);

    // draw particles (Java L369-375): Angles.randLenVectors(1, pfin, 100,
    //   800f * scl * pfin, (ax, ay, ffin, ffout) -> ...)
    Draw.color(Pal.lightTrail);
    randLenVectorsFin(1, pfin, 100, 800 * scl * pfin, (ax, ay, ffin, ffout) => {
      Lines.stroke(scl * ffin * pf * 3);
      Lines.lineAngle(x + ax, y + ay, Mathf.angleDeg(ax, ay), (ffin * 20 + 1) * scl);
    });
    Draw.color();

    this.drawLanding(x, y);

    // Java L377-378: Draw.color(); Draw.mixcol(Color.white, pow5In(fout));
    Draw.color();
    Draw.mixcol(Color.white, Interp.pow5In(fout));

    // accent tint indicating that the core was just constructed (Java L380-386)
    if (renderer.isLaunching()) {
      const f = Mathf.clamp(1 - fout * 12);
      if (f > 0.001) {
        Draw.mixcol(Pal.accent, f);
      }
    }

    // draw clouds (Java L388-427)
    if (state.rules.cloudColor.a > 0.0001) {
      const clouds = getCloudsRegion();
      if (clouds !== null) {
        // Java L408-409: sscl = max(1 + clamp(fin + cfinOffset) * cfinScl, 0) * cameraScl
        const sscl = Math.max(1 + Mathf.clamp(fin + cfinOffset) * cfinScl, 0) * cameraScl;
        const cam = renderer.camera;
        const cx = cam.position.x, cy = cam.position.y;
        // Java L411-417: Tmp.tr1.set(clouds); Tmp.tr1.set(
        //   (cam.x - cam.width/2*sscl)/scaling, (cam.y - cam.height/2*sscl)/scaling,
        //   (cam.x + cam.width/2*sscl)/scaling, (cam.y + cam.height/2*sscl)/scaling)
        const u1 = (cx - cam.width / 2 * sscl) / cloudScaling;
        const v1 = (cy - cam.height / 2 * sscl) / cloudScaling;
        const u2 = (cx + cam.width / 2 * sscl) / cloudScaling;
        const v2 = (cy + cam.height / 2 * sscl) / cloudScaling;
        // Java L419: Tmp.tr1.scroll(10f * cloudSeed, 10f * cloudSeed)
        const su = 10 * this.cloudSeed, sv = 10 * this.cloudSeed;
        const full = new TextureRegion();
        full.texture = clouds.texture;
        full.setUV(u1 + su, v1 + sv, u2 + su, v2 + sv);
        // Java L421-425: alpha/mixcol/rect at camera rect
        Draw.alpha(sample(cloudAlphas, fin + calphaFinOffset) * cloudAlpha);
        Draw.mixcol(state.rules.cloudColor, state.rules.cloudColor.a);
        Draw.rect(full, cx, cy, cam.width, cam.height);
        Draw.reset();
      }
    }
  }

  // -- drawLanding (Java CoreBlock L430-486) ---------------------------------

  private drawLanding(x: number, y: number): void {
    // Java L432-444
    const fin = renderer.getLandTimeIn();
    const fout = 1 - fin;
    const scl = Scl.scl * 4 / renderer.getDisplayScale();
    const shake = 0; // Java L435: float shake = 0f (literal)
    const region = this.region;
    // Java L438: s = region.width * region.scl() * scl * 3.6f * pow2Out(fout)
    //   (TextureRegion.scl() = scale * Draw.scl == Draw.scl — arc TextureRegion L311)
    const s = region.width * Draw.scl * scl * 3.6 * Interp.pow2Out(fout);
    // Java L439: rotation = pow2In(fout) * 135f
    const rotation = Interp.pow2In(fout) * 135;
    x += Mathf.range(shake);
    y += Mathf.range(shake);
    const thrustOpen = 0.25;
    // Java L442-444: thrusterFrame/thrusterSize
    let thrusterFrame = fin >= thrustOpen ? 1 : fin / thrustOpen;
    let thrusterSize = sample(thrusterSizes, fin);

    // Java L446-452: when launching, thrusters stay out the entire time
    if (renderer.isLaunching()) {
      const i = Interp.pow2Out;
      thrusterFrame = i(Mathf.clamp(fout * 13));
      thrusterSize = i(Mathf.clamp(fout * 9));
    }

    // Java L454-456: shadow circle
    Draw.color(Pal.lightTrail);
    Draw.rect(Core.atlas!.find('circle-shadow'), x, y, s, s);

    // Java L458: Draw.scl(scl) — arc Draw.scl(float) sets xscl/yscl (Draw.java L107-113)
    Draw.xscl = Draw.yscl = scl;

    // draw thruster flame (Java L460-473)
    const size = this.core.block!.size;
    const strength = (1 + (size - 3) / 2.5) * scl * thrusterSize * (0.95 + Mathf.absin(2, 0.1));
    // Java L456: float offset = (size - 3) * 3f * scl; — v159.7 never adds
    // thrusterOffset here (the field is declared at CoreBlock L48 but has no
    // other reference in the whole codebase).
    const offset = (size - 3) * 3 * scl;

    for (let i = 0; i < 4; i++) {
      trns(tmpV1, i * 90 + rotation, 1);

      setLength(tmpV1, (size * Vars.tilesize / 2 + 1) * scl + strength * 2 + offset);
      Draw.color(this.core.team.color);
      Fill.circle(tmpV1.x + x, tmpV1.y + y, 6 * strength);

      setLength(tmpV1, (size * Vars.tilesize / 2 + 1) * scl + strength * 0.5 + offset);
      Draw.color(Color.white);
      Fill.circle(tmpV1.x + x, tmpV1.y + y, 3.5 * strength);
    }

    this.drawLandingThrusters(x, y, rotation, thrusterFrame);

    // Java L477: Drawf.spinSprite(region, x, y, rotation)
    Drawf.spinSprite(region, x, y, rotation);

    // Java L479-481: second thruster pass with alpha pow4In(frame)
    Draw.alpha(Interp.pow4In(thrusterFrame));
    this.drawLandingThrusters(x, y, rotation, thrusterFrame);
    Draw.alpha(1);

    // Java L483-486: team overlay spinSprite (teamRegions semantics —
    // BuildingComp.drawTeamTop: palette teams get '<name>-team-<team>' variants
    // drawn untinted, others tint the shared '-team' region)
    const atlas = Core.atlas!;
    const teamRegion = atlas.opt(`${this.core.block!.name}-team`);
    if (teamRegion !== null) {
      let region2: TextureRegion = teamRegion;
      if (this.core.team.hasPalette) {
        region2 = atlas.opt(`${this.core.block!.name}-team-${this.core.team.name}`) ?? teamRegion;
      }
      if (region2 === teamRegion) Draw.color(this.core.team.color);
      Drawf.spinSprite(region2, x, y, rotation);
    }

    // Java L488-490: Draw.color(); Draw.scl(); Draw.reset();
    Draw.color();
    Draw.xscl = Draw.yscl = 1;
    Draw.reset();
  }

  // -- drawLandingThrusters (Java CoreBlock L489-512) ------------------------

  private drawLandingThrusters(x: number, y: number, rotation: number, frame: number): void {
    // Java L491-492: length = thrusterLength * (frame - 1f) - 1f/4f
    const length = this.thrusterLength * (frame - 1) - 1 / 4;
    const alpha = Draw.getColorAlpha();

    const atlas = Core.atlas!;
    const t1 = atlas.opt(`${this.core.block!.name}-thruster1`) ?? atlas.find('clear-effect');
    const t2 = atlas.opt(`${this.core.block!.name}-thruster2`) ?? atlas.find('clear-effect');

    // two passes for consistent lighting (Java L494-510)
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 4; i++) {
        const reg = i >= 2 ? t2 : t1;
        let rot = i * 90 + (rotation % 90);
        trns(tmpV1, rot, length * Draw.xscl);

        // second pass applies extra layer of shading
        if (j === 1) {
          tmpV1.rotate(-90);
          Draw.alpha(((rotation % 90) / 90) * alpha);
          rot -= 90;
          Draw.rect(reg, x + tmpV1.x, y + tmpV1.y, rot);
        } else {
          Draw.alpha(alpha);
          Draw.rect(reg, x + tmpV1.x, y + tmpV1.y, rot);
        }
      }
    }
    Draw.alpha(1);
  }
}

// ===========================================================================
// clouds texture (Java: Core.assets.get("sprites/clouds.png", Texture.class))
// ===========================================================================

let cloudsRegion: TextureRegion | null = null;
let cloudsPromise: Promise<TextureRegion | null> | null = null;

/** Lazily loads sprites/clouds.png as a repeat-wrapped texture. */
function getCloudsRegion(): TextureRegion | null {
  if (cloudsRegion !== null) return cloudsRegion;
  if (cloudsPromise === null) {
    const batch = Draw.batch;
    const gl = batch !== null ? batch.gl.raw : null;
    if (gl === null) return null;
    cloudsPromise = fetch('/assets/sprites/clouds.png')
      .then((r) => r.blob())
      .then((b) => createImageBitmap(b))
      .then((bmp) => {
        const tex = Texture.fromImage(gl, bmp, { wrapX: 'repeat', wrapY: 'repeat' });
        const region = new TextureRegion();
        region.texture = tex;
        region.u = 0; region.v = 0; region.u2 = 1; region.v2 = 1;
        region.width = bmp.width; region.height = bmp.height;
        cloudsRegion = region;
        return region;
      })
      .catch((e) => {
        console.warn('[launchanim] clouds.png unavailable', e);
        return null;
      });
  }
  return null; // first frame draws without clouds; the region appears when loaded
}

// ===========================================================================
// fullscreen fade overlay (Java CoreBlock L326-341 / L342-352 scene Image)
// ===========================================================================

/**
 * Java adds a full-screen scene Image with Actions.delay/fadeIn/fadeOut.
 * arc Actions are not ported (element.ts header), so the tween runs inline in
 * act(): a black fill at 0,0 sized to the scene that keeps itself at the
 * front until its timeline (delay → fade → hold) completes, then removes
 * itself — the exact timing of the Java action chain.
 */
class FadeOverlay extends Element {
  private elapsed = 0;
  private removed = false;

  constructor(
    /** seconds before the fade starts (Java Actions.delay) */
    private delayS: number,
    /** fade duration in seconds (Java fadeIn/fadeOut) */
    private fadeS: number,
    /** fadeIn interp (Java Interp.pow2In); null = start opaque, fade OUT */
    private fadeIn: ((a: number) => number) | null,
    /** seconds to hold after the fade before removing (Java trailing delay) */
    private holdS: number,
  ) {
    super();
    this.touchable = 'disabled';
    this.setFillParent(true);
    // Java Image color.a starts 0 for fade-in, 1 for fade-out.
    this.color.a = fadeIn !== null ? 0 : 1;
  }

  static fadeIn(delayS: number, fadeS: number, interp: (a: number) => number, holdS: number): void {
    const scene = Core.scene;
    if (scene === null) return;
    scene.add(new FadeOverlay(delayS, fadeS, interp, holdS));
  }

  static fadeOut(fadeS: number): void {
    const scene = Core.scene;
    if (scene === null) return;
    scene.add(new FadeOverlay(0, fadeS, null, 0));
  }

  act(delta: number): void {
    super.act(delta);
    // keep covering the screen (fillParent is layout-driven; the scene root
    // does not re-layout every frame)
    if (this.parent !== null) this.setSize(this.parent.width, this.parent.height);
    // Java image.update(): toFront() every frame; removed when the state
    // leaves the game (state.isMenu()).
    this.toFront();
    // Java: ui.loadfrag.toFront() — the loading banner stays ABOVE the launch
    // fade (CoreBlock.java L335/L349, both fade branches). Runtime-only
    // reference (method body), so the launchanim→loadrenderer import cannot
    // hit a module-evaluation TDZ even if a cycle existed.
    worldLoad.toFront();
    if (state.isMenu) {
      this.remove();
      return;
    }
    this.elapsed += delta;
    const t = this.elapsed;
    if (this.fadeIn !== null) {
      // Java: delay(delayS) → fadeIn(fadeS, pow2In) → delay(holdS) → remove
      if (t < this.delayS) {
        this.color.a = 0;
      } else if (t < this.delayS + this.fadeS) {
        this.color.a = this.fadeIn(Mathf.clamp((t - this.delayS) / this.fadeS));
      } else if (t < this.delayS + this.fadeS + this.holdS) {
        this.color.a = 1;
      } else if (!this.removed) {
        this.removed = true;
        this.remove();
      }
    } else {
      // Java: fadeOut(fadeS) → remove
      if (t < this.fadeS) {
        this.color.a = 1 - Mathf.clamp(t / this.fadeS);
      } else if (!this.removed) {
        this.removed = true;
        this.remove();
      }
    }
  }

  draw(batch: import('@/game/arc/graphics/batch').SpriteBatch): void {
    void batch;
    if (this.color.a <= 0.001) return;
    // Java: `new Image()` defaults to the whiteui WHITE drawable (arc Image()
    // → Tex.whiteui — see port widgets.ts Image + Styles.whiteui), tinted by
    // color(1,1,1,a) — the launch fades to WHITE and the landing starts
    // WHITE, not black (Element.color default is white, same as arc).
    const c = Draw.getColor();
    Draw.color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
    Fill.crect(this.x, this.y, this.width, this.height);
    Draw.color(c);
  }
}

// ===========================================================================
// sector helpers (announce text — Java CoreBlock L351-353 +
// World.setSectorRules L296-329 resource scan)
// ===========================================================================

/** The current sector's SectorPreset (port sector key "planet-id"). */
function findCurrentPreset(): SectorPreset | null {
  const key = state.rules.sector;
  if (key === null) return null;
  const idx = key.lastIndexOf('-');
  if (idx === -1) return null;
  const planetName = key.substring(0, idx);
  const sectorId = Number(key.substring(idx + 1));
  return (content.byType(ContentType.sector) as SectorPreset[])
    .find((p) => p.planet !== null && p.planet.name === planetName && p.sector === sectorId) ?? null;
}

/** Java Sector.name() (port: CampaignSector.name, dialogs-campaign.ts L328-337). */
function currentSectorName(): string {
  const preset = findCurrentPreset();
  if (preset !== null) {
    return bundleGet(`sector.${preset.name}.name`, preset.name);
  }
  const key = state.rules.sector ?? '';
  const idx = key.lastIndexOf('-');
  return idx === -1 ? key : key.substring(idx + 1);
}

/**
 * Java World.setSectorRules (World.java L303-329): scans every tile for
 * floor/overlay/wall drops and liquids (darkness >= 3 skipped; port
 * getDarkness only covers border darkness) → the "Resources:" announce line.
 */
/** The content surface sectorResources() collects (Content base: id/type/name). */
interface ResourceContent {
  name: string;
  type: ContentType;
  id: number;
}

function sectorResources(): ResourceContent[] {
  const out: ResourceContent[] = [];
  const seen = new Set<unknown>();
  const add = (c: unknown) => {
    if (c !== null && c !== undefined && !seen.has(c)) {
      seen.add(c);
      out.push(c as ResourceContent);
    }
  };
  for (const tile of world.tiles) {
    if (world.getDarkness(tile.x, tile.y) >= 3) continue;
    const liquid = (tile.floor as unknown as { liquidDrop?: Liquid | null }).liquidDrop ?? null;
    if ((tile.floor.itemDrop ?? null) !== null && !tile.block.isStatic()) add(tile.floor.itemDrop);
    if ((tile.overlay.itemDrop ?? null) !== null && !tile.block.isStatic()) add(tile.overlay.itemDrop);
    // Java Tile.wallDrop (Tile.java L575-579): block.solid ? (block.itemDrop,
    // else overlay.wallOre && !block.synthetic() → overlay.itemDrop) : null
    // (wallOre not ported — no wall-ore content exists in the port's tables;
    // the solid gate is R5-A3-1 — no vanilla non-solid itemDrop block today).
    if (tile.block.solid && (tile.block.itemDrop ?? null) !== null) add(tile.block.itemDrop);
    if (liquid !== null && !tile.block.isStatic()) add(liquid);
  }
  // Java L329: sector.info.resources.sort(comps(comparing
  //   (Content::getContentType), comparingInt(c -> c.id))) — items before
  //   liquids, then by content id (ContentType ordinal order matches: item 0,
  //   block 1, mech 2, bullet 3, liquid 4, ...).
  const res = out;
  res.sort((a, b) => (a.type !== b.type ? a.type - b.type : a.id - b.id));
  return out;
}

/** Java CoreBlock L351-353 announce text. */
function sectorLandAnnounce(): string {
  // Java: "[accent]" + sector.name() + "\n" + (resources.any() ?
  //   "[lightgray]" + bundle("sectors.resources") + "[white] " +
  //   resources.toString(" ", UnlockableContent::emoji) : "")
  const resources = sectorResources();
  let text = `[accent]${currentSectorName()}\n`;
  if (resources.length > 0) {
    // Java: resources.toString(" ", UnlockableContent::emoji) — each entry
    // rendered as its icon glyph (emoji() = Fonts.getUnicodeStr(name),
    // UnlockableContent.java L209-211; port: icons.ts getUnicodeStr).
    text += `[lightgray]${bundleGet('sectors.resources', 'Resources:')}[white] ${resources.map((r) => getUnicodeStr(r.name)).join(' ')}`;
  }
  return text;
}

// ===========================================================================
// landing sequence — Java Control.java L205-266 (Events.run(Trigger.newGame))
// ===========================================================================

Events.run(Trigger.newGame, () => {
  // W18-A14/W19-A0: install the post-landing thruster hook at RUNTIME (see
  // installLandedThrusterHook below — the module-scope microtask registration
  // was a boot-killing renderer TDZ). First of the two cutscene entry points.
  installLandedThrusterHook();

  // Java L206-208: var core = player.bestCore(); if(core == null) return;
  //   camera.position.set(core); player.set(core);
  const core = control.input.bestCore();
  if (core === null) return;
  renderer.camera.position.set(core.x, core.y);

  // Java L210: float coreDelay = 0f;
  let coreDelay = 0;
  // Java L211: if(!settings.getBool("skipcoreanimation") && !state.rules.pvp){
  if (Core.settings !== null && !Core.settings.getBool('skipcoreanimation') && !state.rules.pvp) {
    coreDelay = launchDurationOf(core);
    // Java L213: player.deathTimer = Player.deathDelay - core.launchDuration();
    //   (respawns exactly when the landing finishes — PlayerComp.update)
    control.input.deathTimer = playerDeathDelay - coreDelay;

    // remove the unit beginRun already spawned (Java never spawns it during
    // the cutscene: deathTimer is negative until the landing ends)
    const unit = control.playerUnit();
    if (unit !== null) unit.remove();

    // Java L215-220: land music (core.landMusic() = Musics.land, CoreBlock L58).
    // Java's raw music.play() rides on top of SoundControl, which has already
    // silenced/faded the previous sector's game track on the world transition;
    // the port's SoundControl-lite has no such scheduler, so the other tracks
    // are stopped here explicitly (same outcome as game.ts playMusic).
    if (Core.settings.getInt('musicvol', 100) > 0) {
      const music = getMusic('land');
      for (const key of Object.keys(Musics)) {
        if (Musics[key] !== music) Musics[key]?.stop();
      }
      music.stop();
      music.play();
    }

    // Java L221: renderer.showLanding(core);
    renderer.showLanding(new CoreLaunchAnimator(core));
  }

  // Java L223-266: prebuildBase — the base's blocks fly in after the landing.
  if (state.isCampaign) {
    prebuildBaseFlyIn(coreDelay);
  }
});

/** Java CoreBuild.launchDuration (CoreBlock L306-308) via the block def. */
function launchDurationOf(core: Building): number {
  return (core.block as unknown as CoreBlockLaunchStats).landDuration ?? 160;
}

// ===========================================================================
// prebuildBase fly-in — Java Control.java L225-266 + placeLandBuild L304-310
// ===========================================================================

const toBePlaced = new Set<Building>();

/**
 * Java Control.java L232-266: on campaign sector enter with
 * planet.prebuildBase, every default-team building except cores/privileged
 * blocks is picked up and re-placed after dst(core)/2 ticks, each with
 * Fx.coreBuildBlock + the block's placeEffect; a coreBuildShockwave rings
 * out from each core at coreDelay.
 */
function prebuildBaseFlyIn(coreDelay: number): void {
  const planet = content.getByName<Planet>(ContentType.planet, state.getPlanet());
  if (planet === null || !planet.prebuildBase) return;

  toBePlaced.clear();
  // Java L233-235: unitsPerTick = 2f; buildRadius = enemyCoreBuildRadius * 1.5f
  const unitsPerTick = 2;
  const buildRadius = state.rules.enemyCoreBuildRadius * 1.5;

  const team = state.rules.defaultTeam;
  const cores = state.teams.cores(team).slice() as unknown as Building[];

  let anyBuilds = false;
  let maxDelay = 0;

  // Java L246: for(var build : state.rules.defaultTeam.data().buildings.copy())
  //   — DEFAULT-TEAM buildings only (enemy bases stay standing; Java
  //   closestCore() then resolves within the same team's cores).
  const teamBuilds = world.builds().filter((b) => b.team === team);
  for (const build of teamBuilds) {
    // Java L248: if(!(build instanceof CoreBuild) && !build.block.privileged)
    if (build instanceof CoreBuild || build.block!.privileged) continue;
    const ccore = closestCore(build, cores);
    if (ccore === null) continue;

    anyBuilds = true;

    // Java L251-253: build.pickedUp(); build.tile.remove();
    build.pickedUp();
    build.tile!.remove();
    toBePlaced.add(build);

    // Java L255: delay = build.dst(ccore) / unitsPerTick + coreDelay;
    const delay = build.dst(ccore.x, ccore.y) / unitsPerTick + coreDelay;
    maxDelay = Math.max(delay, maxDelay);

    // Java L256-262: Time.run(delay, () -> { if(build.tile.build != build){
    //   placeLandBuild(build); toBePlaced.remove(build); } })
    Time.run(delay, () => {
      if (build.tile!.build !== build) {
        placeLandBuild(build);
        toBePlaced.delete(build);
      }
    });
  }

  // Java L264-268: configurePlaced after everything lands (delayLandingConfig
  // configs — no port block sets delayLandingConfig yet, so it is a no-op) +
  // coreBuildShockwave from every core at coreDelay.
  if (anyBuilds) {
    for (const ccore of cores) {
      const cx = ccore.x, cy = ccore.y;
      Time.run(coreDelay, () => {
        // Java L266-268: Fx.coreBuildShockwave.at(ccore.x, ccore.y, buildRadius)
        Fx.coreBuildShockwave.at(cx, cy, buildRadius);
      });
    }
  }
}

/** Java Control.java L304-310 placeLandBuild. */
function placeLandBuild(build: Building): void {
  // Java L305: build.tile.setBlock(build.block, build.team, build.rotation, () -> build);
  build.tile!.setBlock(build.block as Block, build.team, build.rotation, () => build);
  // Java L306: build.dropped(); (port Building has no dropped() — nothing to
  // restore; power graphs re-link in init())
  // Java L307-308: Fx.coreBuildBlock.at(x, y, 0f, block) +
  //   build.block.placeEffect.at(x, y, block.size) (placeEffect = Fx.placeBlock)
  Fx.coreBuildBlock.at(build.x, build.y, 0, build.block);
  Fx.placeBlock.at(build.x, build.y, build.block!.size);
}

/** Java Building.closestCore() subset — nearest core of the build's team. */
function closestCore(build: Building, cores: Building[]): Building | null {
  let best: Building | null = null;
  let bestDst = Infinity;
  for (const core of cores) {
    const d = build.dst(core.x, core.y);
    if (d < bestDst) {
      bestDst = d;
      best = core;
    }
  }
  return best;
}

// clear pending fly-in placements on world reset (Java ResetEvent → toBePlaced.clear(),
// Control.java L120-121; Time.run tasks are dropped by Time.clear())
Events.on(ResetEvent, () => {
  toBePlaced.clear();
});

// ===========================================================================
// post-landing thruster retract — Java CoreBuild.draw (CoreBlock L283-300)
// ===========================================================================

/** Java Geometry.d4x/d4y. */
const d4x = [1, 0, -1, 0], d4y = [0, 1, 0, -1];

/** Java CoreBuild.drawThrusters (CoreBlock L514-521). */
function drawThrusters(core: CoreBuild, frame: number, thrusterLength: number): void {
  const length = thrusterLength * (frame - 1) - 1 / 4;
  const atlas = Core.atlas!;
  const t1 = atlas.opt(`${core.block!.name}-thruster1`) ?? atlas.find('clear-effect');
  const t2 = atlas.opt(`${core.block!.name}-thruster2`) ?? atlas.find('clear-effect');
  for (let i = 0; i < 4; i++) {
    const reg = i >= 2 ? t2 : t1;
    const dx = d4x[i] * length, dy = d4y[i] * length;
    Draw.rect(reg, core.x + dx, core.y + dy, i * 90);
  }
}

/**
 * Java CoreBuild.draw (CoreBlock L283-300): for 90 ticks after the landing
 * (thrusterTime > 0, decayed by CoreBuild.updateTile) the core draws with its
 * thrusters out — full-alpha pass below the core sprite, pow4In(frame)-alpha
 * pass above — then the team top. Registered into renderer.landedThrusterDraw
 * (queued at Layer.block + 0.05 by the renderer each frame).
 */
function drawLandedThrusters(): void {
  for (const build of world.builds()) {
    if (!(build instanceof CoreBuild)) continue;
    const frame = build.thrusterTime;
    if (!(frame > 0)) continue;

    const block = build.block!;
    const region = Core.atlas!.find(block.name);
    const thrusterLength = (block as unknown as CoreBlockLaunchStats).thrusterLength ?? 14 / 4;

    // Java L287-295
    Draw.alpha(1);
    drawThrusters(build, frame, thrusterLength);
    Draw.rect(region, build.x, build.y);
    Draw.alpha(Interp.pow4In(frame));
    drawThrusters(build, frame, thrusterLength);
    Draw.reset();

    // Java L297: drawTeamTop() — BuildingComp.drawTeamTop semantics (same
    // region logic as drawLanding above, non-spinning)
    const atlas = Core.atlas!;
    const teamRegion = atlas.opt(`${block.name}-team`);
    if (teamRegion !== null) {
      let region2: TextureRegion = teamRegion;
      if (build.team.hasPalette) {
        region2 = atlas.opt(`${block.name}-team-${build.team.name}`) ?? teamRegion;
      }
      if (region2 === teamRegion) Draw.color(build.team.color);
      Draw.rect(region2, build.x, build.y);
      Draw.color();
    }
  }
}

// install the post-landing thruster hook (renderer queues it at Layer.block).
//
// W18-A14/W19-A0 TDZ FIX: the W15-F1 registration scheduled
// `renderer.landedThrusterDraw = drawLandedThrusters` from a queueMicrotask
// at module scope. Microtasks drain BETWEEN bundler chunk-script evaluations,
// so whenever launchanim's chunk evaluates before graphics/renderer.ts's chunk
// body assigns `export const renderer`, the callback hits the binding mid-TDZ
// and kills the boot — `ReferenceError: Cannot access 'renderer' before
// initialization` (reproduced live in W18-A14 R8). The W18-A14 fix routed the
// registration through the behavior-bridge var-hoisted registry + a
// renderer.ts draw()-time pull; renderer.ts is frozen this wave (W19-A1 owns
// graphics/**), so the registration is instead deferred to the two RUNTIME
// cutscene entry points — the Trigger.newGame listener above and
// beginLaunchSequence below — by which time the entire module graph has
// settled (a game can only start after the app booted to the menu).
// Behavior-identical: drawLandedThrusters only draws cores with
// thrusterTime > 0 (Java CoreBlock.java L283-300), thrusterTime is set to 1
// only by CoreLaunchAnimator.endLaunch (L236-238) — i.e. at the end of a
// cutscene that only these same entry points can start — and the
// renderer.landedThrusterDraw field is never reset anywhere.
let landedThrusterHookInstalled = false;
function installLandedThrusterHook(): void {
  if (landedThrusterHookInstalled) return;
  landedThrusterHookInstalled = true;
  renderer.landedThrusterDraw = drawLandedThrusters;
}

// ===========================================================================
// LAUNCH trigger — Java PlanetDialog.playSelected L1390-1436
// ===========================================================================

/**
 * The launch cutscene path of PlanetDialog.playSelected (Java L1418-1436):
 * hide the planet UI, wait 5 ticks, play the launch cutscene from the
 * player's core, then load the destination sector launchDuration()-8 ticks
 * later (the loading screen is covered by the fade-to-black at that point).
 *
 * `next` = control.playSector(from, sector) — the port's sector-load callback
 * (dialogs-campaign launchSector's startGame call; report patch wires it).
 *
 * Java L1390-1396: core == null || skipcoreanimation → "just... go there".
 */
export function beginLaunchSequence(next: () => void): void {
  // W18-A14/W19-A0: install the post-landing thruster hook at RUNTIME (see
  // installLandedThrusterHook above — module-scope registration was a
  // renderer TDZ boot-killer). Second cutscene entry point (the LAUNCH side
  // also sets thrusterTime via endLaunch when the cutscene winds down).
  installLandedThrusterHook();

  // Java playSector → WorldReloader.begin() → logic.reset() → Time.clear()
  // (Control.java L435-440 + Logic.reset): pending game-time tasks of the OLD
  // world (prebuildBase fly-ins, delayed effects) are dropped when the
  // destination sector starts loading.
  const go = () => {
    Time.clear();
    next();
  };

  const core = state.rules.defaultTeam.core() as unknown as Building | null;
  if (core === null || (Core.settings !== null && Core.settings.getBool('skipcoreanimation'))) {
    go();
    return;
  }

  // Java L1418-1420: hide(); Time.runTask(5f, ...)
  Time.runTask(5, () => {
    // Java L1423-1426: doLaunch = () -> { renderer.showLaunch(core);
    //   Time.runTask(core.launchDuration() - 8f, () -> control.playSector(from, sector)); }
    const animator = new CoreLaunchAnimator(core);
    renderer.showLaunch(animator);
    Time.runTask(launchDurationOf(core) - 8, go);
  });
}

/**
 * unitrenderer.ts — unit + bullet drawing (port of the draw pieces of
 * mindustry.type.UnitType.draw / Weapon.draw / UnitEngine.draw and the
 * mindustry.entities.bullet.* draw methods).
 *
 * Java references (v159.7 @ c9686eb5):
 *   mindustry/core/src/mindustry/type/UnitType.java     (draw/drawShadow/drawSoftShadow/
 *     drawOutline/drawBody/drawCell/drawEngines/drawWeapons/applyColor/cellColor/drawShield)
 *   mindustry/core/src/mindustry/type/Weapon.java        (draw + load regions)
 *   mindustry/core/src/mindustry/entities/comp/BulletComp.java (draw)
 *   mindustry/core/src/mindustry/entities/bullet/{BasicBulletType,LaserBulletType,
 *     SapBulletType,ShrapnelBulletType}.java
 *
 * There is no UnitRenderer.java in v159.7 — Mindustry renders units through
 * `UnitComp.draw() → type.draw(unit)` with DrawPart-based rendering. This port
 * implements the equivalent fixed-function subset (Java v6-style unit draw):
 * shadow → soft shadow → outline → body → cell (team color) → engines →
 * weapons (region + recoil + heat) → items → health bar.
 *
 * Pass order (renderer.draw):
 *   drawUnder()   — unit shadows (Layer.darkness-1 per-unit, Java Draw.z(z-1))
 *   drawGround()  — grounded units at Layer.groundUnit, y-sorted (painter)
 *   drawBullets() — bullets at Layer.bullet (after ground units, before effects)
 *   drawFlying()  — flying units at Layer.flyingUnit (after effects, Java 115)
 *
 * Deviations (documented in the work report):
 *  - unit shadow region: Java generates `<name>-shadow` sprites at boot into a
 *    MultiPacker; the release atlas has none, so the `circle-shadow` region
 *    scaled to hitSize is used (visually equivalent soft blob).
 *  - legs/treads/payloads/mech swaying are not ported (the leg simulation is
 *    not part of the entities wave) — legged/tank units draw body+cell only.
 *  - DrawParts (RegionPart/FlarePart/HoverPart/ShapePart) ARE ported — see
 *    graphics/drawparts.ts; the weapon under/over passes (Weapon.java L232-281)
 *    and the unit parts pass (UnitType.java L1558-1576) live in drawWeapon/
 *    drawUnit below. RegionPart heat glows queue into drawparts' deferred
 *    z-queue (Java's globally z-sorted batch) and flush at pass end.
 *  - effects.ts Drawf is reused for shadows/triangles/lights (no-op lights).
 */
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Core } from '@/game/core';
import type { AtlasRegion } from '@/game/arc/graphics/region';
import { Color } from '@/game/arc/graphics/color';
import { Mathf, Vec2 } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Log } from '@/game/arc/util/struct';
import { Groups } from '../entities/groups';
import type { Unit } from '../entities/unit';
// W17-R3 cross-task (orchestrator-applied): mech body sway — Java UnitType.java
// L1499-1509/L1597-1599 unit.trns(legOffset) around the body draw.
import { isMechUnit, mechSwayOffset } from '../entities/legs';
// W17-A6: BuildPlanView — the BuilderComp plan view consumed by the beam pass.
import type { BuildPlanView } from '../entities/unit';
import type { Bullet } from '../entities/bullets';
import {
  BasicBulletType,
  ContinuousLaserBulletType,
  Damage,
  LaserBulletType,
  SapBulletType,
  ShrapnelBulletType,
} from '../entities/bullets';
import type { BulletType } from '../entities/bullets';
import type { UnitType, Weapon, WeaponMount, UnitEngine } from '../content/units';
// W17-A6: BuildWeapon instanceof (Java type/weapons/BuildWeapon.java — the
// build beam of drawBuildBeam=false core units originates at its muzzle).
// Runtime import adds no cycle: content/units' graph never reaches this file.
import { BuildWeapon } from '../content/units';
import { Drawf } from '../entities/effects';
// graphics/drawf.ts is the canonical Drawf port (flameFront); the effects.ts
// Drawf above is the legacy minimal subset (tri/light) still used by the
// other bullet draw methods.
import { Drawf as GfxDrawf } from './drawf';
import { Vars } from '../core/vars';
import { state } from '../core/state'; // W17-A6: buildBeam range gate (BuilderComp L328)
import { Pal } from '../entities/effects'; // W17-A6: drawBuildingBeam L365 colors
import { Layer, randomSeedMax } from './layer';
import { partParams, flushHeatGlows } from './drawparts';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Angles.trnsx(angle, x, y) — rotate a point (CCW math degrees).
 *  With a single length argument this is trnsx(angle, len) = len·cos(angle). */
function rotPointX(angle: number, x: number, y = 0): number {
  return x * Mathf.cosDeg(angle) - y * Mathf.sinDeg(angle);
}

/** Angles.trnsy(angle, x, y). */
function rotPointY(angle: number, x: number, y = 0): number {
  return x * Mathf.sinDeg(angle) + y * Mathf.cosDeg(angle);
}

const tmpColor = new Color();
const tmpColor2 = new Color();
// W17-R3: mech sway scratch vector (Java UnitType Tmp.v1).
const mechSwayVec = new Vec2();

/** Java UnitType.cellColor — black → team color by health (pulsing when low). */
function cellColor(unit: Unit): Color {
  const f = Mathf.clamp(unit.maxHealth > 0 ? unit.health / unit.maxHealth : 1, 0, 1);
  return tmpColor
    .set(0, 0, 0, 1)
    .lerp(unit.team.color, Mathf.clamp(f + Mathf.absin(Time.time, Math.max(f * 5, 1), 1 - f), 0, 1));
}

/** Java UnitType.applyColor — white hit flash / heal flash mix. */
function applyColor(unit: Unit): void {
  Draw.color();
  tmpColor2.set(1, 1, 1, 1);
  let mix = unit.hitTime;
  if (unit.healTime > 0) {
    tmpColor2.set(1, 1, 1, 1).lerp(unit.type.healColor, Mathf.clamp(unit.healTime - unit.hitTime));
    mix = Math.max(unit.hitTime, Mathf.clamp(unit.healTime));
  }
  Draw.mixcol(tmpColor2, Mathf.clamp(mix, 0, 1));
}

/** Java UnitType.shadowTX/TY (flying shadow offset per elevation). */
const SHADOW_TX = -12;
const SHADOW_TY = -13;
/** Java Pal.shadow. */
const PAL_SHADOW = new Color(0, 0, 0, 0.22);

// ---------------------------------------------------------------------------
// UnitRenderer implementation
// ---------------------------------------------------------------------------

class UnitRendererImpl {
  private warnedNoAtlas = false;
  private sortedUnits: Unit[] = [];

  private atlasReady(): boolean {
    if (Core.atlas === null || Draw.batch === null) {
      if (!this.warnedNoAtlas) {
        this.warnedNoAtlas = true;
        Log.warn('unitrenderer', 'no atlas bound — unit pass skipped');
      }
      return false;
    }
    return true;
  }

  // ── unit shadows (before ground units) ───────────────────────────────────

  /** Java UnitType.drawShadow (flying) / Drawf.shadow (ground soft blob). */
  drawUnder(): void {
    if (!this.atlasReady()) return;
    const atlas = Core.atlas!;
    const softShadow = atlas.opt('circle-shadow');

    for (const unit of Groups.unit.all) {
      if (!unit.added) continue; // falling wrecks (dead-but-added) render like Java
      const type = unit.type;

      // Java: the shadow draws INSIDE UnitType.draw (L1493-1495), behind the
      // `if(unit.inFogTo(player.team())) return;` gate (L1470) — fogged units
      // cast no shadow either (W14-FOG3 G4).
      if (unit.inFogTo(Vars.player.team)) continue;

      if (unit.isFlying() || type.shadowElevation > 0) {
        // Java UnitType.drawShadow: full body sprite, Pal.shadow tint,
        // offset by shadowTX/TY · elevation, at min(Layer.darkness, z-1)
        const e = Mathf.clamp(unit.elevation, type.shadowElevation < 0 ? 0.2 : type.shadowElevation, 1)
          * type.shadowElevationScl;
        const region = atlas.opt(type.name);
        if (region !== null) {
          Draw.z(Math.min(Layer.darkness, Layer.groundUnit - 1));
          Draw.color(PAL_SHADOW);
          Draw.rect(region, unit.x + SHADOW_TX * e, unit.y + SHADOW_TY * e, unit.rotation - 90);
          Draw.color();
        }
      } else if (type.drawSoftShadow) {
        if (softShadow !== null) {
          Drawf.shadow(unit.x, unit.y, Math.max(unit.hitSize, 8) * 1.1);
        }
      }
    }
    Draw.color();
  }

  // ── ground units ─────────────────────────────────────────────────────────

  /** Grounded units, y-sorted (painter's order), at Layer.groundUnit. */
  drawGround(): void {
    if (!this.atlasReady()) return;
    this.sortedUnits.length = 0;
    for (const unit of Groups.unit.all) {
      if (!unit.added || unit.isFlying()) continue; // wrecks mid-fall have elevation>=0.09 → drawn
      this.sortedUnits.push(unit);
    }
    this.sortedUnits.sort((a, b) => a.y - b.y || a.id - b.id);
    for (const unit of this.sortedUnits) {
      this.drawUnit(unit);
    }
    // RegionPart heat glows queue at z+heatLayerOffset — Java's sorted batch
    // draws them above every same-layer body; flush keeps that order
    // (before bullets/effects, which sit above groundUnit+1 in Layer.java).
    flushHeatGlows();
  }

  // ── flying units (after effects; Java Layer.flyingUnit) ──────────────────

  /** Flying units at Layer.flyingUnit, y-sorted. */
  drawFlying(): void {
    if (!this.atlasReady()) return;
    this.sortedUnits.length = 0;
    for (const unit of Groups.unit.all) {
      if (!unit.added || !unit.isFlying()) continue;
      this.sortedUnits.push(unit);
    }
    this.sortedUnits.sort((a, b) => a.y - b.y || a.id - b.id);
    for (const unit of this.sortedUnits) {
      Draw.z(Layer.flyingUnit);
      this.drawUnit(unit);
    }
    // heat glows at flyingUnit+1 sort above all flying bodies (Java L146).
    flushHeatGlows();
  }

  // ── the unit draw itself (UnitType.draw subset) ──────────────────────────

  private drawUnit(unit: Unit): void {
    const atlas = Core.atlas!;
    const type = unit.type;
    // W17-R3: module-level scratch for the mech sway offset (Java Tmp.v1).
    
    // Java: UnitType.java L1469-1471 — `if(unit.inFogTo(Vars.player.team()))
    // return;` units in fog are NOT drawn at all (no wasVisible stickiness
    // like buildings — units move; W14-FOG3 G4). With the fog rule off
    // inFogTo is false, so behavior is unchanged (Ground Zero).
    if (unit.inFogTo(Vars.player.team)) return;

    // Java: z = groundLayer + clamp(hitSize/4000, 0, 0.01) (ground) or flyingLayer
    const z = unit.isFlying()
      ? (type.flyingLayer > 0 ? type.flyingLayer : Layer.flyingUnit)
      : type.groundLayer + Mathf.clamp(type.hitSize / 4000, 0, 0.01);
    Draw.z(z);

    // soft body shadow directly under the unit (Java drawSoftShadow at z-0.01):
    // region picked by shape/size, size = max(region dims)·scl·softShadowScl·1.6
    if (type.drawSoftShadow) {
      const bodyRegion = atlas.opt(type.name);
      const shadowRegion = type.squareShape
        ? atlas.opt('square-shadow')
        : (type.hitSize <= 10 ? atlas.opt('particle') : atlas.opt('circle-shadow'));
      if (bodyRegion !== null && shadowRegion !== null) {
        Draw.z(Math.min(z - 0.01, Layer.bullet - 1));
        Draw.color(0, 0, 0, 0.4);
        const size = Math.max(bodyRegion.width, bodyRegion.height) * Draw.scl * type.softShadowScl * 1.6;
        Draw.rect(shadowRegion, unit.x, unit.y, size, size, unit.rotation - 90);
        Draw.color();
        Draw.z(z);
      }
    }

    // outline under the body (Java drawOutline, z-0.02 handled by order)
    // W17-R3: mech body sway — Java UnitType.java L1499-1509 applies the leg
    // offset (unit.trns(legOffset)) to EVERYTHING drawn for the unit body.
    const mechSway = isMechUnit(type);
    if (mechSway) {
      mechSwayOffset(unit, mechSwayVec);
      unit.x += mechSwayVec.x;
      unit.y += mechSwayVec.y;
    }
    const outline = atlas.opt(`${type.name}-outline`);
    if (outline !== null) {
      applyColor(unit);
      Draw.colorLerp(Draw.getColor(), type.outlineColor, 1);
      Draw.rect(outline, unit.x, unit.y, unit.rotation - 90);
      Draw.reset();
    }

    // outlines of NON-top weapons, under the body (Java drawWeaponOutlines,
    // UnitType.java L1537 — alpha/beta/gamma's small-*-weapon are top=false)
    this.drawWeaponOutlines(unit, type);

    // engine flames below the body when flying (Java drawEngines)
    if (type.engines.length > 0 && (unit.isFlying() || !type.useEngineElevation)) {
      this.drawEngines(unit, type);
    }

    // body (Java drawBody)
    applyColor(unit);
    const body = atlas.opt(type.name);
    if (body !== null) {
      Draw.rect(body, unit.x, unit.y, unit.rotation - 90);
    }

    // cell — team color (Java drawCell; '<name>-cell' falls back to 'power-cell')
    if (type.drawCell) {
      const cell = atlas.opt(`${type.name}-cell`) ?? atlas.opt('power-cell');
      if (cell !== null) {
        applyColor(unit);
        Draw.color(cellColor(unit));
        Draw.rect(cell, unit.x, unit.y, unit.rotation - 90);
        Draw.reset();
      }
    }

    // weapons (Java drawWeapons — after body)
    this.drawWeapons(unit, type);

    // carried item (Java drawItems)
    if (type.drawItems && unit.stack.amount > 0 && unit.stack.item !== null) {
      const itemRegion = atlas.opt(unit.stack.item.name);
      if (itemRegion !== null) {
        const backX = unit.x + rotPointX(unit.rotation + 180, type.itemOffsetY);
        const backY = unit.y + rotPointY(unit.rotation + 180, type.itemOffsetY);
        Draw.color();
        Draw.rect(itemRegion, backX, backY, 5, 5);
      }
    }

    // shield bubble (Java drawShield, UnitType.java L1641-1648)
    if (unit.shieldAlpha > 0 && type.drawShields) {
      const radius = unit.hitSize * 1.3;
      tmpColor2.setc(type.shieldColor ?? unit.team.color)
        .lerp(Color.white, Mathf.clamp(unit.hitTime / 2))
        .aof(0.7 * Mathf.clamp(unit.shieldAlpha, 0, 1));
      Fill.light(unit.x, unit.y, Lines.circleVertices(radius), radius, Color.clear, tmpColor2);
      Draw.color();
    }

    // unit-level DrawParts (Java UnitType.draw L1558-1576 — after shields,
    // before abilities; each part reads mount[weaponIndex] progress)
    if (type.parts.length > 0) {
      for (const part of type.parts) {
        const mount = unit.mounts.length > part.weaponIndex ? unit.mounts[part.weaponIndex] : null;
        if (mount != null) {
          const mountRecoil = Number.isFinite(mount.recoil) ? mount.recoil : 0;
          partParams.set(mount.warmup, mount.reload / mount.weapon.reload, mount.smoothReload,
            mount.heat, mountRecoil, mount.charge, unit.x, unit.y, unit.rotation);
        } else {
          partParams.set(0, 0, 0, 0, 0, 0, unit.x, unit.y, unit.rotation);
        }

        // Java: unit instanceof Scaled → params.life = fin() (missiles)
        if (type.isMissile && unit.lifetime > 0) {
          partParams.life = unit.time / unit.lifetime;
        }

        applyColor(unit);
        part.loadOnce(type.name);
        part.draw(partParams);
      }
    }

    // NOTE: no world-space health bar — Java UnitType.draw has none; unit
    // health bars exist only in the hover/selection display TABLE (UnitComp
    // .display → type.display, a scene UI element, not a world draw).

    // W17-R3: restore the mech sway offset (Java UnitType.java L1597-1599).
    if (mechSway) {
      unit.x -= mechSwayVec.x;
      unit.y -= mechSwayVec.y;
    }

    Draw.reset();
    Draw.mixcol(null);
  }

  /** Java UnitType.UnitEngine.draw — thruster circles with pulsing radius. */
  private drawEngines(unit: Unit, type: UnitType): void {
    const scale = type.useEngineElevation ? unit.elevation : 1;
    if (scale <= 0.0001) return;
    const rot = unit.rotation - 90;
    const color = type.engineColor ?? unit.team.color;

    for (const engine of type.engines) {
      const ex = rotPointX(rot, engine.x, engine.y);
      const ey = rotPointY(rot, engine.x, engine.y);
      const rad = (engine.radius + Mathf.absin(Time.time, 2, engine.radius / 4)) * scale;

      Draw.color(color);
      Fill.circle(unit.x + ex, unit.y + ey, rad);
      Draw.color(type.engineColorInner);
      Fill.circle(
        unit.x + ex - rotPointX(rot + engine.rotation, rad / 4),
        unit.y + ey - rotPointY(rot + engine.rotation, rad / 4),
        rad / 2,
      );
    }
    Draw.color();
  }

  /** Shared weapon mount position (Java Weapon.draw() L217-222):
   *   rotation = unit.rotation - 90,
   *   realRecoil = pow(mount.recoil, recoilPow) * recoil,
   *   weaponRotation = rotation + (rotate ? mount.rotation : baseRotation),
   *   wx/wy = unit.x/y + trns(rotation, x, y) + trns(weaponRotation, 0, -realRecoil).
   *  NaN guards (see drawWeapon comment): recoil falls back to 0, rotation to
   *  the weapon's base rotation — the values Java starts every mount at. */
  private weaponPos(unit: Unit, weapon: Weapon, mount: WeaponMount): {
    x: number; y: number; weaponRotation: number;
  } {
    const mountRecoil = Number.isFinite(mount.recoil) ? mount.recoil : 0;
    const mountRotation = Number.isFinite(mount.rotation) ? mount.rotation : weapon.baseRotation;

    const rotation = unit.rotation - 90;
    const realRecoil = Math.pow(mountRecoil, weapon.recoilPow) * weapon.recoil;
    const weaponRotation = rotation + (weapon.rotate ? mountRotation : weapon.baseRotation);
    return {
      x: unit.x + rotPointX(rotation, weapon.x, weapon.y)
        + rotPointX(weaponRotation, 0, -realRecoil),
      y: unit.y + rotPointY(rotation, weapon.x, weapon.y)
        + rotPointY(weaponRotation, 0, -realRecoil),
      weaponRotation,
    };
  }

  /** Java Weapon.drawOutline — '<name>-outline' region at the mount position.
   *  Called for NON-top weapons by drawWeaponOutlines (under the body) and for
   *  top weapons inside drawWeapon (Weapon.java L228-230 + L269-283). */
  private drawWeaponOutlineRegion(
    unit: Unit, weapon: Weapon, mount: WeaponMount, outline: AtlasRegion,
  ): void {
    const p = this.weaponPos(unit, weapon, mount);
    const prevXscl = Draw.xscl;
    if (weapon.flipSprite) Draw.xscl = -Draw.xscl;
    Draw.rect(outline, p.x, p.y, p.weaponRotation);
    Draw.xscl = prevXscl;
  }

  /** Java UnitType.drawWeaponOutlines (UnitType.java L1742-1759) — outline
   *  pass for weapons with top=false, run BEFORE engines/body so the body
   *  covers their inner half (applyColor + applyOutlineColor + per-weapon
   *  layerOffset, then Draw.reset()). */
  private drawWeaponOutlines(unit: Unit, type: UnitType): void {
    const atlas = Core.atlas!;
    let any = false;
    for (const mount of unit.mounts) {
      if (!mount.weapon.top && atlas.opt(`${mount.weapon.name}-outline`) !== null) {
        any = true;
        break;
      }
    }
    if (!any) return;

    applyColor(unit);
    // Java applyOutlineColor: colorLerp(Draw.getColor(), outlineColor, 1)
    Draw.colorLerp(Draw.getColor(), type.outlineColor, 1);

    for (const mount of unit.mounts) {
      const weapon = mount.weapon;
      if (weapon.top) continue;
      const outline = atlas.opt(`${weapon.name}-outline`);
      if (outline === null) continue;

      const z = Draw.z();
      Draw.z(z + (weapon.layerOffset ?? 0));
      this.drawWeaponOutlineRegion(unit, weapon, mount, outline);
      Draw.z(z);
    }
    Draw.reset();
  }

  /** Java Weapon.draw (region + cell + heat, recoil applied, weapon DrawParts
   *  under L232-244 / over L271-281). mount.recoil/mount.rotation NaN guards
   *  kept as legacy safety (the root cause — approachDelta without delta — was
   *  fixed in arc/util/math.ts; see W8-D2 cross-task #2). */
  private drawWeapon(unit: Unit, type: UnitType, mount: WeaponMount): void {
    const atlas = Core.atlas!;
    const weapon: Weapon = mount.weapon;

    const z = Draw.z();
    Draw.z(z + (weapon.layerOffset ?? 0));

    const pos = this.weaponPos(unit, weapon, mount);
    const wx = pos.x;
    const wy = pos.y;
    const weaponRotation = pos.weaponRotation;

    if (weapon.shadow > 0) {
      Drawf.shadow(wx, wy, weapon.shadow);
    }

    // outline under top weapons
    const outline = atlas.opt(`${weapon.name}-outline`);
    if (weapon.top && outline !== null) {
      applyColor(unit);
      Draw.colorLerp(Draw.getColor(), type.outlineColor, 1);
      Draw.rect(outline, wx, wy, weaponRotation);
      Draw.reset();
    }

    // UNDER weapon parts (Java Weapon.draw L232-244) — drawn before the sprite
    if (weapon.parts.length > 0) {
      const mountRecoil = Number.isFinite(mount.recoil) ? mount.recoil : 0;
      partParams.set(mount.warmup, mount.reload / weapon.reload, mount.smoothReload,
        mount.heat, mountRecoil, mount.charge, wx, wy, weaponRotation + 90);
      partParams.sideMultiplier = weapon.flipSprite ? -1 : 1;

      for (const part of weapon.parts) {
        partParams.setRecoil(part.recoilIndex >= 0 && mount.recoils != null
          ? mount.recoils[part.recoilIndex] : mountRecoil);
        if (part.under) {
          applyColor(unit);
          part.loadOnce(weapon.name);
          part.draw(partParams);
        }
      }
    }

    // mirrored weapons flip the sprite (Java Draw.xscl *= -sign(flipSprite))
    const prevXscl = Draw.xscl;
    if (weapon.flipSprite) Draw.xscl = -Draw.xscl;

    applyColor(unit);
    const region = atlas.opt(weapon.name);
    if (region !== null) {
      Draw.rect(region, wx, wy, weaponRotation);
    }

    // weapon cell (team color)
    const cellRegion = atlas.opt(`${weapon.name}-cell`);
    if (cellRegion !== null) {
      Draw.color(cellColor(unit));
      Draw.rect(cellRegion, wx, wy, weaponRotation);
      Draw.color();
    }

    // heat glow — Java Weapon.draw L261-266 draws the heat region with
    // Draw.blend(Blending.additive) = (SRC_ALPHA, ONE, ONE, ONE_MINUS_SRC_ALPHA)
    // (arc Blending.java L8), then restores normal blending.
    const heatRegion = atlas.opt(`${weapon.name}-heat`);
    if (heatRegion !== null && mount.heat > 0) {
      Draw.color(weapon.heatColor, Mathf.clamp(mount.heat, 0, 1));
      Draw.batch!.setBlendFunc(0x0302, 0x0001, 0x0001, 0x0303);
      Draw.rect(heatRegion, wx, wy, weaponRotation);
      Draw.batch!.blend();
      Draw.color();
    }

    Draw.xscl = prevXscl;

    // OVER weapon parts (Java Weapon.draw L271-281) — after the sprite + heat
    if (weapon.parts.length > 0) {
      for (const part of weapon.parts) {
        partParams.setRecoil(part.recoilIndex >= 0 && mount.recoils != null
          ? mount.recoils[part.recoilIndex] : (Number.isFinite(mount.recoil) ? mount.recoil : 0));
        if (!part.under) {
          applyColor(unit);
          part.loadOnce(weapon.name);
          part.draw(partParams);
        }
      }
    }

    // Java Weapon.draw L283: Draw.xscl = 1f
    Draw.xscl = 1;
    Draw.z(z);
  }

  /** Java UnitType.drawWeapons. */
  private drawWeapons(unit: Unit, type: UnitType): void {
    applyColor(unit);
    for (const mount of unit.mounts) {
      this.drawWeapon(unit, type, mount);
    }
    Draw.reset();
  }

  // ── W17-A6: build beams (Java UnitType.draw L1473 → BuilderComp.drawBuilding) ──

  /**
   * Java UnitType.draw L1473-1475: `if(buildSpeed > 0f) unit.drawBuilding();`
   * — every builder unit draws its build beam inside its own draw call.
   * Java's z-sorted batch places the beam at Layer.buildBeam (122), ABOVE
   * overlayUI (120) and every flying unit (115); this port's batch is
   * pass-ordered, so the whole pass runs from renderer.ts after the overlay
   * callbacks and before the z-queue flush (same layering intent). The
   * mining beam (Layer.flyingUnit+0.1) stays in the input handler's overlay
   * pass — the established pass-ordered deviation (inputhandler L4171-4184).
   */
  drawBuildBeams(): void {
    if (!this.atlasReady()) return;
    for (const unit of Groups.unit.all) {
      if (!unit.added || unit.dead) continue;
      // Java L1470: fogged units draw nothing (drawBuilding included).
      if (unit.inFogTo(Vars.player.team)) continue;
      // Java L1473: buildSpeed > 0f gate.
      if (unit.type.buildSpeed <= 0) continue;
      this.drawBuilding(unit);
    }
    Draw.reset();
  }

  /** Java BuilderComp.drawBuilding (L317-347). */
  private drawBuilding(unit: Unit): void {
    // Java L319-320: nothing to draw while inactive with no last plan.
    const active = unit.activelyBuilding();
    if (!active && unit.lastActiveBuild == null) return;

    // Java L324: plan = active ? buildPlan() : lastActive.
    const plan = active ? unit.buildPlan() : unit.lastActiveBuild;
    if (plan == null) return;

    // Java L325/L328 + L356/L358: `Tile tile = plan.tile(); if(tile == null
    // || !within(plan, ...buildRange)) return;` — infinite/editor are always
    // in range (Java passes Float.MAX_VALUE).
    if (!unit.buildPlanTileValid(plan)) return;
    const range = state.isEditor || state.rules.infiniteResources
      ? Number.POSITIVE_INFINITY : unit.type.buildRange;
    if (!unit.within(plan.drawx, plan.drawy, range)) return;

    // (Java L333-338 re-draws remote players' plans — no multiplayer units.)

    if (unit.type.drawBuildBeam) {
      // Java L340-345: focusLen = buildBeamOffset + absin(time, 3f, 0.6f);
      // px/py = unit pos + trns(rotation, focusLen).
      const focusLen = unit.type.buildBeamOffset + Mathf.absin(Time.time, 3, 0.6);
      const px = unit.x + rotPointX(unit.rotation, focusLen);
      const py = unit.y + rotPointY(unit.rotation, focusLen);
      this.drawBuildingBeam(unit, px, py, plan, active);
    } else {
      // Java BuildWeapon.draw (type/weapons/BuildWeapon.java L48-65): when the
      // type disables the standard beam (incite, UnitTypes.java L4473), the
      // beam originates at the build weapon's muzzle instead — while
      // activelyBuilding. Muzzle: weapon pos + trns(weaponRotation, shootX,
      // shootY) (Java wx/wy + px/py).
      if (!active) return;
      for (const mount of unit.mounts) {
        if (!(mount.weapon instanceof BuildWeapon)) continue;
        const pos = this.weaponPos(unit, mount.weapon, mount);
        const px = pos.x + rotPointX(pos.weaponRotation, mount.weapon.shootX, mount.weapon.shootY);
        const py = pos.y + rotPointY(pos.weaponRotation, mount.weapon.shootX, mount.weapon.shootY);
        this.drawBuildingBeam(unit, px, py, plan, active);
        break;
      }
    }
  }

  /** Java BuilderComp.drawBuildingBeam (L349-380). */
  private drawBuildingBeam(unit: Unit, px: number, py: number, plan: BuildPlanView, active: boolean): void {
    // Java L362: size = breaking ? (active ? tile.block().size : lastSize)
    // : plan.block.size — the breaking size is baked into BuildPlanView.size
    // while active; lastSize carries the fade.
    const size = plan.breaking ? (active ? plan.size : unit.lastBuildSize) : plan.size;
    // Java L365: Lines.stroke(1f, plan.breaking ? Pal.remove : Pal.accent).
    const color = plan.breaking ? Pal.remove : Pal.accent;

    Lines.stroke(1, color);
    Draw.z(Layer.buildBeam); // Java L366 (tracked z-hint — the pass provides the position)

    // Java L368: Draw.alpha(buildAlpha).
    Draw.alpha(unit.buildAlpha);

    // Java L370-372: fading beam without a construction site on the tile
    // keeps a solid square at the plan position.
    if (!active && !unit.hasConstructSite(plan.x, plan.y)) {
      Fill.square(plan.drawx, plan.drawy, (size * Vars.tilesize) / 2);
    }

    // Java L374: Drawf.buildBeam(px, py, tx, ty, tilesize * size / 2f).
    GfxDrawf.buildBeam(px, py, plan.drawx, plan.drawy, (Vars.tilesize * size) / 2);

    // Java L376: Fill.square(px, py, 1.8f + absin(time, 2.2f, 1.1f),
    // rotation + 45) — the rotating focus square at the beam origin (arc
    // Fill.square 4-arg = rotated rect).
    Fill.squareRot(px, py, 1.8 + Mathf.absin(Time.time, 2.2, 1.1), unit.rotation + 45);

    Draw.reset(); // Java L378
  }

  // ── bullets ──────────────────────────────────────────────────────────────

  /** All bullets at Layer.bullet (Java BulletComp.draw → type.draw(b)). */
  drawBullets(): void {
    if (!this.atlasReady()) return;
    Draw.z(Layer.bullet);
    for (const bullet of Groups.bullet.all) {
      if (!bullet.added || bullet.dead) continue;
      this.drawBullet(bullet);
    }
    Draw.reset();
    Draw.mixcol(null);
  }

  /** BulletComp.draw dispatch. */
  private drawBullet(b: Bullet): void {
    const type = b.type as BulletType;
    if (type instanceof BasicBulletType) {
      this.drawBasicBullet(b, type);
    } else if (type instanceof LaserBulletType) {
      this.drawLaserBullet(b, type);
    } else if (type instanceof SapBulletType) {
      this.drawSapBullet(b, type);
    } else if (type instanceof ShrapnelBulletType) {
      this.drawShrapnelBullet(b, type);
    } else if (type instanceof ContinuousLaserBulletType) {
      // ContinuousLaserBulletType IS a real drawn bullet (meltdown beam) —
      // ContinuousLaserBulletType.java L44-72, not effect-driven.
      this.drawContinuousLaserBullet(b, type);
    }
    // Rail/Lightning/Fire draw through their effects; nothing here.
  }

  /** Java BasicBulletType.draw. */
  private drawBasicBullet(b: Bullet, type: BasicBulletType): void {
    const atlas = Core.atlas!;
    const shrink = type.shrinkSlope ? b.fout() * b.fout() : b.fout();
    const height = type.height * ((1 - type.shrinkY) + type.shrinkY * shrink);
    const width = type.width * ((1 - type.shrinkX) + type.shrinkX * shrink);
    const offset = -90
      + (type.spin !== 0 ? randomSeedMax(b.id, 360) + b.time * type.spin : 0)
      + type.rotationOffset;

    const mix = tmpColor.setc(type.mixColorFrom).lerp(type.mixColorTo, b.fin());
    Draw.mixcol(mix, mix.a);

    const front = atlas.opt(type.sprite);
    const back = atlas.opt(type.backSprite ?? `${type.sprite}-back`);
    if (back !== null) {
      Draw.color(type.backColor);
      Draw.rect(back, b.x, b.y, width, height, b.rotationValue() + offset);
    }
    if (front !== null) {
      Draw.color(type.frontColor);
      Draw.rect(front, b.x, b.y, width, height, b.rotationValue() + offset);
    }
    Draw.reset();
    Draw.mixcol(null);
  }

  /** Java LaserBulletType.draw (lancer beam). */
  private drawLaserBullet(b: Bullet, type: LaserBulletType): void {
    const realLength = b.fdata;
    const f = Mathf.curve(b.fin(), 0, 0.2);
    const baseLen = realLength * f;
    let cwidth = type.width;
    let compound = 1;

    Lines.stroke(cwidth * b.fout());
    Lines.lineAngle(b.x, b.y, b.rotationValue(), baseLen);
    for (const color of type.colors) {
      Draw.color(color);
      cwidth *= type.lengthFalloff;
      Lines.stroke(cwidth * b.fout());
      Lines.lineAngleCap(b.x, b.y, b.rotationValue(), baseLen, false);
      const vx = rotPointX(b.rotationValue(), baseLen);
      const vy = rotPointY(b.rotationValue(), baseLen);
      Drawf.tri(b.x + vx, b.y + vy, Lines.getStroke(), cwidth * 2 + type.width / 2, b.rotationValue());
      Fill.circle(b.x, b.y, 1 * cwidth * b.fout());
      for (const i of [-1, 1]) {
        Drawf.tri(b.x, b.y, type.sideWidth * b.fout() * cwidth, type.sideLength * compound,
          b.rotationValue() + type.sideAngle * i);
      }
      compound *= type.lengthFalloff;
    }
    Draw.reset();
  }

  /** Java SapBulletType.draw (laser region beam). */
  private drawSapBullet(b: Bullet, type: SapBulletType): void {
    const atlas = Core.atlas!;
    const data = b.data as { x: number; y: number } | null | undefined;
    if (data == null || typeof data.x !== 'number') return;
    const tx = data.x + (b.x - data.x) * b.fin();
    const ty = data.y + (b.y - data.y) * b.fin();

    Draw.color(type.color);
    const laser = atlas.opt(type.sprite);
    const laserEnd = atlas.opt(`${type.sprite}-end`);
    if (laser !== null && laserEnd !== null) {
      // Java Drawf.laser(line, edge, x, y, x2, y2, width * fout())
      const scl = 8 * (type.width * b.fout()) * Draw.scl;
      const rot = Math.atan2(ty - b.y, tx - b.x) * Mathf.degRad;
      const vx = Mathf.cosDeg(rot) * scl;
      const vy = Mathf.sinDeg(rot) * scl;
      Draw.rect(laser, (b.x + tx) / 2, (b.y + ty) / 2,
        Mathf.dst(b.x, b.y, tx, ty), type.width * b.fout() * 8, rot - 90);
      Draw.rect(laserEnd, b.x + vx, b.y + vy, scl * 2, scl * 2, rot - 90);
      Draw.rect(laserEnd, tx - vx, ty - vy, scl * 2, scl * 2, rot + 90);
    } else {
      Lines.stroke(type.width * 8 * b.fout());
      Lines.line(b.x, b.y, tx, ty);
    }
    Draw.reset();
  }

  /** Java ContinuousLaserBulletType.draw (meltdown beam) — L44-72, verbatim. */
  private drawContinuousLaserBullet(b: Bullet, type: ContinuousLaserBulletType): void {
    // Java L45: fade out over the last fadeTime ticks.
    const fout = Mathf.clamp(
      b.time > b.lifetime - type.fadeTime
        ? 1 - (b.time - (b.lifetime - type.fadeTime)) / type.fadeTime
        : 1,
    );
    const realLength = Damage.findLength(b, type.length * fout, type.laserAbsorb, type.pierceCap);
    const rot = b.rotationValue();

    for (let i = 0; i < type.colors.length; i++) {
      Draw.color(tmpColor.setc(type.colors[i]).mulFloat(1 + Mathf.absin(Time.time, 1, 0.1)));

      const colorFin = i / (type.colors.length - 1);
      const baseStroke = Mathf.lerp(type.strokeFrom, type.strokeTo, colorFin);
      const stroke = (type.width + Mathf.absin(Time.time, type.oscScl, type.oscMag)) * fout * baseStroke;
      const ellipseLenScl = Mathf.lerp(1 - i / type.colors.length, 1, type.pointyScaling);

      Lines.stroke(stroke);
      Lines.lineAngleCap(b.x, b.y, rot, Math.max(0, realLength - type.frontLength), false);

      // back ellipse
      GfxDrawf.flameFront(b.x, b.y, type.divisions, rot + 180, type.backLength, stroke / 2);

      // front ellipse (Tmp.v1.trnsExact(rot, max(0, realLength - frontLength)))
      const vx = rotPointX(rot, Math.max(0, realLength - type.frontLength));
      const vy = rotPointY(rot, Math.max(0, realLength - type.frontLength));
      GfxDrawf.flameFront(b.x + vx, b.y + vy, type.divisions, rot, type.frontLength * ellipseLenScl, stroke / 2);
    }

    // Java L70-73: Drawf.light beam (no light renderer — no-op) + Draw.reset().
    Draw.reset();
  }

  /** Java ShrapnelBulletType.draw (toxopid beam). */
  private drawShrapnelBullet(b: Bullet, type: ShrapnelBulletType): void {
    const realLength = b.fdata;
    const rot = b.rotationValue();
    Draw.colorLerp(type.fromColor, type.toColor, b.fin());
    const serrations = 3;
    const serrationSpacing = 6;
    for (let i = 0; i < Math.trunc((serrations * realLength) / type.length); i++) {
      const px = rotPointX(rot, i * serrationSpacing);
      const py = rotPointY(rot, i * serrationSpacing);
      const sl = Mathf.clamp(b.fout() - 0.5) * (10 - i * 2);
      Drawf.tri(b.x + px, b.y + py, 6, sl, rot + 90);
      Drawf.tri(b.x + px, b.y + py, 6, sl, rot - 90);
    }
    Drawf.tri(b.x, b.y, type.width * b.fout(), realLength + 4, rot);
    Drawf.tri(b.x, b.y, type.width * b.fout(), 10, rot + 180);
    Draw.reset();
  }

  // ── full pass (renderer entry) ───────────────────────────────────────────

  /** ground units → bullets (renderer interleaves Effect.render + flying). */
  draw(): void {
    this.drawGround();
    this.drawBullets();
  }

  /** convenience: everything except flying (for tests / simple embeds). */
  drawAll(): void {
    this.drawUnder();
    this.drawGround();
    this.drawBullets();
    this.drawFlying();
  }
}

/** The unit renderer singleton (mindustry has no dedicated class; the Java
 *  Renderer + UnitComp.draw chain is split into renderer.ts + this module). */
export const unitrenderer = new UnitRendererImpl();

// re-exported types for the renderer API surface
export type { Unit, Bullet, UnitType, Weapon, WeaponMount, UnitEngine, AtlasRegion };

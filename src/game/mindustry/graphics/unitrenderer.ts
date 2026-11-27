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
 *  - DrawPart arrays (RegionPart/FlarePart/etc.) are not ported.
 *  - effects.ts Drawf is reused for shadows/triangles/lights (no-op lights).
 */
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Core } from '@/game/core';
import type { AtlasRegion } from '@/game/arc/graphics/region';
import { Color } from '@/game/arc/graphics/color';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Log } from '@/game/arc/util/struct';
import { Groups } from '../entities/groups';
import type { Unit } from '../entities/unit';
import type { Bullet } from '../entities/bullets';
import {
  BasicBulletType,
  LaserBulletType,
  SapBulletType,
  ShrapnelBulletType,
} from '../entities/bullets';
import type { BulletType } from '../entities/bullets';
import type { UnitType, Weapon, WeaponMount, UnitEngine } from '../content/units';
import { Drawf } from '../entities/effects';
import { Vars } from '../core/vars';
import { Layer, randomSeedMax } from './layer';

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

  /** Java UnitType.drawShadow / drawSoftShadow for every unit. */
  drawUnder(): void {
    if (!this.atlasReady()) return;
    const atlas = Core.atlas!;
    const softShadow = atlas.opt('circle-shadow');

    for (const unit of Groups.unit.all) {
      if (!unit.isValid() || !unit.added) continue;
      const type = unit.type;

      if (unit.isFlying() || type.shadowElevation > 0) {
        // Java: shadow region offset by shadowTX/TY * elevation
        const e = Mathf.clamp(unit.elevation, type.shadowElevation < 0 ? 0.2 : type.shadowElevation, 1);
        if (softShadow !== null) {
          Draw.color(0, 0, 0, 0.4);
          const size = Math.max(unit.hitSize, 8) * 2.2 * (type.softShadowScl ?? 1);
          Draw.rect(softShadow, unit.x + 2.5 * e, unit.y - 2.5 * e, size, size);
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
      if (!unit.isValid() || !unit.added || unit.isFlying()) continue;
      this.sortedUnits.push(unit);
    }
    this.sortedUnits.sort((a, b) => a.y - b.y || a.id - b.id);
    for (const unit of this.sortedUnits) {
      this.drawUnit(unit);
    }
  }

  // ── flying units (after effects; Java Layer.flyingUnit) ──────────────────

  /** Flying units at Layer.flyingUnit, y-sorted. */
  drawFlying(): void {
    if (!this.atlasReady()) return;
    this.sortedUnits.length = 0;
    for (const unit of Groups.unit.all) {
      if (!unit.isValid() || !unit.added || !unit.isFlying()) continue;
      this.sortedUnits.push(unit);
    }
    this.sortedUnits.sort((a, b) => a.y - b.y || a.id - b.id);
    for (const unit of this.sortedUnits) {
      Draw.z(Layer.flyingUnit);
      this.drawUnit(unit);
    }
  }

  // ── the unit draw itself (UnitType.draw subset) ──────────────────────────

  private drawUnit(unit: Unit): void {
    const atlas = Core.atlas!;
    const type = unit.type;

    // Java: z = groundLayer + clamp(hitSize/4000, 0, 0.01) (ground) or flyingLayer
    const z = unit.isFlying()
      ? (type.flyingLayer > 0 ? type.flyingLayer : Layer.flyingUnit)
      : type.groundLayer + Mathf.clamp(type.hitSize / 4000, 0, 0.01);
    Draw.z(z);

    // soft body shadow directly under the unit (Java drawSoftShadow at z-0.01)
    const softShadow = atlas.opt('circle-shadow');
    if (type.drawSoftShadow && softShadow !== null) {
      Draw.z(Math.min(z - 0.01, Layer.bullet - 1));
      Draw.color(0, 0, 0, 0.4);
      const size = Math.max(type.hitSize, 8) * 2.2 * (type.softShadowScl ?? 1);
      Draw.rect(softShadow, unit.x, unit.y, size, size);
      Draw.color();
      Draw.z(z);
    }

    // outline under the body (Java drawOutline, z-0.02 handled by order)
    const outline = atlas.opt(`${type.name}-outline`);
    if (outline !== null) {
      applyColor(unit);
      Draw.colorLerp(Draw.getColor(), type.outlineColor, 1);
      Draw.rect(outline, unit.x, unit.y, unit.rotation - 90);
      Draw.reset();
    }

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

    // cell — team color (Java drawCell)
    if (type.drawCell) {
      const cell = atlas.opt(`${type.name}-cell`);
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

    // shield bubble (Java drawShield)
    if (unit.shieldAlpha > 0 && type.drawShields) {
      const radius = unit.hitSize * 1.3;
      tmpColor2.setc(type.shieldColor ?? unit.team.color)
        .lerp(Color.white, Mathf.clamp(unit.hitTime / 2))
        .aof(0.7 * Mathf.clamp(unit.shieldAlpha, 0, 1));
      Fill.light(unit.x, unit.y, Lines.circleVertices(radius), radius, Color.clear, tmpColor2);
      Draw.color();
    }

    // damage bar (Java BarManager — simplified single bar)
    if (unit.damaged() && !unit.dead) {
      this.drawHealthBar(unit);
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

  /** Java Weapon.draw (region + cell + heat, recoil applied). */
  private drawWeapon(unit: Unit, type: UnitType, mount: WeaponMount): void {
    const atlas = Core.atlas!;
    const weapon: Weapon = mount.weapon;

    const z = Draw.z();
    Draw.z(z + (weapon.layerOffset ?? 0));

    const rotation = unit.rotation - 90;
    const realRecoil = Math.pow(mount.recoil, weapon.recoilPow) * weapon.recoil;
    const weaponRotation = rotation + (weapon.rotate ? mount.rotation : weapon.baseRotation);
    const wx = unit.x + rotPointX(rotation, weapon.x, weapon.y)
      + rotPointX(weaponRotation, 0, -realRecoil);
    const wy = unit.y + rotPointY(rotation, weapon.x, weapon.y)
      + rotPointY(weaponRotation, 0, -realRecoil);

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

    // heat glow (additive)
    const heatRegion = atlas.opt(`${weapon.name}-heat`);
    if (heatRegion !== null && mount.heat > 0) {
      Draw.color(weapon.heatColor, Mathf.clamp(mount.heat, 0, 1));
      Draw.rect(heatRegion, wx, wy, weaponRotation);
      Draw.color();
    }

    Draw.xscl = prevXscl;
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

  /** Java BarManager unit bar (health, red → green when healing). */
  private drawHealthBar(unit: Unit): void {
    const f = Mathf.clamp(unit.maxHealth > 0 ? unit.health / unit.maxHealth : 1, 0, 1);
    const width = Math.max(unit.hitSize * 2, 12);
    const y = unit.y + unit.hitSize + 3;

    Draw.z(Layer.overlayUI + 1);
    Draw.color(0, 0, 0, 0.6);
    Fill.crect(unit.x - width / 2 - 1, y - 1, width + 2, 4);
    Draw.color(unit.healTime > 0 ? Color.green : Color.scarlet);
    Fill.crect(unit.x - width / 2, y, width * f, 2);
    Draw.color();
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
    }
    // ContinuousLaser/Rail/Lightning/Fire draw through their effects; nothing here.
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

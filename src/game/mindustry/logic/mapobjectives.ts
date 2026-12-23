/**
 * mapobjectives.ts — port of mindustry.game.MapObjectives + MapMarkers
 * (v159.7): the in-map objective state machine that drives the campaign
 * sector tutorials (The Onset's onboarding, Ground Zero's gz.* hints) and
 * pairs with world processors through `state.rules.objectiveFlags`
 * (getflag/setflag) and `setrule mapArea` progressions.
 *
 * SOURCES:
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/game/MapObjectives.java
 *     — MapObjectives executor (update/eachRunning/done), 13 objective types,
 *       7 marker types, fetchText (@key → bundle + UI.formatIcons),
 *       lookupRegion (L1392-1413), TextureHolder (L1431-1457).
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/game/MapMarkers.java
 *     — id→marker store for processor-created markers (Java state.markers).
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/io/JsonIO.java
 *     L289-347 — the MapObjectives JSON serializer this parser mirrors
 *     (class tags + `parents` index arrays + `editorPos` packing).
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/entities/comp/
 *     WorldLabelComp.java L88-135 — WorldLabel.drawAt (marker label text).
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/core/NetClient.java
 *     L452-462 — Call.setObjectives/clearObjectives/completeObjective.
 *
 * DESIGN (port):
 *   The rules JSON stays the single serialization source —
 *   `state.rules.objectives` keeps its raw JsonValue[] (byte-exact save
 *   round-trip), and `objectivesRuntime.sync()` (re)builds the runtime
 *   objects whenever that array reference changes (map load / save load /
 *   reset — GameRules.fromJson always produces a fresh array). Runtime
 *   state is written BACK into the raw JSON at save time
 *   (writebackObjectives, registered via state.setObjectivesWriteSync):
 *   arc Json.writeFields serializes every non-transient field — including
 *   the private `completed` and Timer's `countup` — but skips values equal
 *   to a fresh instance's defaults, so an untouched map round-trips
 *   byte-exact while a mid-tutorial save persists progress exactly like
 *   Java (keys re-inserted at their Java declaration-order positions).
 *
 *   Marker drawing is registered from ui/dialogs-messages.ts through
 *   renderer.drawOverlays (Layer.overlayUI), mirroring Java Renderer.java
 *   L385-400. `control.input.selectedUnits` (CommandModeObjective) is
 *   injected via setSelectedUnitsProvider to keep this module out of the
 *   inputhandler import cycle.
 */
import Core from '@/game/core';
import { Align, GlyphLayout } from '@/game/arc/graphics/font';
import type { Font } from '@/game/arc/graphics/font';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Layer } from '@/game/mindustry/graphics/layer';
import { Scl } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { state, setObjectivesWriteSync, type GameRules, type JsonValue } from '@/game/mindustry/core/state';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { UnlockableContent } from '@/game/mindustry/core/content';
import { bundle } from '@/game/mindustry/core/bundles';
import { Team } from '@/game/mindustry/core/teams';
import { contentUnlocked } from '@/game/mindustry/game/research';
import { world } from '@/game/mindustry/world/world';
import { getUnicodeStr, formatIcons } from '@/game/mindustry/ui/icons';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { Interp } from '@/game/mindustry/entities/effects';
import type { Item } from '@/game/mindustry/type/types';
import type { UnitType } from '@/game/mindustry/content/units';
import type { Block } from '@/game/mindustry/world/block';
import type { LMarkerControlE } from '@/game/mindustry/logic/logic';
import { LMarkerControl, colorFromDouble } from '@/game/mindustry/logic/logic';
import { Vars } from '@/game/mindustry/core/vars';

/** Java Vars.mobile — runtime read (MapObjectives.java L785-791 reads the
 *  live static via `import static mindustry.Vars.*`; `?device=mobile` must
 *  select the ".mobile" bundle/map-locale text variants). */
function isMobile(): boolean { return Vars.mobile; }
/** Java Vars.tilesize (port: Vars.tilesize, read lazily). */
function tilesize(): number { return Vars.tilesize; }

// ===========================================================================
// bundle / text helpers
// ===========================================================================

/** UnlockableContent.emoji() = Fonts.getUnicodeStr(name) ('' when absent). */
function contentEmoji(c: UnlockableContent): string {
  return getUnicodeStr(c.name);
}

/** Block emoji by name (blocks are emoji-registered content). */
function blockEmoji(name: string): string {
  return getUnicodeStr(name);
}

// ===========================================================================
// WorldLabel (WorldLabelComp.java — flag constants + drawAt)
// ===========================================================================

/** WorldLabel flag bits (WorldLabelComp.java L22-27). */
export const WorldLabelFlags = {
  background: 1 << 0,
  outline: 1 << 1,
  alignLeft: 1 << 2,
  alignRight: 1 << 3,
  autoscale: 1 << 4,
} as const;

/**
 * Port CSS-space → Java physical-space factor (mobile dpr; 1 on desktop —
 * arc Scl.java L29 ignores density there — and headless/SSR). Same source
 * as font.ts rasterScaleDpr; core/vars.ts L466-468 sets port Scl.scl =
 * JavaScl/dpr on mobile, so Java-space values = CSS-space × dprFactor().
 * Used ONLY for Vars.renderer.camerascale (a physical-space external value —
 * Java WorldLabelComp.java L103-107 `0.2f*camerascale+0.05f`); the font-metric
 * Scl term needs NO conversion (see the worldLabelDrawAt comment below).
 */
function dprFactor(): number {
  if ((globalThis as { __mindustryMobile__?: boolean }).__mindustryMobile__ !== true) return 1;
  if (typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number' && window.devicePixelRatio > 0) {
    return window.devicePixelRatio;
  }
  return 1;
}

/**
 * WorldLabel.drawAt (WorldLabelComp.java L88-135): outlined/floating label
 * in world space. Font scale `0.25f * fontSize / Scl.scl(1f)` divided by
 * the camera autoscale factor; optional translucent black background;
 * white text.
 */
export function worldLabelDrawAt(
  text: string, x: number, y: number, layer: number, flags: number,
  fontSize: number, align: number, lineAlign: number,
): void {
  if (text == null || text.length === 0) return;
  Draw.z(layer);
  const z = Draw.z();

  const font: Font | null = (flags & WorldLabelFlags.outline) !== 0
    ? (Core.fonts?.get('outline') ?? null)
    : (Core.fonts?.get('default') ?? null);
  if (font == null) return;
  const layout = new GlyphLayout();

  const ints = font.usesIntegerPositions();
  font.setUseIntegerPositions(false);
  // Numbers below are obtained by the method of guessing and comparing
  // results to regular labels (WorldLabelComp.java L103-107).
  //
  // W19-D1 (deviating from the W19-B2 F2 hand-off note on the Scl term):
  // Java `0.25f*fontSize/Scl.scl(1f)` uses the PHYSICAL-space Scl, but the
  // port's glyph metrics are already Java-physical/dpr (font.ts
  // measureMetrics L812), so the 1:1 Scl term is the port's CSS-space Scl.scl
  // (as this line already had). camerascale, however, IS an external
  // physical-space value (Java camerascale = port × dpr) and the autoscale
  // branch was missing the ×dprFactor() conversion — at dpr3 it divided by
  // 0.583 instead of Java's 1.65 (~2.8× too large). Desktop: both factors 1.
  const autoscale = (flags & WorldLabelFlags.autoscale) !== 0;
  font.setScale(0.25 * fontSize / Scl.scl / (autoscale ? 0.2 * camerascale() * dprFactor() + 0.05 : 1));
  try {
    layout.setText(font, text);

    const border = (flags & WorldLabelFlags.background) !== 0 ? 1 : 0;

    // Java Align.isBottom/isTop/isLeft/isRight checks (align defaults center).
    if ((align & Align.bottom) !== 0) {
      y += layout.height + border * 1.5;
    } else if ((align & Align.top) !== 0) {
      y -= border * 1.5;
    } else {
      y += layout.height / 2;
    }

    if ((align & Align.left) !== 0) {
      x += layout.width / 2 + border;
    } else if ((align & Align.right) !== 0) {
      x -= layout.width / 2 + border;
    }

    if ((flags & WorldLabelFlags.background) !== 0) {
      Draw.color(0, 0, 0, 0.3);
      Fill.rect(x, y - layout.height / 2, layout.width + 2, layout.height + 3);
      Draw.color();
    }

    const tx = (lineAlign & Align.left) !== 0 ? -layout.width * 0.5
      : (lineAlign & Align.right) !== 0 ? layout.width * 0.5 : 0;

    // W14-A4: world-space (y-up) text draw — Font.draw here is the port's
    // y-down UI variant and would render the label vertically mirrored
    // (upside-down glyphs/icons + reversed line order); drawWorld is the
    // arc-exact y-up emit (Java: one y-up Font.draw everywhere).
    font.drawWorld(text, x + tx, y, Color.white, lineAlign, 0);
  } finally {
    // Restore tail (WorldLabelComp.java L128-131) — MUST run even when the
    // lazy rasterizer throws mid-layout: Font.setScale is RELATIVE, so a
    // leaked scale would render every later text of this font at the wrong
    // size ("text disappears, icons stay" — W19-B2 F3; the port's render
    // loop swallows per-callback exceptions, unlike Java).
    Draw.reset();
    font.setScale(1);
    font.setUseIntegerPositions(ints);
    Draw.z(z);
  }
}

/** Vars.renderer.camerascale — resolved through the global __game hook to
 *  avoid a static renderer import inside the logic module cycle. */
let camerascaleProvider: () => number = () => 4;
export function setCamerascaleProvider(fn: () => number): void { camerascaleProvider = fn; }
function camerascale(): number {
  try { return camerascaleProvider(); } catch { return 4; }
}

// ===========================================================================
// Markers (MapObjectives.java ObjectiveMarker hierarchy)
// ===========================================================================

/** Base marker (MapObjectives.java L741-814). */
export abstract class ObjectiveMarker {
  /** Internal use only (MapMarkers array index). */
  arrayIndex = 0;
  /** Whether to display marker in the world. */
  world = true;
  /** Whether to display marker on minimap. */
  minimap = false;
  /** Whether to scale marker corresponding to the player's zoom level. */
  autoscale = false;
  /** Z-sorting layer (Layer.overlayUI default). */
  drawLayer: number = Layer.overlayUI;

  draw(_scaleFactor: number): void { /* no-op base */ }

  /** Control marker with world processor code. Ignores NaN (null) values. */
  control(type: LMarkerControlE, p1: number, _p2: number, _p3: number): void {
    if (Number.isNaN(p1)) return;
    switch (type.name) {
      case 'world': this.world = !MathfEqual(p1, 0); break;
      case 'minimap': this.minimap = !MathfEqual(p1, 0); break;
      case 'autoscale': this.autoscale = !MathfEqual(p1, 0); break;
      case 'drawLayer': this.drawLayer = p1; break;
    }
  }

  setText(_text: string, _fetch: boolean): void { /* text markers override */ }

  setTexture(_texture: unknown): void { /* texture markers override */ }

  /** Localized type name (marker.<class>.name). */
  typeName(): string {
    const className = this.constructor.name.replace('Marker', '');
    const key = `marker.${className.toLowerCase()}.name`;
    return bundle.has(key) ? bundle.get(key) : className;
  }
}

/** Java Mathf.equal(a, b) — 0.001 epsilon. */
function MathfEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= 0.001;
}

/** Java Pack.bitmask — set/clear a bit in a packed byte. */
function packBitmask(flags: number, bit: number, set: boolean): number {
  return set ? (flags | bit) : (flags & ~bit);
}

/** Marker with a world position (MapObjectives.java L817-837). */
export abstract class PosMarker extends ObjectiveMarker {
  /** Position in world coordinates. */
  pos = { x: 0, y: 0 };

  control(type: LMarkerControlE, p1: number, p2: number, p3: number): void {
    super.control(type, p1, p2, p3);
    // Java: independent NaN guards per parameter (L825-835).
    if (!Number.isNaN(p1) && type === LMarkerControl.pos) {
      this.pos.x = p1 * tilesize();
    }
    if (!Number.isNaN(p2) && type === LMarkerControl.pos) {
      this.pos.y = p2 * tilesize();
    }
  }
}

/**
 * ObjectiveMarker.fetchText (MapObjectives.java L778-802): '@key' →
 * mapLocales / bundle lookup (+ '.mobile' variants), then UI.formatIcons.
 * Map locales are not ported (no vanilla map carries any) — Core.bundle only.
 */
export function fetchMarkerText(text: string | null): string {
  if (text == null) return '';
  if (text.startsWith('@')) {
    const key = text.substring(1);
    let out: string;
    if (isMobile()) {
      out = bundle.has(`${key}.mobile`) ? bundle.get(`${key}.mobile`) : bundle.get(key);
    } else {
      out = bundle.get(key);
    }
    return formatIcons(out);
  }
  return formatIcons(text);
}

/** ShapeTextMarker (MapObjectives.java L840-948): polygon + label above it. */
export class ShapeTextMarker extends PosMarker {
  text = 'frog';
  fontSize = 1;
  textHeight = 7;
  flags: number = WorldLabelFlags.background | WorldLabelFlags.outline;
  textAlign: number = Align.center;
  lineAlign: number = Align.center;
  radius = 6;
  rotation = 0;
  sides = 4;
  color = new Color().setHex('#ffd37f');

  private fetchedText: string | null = null;

  draw(scaleFactor: number): void {
    // in case some idiot decides to make 9999999 sides and freeze the game
    const sides = Math.min(this.sides, 300);

    Draw.z(this.drawLayer);
    Lines.stroke(3 * scaleFactor, PalGray);
    Lines.poly(this.pos.x, this.pos.y, sides, (this.radius + 1) * scaleFactor, this.rotation);
    Lines.stroke(scaleFactor, this.color);
    Lines.poly(this.pos.x, this.pos.y, sides, (this.radius + 1) * scaleFactor, this.rotation);
    Draw.reset();

    if (this.fetchedText === null) {
      this.fetchedText = fetchMarkerText(this.text);
    }

    // font size cannot be 0
    if (MathfEqual(this.fontSize, 0)) return;

    worldLabelDrawAt(
      this.fetchedText, this.pos.x,
      this.pos.y + this.radius * scaleFactor + this.textHeight * scaleFactor,
      this.drawLayer, this.flags, this.fontSize * scaleFactor, this.textAlign, this.lineAlign,
    );
  }

  control(type: LMarkerControlE, p1: number, p2: number, _p3: number): void {
    super.control(type, p1, p2, _p3);
    if (!Number.isNaN(p1)) {
      switch (type.name) {
        case 'fontSize': this.fontSize = p1; break;
        case 'textHeight': this.textHeight = p1; break;
        case 'textAlign': this.textAlign = p1 | 0; break;
        case 'lineAlign': this.lineAlign = p1 | 0; break;
        case 'outline': this.flags = packBitmask(this.flags, WorldLabelFlags.outline, !MathfEqual(p1, 0)); break;
        case 'labelFlags': this.flags = packBitmask(this.flags, WorldLabelFlags.background, !MathfEqual(p1, 0)); break;
        case 'radius': this.radius = p1; break;
        case 'rotation': this.rotation = p1; break;
        case 'color': this.color = colorFromDoubleToColor(p1); break;
        case 'shape': this.sides = p1 | 0; break;
      }
    }
    if (!Number.isNaN(p2) && type.name === 'labelFlags') {
      this.flags = packBitmask(this.flags, WorldLabelFlags.outline, !MathfEqual(p2, 0));
    }
  }

  setText(text: string, fetch: boolean): void {
    this.text = text;
    this.fetchedText = fetch ? fetchMarkerText(this.text) : this.text;
  }
}

/** Java Pal.gray (mindustry.graphics.Pal — '454545'). */
const PalGray = new Color().setHex('#454545');

/** arc Color.fromDouble → port Color (packed rgba8888 in the low double bits). */
function colorFromDoubleToColor(d: number): Color {
  const c = colorFromDouble(d);
  return new Color(c.r, c.g, c.b, c.a);
}

/** PointMarker (MapObjectives.java L951-997): pulsing circle. */
export class PointMarker extends PosMarker {
  radius = 5;
  stroke = 11;
  color = new Color().setHex('#f25555');

  draw(scaleFactor: number): void {
    const rad = this.radius * tilesize() * scaleFactor;
    const fin = Interp.pow2Out((Time.globalTime / 100) % 1);

    Draw.z(this.drawLayer);
    // Java: Scl.scl((1f - fin) * stroke + 0.1f) — scl applies to the
    // STROKE, not the radius (L979); arc Scl.scl(x) = scl * x.
    Lines.stroke(Scl.scl * ((1 - fin) * this.stroke + 0.1), this.color);
    Lines.circle(this.pos.x, this.pos.y, rad * fin);
    Draw.reset();
  }

  control(type: LMarkerControlE, p1: number, _p2: number, _p3: number): void {
    super.control(type, p1, _p2, _p3);
    if (!Number.isNaN(p1)) {
      switch (type.name) {
        case 'radius': this.radius = p1; break;
        case 'stroke': this.stroke = p1; break;
        case 'color': this.color = colorFromDoubleToColor(p1); break;
      }
    }
  }
}

/** ShapeMarker (MapObjectives.java L1000-1073): outlined/filled polygon arc. */
export class ShapeMarker extends PosMarker {
  radius = 8;
  rotation = 0;
  stroke = 1;
  startAngle = 0;
  endAngle = 360;
  fill = false;
  outline = true;
  sides = 4;
  color = new Color().setHex('#ffd37f');

  draw(scaleFactor: number): void {
    // in case some idiot decides to make 9999999 sides and freeze the game
    const sides = Math.min(this.sides, 200);

    Draw.z(this.drawLayer);
    if (!this.fill) {
      if (this.outline) {
        Lines.stroke((this.stroke + 2) * scaleFactor, PalGray);
        Lines.poly(this.pos.x, this.pos.y, sides, (this.radius + 1) * scaleFactor, this.rotation + this.startAngle, this.rotation + this.endAngle);
      }
      Lines.stroke(this.stroke * scaleFactor, this.color);
      Lines.poly(this.pos.x, this.pos.y, sides, (this.radius + 1) * scaleFactor, this.rotation + this.startAngle, this.rotation + this.endAngle);
    } else {
      Draw.color(this.color);
      // Java Fill.arc (L1034-1038) — both fraction branches 1:1.
      if (this.startAngle < this.endAngle) {
        Fill.arc(this.pos.x, this.pos.y, this.radius * scaleFactor, (this.endAngle - this.startAngle) / 360, this.rotation + this.startAngle, sides);
      } else {
        Fill.arc(this.pos.x, this.pos.y, this.radius * scaleFactor, (this.startAngle - this.endAngle) / 360, this.rotation + this.endAngle, sides);
      }
    }
    Draw.reset();
  }

  control(type: LMarkerControlE, p1: number, p2: number, p3: number): void {
    super.control(type, p1, p2, p3);
    if (!Number.isNaN(p1)) {
      switch (type.name) {
        case 'radius': this.radius = p1; break;
        case 'stroke': this.stroke = p1; break;
        case 'outline': this.outline = !MathfEqual(p1, 0); break;
        case 'rotation': this.rotation = p1; break;
        case 'color': this.color = colorFromDoubleToColor(p1); break;
        case 'shape': this.sides = p1 | 0; break;
        case 'arc': this.startAngle = p1; break;
      }
    }
    if (!Number.isNaN(p2)) {
      switch (type.name) {
        case 'shape': this.fill = !MathfEqual(p2, 0); break;
        case 'arc': this.endAngle = p2; break;
      }
    }
    if (!Number.isNaN(p3) && type.name === 'shape') {
      this.outline = !MathfEqual(p3, 0);
    }
  }
}

/** TextMarker (MapObjectives.java L1076-1142): floating label. */
export class TextMarker extends PosMarker {
  text = 'uwu';
  fontSize = 1;
  flags: number = WorldLabelFlags.background | WorldLabelFlags.outline;
  textAlign: number = Align.center;
  lineAlign: number = Align.center;

  private fetchedText: string | null = null;

  draw(scaleFactor: number): void {
    // font size cannot be 0
    if (MathfEqual(this.fontSize, 0)) return;
    if (this.fetchedText === null) {
      this.fetchedText = fetchMarkerText(this.text);
    }
    worldLabelDrawAt(this.fetchedText, this.pos.x, this.pos.y, this.drawLayer,
      this.flags, this.fontSize * scaleFactor, this.textAlign, this.lineAlign);
  }

  control(type: LMarkerControlE, p1: number, p2: number, _p3: number): void {
    super.control(type, p1, p2, _p3);
    if (!Number.isNaN(p1)) {
      switch (type.name) {
        case 'fontSize': this.fontSize = p1; break;
        case 'textAlign': this.textAlign = p1 | 0; break;
        case 'lineAlign': this.lineAlign = p1 | 0; break;
        case 'outline': this.flags = packBitmask(this.flags, WorldLabelFlags.outline, !MathfEqual(p1, 0)); break;
        case 'labelFlags': this.flags = packBitmask(this.flags, WorldLabelFlags.background, !MathfEqual(p1, 0)); break;
      }
    }
    if (!Number.isNaN(p2) && type.name === 'labelFlags') {
      this.flags = packBitmask(this.flags, WorldLabelFlags.outline, !MathfEqual(p2, 0));
    }
  }

  setText(text: string, fetch: boolean): void {
    this.text = text;
    this.fetchedText = fetch ? fetchMarkerText(this.text) : this.text;
  }
}

/** LineMarker (MapObjectives.java L1145-1209): line with outline + gradient. */
export class LineMarker extends PosMarker {
  endPos = { x: 0, y: 0 };
  stroke = 1;
  outline = true;
  color1 = new Color().setHex('#ffd37f');
  color2 = new Color().setHex('#ffd37f');

  draw(scaleFactor: number): void {
    Draw.z(this.drawLayer);
    if (this.outline) {
      Lines.stroke((this.stroke + 2) * scaleFactor, PalGray);
      Lines.line(this.pos.x, this.pos.y, this.endPos.x, this.endPos.y);
    }
    // Java: Lines.line(x1, y1, color1, x2, y2, color2) — gradient line.
    Lines.stroke(this.stroke * scaleFactor, Color.white);
    Lines.lineColors(this.pos.x, this.pos.y, this.color1, this.endPos.x, this.endPos.y, this.color2);
  }

  control(type: LMarkerControlE, p1: number, p2: number, p3: number): void {
    super.control(type, p1, p2, p3);
    if (!Number.isNaN(p1)) {
      switch (type.name) {
        case 'endPos': this.endPos.x = p1 * tilesize(); break;
        case 'stroke': this.stroke = p1; break;
        case 'color': this.color1 = colorFromDoubleToColor(p1); this.color2 = colorFromDoubleToColor(p1); break;
        case 'outline': this.outline = !MathfEqual(p1, 0); break;
      }
    }
    if (!Number.isNaN(p2) && type.name === 'endPos') {
      this.endPos.y = p2 * tilesize();
    }
    // Java L1196-1207: posi/colori indexed control.
    if (!Number.isNaN(p1) && !Number.isNaN(p2)) {
      switch (type.name) {
        case 'posi': {
          const i = p1 | 0;
          const target = i === 0 ? this.pos : i === 1 ? this.endPos : null;
          if (target != null && !Number.isNaN(p2)) target.x = p2 * tilesize();
          break;
        }
        case 'colori': {
          const i = p1 | 0;
          if (i === 0) this.color1 = colorFromDoubleToColor(p2);
          else if (i === 1) this.color2 = colorFromDoubleToColor(p2);
          break;
        }
      }
    }
    if (!Number.isNaN(p1) && !Number.isNaN(p3) && type.name === 'posi') {
      const i = p1 | 0;
      const target = i === 0 ? this.pos : i === 1 ? this.endPos : null;
      if (target != null) target.y = p3 * tilesize();
    }
  }
}

/** TextureMarker (MapObjectives.java L1212-1276): atlas region / content icon. */
export class TextureMarker extends PosMarker {
  rotation = 0;
  width = 0;
  height = 0;
  textureValue: unknown = 'white';
  color = new Color(1, 1, 1, 1);

  private fetchedRegion: string | null = null;

  draw(scaleFactor: number): void {
    if (this.fetchedRegion === null) this.setTexture(this.textureValue);
    const region = lookupMarkerRegion(this.fetchedRegion ?? this.textureValue);
    if (region == null) return;

    let width = this.width;
    let height = this.height;
    // Zero width/height scales marker to original texture's size
    // (Java TextureRegion.scl() == scale * Draw.scl; atlas scale is 1).
    if (MathfEqual(width, 0)) width = region.width * Draw.scl * Draw.xscl;
    if (MathfEqual(height, 0)) height = region.height * Draw.scl * Draw.yscl;

    Draw.z(this.drawLayer);
    Draw.color(this.color);
    Draw.rect(region, this.pos.x, this.pos.y, width * scaleFactor, height * scaleFactor, this.rotation);
  }

  control(type: LMarkerControlE, p1: number, p2: number, _p3: number): void {
    super.control(type, p1, p2, _p3);
    if (!Number.isNaN(p1)) {
      switch (type.name) {
        case 'rotation': this.rotation = p1; break;
        case 'textureSize': this.width = p1 * tilesize(); break;
        case 'color': this.color = colorFromDoubleToColor(p1); break;
      }
    }
    if (!Number.isNaN(p2) && type.name === 'textureSize') {
      this.height = p2 * tilesize();
    }
  }

  setTexture(texture: unknown): void {
    this.textureValue = texture;
    this.fetchedRegion = markerTextureName(texture);
  }
}

/**
 * TextureMarker region name resolution (lookupRegion, MapObjectives.java
 * L1392-1413): String → atlas name; UnlockableContent → fullIcon;
 * LogicDisplay/Canvas live buffers are not ported (documented gap).
 */
function markerTextureName(texture: unknown): string {
  if (typeof texture === 'string') return texture;
  if (texture != null && typeof texture === 'object' && 'name' in texture) {
    const c = texture as { name: unknown; fullIcon?: string; icon?: () => string };
    if (c.fullIcon != null || typeof c.icon === 'function') {
      return c.fullIcon ?? c.icon!();
    }
    return String(c.name);
  }
  return 'error';
}

/** Atlas region lookup for a resolved name (Java lookupRegion String branch). */
function lookupMarkerRegion(texture: unknown): TextureRegion | null {
  const name = typeof texture === 'string' ? texture : markerTextureName(texture);
  const region = Core.atlas?.opt(name) ?? null;
  if (region != null) return region;
  return Core.atlas?.error ?? null;
}

/** QuadMarker (MapObjectives.java L1278-1390). draw() needs raw-batch vertex
 *  submission (Draw.vert — not ported): control() is 1:1 so world processors
 *  can still drive the vertices; rendering is a documented gap. */
export class QuadMarker extends ObjectiveMarker {
  textureValue: unknown = 'white';
  vertices: number[] = new Array(24).fill(0);

  constructor() {
    super();
    // Java ctor L1285-1290: white color bits + clear alpha bits.
    for (let i = 0; i < 4; i++) {
      this.vertices[i * 6 + 2] = Color.white.abgrPacked();
      this.vertices[i * 6 + 5] = 0; // Color.clearFloatBits (a=0)
    }
  }

  control(type: LMarkerControlE, p1: number, p2: number, p3: number): void {
    super.control(type, p1, p2, p3);
    if (!Number.isNaN(p1)) {
      switch (type.name) {
        case 'color': {
          // Java: Tmp.c1.fromDouble(p1).toFloatBits() into all 4 vertices.
          const c = colorFromDoubleToColor(p1);
          const bits = c.abgrPacked();
          for (let i = 0; i < 4; i++) this.vertices[i * 6 + 2] = bits;
          break;
        }
        case 'pos': this.vertices[0] = p1 * tilesize(); break;
        case 'posi': this.setPos(p1 | 0, p2, p3); break;
        // uvi: needs the fetched texture region UVs — no-op without a
        // renderer (Java setUv is headless-guarded too, L1374-1375).
      }
    }
    if (!Number.isNaN(p2)) {
      if (type.name === 'pos') {
        // NOTE: Java writes (float)p1 here — an upstream bug (should be p2);
        // preserved 1:1 (MapObjectives.java L1317-1321).
        this.vertices[1] = p1 * tilesize();
      }
    }
    if (!Number.isNaN(p1) && !Number.isNaN(p2) && type.name === 'colori') {
      this.setColor(p1 | 0, p2);
    }
  }

  private setPos(i: number, x: number, y: number): void {
    if (i >= 0 && i < 4) {
      if (!Number.isNaN(x)) this.vertices[i * 6] = x * tilesize();
      if (!Number.isNaN(y)) this.vertices[i * 6 + 1] = y * tilesize();
    }
  }

  private setColor(i: number, c: number): void {
    if (i >= 0 && i < 4) {
      this.vertices[i * 6 + 2] = colorFromDoubleToColor(c).abgrPacked();
    }
  }

  setTexture(texture: unknown): void {
    this.textureValue = texture;
  }
}

// ===========================================================================
// Objectives (MapObjectives.java MapObjective hierarchy)
// ===========================================================================

/**
 * Base in-map objective (MapObjectives.java L180-294). NOTE: Java declares a
 * `text` FIELD on Timer/Flag objectives AND a `text()` METHOD on the base
 * class — TypeScript cannot hold both on one object, so the field is renamed
 * `timerText`/`flagText` (JSON parse maps it back; see parseMapObjectives).
 */
export abstract class MapObjective {
  hidden = false;
  details: string | null = null;
  completionLogicCode: string | null = null;
  flagsAdded: string[] = [];
  flagsRemoved: string[] = [];
  markers: ObjectiveMarker[] = [];
  /** All parents must be completed in order for this objective to update. */
  parents: MapObjective[] = [];
  /** For the objectives UI dialog. */
  editorX = -999;
  editorY = -999;
  private completed = false;
  private depFinished = false;
  /** Raw rules-JSON object this instance was parsed from (writeback only). */
  rawJson: Record<string, JsonValue> | null = null;

  /** @return true if this objective is done. */
  abstract update(): boolean;

  /** Reset internal state, if any. */
  reset(): void {}

  /** Validate fields after reading to make sure none of them are null (L291-293). */
  validate(): void {}

  /** Called once after update() returns true (MapObjectives.java L208-214). */
  done(): void {
    for (const f of this.flagsRemoved) state.rules.objectiveFlags.delete(f);
    for (const f of this.flagsAdded) state.rules.objectiveFlags.add(f);
    this.completed = true;
    // Java: LExecutor.runLogicScript(completionLogicCode) — no vanilla
    // campaign objective carries completion logic; the statement-level
    // executor is not re-entered here (documented gap).
  }

  /** @return true if all parents are completed (L217-225). */
  dependencyFinished(): boolean {
    if (this.depFinished) return true;
    for (const parent of this.parents) {
      if (!parent.isCompleted()) return false;
    }
    return (this.depFinished = true);
  }

  isCompleted(): boolean {
    return this.completed;
  }

  /** JsonIO reflection revive of the private `completed` field. */
  setCompleted(v: boolean): void {
    this.completed = v;
  }

  /** Whether this objective should run at all (L232-235). */
  qualified(): boolean {
    return !this.completed && this.dependencyFinished();
  }

  /** Basic mission display text. If null, falls back to standard text. */
  text(): string | null {
    return null;
  }

  /** Details that appear upon click. */
  detailsText(): string | null {
    return this.details;
  }

  /** Localized type name (objective.<class>.name). */
  typeName(): string {
    const className = this.constructor.name.replace('Objective', '');
    const key = `objective.${className.toLowerCase()}.name`;
    return bundle.has(key) ? bundle.get(key) : className;
  }
}

/** ResearchObjective (L297-325). */
export class ResearchObjective extends MapObjective {
  content: UnlockableContent | null = null;

  validate(): void {
    if (this.content == null) this.content = content.getByName<UnlockableContent>(ContentType.item, 'copper');
  }

  update(): boolean {
    return this.content != null && contentUnlocked(this.content);
  }

  text(): string {
    const c = this.content;
    return bundle.format('objective.research', [c == null ? '' : contentEmoji(c), c == null ? '?' : c.localizedName]);
  }
}

/** ProduceObjective (L328-356) — research with different text. */
export class ProduceObjective extends MapObjective {
  content: UnlockableContent | null = null;

  validate(): void {
    if (this.content == null) this.content = content.getByName<UnlockableContent>(ContentType.item, 'copper');
  }

  update(): boolean {
    return this.content != null && contentUnlocked(this.content);
  }

  text(): string {
    const c = this.content;
    return bundle.format('objective.produce', [c == null ? '' : contentEmoji(c), c == null ? '?' : c.localizedName]);
  }
}

/** ItemObjective (L359-389) — have amount of item in the team's core. */
export class ItemObjective extends MapObjective {
  item: Item | null = null;
  amount = 1;

  validate(): void {
    if (this.item == null) this.item = content.getByName<Item>(ContentType.item, 'copper');
  }

  update(): boolean {
    return defaultTeamItems().has(this.item as Item, this.amount);
  }

  text(): string {
    const count = defaultTeamItems().get(this.item as Item);
    return bundle.format('objective.item', [count, this.amount,
      this.item == null ? '' : contentEmoji(this.item), this.item == null ? '?' : this.item.localizedName]);
  }
}

/** CoreItemObjective (L392-422) — item entered core through a block. */
export class CoreItemObjective extends MapObjective {
  item: Item | null = null;
  amount = 2;

  validate(): void {
    if (this.item == null) this.item = content.getByName<Item>(ContentType.item, 'copper');
  }

  update(): boolean {
    return this.item != null && (state.stats.coreItemCount[this.item.name] ?? 0) >= this.amount;
  }

  text(): string {
    const count = this.item == null ? 0 : (state.stats.coreItemCount[this.item.name] ?? 0);
    return bundle.format('objective.coreitem', [count, this.amount,
      this.item == null ? '' : contentEmoji(this.item), this.item == null ? '?' : this.item.localizedName]);
  }
}

/** BuildCountObjective (L425-455). */
export class BuildCountObjective extends MapObjective {
  block: Block | string | null = null;
  count = 1;

  private blockName(): string {
    return typeof this.block === 'string' ? this.block : this.block?.name ?? '';
  }

  validate(): void {
    if (this.block == null) this.block = content.getByName<Block>(ContentType.block, 'conveyor') ?? 'conveyor';
  }

  update(): boolean {
    return state.stats.getPlaced(this.blockName()) >= this.count;
  }

  text(): string {
    const placed = state.stats.getPlaced(this.blockName());
    const name = this.blockName();
    return bundle.format('objective.build', [this.count - placed, blockEmoji(name), blockLocalizedName(name)]);
  }
}

/** UnitCountObjective (L458-488). */
export class UnitCountObjective extends MapObjective {
  unit: UnitType | null = null;
  count = 1;

  validate(): void {
    if (this.unit == null) this.unit = content.getByName<UnitType>(ContentType.unit, 'dagger');
  }

  update(): boolean {
    return this.unit != null && state.rules.defaultTeam.data().countType(this.unit) >= this.count;
  }

  text(): string {
    const have = this.unit == null ? 0 : state.rules.defaultTeam.data().countType(this.unit);
    return bundle.format('objective.buildunit', [this.count - have,
      this.unit == null ? '' : contentEmoji(this.unit as unknown as UnlockableContent),
      this.unit == null ? '?' : this.unit.localizedName]);
  }
}

/** DestroyUnitsObjective (L491-514). */
export class DestroyUnitsObjective extends MapObjective {
  count = 1;

  update(): boolean {
    return state.stats.enemyUnitsDestroyed >= this.count;
  }

  text(): string {
    return bundle.format('objective.destroyunits', [this.count - state.stats.enemyUnitsDestroyed]);
  }
}

/**
 * TimerObjective (L516-586) — countdown with m:ss text. `timerText` is the
 * Java `text` field (see the MapObjective note). `countup` accumulates in
 * Java float precision (Math.fround per step) so persisted saves match.
 */
export class TimerObjective extends MapObjective {
  timerText: string | null = null;
  duration = 60 * 30;
  countup = 0;

  update(): boolean {
    this.countup = Math.fround(this.countup + Math.fround(Time.delta));
    return this.countup >= this.duration * state.rules.objectiveTimerMultiplier;
  }

  reset(): void {
    this.countup = 0;
  }

  text(): string | null {
    const text = this.timerText;
    if (text != null) {
      const i = Math.trunc((this.duration * state.rules.objectiveTimerMultiplier - this.countup) / 60);
      let timeString = '';
      const m = Math.trunc(i / 60);
      const s = i % 60;
      if (m > 0) {
        timeString += `${m}:`;
        if (s < 10) {
          timeString += '0';
        }
      }
      timeString += s;

      if (text.startsWith('@')) {
        // state.mapLocales is not ported — Core.bundle only (L559-567).
        return bundle.format(text.substring(1), [timeString]);
      }
      return bundle.formatString(text, [timeString]);
    }
    return null;
  }
}

/** DestroyBlockObjective (L588-621). */
export class DestroyBlockObjective extends MapObjective {
  pos = { x: 0, y: 0 };
  team: Team = Team.crux;
  block: Block | string | null = null;

  validate(): void {
    if (this.block == null) this.block = content.getByName<Block>(ContentType.block, 'router') ?? 'router';
  }

  update(): boolean {
    const build = world.build(this.pos.x, this.pos.y);
    const b = this.block;
    return build == null || build.team !== this.team ||
      (typeof b === 'string' ? build.block?.name !== b : build.block !== b);
  }

  text(): string {
    const name = typeof this.block === 'string' ? this.block : this.block?.name ?? '';
    return bundle.format('objective.destroyblock', [blockEmoji(name), blockLocalizedName(name)]);
  }
}

/** DestroyBlocksObjective (L623-666). */
export class DestroyBlocksObjective extends MapObjective {
  positions: { x: number; y: number }[] = [];
  team: Team = Team.crux;
  block: Block | string | null = null;

  validate(): void {
    if (this.block == null) this.block = content.getByName<Block>(ContentType.block, 'router') ?? 'router';
  }

  progress(): number {
    let count = 0;
    const b = this.block;
    for (const pos of this.positions) {
      const build = world.build(pos.x, pos.y);
      if (build == null || build.team !== this.team ||
        (typeof b === 'string' ? build.block?.name !== b : build.block !== b)) {
        count++;
      }
    }
    return count;
  }

  update(): boolean {
    return this.progress() >= this.positions.length;
  }

  text(): string {
    const name = typeof this.block === 'string' ? this.block : this.block?.name ?? '';
    return bundle.format('objective.destroyblocks', [this.progress(), this.positions.length,
      blockEmoji(name), blockLocalizedName(name)]);
  }
}

/**
 * CommandModeObjective (L669-684) — any selected unit holds an order.
 * `control.input.selectedUnits` is injected (setSelectedUnitsProvider) to
 * keep this module out of the inputhandler import cycle.
 */
export class CommandModeObjective extends MapObjective {
  update(): boolean {
    // Java: headless || control.input.selectedUnits.contains(u -> u.isCommandable() && u.command().hasCommand())
    const sel = selectedUnitsProvider();
    for (let i = 0; i < sel.length; i++) {
      const u = sel[i] as unknown as {
        isValid?(): boolean;
        controller?: () => unknown;
      };
      if (u == null || (u.isValid != null && !u.isValid())) continue;
      const ctl = u.controller != null ? u.controller() : null;
      // UnitComp.isCommandable(): controller instanceof CommandAI;
      // command().hasCommand() — duck-typed (CommandAI is the only
      // controller exposing hasCommand()).
      if (ctl != null && typeof ctl === 'object' && 'hasCommand' in ctl &&
        (ctl as { hasCommand(): boolean }).hasCommand()) {
        return true;
      }
    }
    return false;
  }

  text(): string {
    return bundle.get('objective.command');
  }
}

/** FlagObjective (L687-720) — wait until a logic flag is set. */
export class FlagObjective extends MapObjective {
  flag = 'flag';
  flagText: string | null = null;

  update(): boolean {
    return state.rules.objectiveFlags.has(this.flag);
  }

  text(): string | null {
    const text = this.flagText;
    if (text == null) return null;
    if (text.startsWith('@')) {
      // state.mapLocales is not ported — Core.bundle only (L708-710).
      return bundle.get(text.substring(1));
    }
    return text;
  }
}

/** DestroyCoreObjective (L723-738). */
export class DestroyCoreObjective extends MapObjective {
  update(): boolean {
    return state.rules.waveTeam.cores().length === 0;
  }

  text(): string {
    return bundle.get('objective.destroycore');
  }
}

/** Java TeamData.items() — first core's items or the empty module. */
function defaultTeamItems(): { has(item: Item, amount: number): boolean; get(item: Item): number } {
  const core = state.rules.defaultTeam.data().core();
  const items = (core as unknown as { items?: { has(i: Item, a: number): boolean; get(i: Item): number } | null } | null)?.items;
  if (items != null) return items;
  const none = { has: (): boolean => false, get: (): number => 0 };
  return none;
}

/** Block localized name via the block bundle key (block.<name>.name). */
function blockLocalizedName(name: string): string {
  const b = content.getByName<Block>(ContentType.block, name);
  if (b != null) return b.localizedName;
  const key = `block.${name}.name`;
  return bundle.has(key) ? bundle.get(key) : name;
}

// selectedUnits provider (Java control.input.selectedUnits).
let selectedUnits: () => unknown[] = () => [];
export function setSelectedUnitsProvider(fn: () => unknown[]): void { selectedUnits = fn; }
function selectedUnitsProvider(): unknown[] {
  try { return selectedUnits(); } catch { return []; }
}

// ===========================================================================
// MapObjectives executor (L38-177) + MapMarkers (MapMarkers.java)
// ===========================================================================

/** MapMarkers (MapMarkers.java): id → marker store used by world processors. */
export class MapMarkers {
  private map = new Map<number, ObjectiveMarker>();
  private all: ObjectiveMarker[] = [];

  add(id: number, marker: ObjectiveMarker | null): void {
    if (marker == null) return;
    const prev = this.map.get(id) ?? null;
    this.map.set(id, marker);
    if (prev != null) {
      this.all[prev.arrayIndex] = marker;
      marker.arrayIndex = prev.arrayIndex;
    } else {
      this.all.push(marker);
      marker.arrayIndex = this.all.length - 1;
    }
  }

  remove(id: number): void {
    const prev = this.map.get(id);
    if (prev != null) {
      this.map.delete(id);
      this.all.splice(prev.arrayIndex, 1);
      // Java MapMarkers.remove fixes up the following array indices.
      for (let i = prev.arrayIndex; i < this.all.length; i++) {
        this.all[i].arrayIndex = i;
      }
    }
  }

  get(id: number): ObjectiveMarker | null {
    return this.map.get(id) ?? null;
  }

  has(id: number): boolean {
    return this.map.has(id);
  }

  get size(): number {
    return this.all.length;
  }

  /** Java Iterable<MapMarker> — iteration order is insertion order. */
  each(cons: (marker: ObjectiveMarker) => void): void {
    for (const m of this.all) cons(m);
  }

  clear(): void {
    this.map.clear();
    this.all.length = 0;
  }
}

/** Handles and executes in-map objectives (MapObjectives.java L38-177). */
export class MapObjectives {
  /** All objectives the executor contains. */
  all: MapObjective[] = [];

  /** Adds all given objectives as root objectives. */
  add(...objectives: MapObjective[]): void {
    for (const objective of objectives) this.all.push(objective);
  }

  /**
   * Updates all objectives (L137-144). Java guards Call.completeObjective
   * with `!net.client()` — the port is singleplayer, so completion is local
   * (NetClient.java L457-462).
   */
  update(): void {
    this.eachRunning((obj) => {
      if (obj.update()) {
        this.completeObjective(this.all.indexOf(obj));
      }
    });
  }

  get(index: number): MapObjective | null {
    return index < 0 || index >= this.all.length ? null : this.all[index];
  }

  /** Call.completeObjective (NetClient.java L457-462). */
  completeObjective(index: number): void {
    const obj = this.get(index);
    if (obj != null) obj.done();
  }

  /** Whether there are any qualified objectives at all (L151-153). */
  any(): boolean {
    let count = 0;
    for (const o of this.all) if (o.qualified()) count++;
    return count > 0;
  }

  /** Call.clearObjectives (NetClient.java L452-455). */
  clear(): void {
    this.all.length = 0;
  }

  /** Iterates over all qualified in-map objectives (L160-162). */
  eachRunning(cons: (obj: MapObjective) => void): void {
    for (const obj of this.all) {
      if (obj.qualified()) cons(obj);
    }
  }
}

// ===========================================================================
// JSON parsing (mirrors the JsonIO.java MapObjectives serializer, L289-347)
// ===========================================================================

/** Objective class-tag table (Java registerObjective — name & camelCase). */
const objectiveTypes: Record<string, () => MapObjective> = {
  Research: () => new ResearchObjective(),
  research: () => new ResearchObjective(),
  Produce: () => new ProduceObjective(),
  produce: () => new ProduceObjective(),
  Item: () => new ItemObjective(),
  item: () => new ItemObjective(),
  CoreItem: () => new CoreItemObjective(),
  coreItem: () => new CoreItemObjective(),
  BuildCount: () => new BuildCountObjective(),
  buildCount: () => new BuildCountObjective(),
  UnitCount: () => new UnitCountObjective(),
  unitCount: () => new UnitCountObjective(),
  DestroyUnits: () => new DestroyUnitsObjective(),
  destroyUnits: () => new DestroyUnitsObjective(),
  Timer: () => new TimerObjective(),
  timer: () => new TimerObjective(),
  DestroyBlock: () => new DestroyBlockObjective(),
  destroyBlock: () => new DestroyBlockObjective(),
  DestroyBlocks: () => new DestroyBlocksObjective(),
  destroyBlocks: () => new DestroyBlocksObjective(),
  DestroyCore: () => new DestroyCoreObjective(),
  destroyCore: () => new DestroyCoreObjective(),
  CommandMode: () => new CommandModeObjective(),
  commandMode: () => new CommandModeObjective(),
  Flag: () => new FlagObjective(),
  flag: () => new FlagObjective(),
};

/** Marker class-tag table (Java registerMarker + legacy "Minimap"→Point). */
const markerTypes: Record<string, () => ObjectiveMarker> = {
  ShapeText: () => new ShapeTextMarker(),
  shapeText: () => new ShapeTextMarker(),
  Point: () => new PointMarker(),
  point: () => new PointMarker(),
  Minimap: () => new PointMarker(),
  minimap: () => new PointMarker(),
  Shape: () => new ShapeMarker(),
  shape: () => new ShapeMarker(),
  Text: () => new TextMarker(),
  text: () => new TextMarker(),
  Line: () => new LineMarker(),
  line: () => new LineMarker(),
  Texture: () => new TextureMarker(),
  texture: () => new TextureMarker(),
  Quad: () => new QuadMarker(),
  quad: () => new QuadMarker(),
};

function asObj(v: JsonValue): Record<string, JsonValue> | null {
  if (v !== null && typeof v === 'object' && !Array.isArray(v)) return v;
  return null;
}

/**
 * Java MapObjectives.markerNameToType (registerMarker + registerLegacyMarker):
 * makemarker's type-name → marker factory. Accepts both the simple name
 * ("ShapeText") and the camelCase form ("shapeText"), plus legacy "Minimap".
 */
export function createMarkerByName(type: string): (() => ObjectiveMarker) | null {
  return markerTypes[type] ?? null;
}

function asNum(v: JsonValue | undefined, def: number): number {
  return typeof v === 'number' ? v : def;
}

function asStr(v: JsonValue | undefined, def: string | null = null): string | null {
  return typeof v === 'string' ? v : def;
}

function asBool(v: JsonValue | undefined, def: boolean): boolean {
  return typeof v === 'boolean' ? v : def;
}

function asStrArray(v: JsonValue | undefined): string[] {
  if (v == null || !Array.isArray(v)) return [];
  return v.filter((e): e is string => typeof e === 'string');
}

/** Parse one marker JSON object (arc Json.readFields equivalent). */
function parseMarker(data: Record<string, JsonValue>): ObjectiveMarker | null {
  const cls = asStr(data['class']);
  if (cls == null) return null;
  const make = markerTypes[cls];
  if (make == null) return null;
  const m = make();

  const pos = asObj(data.pos);
  if (pos != null && m instanceof PosMarker) {
    m.pos.x = asNum(pos.x, 0);
    m.pos.y = asNum(pos.y, 0);
  }
  const endPos = asObj(data.endPos);
  if (endPos != null && m instanceof LineMarker) {
    m.endPos.x = asNum(endPos.x, 0);
    m.endPos.y = asNum(endPos.y, 0);
  }
  m.world = asBool(data.world, true);
  m.minimap = asBool(data.minimap, false);
  m.autoscale = asBool(data.autoscale, false);

  if (m instanceof ShapeTextMarker || m instanceof TextMarker) {
    const text = asStr(data.text);
    if (text != null) m.text = text;
    m.fontSize = asNum(data.fontSize, 1);
    m.flags = asNum(data.flags, WorldLabelFlags.background | WorldLabelFlags.outline);
    m.textAlign = asNum(data.textAlign, Align.center);
    m.lineAlign = asNum(data.lineAlign, Align.center);
  }
  if (m instanceof ShapeTextMarker) {
    m.textHeight = asNum(data.textHeight, 7);
    m.radius = asNum(data.radius, 6);
    m.rotation = asNum(data.rotation, 0);
    m.sides = asNum(data.sides, 4);
    const color = asStr(data.color);
    if (color != null) m.color.setHex(color);
  }
  if (m instanceof PointMarker) {
    m.radius = asNum(data.radius, 5);
    m.stroke = asNum(data.stroke, 11);
    const color = asStr(data.color);
    if (color != null) m.color.setHex(color);
  }
  if (m instanceof ShapeMarker) {
    m.radius = asNum(data.radius, 8);
    m.rotation = asNum(data.rotation, 0);
    m.stroke = asNum(data.stroke, 1);
    m.startAngle = asNum(data.startAngle, 0);
    m.endAngle = asNum(data.endAngle, 360);
    m.fill = asBool(data.fill, false);
    m.outline = asBool(data.outline, true);
    m.sides = asNum(data.sides, 4);
    const color = asStr(data.color);
    if (color != null) m.color.setHex(color);
  }
  if (m instanceof LineMarker) {
    m.stroke = asNum(data.stroke, 1);
    m.outline = asBool(data.outline, true);
    const c1 = asStr(data.color1);
    if (c1 != null) m.color1.setHex(c1);
    const c2 = asStr(data.color2);
    if (c2 != null) m.color2.setHex(c2);
  }
  if (m instanceof TextureMarker || m instanceof QuadMarker) {
    // TextureHolder.read (L1445-1456): {string} | {content} | {building}
    // + the ObjectiveMarker.read textureName fallback (L812).
    const tex = asObj(data.texture);
    const texName = asStr(data.textureName);
    if (tex != null) {
      const s = asStr(tex.string);
      const c = asStr(tex.content);
      const b = asNum(tex.building, NaN);
      if (s != null) m.textureValue = s;
      else if (c != null) m.textureValue = c;
      else if (!Number.isNaN(b)) m.textureValue = world.build(b) ?? b;
      else m.textureValue = 'white';
    } else if (texName != null) {
      m.textureValue = texName;
    }
  }
  if (m instanceof TextureMarker) {
    m.rotation = asNum(data.rotation, 0);
    m.width = asNum(data.width, 0);
    m.height = asNum(data.height, 0);
    const color = asStr(data.color);
    if (color != null) m.color.setHex(color);
  }
  return m;
}

/** Parse the raw rules-JSON objectives array (JsonIO.java read L312-345). */
export function parseMapObjectives(raw: JsonValue[]): MapObjectives {
  const exec = new MapObjectives();
  const parsed: Record<string, JsonValue>[] = [];

  // First iteration to instantiate the objectives.
  for (const value of raw) {
    const o = asObj(value);
    if (o == null) continue;
    // "the old objectives had lowercase class tags, now they're uppercase
    // and either way I can't deserialize them without errors" (L318-320)
    const cls = asStr(o['class']);
    if (cls == null || cls.length === 0 || cls[0] === cls[0].toLowerCase()) return new MapObjectives();

    const make = objectiveTypes[cls];
    if (make == null) continue;
    const obj = make();
    parsed.push(o);

    obj.hidden = asBool(o.hidden, false);
    obj.details = asStr(o.details);
    obj.completionLogicCode = asStr(o.completionLogicCode);
    obj.flagsAdded = asStrArray(o.flagsAdded);
    obj.flagsRemoved = asStrArray(o.flagsRemoved);
    if (Array.isArray(o.markers)) {
      for (const mj of o.markers) {
        const mo = asObj(mj);
        if (mo == null) continue;
        const marker = parseMarker(mo);
        if (marker != null) obj.markers.push(marker);
      }
    }
    // private `completed` (arc Json reads non-transient private fields)
    if (o.completed === true) obj.setCompleted(true);
    // editorPos is only applied when present (JsonIO.java L325-330).
    if (o.editorPos !== undefined) {
      const editorPos = asNum(o.editorPos, 0);
      obj.editorX = editorPos & 0xffff;
      obj.editorY = (editorPos >> 16) & 0xffff;
    }
    obj.rawJson = o;

    // per-type fields (readFields order = Java declaration order)
    if (obj instanceof ResearchObjective || obj instanceof ProduceObjective) {
      const name = asStr(o.content, 'copper') ?? 'copper';
      obj.content = content.getByName<UnlockableContent>(ContentType.item, name) ??
        content.getByName<UnlockableContent>(ContentType.block, name) ??
        content.getByName<UnlockableContent>(ContentType.unit, name);
    } else if (obj instanceof ItemObjective || obj instanceof CoreItemObjective) {
      obj.item = content.getByName<Item>(ContentType.item, asStr(o.item, 'copper') ?? 'copper');
      obj.amount = asNum(o.amount, obj instanceof CoreItemObjective ? 2 : 1);
    } else if (obj instanceof BuildCountObjective) {
      const name = asStr(o.block, 'conveyor') ?? 'conveyor';
      obj.block = content.getByName<Block>(ContentType.block, name) ?? name;
      obj.count = asNum(o.count, 1);
    } else if (obj instanceof UnitCountObjective) {
      obj.unit = content.getByName<UnitType>(ContentType.unit, asStr(o.unit, 'dagger') ?? 'dagger');
      obj.count = asNum(o.count, 1);
    } else if (obj instanceof DestroyUnitsObjective) {
      obj.count = asNum(o.count, 1);
    } else if (obj instanceof TimerObjective) {
      obj.timerText = asStr(o.text);
      obj.duration = asNum(o.duration, 60 * 30);
      obj.countup = asNum(o.countup, 0);
    } else if (obj instanceof DestroyBlockObjective) {
      const pos = asObj(o.pos);
      if (pos != null) {
        obj.pos.x = asNum(pos.x, 0);
        obj.pos.y = asNum(pos.y, 0);
      }
      const team = asNum(o.team, Team.crux.id);
      obj.team = Team.get(team);
      const name = asStr(o.block, 'router') ?? 'router';
      obj.block = content.getByName<Block>(ContentType.block, name) ?? name;
    } else if (obj instanceof DestroyBlocksObjective) {
      if (Array.isArray(o.positions)) {
        for (const pj of o.positions) {
          const p = asObj(pj);
          if (p != null) obj.positions.push({ x: asNum(p.x, 0), y: asNum(p.y, 0) });
        }
      }
      const team = asNum(o.team, Team.crux.id);
      obj.team = Team.get(team);
      const name = asStr(o.block, 'router') ?? 'router';
      obj.block = content.getByName<Block>(ContentType.block, name) ?? name;
    } else if (obj instanceof FlagObjective) {
      obj.flag = asStr(o.flag, 'flag') ?? 'flag';
      obj.flagText = asStr(o.text);
    }

    obj.validate();
    exec.all.push(obj);
  }

  // Second iteration to map the parents (JsonIO.java L334-343).
  for (let i = 0; i < parsed.length && i < exec.all.length; i++) {
    const parents = parsed[i].parents;
    if (Array.isArray(parents)) {
      for (const pj of parents) {
        const val = asNum(pj, -1);
        if (val >= 0 && val < exec.all.length) {
          exec.all[i].parents.push(exec.all[val]);
        }
      }
    }
  }

  return exec;
}

// ===========================================================================
// Runtime-state writeback (arc Json.writeFields private-field persistence)
// ===========================================================================

/**
 * Inserts/updates `key` in `raw` at the position right after the last
 * present key of `afterKeys` (Java field declaration order); falls back to
 * just before `parents` (which the JsonIO serializer always writes last).
 */
function upsertJsonKey(
  raw: Record<string, JsonValue>, key: string, value: JsonValue, afterKeys: string[],
): void {
  const keys = Object.keys(raw);
  if (keys.includes(key)) {
    if (raw[key] !== value) raw[key] = value;
    return;
  }
  let anchor = -1;
  for (const k of afterKeys) {
    const i = keys.indexOf(k);
    if (i > anchor) anchor = i;
  }
  if (anchor === -1) {
    const p = keys.indexOf('parents');
    anchor = p === -1 ? keys.length - 1 : p - 1;
  }
  const out: Record<string, JsonValue> = {};
  for (let i = 0; i < keys.length; i++) {
    out[keys[i]] = raw[keys[i]];
    if (i === anchor) out[key] = value;
  }
  if (anchor < 0 || anchor >= keys.length) out[key] = value;
  // rewrite in place: state.rules.objectives still holds this object
  for (const k of keys) delete raw[k];
  Object.assign(raw, out);
}

/** Java MapObjective field order before `completed` (L181-197). */
const baseFieldOrder = ['hidden', 'details', 'completionLogicCode', 'flagsAdded', 'flagsRemoved', 'markers'];

/**
 * Writes runtime objective state (completed flags, Timer countups) back into
 * the raw rules JSON so saves match Java's arc Json.writeFields output
 * (private non-transient fields ARE serialized when != default). Called from
 * GameRules.write via state.setObjectivesWriteSync.
 */
export function writebackObjectives(rules: GameRules): void {
  const exec = objectivesRuntime.get();
  if (exec.all.length === 0) return;
  const raw = rules.objectives;
  if (!Array.isArray(raw)) return;
  for (const obj of exec.all) {
    const o = obj.rawJson;
    if (o == null) continue;
    if (obj.isCompleted() && o.completed !== true) {
      upsertJsonKey(o, 'completed', true, baseFieldOrder);
    }
    if (obj instanceof TimerObjective && obj.countup !== 0 && o.countup !== obj.countup) {
      // TimerObjective field order: text, duration, countup (L517-520).
      upsertJsonKey(o, 'countup', obj.countup, ['text', 'duration']);
    }
  }
}

// ===========================================================================
// The runtime singleton
// ===========================================================================

/**
 * Live objectives runtime over `state.rules.objectives`. `sync()` rebuilds
 * when the raw JSON array reference changes (rules are re-parsed on every
 * world load); `stateMarkers` holds processor-created markers
 * (Java GameState.markers, MapMarkers.java) — env-binding exposes it to
 * setmarker/makemarker.
 */
class ObjectivesRuntime {
  private source: JsonValue[] | null = null;
  private readonly empty = new MapObjectives();
  /** Processor-driven markers (Java state.markers). */
  readonly stateMarkers = new MapMarkers();

  /** Rebuild from the raw rules JSON when it changed. Returns the executor. */
  sync(rules: GameRules): MapObjectives {
    if (this.source !== rules.objectives) {
      this.source = rules.objectives;
      this.executor = Array.isArray(rules.objectives)
        ? parseMapObjectives(rules.objectives)
        : this.empty;
    }
    return this.executor;
  }

  /** The current executor (empty when no objectives are loaded). */
  get(): MapObjectives {
    return this.source == null ? this.empty : this.executor;
  }

  /** Java MapObjectives.update() — run once per tick (Logic.java L581-583). */
  update(): void {
    this.sync(state.rules).update();
  }

  /** Call.clearObjectives (NetClient.java L452-455) + rules array reset. */
  clearObjectives(): void {
    this.executor.clear();
    // Java: state.rules.objectives.clear() — the serializer then writes [].
    state.rules.objectives = [];
    this.source = state.rules.objectives;
    this.executor = this.empty;
  }

  private executor: MapObjectives = this.empty;
}

export const objectivesRuntime = new ObjectivesRuntime();

// Register the save-time writeback (see core/state.ts setObjectivesWriteSync).
// Module-eval side effect is a plain variable set — state.ts is always fully
// evaluated before this module (this file imports it).
setObjectivesWriteSync(writebackObjectives);

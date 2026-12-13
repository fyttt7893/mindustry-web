/**
 * damagepopup.ts — port of MindustryX DamagePopup (damage/heal number popups).
 *
 * Java source: TinyLake/MindustryX `src/mindustryX/features/DamagePopup.java`
 *   L29-268 ("玩家子弹伤害跳字", 2024/6/5), fed by the upstream API patch
 *   `patches/client/0065-API-health-changed-event` (HealthChangedEvent fired
 *   from the HealthComp health setter with entity/amount/source).
 *
 * Upstream behavior:
 *   - One popup PER entity, superposed while hits keep arriving
 *     (L106-124: superposeAmount adds the amount, bumps count, resets
 *     floatTimer=lifetime) — damage (Pal.health, red) and heal (Pal.heal,
 *     green, `showHeal`) tracked separately (L107-123).
 *   - Popup lifetime 60 ticks (L38); the lifetime countdown is PAUSED while
 *     floatTimer > 0 (L215-219) — continuous fire keeps the popup alive.
 *   - Placement: offset at a random angle biased AWAY from the damage
 *     source (L99-105: rotation = damaged.angleTo(source)+rand(35°), offset
 *     0.2-0.4×hitSize; offsetLength 0.4-0.7×hitSize for the drift).
 *   - Attached popups follow the entity (L200-203 x = damaged.x + offsetX).
 *   - Scale by hitSize: clamp(hitSize/64, 1/4, 1/2) (L100, L34-35); alpha
 *     eased by a cubic bezier through (1,1)(0,1)(0,0.8)(0,0.5) over the
 *     lifetime (L184-188); extra scale by damage amount/count effect
 *     (L190-191, L226-230 — `max(effect/8, 1)`, always 1 for vanilla ranges).
 *   - Popups outside the camera view (+4 tiles) are skipped (L67-69).
 *   - ResetEvent clears everything (L57-60).
 *
 * Deviations (documented):
 *   - No HealthChangedEvent in the vanilla port (that is itself an
 *     MindustryX API patch, and the health setter lives in files owned by
 *     other agents). This port detects changes by polling Groups.unit
 *     health once per game update (afterGameUpdate) and diffing against the
 *     previous frame — exact amounts for ANY damage/heal source (bullets,
 *     lasers, splash, regeneration), equivalent to upstream running with
 *     playerOnly=false (attribution to the local player is not possible
 *     without the source-entity payload; upstream default playerOnly=true
 *     filters to player-caused damage only). W22-M4b: the upstream key
 *     damagePopup.playerOnly is now persisted (settings.ts
 *     damagePopupPlayerOnlyPref, store-only) so a future source-aware
 *     pipeline can consume it.
 *   - Splash popups (L125-131, blasted emoji) need the isSplash event flag
 *     — not ported.
 *   - minHealth (L45 SliderPref damagePopup.minHealth 0..4000 step 50):
 *     WIRED since W22-M4 (L65 `if(event.entity.maxHealth() < minHealth.get())
 *     return`), but the port default is 0 instead of the upstream 600 — the
 *     W20-A3 port-wide default policy (the port previously showed popups
 *     for ALL units; 600 would suppress nearly every demo wave enemy). The
 *     slider restores the full upstream range.
 *   - Buildings are not polled (no global building list; upstream pops
 *     building damage too via the same event).
 */
import { Time } from '@/game/arc/util/time';
import { Mathf, Scl, Rect } from '@/game/arc/util/math';
import { Angles2 } from '@/game/mindustry/entities/groups';
import { Color } from '@/game/arc/graphics/color';
import { Draw } from '@/game/arc/graphics/batch';
import { Events, ResetEvent, Trigger } from '@/game/mindustry/core/events';
import { state } from '@/game/mindustry/core/state';
import { Groups } from '@/game/mindustry/entities/groups';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Pal } from '@/game/mindustry/entities/effects';
import { Layer } from '@/game/mindustry/graphics/layer';
import { drawWorldText } from './drawtext';
import { damagePopupPref, healPopupPref, damagePopupMinHealthPref } from './settings';

/** Structural view of a unit (unit.ts fields used here). */
interface UnitLike {
  id: number;
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  hitSize: number;
  dead: boolean;
}

/** DamagePopup.java L38 `popupLifetime = 60f`. */
const POPUP_LIFETIME = 60;

/** DamagePopup.java L34-35 — font scale bounds (÷Scl.scl). */
const MIN_SCALE = 1 / 4 / Scl.scl;
const MAX_SCALE = 1 / 2 / Scl.scl;

/** Popup count/amount scale-effect constants (L136-139) — max(effect/8,1)=1. */
const MAX_AMOUNT_EFFECT = 5000;
const MAX_COUNT_EFFECT = 50;

interface Popup {
  unit: UnitLike | null; // null = detached (entity gone)
  heal: boolean;
  amount: number;
  count: number;
  life: number;       // remaining Decal lifetime (ticks)
  floatTimer: number; // superposition window (L215)
  offsetX: number;
  offsetY: number;
  /** last absolute anchor (unit pos at detach time) */
  ax: number;
  ay: number;
  rotation: number;
  offsetLength: number;
  scale: number;
}

/** DamagePopup.java L30-31 — one live popup per entity per kind. */
const popups = new Map<number, Popup>(); // key: unit id, damage popup
const healPopups = new Map<number, Popup>();

/** Previous-frame health (polling diff — replaces HealthChangedEvent). */
const lastHealth = new Map<number, number>();

/** Popup.draw L184-188 — cubic bezier through (1,1)(0,1)(0,0.8)(0,0.5).y at t. */
function alphaEase(t: number): number {
  const it = 1 - t;
  return it * it * it * 1 + 3 * it * it * t * 1 + 3 * it * t * t * 0.8 + t * t * t * 0.5;
}

/** Popup.effect L226-230 (kept 1:1; max(effect/8,1) is 1 for live ranges). */
function effectScale(p: Popup): number {
  const damageEffect = 3 * Math.min(p.amount / MAX_AMOUNT_EFFECT, 1);
  const countEffect = 2 * Math.min(p.count / MAX_COUNT_EFFECT, 1);
  return 1 + damageEffect + countEffect;
}

/** Strings.autoFixed(v, 1) — one decimal, trailing zeros trimmed. */
function autoFixed(v: number): string {
  const s = v.toFixed(1);
  return s.replace(/\.0$/, '');
}

/** Popup.set L157-175 — spawn placement (source is unknown → random angle). */
function makePopup(unit: UnitLike, amount: number, heal: boolean): Popup {
  const hitSize = unit.hitSize > 0 ? unit.hitSize : 8;
  // L99: no source → rotation = 90 + range(35)
  const rotation = 90 + Mathf.range(35);
  const scale = Mathf.clamp(hitSize / 64 / Scl.scl, MIN_SCALE, MAX_SCALE);
  // L104-105: offset 0.2-0.4 × hitSize along rotation
  const dist = hitSize * Mathf.random(0.2, 0.4);
  return {
    unit,
    heal,
    amount: Math.abs(amount),
    count: 0,
    life: POPUP_LIFETIME,
    floatTimer: POPUP_LIFETIME,
    offsetX: Angles2.trnsx(rotation, dist),
    offsetY: Angles2.trnsy(rotation, dist),
    ax: unit.x,
    ay: unit.y,
    rotation,
    offsetLength: hitSize * Mathf.random(0.4, 0.7),
    scale,
  };
}

/** HealthChangedEvent handler equivalent (L63-75): popup for a health delta. */
function handleDelta(unit: UnitLike, delta: number): void {
  // DamagePopup.java L65 — `if(event.entity.maxHealth() < minHealth.get())
  // return` (the popup min-HP threshold)
  if (unit.maxHealth < damagePopupMinHealthPref.get()) return;
  const heal = delta > 0;
  // DamagePopup.java L66: `if(amount > 0 && !showHeal.get()) return` — heal
  // popups are suppressed unless the showHeal pref is on
  if (heal && !healPopupPref.get()) return;
  const map = heal ? healPopups : popups;
  const existing = map.get(unit.id);
  if (existing != null && existing.unit === unit) {
    // L108-110 superposeAmount: add, count++, reset timers
    existing.amount += Math.abs(delta);
    existing.count++;
    existing.floatTimer = POPUP_LIFETIME;
  } else {
    map.set(unit.id, makePopup(unit, Math.abs(delta), heal));
  }
}

/** Camera-bounds check (L67-69: bounds grown by 4 tiles). */
const boundsRect = new Rect();
function inView(x: number, y: number): boolean {
  const cam = renderer.camera;
  cam.bounds(boundsRect);
  const m = 4 * 8; // Vars.tilesize
  return x >= boundsRect.x - m && x <= boundsRect.x + boundsRect.width + m &&
    y >= boundsRect.y - m && y <= boundsRect.y + boundsRect.height + m;
}

/** Per-game-update polling (replaces HealthChangedEvent dispatch). */
function pollHealth(): void {
  if (!damagePopupPref.get()) return;
  const units = Groups.unit.all;
  for (let i = 0; i < units.length; i++) {
    const u = units[i] as unknown as UnitLike;
    const prev = lastHealth.get(u.id);
    if (prev !== undefined && prev !== u.health) {
      const delta = u.health - prev;
      if (Math.abs(delta) > 0.01 && inView(u.x, u.y)) {
        handleDelta(u, delta);
      }
    }
    lastHealth.set(u.id, u.health);
  }
  // prune trackers for entities that left the group (id reuse safe: value
  // refreshes on first sight of the new entity)
  if (lastHealth.size > units.length * 2 + 64) {
    const alive = new Set<number>();
    for (let i = 0; i < units.length; i++) alive.add(units[i].id);
    for (const id of lastHealth.keys()) {
      if (!alive.has(id)) lastHealth.delete(id);
    }
  }
}

/** Popup.update L199-224 (no splash branch) — advance one popup; false = remove. */
function updatePopup(p: Popup): boolean {
  if (p.unit != null) {
    if (p.unit.dead) {
      // detach at the last position (upstream keeps following the dead
      // entity's frozen position — same visual result)
      p.ax = p.unit.x + p.offsetX;
      p.ay = p.unit.y + p.offsetY;
      p.unit = null;
    } else {
      p.ax = p.unit.x + p.offsetX;
      p.ay = p.unit.y + p.offsetY;
    }
  }
  if (p.floatTimer > 0) {
    p.floatTimer = Math.max(0, p.floatTimer - Time.delta);
  } else {
    p.life -= Time.delta;
  }
  return p.life > 0;
}

/** Popup.draw L182-197. */
const tmpColor = new Color();
function drawPopup(p: Popup): void {
  if (p.amount <= 0.01) return;
  const progress = 1 - Math.max(p.life, 0) / POPUP_LIFETIME; // Decal fin()
  const aEase = alphaEase(progress);
  const scale = p.scale * aEase * Math.max(effectScale(p) / 8, 1);
  if (scale <= 0.01) return;

  Draw.z(Layer.overlayUI);
  const base = p.heal ? Pal.heal : Pal.health;
  tmpColor.setc(base).aof(aEase);
  drawWorldText(autoFixed(p.amount), p.ax, p.ay, scale, tmpColor);
}

/** The single drawOverlays callback (update + draw all popups). */
function renderPopups(): void {
  if (!damagePopupPref.get() || state.isMenu) return;
  for (const [id, p] of popups) {
    if (!updatePopup(p)) popups.delete(id);
  }
  for (const [id, p] of healPopups) {
    if (!updatePopup(p)) healPopups.delete(id);
  }
  for (const p of popups.values()) drawPopup(p);
  for (const p of healPopups.values()) drawPopup(p);
  Draw.reset();
}

/** DamagePopup.init L54-61. */
export function initDamagePopup(): void {
  Events.run(Trigger.afterGameUpdate, pollHealth);
  renderer.drawOverlays.push(renderPopups);
  Events.on(ResetEvent, () => {
    popups.clear();
    healPopups.clear();
    lastHealth.clear();
  });
}

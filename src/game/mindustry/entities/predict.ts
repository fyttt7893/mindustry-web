/**
 * Predict — target-intercept solver. 1:1 port of
 * mindustry/entities/Predict.java (v159.7, 105 lines).
 *
 * Calculates intercept (lead) positions of moving targets for shooters:
 * solves the quadratic |dst + v_dst·t − src| = v_bullet·t for the smallest
 * positive flight time t and returns the predicted impact position.
 *
 * DEVIATIONS (documented):
 * - Java's `Hitboxc.deltaX()/deltaY()` (position delta since last frame,
 *   `x - lastX`) are resolved structurally: an explicit `deltaX()` method if
 *   present, else `vel.x * Time.delta` (the per-frame move applied by
 *   VelComp.update — identical except when movement is blocked by walls),
 *   else 0 (static entities: buildings, logic positions).
 * - Java's static shared scratch Vec2s (`vec`, `vresult`) are kept: the
 *   returned Vec2 is REUSED between calls — read x/y immediately, like Java
 *   callers do ("Do not call from multiple threads!").
 */
import { Vec2 } from '../../arc/util/math';
import { Time } from '../../arc/util/time';

/** Java Position + Hitboxc contract subset needed here. */
export interface PredictPos {
  x: number;
  y: number;
  /** per-frame X delta (Java Hitboxc.deltaX); optional for static entities. */
  deltaX?(): number;
  deltaY?(): number;
}

/** Java BulletType contract subset (speed + keepVelocity). */
export interface PredictBullet {
  speed: number;
  /** Java BulletType.keepVelocity (default true). */
  keepVelocity?: boolean;
}

// Java: private static final Vec2 vec/vresult — reused scratch vectors.
const vec = new Vec2();
const vresult = new Vec2();

/** Resolve a Hitboxc per-frame X delta (see header note). */
function deltaXOf(e: PredictPos): number {
  if (typeof e.deltaX === 'function') return e.deltaX();
  const vel = (e as { vel?: Vec2 | null }).vel;
  return vel != null ? vel.x * Time.delta : 0;
}

function deltaYOf(e: PredictPos): number {
  if (typeof e.deltaY === 'function') return e.deltaY();
  const vel = (e as { vel?: Vec2 | null }).vel;
  return vel != null ? vel.y * Time.delta : 0;
}

/**
 * Java Predict.quad (Predict.java L87-104) — quadratic `ax² + bx + c = 0`
 * solutions in a shared Vec2 (null when no real solution exists).
 *
 * UPSTREAM QUIRK (kept 1:1): in the degenerate LINEAR case (|a| < 1e-6,
 * |b| >= 1e-6 — target per-tick speed exactly equals the bullet speed), Java
 * L93 computes `vec.set(-c / b, -c / b)` but NEVER ASSIGNS `sol` — quad
 * returns null and intercept() falls back to the target's current position.
 */
function quad(a: number, b: number, c: number): Vec2 | null {
  let sol: Vec2 | null = null;
  if (Math.abs(a) < 1e-6) {
    if (Math.abs(b) < 1e-6) {
      sol = Math.abs(c) < 1e-6 ? vec.set(0, 0) : null;
    } else {
      // Java: vec.set(-c / b, -c / b) — sol is NOT assigned (returns null).
      vec.set(-c / b, -c / b);
    }
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const d = Math.sqrt(disc);
      const a2 = 2 * a;
      sol = vec.set((-b - d) / a2, (-b + d) / a2);
    }
  }
  return sol;
}

export const Predict = {
  /**
   * Java Predict.intercept(float, float, float, float, float, float, float)
   * (Predict.java L27-53). Input velocities are PER-FRAME deltas (divided by
   * Time.delta to get per-tick velocity here, exactly like Java).
   * @param srcx X of shooter
   * @param srcy Y of shooter
   * @param dstx X of target
   * @param dsty Y of target
   * @param dstvx X velocity of target (subtract shooter X velocity if needed)
   * @param dstvy Y velocity of target (subtract shooter Y velocity if needed)
   * @param v speed of bullet
   * @return the intercept location (shared scratch — do not retain)
   */
  intercept(srcx: number, srcy: number, dstx: number, dsty: number, dstvx: number, dstvy: number, v: number): Vec2 {
    dstvx /= Time.delta;
    dstvy /= Time.delta;
    const tx = dstx - srcx;
    const ty = dsty - srcy;

    // Get quadratic equation components
    const a = dstvx * dstvx + dstvy * dstvy - v * v;
    const b = 2 * (dstvx * tx + dstvy * ty);
    const c = tx * tx + ty * ty;

    // Solve quadratic
    const ts = quad(a, b, c);

    // Find smallest positive solution
    const sol = vresult.set(dstx, dsty);
    if (ts != null) {
      const t0 = ts.x, t1 = ts.y;
      let t = Math.min(t0, t1);
      if (t < 0) t = Math.max(t0, t1);
      if (t > 0) {
        sol.set(dstx + dstvx * t, dsty + dstvy * t);
      }
    }

    return sol;
  },

  /** Java intercept(Position src, Position dst, float v) (L55-57) — routes
   *  through the 5-arg overload, i.e. useSrcVelocity = TRUE. */
  interceptPos(src: PredictPos, dst: PredictPos, v: number): Vec2 {
    return Predict.interceptFull(src, dst, 0, 0, true, v);
  },

  /** Java intercept(Position src, Position dst, BulletType bullet) (L59-61):
   *  `keepVelocity` decides whether the SHOOTER's velocity is subtracted
   *  (bullets that inherit it fly with the shooter's speed). */
  interceptBullet(src: PredictPos, dst: PredictPos, bullet: PredictBullet): Vec2 {
    return Predict.interceptFull(src, dst, 0, 0, bullet.keepVelocity ?? true, bullet.speed);
  },

  /** Java intercept(src, dst, offsetx, offsety, v) (L63-65) — shooter
   *  velocity always subtracted. */
  interceptOffset(src: PredictPos, dst: PredictPos, offsetx: number, offsety: number, v: number): Vec2 {
    return Predict.interceptFull(src, dst, offsetx, offsety, true, v);
  },

  /** Java intercept(src, dst, offsetx, offsety, useSrcVelocity, v) (L67-78). */
  interceptFull(src: PredictPos, dst: PredictPos, offsetx: number, offsety: number, useSrcVelocity: boolean, v: number): Vec2 {
    let ddx = 0, ddy = 0;
    ddx += deltaXOf(dst);
    ddy += deltaYOf(dst);
    if (useSrcVelocity) {
      ddx -= deltaXOf(src);
      ddy -= deltaYOf(src);
    }
    return Predict.intercept(src.x, src.y, dst.x + offsetx, dst.y + offsety, ddx, ddy, v);
  },

  /**
   * Java intercept(Hitboxc src, Hitboxc dst, float v) (L83-85). NOTE: faithfully
   * reproduces the UPSTREAM BUG — the Y component reuses `src.deltaX()`
   * (Predict.java L84). Unused by vanilla callers; kept for completeness.
   */
  interceptHitbox(src: PredictPos, dst: PredictPos, v: number): Vec2 {
    return Predict.intercept(
      src.x, src.y, dst.x, dst.y,
      deltaXOf(dst) - deltaXOf(src) / (2 * Time.delta),
      deltaYOf(dst) - deltaXOf(src) / (2 * Time.delta),
      v,
    );
  },
};

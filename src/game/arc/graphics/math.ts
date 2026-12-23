/**
 * [W1-D COMPAT SHIM] `graphics/color.ts` imports './math' but the math port
 * lives in `arc/util/math.ts`. This re-export fixes resolution for every
 * consumer of Color. If the lead moves/fixes math, this file can be deleted.
 */
export * from '../util/math';

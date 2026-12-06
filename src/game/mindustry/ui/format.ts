/**
 * format.ts — CANONICAL port of UI.formatAmount (Java v159.7).
 *
 * Java: mindustry/core/src/mindustry/core/UI.java L793-809. Suffixes are read
 * once in UI.load() (L187-189) from the bundle (bundle.properties L1374-1376:
 * unit.thousands = "k", unit.millions = "mil", unit.billions = "b").
 *
 * Shared module (W12-F7 / R9b C2): ui.ts, dialogs-info.ts and
 * dialogs-techtree.ts each carried a divergent local copy — ui.ts and
 * dialogs-info.ts missed the ≥1000 tier (Java L804-805:
 * `sign + Strings.fixed(mag / 1000f, 1) + "[gray]" + thousands + "[]"`, so
 * 2500 → "2.5k"), and the techtree copy additionally stripped the trailing
 * ".0" (vanilla Strings.fixed keeps it: 1000 → "1.0k"). All three now import
 * this one copy (ui.ts already imports dialogs-info.ts, so it cannot host the
 * shared function itself — import cycle).
 */
import { Core } from '@/game/core';

/** arc Strings.fixed (arc/util/Strings.java L727-760) — fixed decimal places,
 *  truncating (no rounding), trailing zeros KEPT. */
export function fixedStr(d: number, decimalPlaces: number): string {
  const negative = d < 0;
  const abs = Math.abs(d);
  const dec = String(Math.trunc(abs * Math.pow(10, decimalPlaces) + 0.0001));
  if (decimalPlaces === 0) return (negative ? '-' : '') + dec;
  const decimalPosition = dec.length - decimalPlaces;
  let result = negative ? '-' : '';
  if (decimalPosition > 0) {
    result += `${dec.substring(0, decimalPosition)}.${dec.substring(decimalPosition)}`;
  } else {
    result += '0.';
    for (let i = decimalPosition; i < 0; i++) result += '0';
    result += dec;
  }
  return result;
}

/** Bundle suffix lookup with the vanilla values as fallbacks (UI.java L187-189). */
function suffix(key: string, fallback: string): string {
  const b = Core.bundle;
  return b != null && b.has(key) ? b.get(key) : fallback;
}

/**
 * UI.formatAmount — Java-exact tier list (UI.java L793-809):
 *   mag >= 1e9    → sign + fixed(mag/1e9, 1) + "[gray]" + billions  + "[]"
 *   mag >= 1e6    → sign + fixed(mag/1e6, 1) + "[gray]" + millions  + "[]"
 *   mag >= 10_000 → number/1000 (int division, sign included) + "[gray]" + thousands + "[]"
 *   mag >= 1000   → sign + fixed(mag/1000, 1) + "[gray]" + thousands + "[]"   (W12-R9 C2)
 *   else          → number
 */
export function formatAmount(number: number): string {
  // prevent bars displaying erroneous representations of casted infinities
  if (!Number.isFinite(number)) return number > 0 ? '∞' : '-∞';
  const mag = Math.abs(number);
  const sign = number < 0 ? '-' : '';
  if (mag >= 1_000_000_000) return `${sign}${fixedStr(mag / 1_000_000_000, 1)}[gray]${suffix('unit.billions', 'b')}[]`;
  if (mag >= 1_000_000) return `${sign}${fixedStr(mag / 1_000_000, 1)}[gray]${suffix('unit.millions', 'mil')}[]`;
  if (mag >= 10_000) return `${Math.trunc(number / 1000)}[gray]${suffix('unit.thousands', 'k')}[]`;
  if (mag >= 1000) return `${sign}${fixedStr(mag / 1000, 1)}[gray]${suffix('unit.thousands', 'k')}[]`;
  return `${Math.trunc(number)}`;
}

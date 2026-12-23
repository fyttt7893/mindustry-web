// W13-R2: formatAmount tier verification vs Java UI.java L791-809 expectations.
import { formatAmount, fixedStr } from '@/game/mindustry/ui/format';
import { Core } from '@/game/core';
// headless: no bundle → suffix fallbacks (vanilla values)
const cases: [number, string][] = [
  [0, '0'], [999, '999'], [1000, '1.0[gray]k[]'], [2500, '2.5[gray]k[]'],
  [9999, '9.9[gray]k[]'], [10000, '10[gray]k[]'], [12345, '12[gray]k[]'],
  [999999, '999[gray]k[]'], [1000000, '1.0[gray]mil[]'], [2500000, '2.5[gray]mil[]'],
  [999999999, '1000.0[gray]mil[]'], [1000000000, '1.0[gray]b[]'],
  [-2500, '-2.5[gray]k[]'], [-12345, '-12[gray]k[]'], [-1500000, '-1.5[gray]mil[]'],
  [Infinity, '∞'], [-Infinity, '-∞'],
];
let fails = 0;
for (const [n, want] of cases) {
  const got = formatAmount(n);
  if (got !== want) { console.log(`FAIL ${n}: got ${got} want ${want}`); fails++; }
}
// -10000 tier uses number (int div): Math.trunc(-10000/1000) = -10 → '-10[gray]k[]'
console.log('neg 10000 →', formatAmount(-10000), '(want -10[gray]k[])');
console.log(fails === 0 ? 'ALL PASS' : `${fails} FAILURES`);

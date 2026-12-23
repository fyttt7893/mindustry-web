/* W20-A9: pixel analysis for #9 splash evidence — mean channel stats + frame diff */
import sharp from 'sharp';

const files = process.argv.slice(2);
const stats: Record<string, any> = {};
for (const f of files) {
  const img = sharp(f);
  const st = await img.stats();
  const [ch0, ch1, ch2] = st.channels.map((c) => Math.round(c.mean * 10) / 10);
  console.log(`${f.split('/').pop()}: mean RGB=(${ch0},${ch1},${ch2}) stdev=(${st.channels.map((c) => Math.round(c.stdev)).join(',')})`);
}
if (files.length >= 2) {
  for (let i = 0; i + 1 < files.length; i++) {
    const [a, b] = [files[i], files[i + 1]];
    const base = `${a.split('/').pop()}_vs_${b.split('/').pop()}`;
    const { data: da } = await sharp(a).raw().toBuffer({ resolveWithObject: true });
    const { data: db, info } = await sharp(b).raw().toBuffer({ resolveWithObject: true });
    if (da.length !== db.length) { console.log(`${base}: size mismatch`); continue; }
    let diff = 0;
    for (let p = 0; p < da.length; p += 4) {
      if (Math.abs(da[p] - db[p]) > 12 || Math.abs(da[p + 1] - db[p + 1]) > 12 || Math.abs(da[p + 2] - db[p + 2]) > 12) diff++;
    }
    const pct = ((diff / (da.length / 4)) * 100).toFixed(2);
    console.log(`${base}: changed-pixels=${diff} (${pct}% of ${info.width}x${info.height})`);
  }
}

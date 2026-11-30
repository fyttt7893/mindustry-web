// Reproduce the outline font '0' rasterization stages to find which layer fills the counter.
const family = 'mindustry-font';
async function main() {
  const data = await Bun.file('/home/z/my-project/public/assets/fonts/font.woff').arrayBuffer();
  const face = new FontFace(family, data);
  await face.load();
  const cssFont = `18px ${family}`;
  const W = 24, H = 24;
  const cv = new (globalThis.OffscreenCanvas ?? Object) W ? null : null; // placeholder
}
void main();

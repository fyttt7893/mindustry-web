/* W12-A2b: headless layout harness — reproduce the settings slider/check rows
 * with the REAL arc scene classes and print element bounds, to find why slider
 * rows render text ABOVE a 13px track instead of overlaid (Java Stack layout).
 * No GL needed: widgets are only laid out, never drawn. */
import { Table, Stack, Cell } from '@/game/arc/scene/table';
import { Slider, SliderStyle, Label, LabelStyle, ProgressBarStyle } from '@/game/arc/scene/widgets';
import type { Drawable } from '@/game/arc/scene/drawable';
import { BaseDrawable } from '@/game/arc/scene/drawable';
import type { Font } from '@/game/arc/graphics/font';

/** Fake font with the real def-font metrics (size 18 ≈ capHeight 14, lineHeight 21). */
const fakeFont = {
  lineHeight: 21,
  capHeight: 14,
  descent: -4,
  data: { descent: -4 },
  getWidth: (s: string) => s.length * 9,
  draw: () => { /* noop */ },
} as unknown as Font;

function texDrawable(w: number, h: number, pad = 0): Drawable {
  const d = new BaseDrawable();
  d.setMinWidth(w);
  d.setMinHeight(h);
  d.setLeftWidth(pad);
  d.setRightWidth(pad);
  d.setTopHeight(pad);
  d.setBottomHeight(pad);
  return d;
}

/** slider-back 36x27 splits 4,4,4,4 → left/right/top/bottom width 4 */
const sliderBack = texDrawable(36, 27, 4);
/** slider-knob 29x42 */
const sliderKnob = texDrawable(29, 42, 0);

const sliderStyle = new SliderStyle();
(sliderStyle as ProgressBarStyle & { background: Drawable | null }).background = sliderBack;
(sliderStyle as unknown as { knob: Drawable | null }).knob = sliderKnob;

const outlineStyle = new LabelStyle(fakeFont, { r: 1, g: 1, b: 1, a: 1 } as never);

function dump(el: { x: number; y: number; width: number; height: number }, name: string): void {
  console.log(`  ${name}: x=${el.x.toFixed(1)} y=${el.y.toFixed(1)} w=${el.width.toFixed(1)} h=${el.height.toFixed(1)}`);
}

// ---- slider row (SettingsMenuDialog.SliderSetting.add verbatim) ----
function buildSliderRow(table: Table): { slider: Slider; content: Table } {
  const slider = new Slider(0, 100, 1, false, sliderStyle);
  slider.setValue(25);
  const value = new Label('', outlineStyle);
  const content = new Table();
  content.add(new Label('UI Scale', outlineStyle)).left().growX().wrap();
  content.add(value).padLeft(10).right();
  content.margin(3, 33, 3, 33);
  content.touchable = 'disabled';
  const stack = new Stack(slider, content);
  table.add(stack).width(500).left().padTop(4);
  table.row();
  return { slider, content };
}

const table = new Table();
table.left();
const { slider, content } = buildSliderRow(table);

// emulate the scrollpane giving the table its width
table.setSize(600, 100);
table.validate();

console.log('SLIDER ROW (outer table 600x100):');
console.log(`stack pref: w=${(table as unknown as { cells: Cell[] }).cells[0] ? 'n/a' : ''}`);
dump(slider, 'slider');
dump(content, 'content');
for (const c of content.children) dump(c as unknown as { x: number; y: number; width: number; height: number }, '  content-child');
console.log(`content margins: t=${content.getMarginTop()} l=${content.getMarginLeft()} b=${content.getMarginBottom()} r=${content.getMarginRight()}`);
console.log(`slider prefH=${slider.getPrefHeight()} prefW=${slider.getPrefWidth()} knobH=${sliderKnob.getMinHeight()}`);
console.log(`stack children: ${(slider.parent as unknown as { children: unknown[] }).children.length}`);
dump(slider.parent as unknown as { x: number; y: number; width: number; height: number }, 'stack');

/**
 * drawtext.ts — world-space outlined text helper for the MindustryX port.
 *
 * Java sources:
 *   TinyLake/MindustryX `src/mindustryX/features/func/drawText.kt`
 *   (FuncX.drawText — the mod's shared "draw scaled text in the world" used
 *   by RenderExt.drawMouseInfo L341, ArcRadar labels, drawBars progress
 *   text, ...). The upstream calls `Fonts.outline.draw(label, x, y, color,
 *   scale)` inside the world render pass.
 *   The projection/scale bracket (setUseIntegerPositions(false) + setScale +
 *   restore in a finally) mirrors the vanilla port's WorldLabel.drawAt port
 *   (logic/mapobjectives.ts worldLabelDrawAt, WorldLabelComp.java L88-135) —
 *   including the W19-B2 F3 rule: Font.setScale is RELATIVE, so a leaked
 *   scale would corrupt every later text of that font.
 */
import { Core } from '@/game/core';
import { Color } from '@/game/arc/graphics/color';
import { GlyphLayout, Align, Font } from '@/game/arc/graphics/font';
import { Draw } from '@/game/arc/graphics/batch';
import { Layer } from '@/game/mindustry/graphics/layer';

/** Outline font accessor (Fonts.outline; null before fonts load). */
function outlineFont(): Font | null {
  const fonts = Core.fonts;
  if (fonts === null) return null;
  return fonts.get('outline') ?? null;
}

/**
 * Draws `text` centered at world (x, y) at `fontScale` (1 = the outline
 * font's natural 18px size × the scale — MindustryX popup labels use
 * 0.25..0.5). Draw.z is set to `Layer.overlayUI` by the caller's pass; this
 * helper only touches the font bracket.
 */
export function drawWorldText(text: string, x: number, y: number, fontScale: number, color: Color, align: number = Align.center): void {
  if (text.length === 0) return;
  const font = outlineFont();
  if (font === null) return;

  const ints = font.usesIntegerPositions();
  font.setUseIntegerPositions(false);
  font.setScale(fontScale);
  try {
    const layout = new GlyphLayout();
    layout.setText(font, text);
    // center the cap-line box on (x, y) — worldLabelDrawAt L160-172 math
    let dx = x;
    let dy = y + layout.height / 2;
    if ((align & Align.left) !== 0) dx += layout.width / 2;
    else if ((align & Align.right) !== 0) dx -= layout.width / 2;
    font.drawWorld(text, dx, dy, color, align, 0);
  } finally {
    // RELATIVE scale — MUST restore (W19-B2 F3)
    Draw.reset();
    font.setScale(1);
    font.setUseIntegerPositions(ints);
  }
}

/** Measure a world-text layout at the given scale (width/height in world units). */
export function measureWorldText(text: string, fontScale: number): { width: number; height: number } | null {
  const font = outlineFont();
  if (font === null) return null;
  const ints = font.usesIntegerPositions();
  font.setUseIntegerPositions(false);
  font.setScale(fontScale);
  try {
    const layout = new GlyphLayout();
    layout.setText(font, text);
    return { width: layout.width, height: layout.height };
  } finally {
    font.setScale(1);
    font.setUseIntegerPositions(ints);
  }
}

/** The overlay z the mod draws its world labels at (Java Draw.z(Layer.overlayUI)). */
export const overlayZ = Layer.overlayUI;

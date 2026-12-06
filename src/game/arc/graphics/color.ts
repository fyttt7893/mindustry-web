/**
 * Color — port of arc.graphics.Color + Colors registry.
 * Internal float rgb 0..1, packed as 0xAARRGGBB ints for rendering.
 */
import { Mathf } from './math';

export class Color {
  r = 0; g = 0; b = 0; a = 1;

  constructor(r = 0, g = 0, b = 0, a = 1) { this.r = r; this.g = g; this.b = b; this.a = a; }

  static white = new Color(1, 1, 1, 1);
  static black = new Color(0, 0, 0, 1);
  static clear = new Color(0, 0, 0, 0);
  static gray = new Color(0.5, 0.5, 0.5, 1);
  static lightGray = new Color(0.75, 0.75, 0.75, 1);
  static darkGray = new Color(0.25, 0.25, 0.25, 1);
  static red = new Color(1, 0, 0, 1);
  static green = new Color(0, 1, 0, 1);
  static blue = new Color(0, 0, 1, 1);
  static orange = new Color(1, 0.5, 0, 1);
  static yellow = new Color(1, 1, 0, 1);
  static magenta = new Color(1, 0, 1, 1);
  static cyan = new Color(0, 1, 1, 1);
  static forest = new Color(0.11, 0.47, 0.09, 1);
  static olive = new Color(0.42, 0.5, 0.06, 1);
  static purple = new Color(0.5, 0, 0.5, 1);
  // Java: arc/graphics/Color.java L52 — scarlet = new Color(0xff341cff) =
  // (1, 0x34/255, 0x1c/255) (W12-R5 D6; was (1, 0.14, 0.14) — wrong hex).
  static scarlet = new Color(1, 0x34 / 255, 0x1c / 255, 1);
  static pink = new Color(1, 0.68, 0.81, 1);
  static coral = new Color(1, 0.5, 0.31, 1);
  static brown = new Color(0.45, 0.29, 0.07, 1);
  static tan = new Color(0.82, 0.71, 0.55, 1);
  static slate = new Color(0.26, 0.30, 0.39, 1);
  static gold = new Color(1, 0.8, 0.25, 1);

  set(r: number, g: number, b: number, a = 1): this { this.r = r; this.g = g; this.b = b; this.a = a; return this; }
  setc(o: Color): this { return this.set(o.r, o.g, o.b, o.a); }
  cpy(): Color { return new Color(this.r, this.g, this.b, this.a); }
  /** sets from hex string like "#ff0000" or "#ff0000ff" */
  setHex(hex: string): this {
    let h = hex.startsWith('#') ? hex.slice(1) : hex;
    if (h.length === 6) h += 'ff';
    const v = parseInt(h, 16);
    return this.rgba8888(v);
  }
  /** set from packed 0xRRGGBBAA (arc rgba8888 layout) */
  rgba8888(v: number): this {
    this.r = ((v >>> 24) & 0xff) / 255;
    this.g = ((v >>> 16) & 0xff) / 255;
    this.b = ((v >>> 8) & 0xff) / 255;
    this.a = (v & 0xff) / 255;
    return this;
  }
  /** Mindustry/arc style: hex int 0xAARRGGBB ("rgba" in java code via Color.valueOf(int)) */
  setInt(v: number): this {
    // arc Color(int rgba) treats as r<<24|g<<16|b<<8|a — but Mindustry hex literals like 0xff0000ff
    // In arc, valueOf("#rrggbbaa") => rgba8888 layout. Treat same as rgba8888.
    return this.rgba8888(v >>> 0);
  }
  packRgba(): number {
    return ((this.r * 255) << 24 | (this.g * 255) << 16 | (this.b * 255) << 8 | this.a * 255) >>> 0;
  }
  /** packed ABGR float used by SpriteBatch color attribute (little endian rgba byte layout) */
  abgrPacked(): number {
    return (
      ((this.a * 255) << 24) | ((this.b * 255) << 16) | ((this.g * 255) << 8) | (this.r * 255)
    ) >>> 0;
  }
  mul(o: Color): this { this.r *= o.r; this.g *= o.g; this.b *= o.b; this.a *= o.a; return this; }
  mulFloat(v: number): this { this.r *= v; this.g *= v; this.b *= v; this.a *= v; return this; }
  lerp(o: Color, t: number): this {
    this.r = Mathf.lerp(this.r, o.r, t);
    this.g = Mathf.lerp(this.g, o.g, t);
    this.b = Mathf.lerp(this.b, o.b, t);
    this.a = Mathf.lerp(this.a, o.a, t);
    return this;
  }
  write(string: string): this { return this.setHex(string); }
  valueOf(v: string): this { return this.setHex(v); }
  aof(v: number): this { this.a = v; return this; }
  lightness(): number { return (this.r + this.g + this.b) / 3; }
  isZero(): boolean { return this.r === 0 && this.g === 0 && this.b === 0 && this.a === 0; }
  toString(): string {
    const to2 = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
    return `#${to2(this.r)}${to2(this.g)}${to2(this.b)}${to2(this.a)}`;
  }
  /** Mindustry's gray() helper */
  gray(v: number): this { return this.set(v, v, v, 1); }

  hue(): number {
    const max = Math.max(this.r, this.g, this.b), min = Math.min(this.r, this.g, this.b);
    if (max === min) return 0;
    const d = max - min;
    let h = 0;
    if (max === this.r) h = ((this.g - this.b) / d) % 6;
    else if (max === this.g) h = (this.b - this.r) / d + 2;
    else h = (this.r - this.g) / d + 4;
    return ((h * 60) % 360 + 360) % 360;
  }
  saturation(): number {
    const max = Math.max(this.r, this.g, this.b), min = Math.min(this.r, this.g, this.b);
    return max === 0 ? 0 : (max - min) / max;
  }
  value(): number { return Math.max(this.r, this.g, this.b); }
  fromHSV(h: number, s: number, v: number): this {
    const c = v * s, hh = (h % 360) / 60, x = c * (1 - Math.abs((hh % 2) - 1));
    let r = 0, g = 0, b = 0;
    if (hh >= 0 && hh < 1) { r = c; g = x; }
    else if (hh < 2) { r = x; g = c; }
    else if (hh < 3) { g = c; b = x; }
    else if (hh < 4) { g = x; b = c; }
    else if (hh < 5) { r = x; b = c; }
    else { r = c; b = x; }
    const m = v - c;
    return this.set(r + m, g + m, b + m, 1);
  }
  shiftHue(deg: number): this { return this.fromHSV(this.hue() + deg, this.saturation(), this.value()); }
}

/** arc.graphics.Colors — named color registry (Mindustry adds its palette at ui layer). */
export const Colors = new Map<string, Color>();
export function putColor(name: string, hex: string): Color {
  const c = new Color().setHex(hex);
  Colors.set(name, c);
  return c;
}
putColor('white', '#ffffff');
putColor('black', '#000000');
putColor('gray', '#808080');
putColor('lightgray', '#c0c0c0');
putColor('darkgray', '#404040');
putColor('red', '#ff0000');
putColor('green', '#00ff00');
putColor('blue', '#0000ff');
putColor('orange', '#ff8000');
putColor('yellow', '#ffff00');
putColor('accent', '#ffd37f'); // Mindustry Pal.accent
putColor('stat', '#ffd37f');

/** Texture — port of arc.graphics.Texture (WebGL2). */
import type { TextureFilterName, TextureWrapName } from './region';

const GL_FILTERS: Record<TextureFilterName, number> = {
  nearest: 0x2600, // NEAREST
  linear: 0x2601, // LINEAR
  mipmap: 0x2703, // LINEAR_MIPMAP_LINEAR
  mipmapNearestNearest: 0x2700,
  mipmapLinearNearest: 0x2701,
  mipmapNearestLinear: 0x2702,
  mipmapLinearLinear: 0x2703,
};
const GL_WRAPS: Record<TextureWrapName, number> = {
  mirroredRepeat: 0x8370,
  clampToEdge: 0x812F,
  repeat: 0x2901,
};

export class Texture {
  glTexture: WebGLTexture | null = null;
  width = 0;
  height = 0;
  useMipMaps = false;
  minFilter: TextureFilterName = 'linear';
  magFilter: TextureFilterName = 'linear';
  wrapX: TextureWrapName = 'clampToEdge';
  wrapY: TextureWrapName = 'clampToEdge';
  private gl: WebGL2RenderingContext | null = null;

  /** The context this texture was created on (detects Fast Refresh canvas swaps). */
  get glContext(): WebGL2RenderingContext | null {
    return this.gl;
  }

  static fromImage(gl: WebGL2RenderingContext, source: TexImageSource, opts?: Partial<Pick<Texture, 'minFilter' | 'magFilter' | 'wrapX' | 'wrapY'>>): Texture {
    const tex = new Texture();
    tex.gl = gl;
    tex.glTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex.glTexture);
    // all TextureRegion UVs assume bottom-up texel layout (arc semantics):
    // upload images flipped (ImageBitmaps must be created pre-flipped — they
    // ignore this flag in most browsers).
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    tex.width = (source as ImageBitmap | HTMLImageElement).width;
    tex.height = (source as ImageBitmap | HTMLImageElement).height;
    tex.minFilter = opts?.minFilter ?? 'linear';
    tex.magFilter = opts?.magFilter ?? 'linear';
    tex.wrapX = opts?.wrapX ?? 'clampToEdge';
    tex.wrapY = opts?.wrapY ?? 'clampToEdge';
    tex.useMipMaps = tex.minFilter.startsWith('mipmap');
    tex.applyFilters();
    return tex;
  }

  /** create empty texture sized w*h (for glyph pages / render targets) */
  static empty(gl: WebGL2RenderingContext, width: number, height: number): Texture {
    const tex = new Texture();
    tex.gl = gl;
    tex.width = width; tex.height = height;
    tex.glTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex.glTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    tex.applyFilters();
    return tex;
  }

  setFilter(min: TextureFilterName, mag: TextureFilterName): void {
    this.minFilter = min; this.magFilter = mag;
    this.useMipMaps = min.startsWith('mipmap');
    this.applyFilters();
  }
  setWrap(x: TextureWrapName, y: TextureWrapName): void {
    this.wrapX = x; this.wrapY = y;
    if (!this.gl || !this.glTexture) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.glTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, GL_WRAPS[x]);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, GL_WRAPS[y]);
  }
  applyFilters(): void {
    if (!this.gl || !this.glTexture) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.glTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, GL_FILTERS[this.minFilter]);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, GL_FILTERS[this.magFilter]);
    if (this.useMipMaps) gl.generateMipmap(gl.TEXTURE_2D);
  }
  bind(unit = 0): void {
    if (!this.gl || !this.glTexture) return;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.glTexture);
  }
  /** upload subimage pixels (rgba8) — used by glyph cache updates */
  uploadSub(x: number, y: number, w: number, h: number, pixels: Uint8Array | ImageData): void {
    if (!this.gl || !this.glTexture) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.glTexture);
    if (pixels instanceof ImageData) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.data.buffer));
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    }
  }
  dispose(): void {
    if (this.gl && this.glTexture) this.gl.deleteTexture(this.glTexture);
    this.glTexture = null;
  }
}

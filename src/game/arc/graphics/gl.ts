/**
 * GL — thin typed WebGL2 wrapper.
 * Port of the subset of arc.graphics.gl (GL20/GL30 + arc.graphics.gl.Shader's
 * compile/link path) that this engine needs.
 *
 * Design: the raw WebGL2 context is exposed as `gl.raw`; GL constants are NOT
 * re-wrapped — call sites use `gl.raw.TEXTURE_2D` etc. (numbers).
 * Only helpers with added value (program compile/link with detailed error logs,
 * per-program uniform location caching, framebuffer status check, human readable
 * error names) are implemented here.
 */
export class GL {
  readonly raw: WebGL2RenderingContext;

  /** per-program uniform location cache (null = cached "not found") */
  private readonly uniformLocations = new WeakMap<WebGLProgram, Map<string, WebGLUniformLocation | null>>();

  constructor(raw: WebGL2RenderingContext) {
    this.raw = raw;
  }

  //////////////////////////////////////////////////////////////////////////////////////
  // region program / shader

  /**
   * Compiles a vertex + fragment shader pair and links them into a program.
   * Throws a detailed error (compile log + numbered source lines / link log) on failure,
   * mirroring arc.graphics.gl.Shader's "Failed to compile shader: log" behavior.
   */
  createProgram(vertexSrc: string, fragmentSrc: string): WebGLProgram {
    const gl = this.raw;
    const vertex = this.compileShader(gl.VERTEX_SHADER, vertexSrc);
    let fragment: WebGLShader;
    try {
      fragment = this.compileShader(gl.FRAGMENT_SHADER, fragmentSrc);
    } catch (e) {
      gl.deleteShader(vertex);
      throw e;
    }

    const program = gl.createProgram();
    if (!program) throw new Error('GL.createProgram: gl.createProgram() returned null');
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    // shaders are only needed for linking; mark them for deletion
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? '(no log)';
      gl.deleteProgram(program);
      throw new Error(`GL.createProgram: program link failed:\n${log}`);
    }
    return program;
  }

  private compileShader(type: number, src: string): WebGLShader {
    const gl = this.raw;
    const shader = gl.createShader(type);
    if (!shader) throw new Error('GL.compileShader: gl.createShader() returned null');
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const kind = type === gl.VERTEX_SHADER ? 'vertex' : 'fragment';
      const log = gl.getShaderInfoLog(shader) ?? '(no log)';
      const numbered = src.split('\n')
        .map((line, i) => `${String(i + 1).padStart(4, ' ')}| ${line}`)
        .join('\n');
      gl.deleteShader(shader);
      throw new Error(
        `GL.createProgram: ${kind} shader compile failed:\n${log}\n` +
        `---- ${kind} source ----\n${numbered}`
      );
    }
    return shader;
  }

  /** Cached gl.getUniformLocation. Caches "not found" (null) results too. */
  getUniformLocationCached(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    let cache = this.uniformLocations.get(program);
    if (!cache) {
      cache = new Map();
      this.uniformLocations.set(program, cache);
    }
    if (!cache.has(name)) {
      cache.set(name, this.raw.getUniformLocation(program, name));
    }
    return cache.get(name) ?? null;
  }

  useProgram(program: WebGLProgram | null): void {
    this.raw.useProgram(program);
  }

  deleteProgram(program: WebGLProgram): void {
    this.raw.deleteProgram(program);
  }

  // endregion

  //////////////////////////////////////////////////////////////////////////////////////
  // region buffers / VAO

  createBuffer(): WebGLBuffer {
    const b = this.raw.createBuffer();
    if (!b) throw new Error('GL.createBuffer: gl.createBuffer() returned null');
    return b;
  }

  createVertexArray(): WebGLVertexArrayObject {
    const v = this.raw.createVertexArray();
    if (!v) throw new Error('GL.createVertexArray: gl.createVertexArray() returned null');
    return v;
  }

  bindBuffer(target: number, buffer: WebGLBuffer | null): void {
    this.raw.bindBuffer(target, buffer);
  }

  bindVertexArray(vao: WebGLVertexArrayObject | null): void {
    this.raw.bindVertexArray(vao);
  }

  /** uploads (allocates) a buffer's datastore */
  bufferData(target: number, data: ArrayBufferView, usage: number): void;
  /** allocates a buffer datastore of sizeInBytes bytes (contents undefined) */
  bufferData(target: number, sizeInBytes: number, usage: number): void;
  bufferData(target: number, dataOrSize: ArrayBufferView | number, usage: number): void {
    this.raw.bufferData(target, dataOrSize as ArrayBufferView, usage);
  }

  /** updates part of a buffer's datastore; offset in bytes */
  bufferSubData(target: number, offset: number, data: ArrayBufferView): void {
    this.raw.bufferSubData(target, offset, data);
  }

  deleteBuffer(buffer: WebGLBuffer): void {
    this.raw.deleteBuffer(buffer);
  }

  enableVertexAttribArray(index: number): void {
    this.raw.enableVertexAttribArray(index);
  }

  disableVertexAttribArray(index: number): void {
    this.raw.disableVertexAttribArray(index);
  }

  /** offset in bytes */
  vertexAttribPointer(index: number, size: number, type: number, normalized: boolean, stride: number, offset: number): void {
    this.raw.vertexAttribPointer(index, size, type, normalized, stride, offset);
  }

  // endregion

  //////////////////////////////////////////////////////////////////////////////////////
  // region state

  enable(cap: number): void { this.raw.enable(cap); }
  disable(cap: number): void { this.raw.disable(cap); }

  blendFunc(srcFactor: number, dstFactor: number): void {
    this.raw.blendFunc(srcFactor, dstFactor);
  }

  clearColor(r: number, g: number, b: number, a: number): void {
    this.raw.clearColor(r, g, b, a);
  }

  clear(mask: number): void {
    this.raw.clear(mask);
  }

  viewport(x: number, y: number, w: number, h: number): void {
    this.raw.viewport(x, y, w, h);
  }

  /** GL scissor coordinates: origin bottom-left, y up. */
  scissor(x: number, y: number, w: number, h: number): void {
    this.raw.scissor(x, y, w, h);
  }

  /** texture unit index (0..n), NOT the GL enum */
  activeTexture(unit: number): void {
    this.raw.activeTexture(this.raw.TEXTURE0 + unit);
  }

  bindTexture(target: number, texture: WebGLTexture | null): void {
    this.raw.bindTexture(target, texture);
  }

  deleteTexture(texture: WebGLTexture): void {
    this.raw.deleteTexture(texture);
  }

  // endregion

  //////////////////////////////////////////////////////////////////////////////////////
  // region drawing

  drawArrays(mode: number, first: number, count: number): void {
    this.raw.drawArrays(mode, first, count);
  }

  /** offset in bytes into the bound ELEMENT_ARRAY_BUFFER */
  drawElements(mode: number, count: number, type: number, offset: number): void {
    this.raw.drawElements(mode, count, type, offset);
  }

  // endregion

  //////////////////////////////////////////////////////////////////////////////////////
  // region framebuffers

  createFramebuffer(): WebGLFramebuffer {
    const fb = this.raw.createFramebuffer();
    if (!fb) throw new Error('GL.createFramebuffer: gl.createFramebuffer() returned null');
    return fb;
  }

  bindFramebuffer(target: number, framebuffer: WebGLFramebuffer | null): void {
    this.raw.bindFramebuffer(target, framebuffer);
  }

  framebufferTexture2D(target: number, attachment: number, textarget: number, texture: WebGLTexture | null, level: number): void {
    this.raw.framebufferTexture2D(target, attachment, textarget, texture, level);
  }

  /**
   * @return whether the framebuffer bound to `target` (default GL_FRAMEBUFFER) is complete
   */
  checkFramebufferStatus(target?: number): boolean {
    return this.raw.checkFramebufferStatus(target ?? this.raw.FRAMEBUFFER) === this.raw.FRAMEBUFFER_COMPLETE;
  }

  deleteFramebuffer(framebuffer: WebGLFramebuffer): void {
    this.raw.deleteFramebuffer(framebuffer);
  }

  // endregion

  //////////////////////////////////////////////////////////////////////////////////////
  // region errors

  private static readonly ERROR_NAMES: Record<number, string> = {
    0x0000: 'NO_ERROR',
    0x0500: 'INVALID_ENUM',
    0x0501: 'INVALID_VALUE',
    0x0502: 'INVALID_OPERATION',
    0x0503: 'STACK_OVERFLOW',
    0x0504: 'STACK_UNDERFLOW',
    0x0505: 'OUT_OF_MEMORY',
    0x0506: 'INVALID_FRAMEBUFFER_OPERATION',
    0x300e: 'CONTEXT_LOST_WEBGL',
  };

  /** drains the GL error flag and returns a human readable name ('NO_ERROR' when clean). */
  getError(): string {
    const err = this.raw.getError();
    if (err === 0) return 'NO_ERROR';
    // drain any pending errors so the flag is clean for the next caller
    let next = err;
    while (next !== 0) next = this.raw.getError();
    return GL.ERROR_NAMES[err] ?? `UNKNOWN_ERROR_0x${err.toString(16)}`;
  }

  // endregion
}

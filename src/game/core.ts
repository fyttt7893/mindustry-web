/**
 * Core singleton — mirrors arc.Core.
 * Mounted by the Web platform backend at boot (src/game/platform/webapp.ts).
 */
import type { Settings } from './arc/settings';
import type { TextureAtlas } from './arc/graphics/region';
import type { Font } from './arc/graphics/font';
import type { Scene } from './arc/scene/scene';
import type { InputApi } from './arc/input/input';
import type { WebFiles } from './arc/files/fi';

export interface AppListener {
  init?(): void | Promise<void>;
  resize?(width: number, height: number): void;
  update?(): void;
  render?(): void;
  pause?(): void;
  resume?(): void;
  dispose?(): void;
  fileDropped?(file: File): void;
}

export interface Application {
  type: 'web';
  listener: AppListener | null;
  post(runnable: () => void): void;
  exit(): void;
  getClipboard(): Promise<string>;
  setClipboard(text: string): void;
}

export interface GraphicsApi {
  width: number;
  height: number;
  delta: number;
  framesPerSecond: number;
  getGL(): WebGL2RenderingContext;
  setTitle(t: string): void;
  requestCursor(style: string): void;
  isFullscreen(): boolean;
  setFullscreen(v: boolean): void;
  /**
   * The safe-area insets in CSS px, in the order LEFT, RIGHT, TOP, BOTTOM
   * (arc Graphics.java L103-106 — base implementation returns all zeros).
   * W19-B3 R4: consumed by UI.updateMargins (mindustry/ui/safemargins.ts).
   */
  getSafeInsets(): number[];
}

export interface AudioApi {
  /** user-gesture unlock for autoplay policy */
  unlock(): void;
  master: { soundVolume: number; musicVolume: number };
}

export interface BundleApi {
  get(key: string, args?: (string | number)[]): string;
  has(key: string): boolean;
  getLocale(): string;
  /** current active properties map */
  properties: Map<string, string>;
}

export const Core = {
  app: null as Application | null,
  graphics: null as GraphicsApi | null,
  input: null as InputApi | null,
  files: null as WebFiles | null,
  settings: null as Settings | null,
  audio: null as AudioApi | null,
  atlas: null as TextureAtlas | null,
  scene: null as Scene | null,
  bundle: null as BundleApi | null,
  fonts: null as Map<string, Font> | null,
  atlasFound(name: string): boolean { return this.atlas?.has(name) ?? false; },
};
export default Core;

/**
 * timecontrol.ts — port of MindustryX TimeControl (game speed control).
 *
 * Java source: TinyLake/MindustryX `src/mindustryX/features/TimeControl.java`
 *   L16-88 (moved from mindustry.arcModule.TimeControl).
 *
 * Upstream behavior (vanilla baseline: arc Time's delta provider is set by
 * ClientLauncher to clamp(deltaSeconds*60, 0.0001, maxDeltaClient)):
 *   - `gameSpeed` multiplies the ORIGINAL provider's result (L23-31
 *     deltaProvider = origin.get() * gameSpeed); speed 1 → the vanilla
 *     provider is restored untouched (L51 `Time.setDeltaProvider(gameSpeed
 *     == 1f ? origin : deltaProvider)`).
 *   - setGameSpeed announces the new speed (L47-50
 *     Vars.ui.announce(bundle.currentGameSpeed(speed)) — “当前游戏速度：{0}倍”).
 *   - ResetEvent resets speed to 1 (L35-39) — leaving a world/menu return
 *     never keeps a stale 4x speed.
 *   - UI: TimeControl.draw(table) L66-87 — the label + /2 ×2 S N buttons,
 *     embedded in the AdvanceToolTable “沙漏：” row (AdvanceToolTable.kt
 *     L131-132, the mappingTool OverlayUI window).
 *
 * Deviations (documented):
 *   - fpsLock / targetFps (L18-19, L54-59) NOT ported: it simulates low-FPS
 *     timing on desktop; the browser port's rAF loop already syncs to the
 *     display refresh rate, so the feature has no meaning here.
 *   - Everything driven by Time.delta speeds up together (world, UI scene
 *     act, effects) — identical to upstream, which wraps the one shared
 *     delta provider.
 */
import { Time, type DeltaProvider } from '@/game/arc/util/time';
import { Events, ResetEvent } from '@/game/mindustry/core/events';
import { UI } from '@/game/mindustry/ui/ui';
import { Table } from '@/game/arc/scene/table';
import { Styles } from '@/game/mindustry/ui/styles';
import { mdt } from './mdtx-bundle';

/** TimeControl.java L17 `public static float gameSpeed = 1f`. */
let gameSpeed = 1;

/** The provider installed by the launcher (TimeControl.java L23 `origin`). */
let origin: DeltaProvider | null = null;

/** TimeControl.java L23-31 — the wrapping provider (fpsLock branch dropped). */
function scaledProvider(ds: number): number {
  // origin is captured at init and never null while installed (see setGameSpeed)
  return (origin as DeltaProvider)(ds) * gameSpeed;
}

/** TimeControl.java L43-52 setGameSpeed (fpsLock branch dropped). */
export function setGameSpeed(speed: number): void {
  gameSpeed = speed;
  // UiTextBundle.currentGameSpeed: “当前游戏速度：{speed}倍” (autoFixed, 2)
  UI.announce(mdt('mdtx.speed.current', autoFixed2(speed)));
  Time.setDeltaProvider(gameSpeed === 1 && origin !== null ? origin : scaledProvider);
}

/** Current speed (TimeControl.java L61-64, fpsLock branch dropped). */
export function getGameSpeed(): number {
  return gameSpeed;
}

/** TimeControl.java L67 — `x` + autoFixed(speed, 2) label text. */
export function formatSpeed(speed: number): string {
  return 'x' + autoFixed2(speed);
}

/** Strings.autoFixed(v, 2): fixed to 2 decimals with trailing zeros trimmed. */
function autoFixed2(v: number): string {
  const s = v.toFixed(2);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/**
 * TimeControl.draw L66-87 — the speed control row (label + /2 ×2 S N).
 * Upstream lives in the AdvanceToolTable “沙漏：” section; the F button
 * (fpsLock) and the fps TextField are not ported (see header deviations).
 */
export function drawTimeControl(table: Table): void {
  table.label(() => formatSpeed(getGameSpeed())).width(18 * 3);

  table.button('/2', Styles.cleart, () => setGameSpeed(getGameSpeed() * 0.5))
    .tooltip(mdt('mdtx.time.slow')).size(40, 30);
  table.button('×2', Styles.cleart, () => setGameSpeed(getGameSpeed() * 2))
    .tooltip(mdt('mdtx.time.fast')).size(40, 30);
  table.button('[red]S', Styles.cleart, () => setGameSpeed(0))
    .tooltip(mdt('mdtx.time.pause')).size(30, 30);
  table.button('[green]N', Styles.cleart, () => setGameSpeed(1))
    .tooltip(mdt('mdtx.time.normal')).size(30, 30);
}

/** TimeControl.java L33-40 init(). */
export function initTimeControl(): void {
  origin = Time.deltaImpl; // Reflect.get(Time.class, "deltaimpl")
  // L35-39: ResetEvent → gameSpeed = 1 (restores the vanilla provider too)
  Events.on(ResetEvent, () => {
    gameSpeed = 1;
    if (origin !== null) Time.setDeltaProvider(origin);
  });
}

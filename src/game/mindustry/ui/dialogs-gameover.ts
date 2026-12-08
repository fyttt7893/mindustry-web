/**
 * dialogs-gameover.ts — GameOverDialog port (v159.7) + the Control-side
 * GameOverEvent chain that shows it (W10-F7).
 *
 * Java reference: mindustry/core/src/mindustry/ui/dialogs/GameOverDialog.java
 *
 * The complete Java chain (all citations v159.7):
 *   Logic.checkGameState   Logic.java L327-374 — playerCores()==0 && !gameOver
 *                           → state.gameOver = true + Events.fire(GameOverEvent)
 *                           (port: game/logic.ts gameOver(), which also applies
 *                           Logic.gameOver's wavesLasted/won)
 *   Control handler        Control.java L132-137 — Effect.shake(5, 6, camera)
 *                           + Call.gameOver(winner)
 *   Logic.gameOver(remote) Logic.java L433-439 — Time.run(60f * 3f,
 *                           () -> ui.restart.show(winner))  ← 3-second delay
 *                           (arc Time.run delays are ticks; 180 ticks = 3s)
 *   GameOverDialog.show    GameOverDialog.java L43-52 — state.afterGameOver =
 *                           true + show() + WinEvent/LoseEvent
 *
 * The Control-side handler + the delayed show are wired at the bottom of this
 * module (Events.on(GameOverEvent)); `UI.restart` (ui.ts, Java UI.java L56/L208)
 * is the dialog instance built by gameOverDialog().
 *
 * Deviations (documented):
 * - WinEvent/LoseEvent fire from logic.gameOver (earlier task contract), not
 *   from GameOverDialog.show like Java — timing only (3s earlier); the dialog
 *   does not re-fire them (no double WinEvent → no double sector capture).
 * - StatLabel: the Java Actions.scaleTo(0,1)→(1,1) horizontal scale-wipe is
 *   omitted (transform-clipped tables are not ported); the accent→darkestGray
 *   color flash and the count-up value label are 1:1.
 * - The playtime row (Java L87-92, control.saves.getCurrent().getPlayTime())
 *   is omitted — the port has no current-save-slot tracking.
 * - "gameover.waiting" / "gameover.disconnect" (campaign multiplayer client,
 *   Java L96-109) are omitted — the port has no net.client().
 * - The difficulty-guide dialog after 2+ campaign attempts (Java L115-130) is
 *   omitted — the port has no Sector.info.attempts tracking.
 * - The previous port-only "Restart" button was removed: Java's GameOverDialog
 *   has exactly Continue (campaign) / Menu (everything else); replay stays
 *   available through the pause menu (PausedDialog restart, dialogs.ts).
 */
import { Align } from '@/game/arc/scene/element';
import { Table } from '@/game/arc/scene/table';
import { BaseDialog } from '@/game/arc/scene/dialog';
import type { DialogStyle } from '@/game/arc/scene/dialog';
import { Label } from '@/game/arc/scene/widgets';
import type { TextButtonStyle } from '@/game/arc/scene/widgets';
import { Time } from '@/game/arc/util/time';
import { state } from '@/game/mindustry/core/state';
import { Events, GameOverEvent, ResetEvent, WaveEvent } from '@/game/mindustry/core/events';
import type { TeamLike } from '@/game/mindustry/core/events';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { SectorPreset } from '@/game/mindustry/type/types';
import { maps } from '@/game/mindustry/maps/maps';
import { Effect } from '@/game/mindustry/entities/effects';
import { quitToMenu } from '@/game/mindustry/core/game';
import { bundleGet, bundleFormat } from './dialogs';
import { UI } from './ui';
import { Styles, Pal } from './styles';

/** dialogs.ts javaDialogStyle() (L186-188) — the explicit DialogStyle every
 * BaseDialog shell passes (Java resolves it via Core.scene.getStyle). */
function javaDialogStyle(): DialogStyle | undefined {
  return Styles.defaultDialog ?? undefined;
}

// ---------------------------------------------------------------------------
// GameOverDialog.StatLabel (GameOverDialog.java L147-187)
// ---------------------------------------------------------------------------

/**
 * One stat row: outlined stat/value labels on a whiteui panel that flashes
 * Pal.accent → darkestGray and counts the value up (Java Actions.color/delay
 * sequence; the horizontal scale-wipe is omitted — see header deviations).
 */
class StatLabel extends Table {
  constructor(stat: string, value: number, delay: number) {
    super();
    this.background(Styles.whiteui);
    this.setColor(Pal.accent.cpy());
    this.margin(2);

    const statLabel = new Label(stat, Styles.outlineLabel);
    statLabel.setWrap(true);
    // Java: valueLabel starts empty ("") and is filled by the delayed update
    // runnable below.
    const valueLabel = new Label('', Styles.outlineLabel);
    valueLabel.setAlignment(Align.right);

    this.add(statLabel).left().growX().uniformX().padLeft(5);
    this.add(valueLabel).right().growX().uniformX().padRight(5);

    // Java L168-185: 0.3s color(darkestGray) + delayed value count-up
    // (progress += Time.delta/60; value < 10 → linear, else Interp.slowFast).
    let elapsed = -delay - 0.3;
    let progress = 0;
    this.update(() => {
      elapsed += Time.delta / 60;
      if (elapsed < 0) return;
      progress = Math.min(1, progress + Time.delta / 60);
      this.color.lerp(Pal.darkestGray, Math.min(1, (Time.delta / 60) / 0.3));
      const shown = value < 10 ? progress * value : slowFast(progress) * value;
      valueLabel.setText(String(Math.floor(shown)));
    });
  }
}

/** Interp.slowFast — smooth start, fast end (used for values ≥ 10). */
function slowFast(t: number): number {
  const t2 = t - 1;
  return t2 * t2 * t2 * t2 + 1;
}

/**
 * Java `state.getSector().name()` (GameOverDialog.java L64) — the localized
 * SectorPreset display name. The port stores `rules.sector` as the
 * "planet-<id>" key (World.setSectorRules), so resolve it back through the
 * sector-preset content list; fall back to the raw key.
 */
function sectorDisplayName(): string {
  const key = state.rules.sector;
  if (key == null) return '';
  const idx = key.lastIndexOf('-');
  if (idx === -1) return key;
  const planet = key.substring(0, idx);
  const id = Number.parseInt(key.substring(idx + 1), 10);
  if (!Number.isFinite(id)) return key;
  for (const preset of content.byType(ContentType.sector) as SectorPreset[]) {
    if (preset.planet !== null && preset.planet.name === planet && preset.sector === id) {
      return preset.localizedName;
    }
  }
  return key;
}

// ---------------------------------------------------------------------------
// GameOverDialog (GameOverDialog.java L22-141)
// ---------------------------------------------------------------------------

class GameOverDialogImpl extends BaseDialog {
  private winner: TeamLike | null = null;
  private hudShown = true;

  constructor() {
    // Java: super("@gameover")
    super(bundleGet('gameover'), javaDialogStyle());
    this.setFillParent(true);

    // Java GameOverDialog ctor L30: titleTable.remove()
    this.titleTable.remove();

    // Java L32-36: shown → hide the HUD fragment, rebuild.
    this.shown(() => {
      this.hudShown = UI.hudfrag?.shown ?? true;
      if (UI.hudfrag != null) UI.hudfrag.shown = false;
      this.rebuild();
    });

    // Java L38: hidden → restore the HUD fragment visibility.
    this.hidden(() => {
      if (UI.hudfrag != null) UI.hudfrag.shown = this.hudShown;
    });

    // Java L40: Events.on(ResetEvent.class, e -> hide())
    Events.on(ResetEvent, () => this.hide());
  }

  /** Java GameOverDialog.show(Team winner) — L43-52. */
  showGameOver(winner: TeamLike | null): void {
    this.winner = winner;
    state.afterGameOver = true;
    this.show();
    // Java fires WinEvent/LoseEvent here (L47-51); the port fires them from
    // logic.gameOver at game-over time (task contract — see header). Do not
    // re-fire: research.ts captures sectors on WinEvent.
  }

  /** Java GameOverDialog.rebuild() — L54-141. */
  private rebuild(): void {
    this.buttons.clearChildren();
    this.cont.clearChildren();

    this.buttons.margin(10);

    this.cont.table((t) => {
      // Java L61-65: pvp → "gameover.pvp" (winner name); campaign →
      // "sector.lost" (sector name); else "@gameover".
      if (state.rules.pvp && this.winner != null) {
        t.add(bundleFormat('gameover.pvp', [this.winner.coloredName()])).center().pad(6);
      } else {
        t.add(state.isCampaign ? bundleFormat('sector.lost', [sectorDisplayName()]) : bundleGet('gameover'))
          .center().pad(6);
      }
      t.row();

      // Java L68-71: highscore banner (Control.isHighScore()).
      if (isHighScore()) {
        t.add(bundleGet('highscore')).pad(6);
        t.row();
      }

      // Java L73-93: the stats pane (black3 background, 13 margin, left).
      t.pane((p) => {
        p.margin(13);
        p.left().defaults().left();
        p.background(Styles.black3);

        p.table((stats) => {
          // Java addStat (L143-145): 50-high rows, staggered 0.05 delays.
          const addStat = (name: string, value: number, delay: number): void => {
            stats.add(new StatLabel(name, value, delay)).top().pad(5).growX().height(50).row();
          };
          if (state.rules.waves) addStat(bundleGet('stats.wave'), state.stats.wavesLasted, 0);
          addStat(bundleGet('stats.unitsCreated'), state.stats.unitsCreated, 0.05);
          addStat(bundleGet('stats.enemiesDestroyed'), state.stats.enemyUnitsDestroyed, 0.1);
          addStat(bundleGet('stats.built'), state.stats.buildingsBuilt, 0.15);
          addStat(bundleGet('stats.destroyed'), state.stats.buildingsDestroyed, 0.2);
          addStat(bundleGet('stats.deconstructed'), state.stats.buildingsDeconstructed, 0.25);
        }).top().grow().row();
        // Java L87-92: playtime row when control.saves.getCurrent() != null —
        // omitted (port gap, see header deviations).
      }).grow().pad(12).top();
    }).center().minWidth(370).maxWidth(600).maxHeight(550).grow();

    // Java L96-99: "@gameover.waiting" (campaign net client) — omitted (no
    // multiplayer client in the port).

    if (state.isCampaign) {
      // Java L101-131: campaign → "@continue" 170x60: hide + ui.planet.show()
      // (the difficulty-guide popup after 2+ attempts is omitted — header).
      this.buttons.button(bundleGet('continue'), Styles.defaultt as TextButtonStyle, () => {
        this.hide();
        UI.campaign.show(); // Java: ui.planet.show()
      }).size(170, 60);
    } else {
      // Java L133-140: everything else → "@menu" 140x60: hide + logic.reset()
      // (gated on !ui.paused.checkPlaytest() — a lost PLAYTEST returns to
      // the editor instead; quitFromGameOver below implements checkPlaytest,
      // W17-A12).
      this.buttons.button(bundleGet('menu'), Styles.defaultt as TextButtonStyle, () => {
        this.hide();
        void quitFromGameOver();
      }).size(140, 60);
    }
  }
}

/**
 * The GameOverDialog "@menu" exit — the same exit path as PausedDialog's quit
 * (dialogs.ts showQuitConfirm): logic.reset() clears entities/world/state
 * (Time.clear() also cancels any pending game-over Time.run task), then
 * quitToMenu() hides the HUD + switches music, then UI.showMenu().
 * W17-A12 (R9-21): Java GameOverDialog L133-140 gates the reset on
 * !ui.paused.checkPlaytest() — a LOST PLAYTEST resumes the editor
 * (PausedDialog.checkPlaytest L167-175 → ui.editor.resumeAfterPlaytest),
 * so the half-finished map is never lost.
 */
async function quitFromGameOver(): Promise<void> {
  const { logic } = await import('@/game/mindustry/game/logic');
  if (state.playtestingMap != null) {
    const testing = state.playtestingMap;
    logic.reset();
    const { resumeAfterPlaytest } = await import('@/game/mindustry/ui/dialogs-editor');
    if (await resumeAfterPlaytest(testing)) return;
  }
  logic.reset();
  await quitToMenu();
  UI.showMenu();
}

// ---------------------------------------------------------------------------
// dialog instance (Java ui.restart — UI.java L56/L208)
// ---------------------------------------------------------------------------

let gameOverInstance: GameOverDialogImpl | null = null;

/** Java ui.restart = new GameOverDialog() (UI.java L208). */
export function gameOverDialog(): BaseDialog {
  if (gameOverInstance == null) gameOverInstance = new GameOverDialogImpl();
  return gameOverInstance;
}

/** GameOverDialog.show(Team) entry point. */
export function showGameOver(winner: TeamLike | null): void {
  const dialog = gameOverDialog() as GameOverDialogImpl;
  dialog.showGameOver(winner);
}

// ---------------------------------------------------------------------------
// Control-side chain (Control.java) — highscore tracking + the GameOverEvent
// handler that leads to the delayed dialog show
// ---------------------------------------------------------------------------

/** Java Control.hiscore — set when this run beat the map's highscore. */
let hiscore = false;

/** Java Control.isHighScore() — Control.java L591-593. */
function isHighScore(): boolean {
  return hiscore;
}

/** Java Map.getHightScore() — tag "highscore", 0 when missing/unparsable. */
function mapHighScore(): number {
  const gmap = maps.byName(state.map.name);
  const raw = gmap !== null ? gmap.tags.get('highscore') : state.map.tags['highscore'];
  if (raw == null) return 0;
  const v = parseInt(raw, 10);
  return Number.isFinite(v) ? v : 0;
}

/** Java Map.setHighScore() — tags.put("highscore", ...). */
function setMapHighScore(wave: number): void {
  const gmap = maps.byName(state.map.name);
  if (gmap !== null) gmap.tags.set('highscore', String(wave));
  state.map.tags['highscore'] = String(wave);
}

// Java Control.java L123-130 — WaveEvent: map highscore tracking (the
// Sounds.waveSpawn.play() from the same Java handler is played by the
// WaveEvent listener in game/waves.ts — not duplicated here).
Events.on(WaveEvent, () => {
  if (mapHighScore() < state.wave) {
    hiscore = true;
    setMapHighScore(state.wave);
  }
});

// Java Control.java L119 — ResetEvent: hiscore = false.
Events.on(ResetEvent, () => {
  hiscore = false;
});

// Java Control.java L132-137 — the GameOverEvent handler:
//   state.stats.wavesLasted = state.wave  (already applied by the port's
//   logic.gameOver when it fired the event)
//   Effect.shake(5, 6, camera.position)
//   Call.gameOver(winner) → Logic.gameOver (Logic.java L433-439):
//   Time.run(60f * 3f, () -> ui.restart.show(winner))
// Time.run tasks are cancelled by logic.reset()'s Time.clear(), so quitting
// to the menu inside the 3-second window never shows the dialog (same as
// Java, where Logic.reset clears Time).
Events.on(GameOverEvent, (event) => {
  Effect.shake(5, 6);
  Time.run(60 * 3, () => showGameOver(event.winner));
});

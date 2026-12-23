/**
 * dialogs-fulltext.ts — FullTextDialog port (v159.7).
 *
 * Java reference: core/src/mindustry/ui/dialogs/FullTextDialog.java (whole
 * class, 21 lines):
 *   ctor  L5-11   super(""); shouldPause = true; addCloseButton();
 *   show  L13-19  title.setText(titleText); cont.clear();
 *                 cont.add(text).grow().wrap().labelAlign(Align.center);
 *                 super.show();
 *
 * Java usage: `ui.fullText` (UI.java L80/L229) is shown ONLY from the pause
 * menu's @objective button (PausedDialog.java L75 —
 * `ui.fullText.show("@objective", state.rules.sector.preset.description)`),
 * which lands here via W14-A5. The `UI.fullText` field registration is a ui.ts
 * patch (reported in agent-ctx/W14-A5.md); the pause menu imports the
 * `showFullText` entry point directly — same singleton, same behavior.
 *
 * shouldPause (BaseDialog.java L27-39) is wired with the port's per-dialog
 * wasPaused capture (the campaign dialog pattern, W12-F3 P1/D5): opening the
 * dialog from the pause menu (game already paused) captures wasPaused = true,
 * so closing it does NOT resume the game while the pause menu is still up.
 * (Java's `!net.active()` guard is always true on this port.)
 */
import { Align } from '@/game/arc/scene/element';
import { BaseDialog } from '@/game/arc/scene/dialog';
import type { DialogStyle } from '@/game/arc/scene/dialog';
import { state } from '@/game/mindustry/core/state';
import { State } from '@/game/mindustry/core/state';
import { Styles } from './styles';

/** dialogs.ts javaDialogStyle() — Styles.defaultDialog, the DialogStyle Java
 * resolves via Core.scene.getStyle(DialogStyle.class). */
function javaDialogStyle(): DialogStyle | undefined {
  return Styles.defaultDialog ?? undefined;
}

class FullTextDialogImpl extends BaseDialog {
  private wasPaused = false;

  constructor() {
    // Java: super("") — an EMPTY title; the visible title is assigned per-show.
    super('', javaDialogStyle());

    // Java: shouldPause = true + BaseDialog.java L27-39 wasPaused capture.
    this.shown(() => {
      if (state.isGame) {
        this.wasPaused = state.isPaused;
        state.set(State.paused);
      }
    });
    this.hidden(() => {
      if (state.isGame && !this.wasPaused) state.set(State.playing);
    });

    this.addCloseButton();
  }

  /** Java FullTextDialog.show(String titleText, String text) — L13-19. */
  showFullText(titleText: string, text: string): void {
    this.title.setText(titleText);
    this.cont.clearChildren();
    this.cont.add(text).grow().wrap().labelAlign(Align.center);

    this.show();
  }
}

let fullTextInstance: FullTextDialogImpl | null = null;

/** The singleton FullTextDialog (Java ui.fullText, UI.java L229). */
export function fullTextDialog(): BaseDialog {
  if (fullTextInstance == null) fullTextInstance = new FullTextDialogImpl();
  return fullTextInstance;
}

/** `ui.fullText.show(title, text)` entry point (PausedDialog.java L75). */
export function showFullText(titleText: string, text: string): void {
  const dialog = fullTextDialog() as FullTextDialogImpl;
  dialog.showFullText(titleText, text);
}

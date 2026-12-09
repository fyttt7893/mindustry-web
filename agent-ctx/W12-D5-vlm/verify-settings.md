# verify-settings — SETTINGS spec-verify (D1c-02 + D1-02a)
Images: W12-D1c-02-settings.png + W12-D1-02a-settings-categories.png

## Audit — Settings dialog (screenshot 2)

**Fact 1 — Menu rows: MISMATCH.**
Rows visible: Game, Graphics, Sound, Language, Game Data, **Developer Options** — an extra 7th row not present in vanilla v159.7 (only 6 rows). Rows are ~60px tall, icons ~32px, one per row, left-aligned inside a bordered pane, and the 6 vanilla rows are in correct order with plausible icons (gear, image, speaker, speech bubble, save). Defect: extra "Developer Options" row (also present in screenshot 1's main menu list? No — that list is fine; only the settings pane has it).

**Fact 2 — Title + accent divider: MISMATCH.**
Title "Settings" is centered at top (y≈14) in the accent color. However, the horizontal divider bar spans the **entire screen width (x=0 → x=1280)**, not the dialog width; it should be a ~3px accent bar only under the title/dialog (~320px wide). Additionally the title/divider sit at the very top edge of the screen (y≈0–30), not attached to the dialog pane (dialog starts at y≈195).

**Fact 3 — Back button: MISMATCH.**
Back button (~535→745, i.e. ~210x64) is at bottom-**center**, not bottom-**left**. Left-arrow icon is present and correct.

**Fact 4 — Check rows:** NOT-VISIBLE (no checkboxes/categories pane shown).

**Fact 5 — Slider rows:** NOT-VISIBLE.

**Fact 6 — Scrollbar on right of pane:** NOT-VISIBLE / effectively MISMATCH-adjacent — the settings pane shows no scrollbar, but since the list fits, this can't be judged; NOT-VISIBLE.

**Fact 7 — Body text weight/shadow:** MATCH. Row labels ("Game", "Graphics", …) are plain white non-bold font with only a subtle drop shadow.

## Other defects noticed
- Title + divider are detached from the dialog body (huge ~165px vertical gap between divider and pane top); in vanilla the title bar is part of the dialog.
- Dialog pane is pure black (#000-ish); vanilla pane is a dark gray tint (~#222327-ish) with visible border — here the border exists but the fill looks fully opaque black.
- Back button vertically floats far below the dialog (~230px gap), inconsistent with vanilla layout where it hugs the dialog.
- Dimmed background does not cover the top ~0–30px band cleanly (divider drawn over unshaded background).
- Screenshot 1 (main menu): "release build 159.7" text renders with heavy artifacts/illegible placeholder glyphs — suspect a font atlas issue.

## Numbered defect list
1. Extra "Developer Options" row in the Settings menu (Fact 1).
2. Accent divider spans full screen width instead of dialog width (Fact 2).
3. Title/divider not attached to dialog — floats at top of screen with a large gap (Fact 2 / other).
4. Back button positioned bottom-center instead of bottom-left (Fact 3).
5. Dialog pane fill reads as pure black rather than the vanilla dark-tinted pane color (other).

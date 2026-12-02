# W9-A6 — Button borders & dialog styles (Task ID: W9-A6)

Read W9-SHARED-BRIEF.md first. You are agent 6 of 17.

MISSION: Fix dialog button borders 1:1. User: "退出确认弹窗等大量按钮都没有按钮边框" — exit-confirm dialog and many other dialogs' buttons render flat, no borders/backgrounds. Java dialog TextButtons have visible bordered styles (up/down/over drawables from atlas). Keep W8-R4's fix (Styles.load order) intact.

OWNED FILES: src/game/mindustry/ui/styles.ts (493), src/game/mindustry/ui/dialogs.ts (2099 — BaseDialog/confirm), src/game/mindustry/ui/dialogs-about.ts; arc/scene/element/button.ts + arc/scene/widgets.ts ONLY minimal Button style drawables edits (note them)

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/ui/Styles.java (every style's drawable+color), Dialogs.java; /home/z/mindustry-ref/arc/arc-core/src/arc/scene/ui/{TextButton,Button}.java + scene/style/ButtonStyle.java; atlas regions in public/assets/*.atlas (button, button-down, button-over, pane, buttonEdge...).

STEPS:
1. Read styles.ts + dialogs.ts key sections (search quit/exit/confirm).
2. Reproduce: agent-browser (session W9-A6): Settings (243,505), Quit (243,575) → exit confirm. Probe button styles via eval; VLM screenshots: no borders.
3. Fix Styles to Java-exact: up/down/over/checked drawables, fonts, colors; ensure dialogs use correct styles per Java call sites.
4. Audit visually before/after: exit confirm, settings tabs, load game, join game, about/credits, schematics, mods.
5. z-ai vision verify. 6. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-A6.md + W9-A6-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-A6-*.png.

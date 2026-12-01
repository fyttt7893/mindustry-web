# W9-R1 — Arc scene layer review + fixes (Task ID: W9-R1)

Read W9-SHARED-BRIEF.md first. You are agent 11 of 17 (review track: code not yet audited / recently changed).

MISSION: Deep review of src/game/arc/scene/** vs Java Arc scene2D, FIX the bugs found (you own these files):
(a) Button.fire() throws "TypeError: Cannot set properties of undefined (setting 'targetActor')" — event pool bug (pooled ChangeEvent has no target set; orchestrator hit it today via eval btn.fire()).
(b) Dialog/modal layering correctness (z-order of dialogs added to root; modal dim layer behavior; today's campaign double-dialog evidence suggests dialogs can stack wrongly — verify show()/hide() semantics vs Java Dialog).
(c) Hit-testing correctness (Group.hit recursion with translations; touchable inheritance childrenOnly/disabled) — today scene.hit(x,y,true) at a visible button's center returned the dialog, not the button, in one case — hunt why (probe with eval).
(d) Table/Stack/SplitPane/ScrollPane layout edge cases vs Java.

OWNED FILES: src/game/arc/scene/** (all files in that tree)

REFERENCE: /home/z/mindustry-ref/arc/arc-core/src/arc/scene/** (Group.java, Element/Actor.java, Button.java, Dialog/Window.java, Table.java, Stack.java, Scene/Stage.java, event/ packages) — READ-ONLY.

STEPS:
1. List all files in src/game/arc/scene/ with line counts; triage by importance (element.ts, group.ts, dialog.ts, button parts, table.ts, scene.ts first).
2. For each core file: side-by-side against Java; note divergences in W9-R1.md. Fix the definite bugs (fire/event pool, modal stacking, hit-test) with Java citations.
3. E2E verify: agent-browser (session W9-R1): (a) eval a TextButton.fire() call — must not throw and must trigger clicked handlers; (b) open + close dialogs (Settings, Mods, custom game) — no leftover modal layers blocking input (probe root children: hidden dialogs must not intercept); (c) hit-test a few visible buttons via scene.hit() chains.
4. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-R1.md (report: divergences found, fixes, remaining gaps, cross-task requests) + W9-R1-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-R1-*.png.

# W16-A1 Progress — Mobile input fixes (R9-1, R9-2, R9-4, R9-20 + W15 leftovers)

RESUME CONTEXT (agent #2, started 15:16; agent #1 ran 13:49–15:16 today):
- Agent #1 landed the R9-1 fix (see below), verified with screenshots 05-before/17-after,
  and did an overflow pass (screenshots 10-16) + rotation-arrow line screenshots (18/19).
  Its progress file was accidentally overwritten at resume; reconstructed from artifacts.
- Session `agent-browser --session W16-A1` reused; device = iPhone 16 (393x852 dpr3),
  page http://localhost:3000/?device=mobile. Boot takes ~35-75s — be patient.

## Task list
- [x] Read shared brief, set up browser session (mobile emulation)
- [x] R9-1: raw touchUp leg — FIXED by agent #1, verify live again
- [ ] R9-2: rotation arrow direction — VERIFY live (agent #1's shots 18/19 were line chevrons)
- [ ] R9-4: overflow pass: main menu CONFIRMED "Campaign"→"Campai/gn", "Settings"→"Setting/s"
      (21-menu.png, 21-vlm.json). Owner of mainmenu.ts unknown → cross-task unless R4 font issue.
- [ ] R9-20: soft keyboard bridge — hidden input exists in widgets.ts focusHiddenInput
      (setTimeout focus = loses user activation on mobile); needs sync focus + touch wiring
- [ ] W15 leftovers (if time): ghost-queue lastPlaced drawPlace link previews; MapPlayDialog
      mobile button branches; pathfindLine settings row
- [ ] bun run lint (own files), final report W16-A1.md

## Fixes landed
### R9-1 (agent #1, verified): long-press placement/box-select never ends
- `src/game/mindustry/input/gesturedetector.ts` — added `RawInputProcessor` interface +
  `rawProcessor` field + dispatch in `onPointerUp` (detector touchUp returns false when
  longPressFired → fall through to raw leg, InputMultiplexer.java semantics) + blur safety
  (onBlur releases all touched pointers through the raw leg).
- `src/game/mindustry/input/mobileinput.ts` — `begin()` sets `detector.rawProcessor = this`;
  `touchUp(x,y,pointer,button)` L595-650 = Java MobileInput.touchUp L558-603 (lineMode
  flush + LineConfirmEvent, schematicSelect capture, selecting=false, selectUnitsRect);
  `anyTouchDown()` uses detector's live touched map (Java Core.input.isTouched timing).
- Evidence: agent-ctx/W16-A1-05-r91-before.png (placement continued after release),
  W16-A1-17-r91-after.png (ends on release).

## INFRA NOTES
- arc Java sources GONE from /home/z/mindustry-ref (sparse checkout recreated 13:45 today
  with only core/src/mindustry/**; no GestureDetector.java anywhere; jar at
  agent-ctx/w16a5-tmp/Mindustry.jar has classes only — javap available if needed).
- agent-browser CLI here has NO `emulate` command; use `set device "iPhone 16"` /
  `set device "Pixel 9"` + `set viewport W H`.
- `__game` global available after boot (~35-75s): keys Core,UI,renderer,state,scene,logic,
  control,batch,maps,world,content,loader,research.

## Findings
- Menu overflow (R9-4 #1): MobileButton port = Java verbatim (icon top, wrap label below,
  size 120). Mid-word wrap "Campai/gn" — Java Label.wrap breaks at WORD boundaries only;
  mid-word break = port Label/GlyphLayout wrap deviation (arc Label.java). Also possibly
  font-metrics (R4). mainmenu.ts not in anyone's W16 ownership → CROSS-TASK.
- Java MenuFragment.buildMobile (fragments/MenuFragment.java L134-193) confirmed 120f grid.

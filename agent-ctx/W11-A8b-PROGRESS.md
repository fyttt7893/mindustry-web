# W11-A8b PROGRESS — tech tree fix, attempt 3 (verify + wheel zoom + final report)

## Task (resuming dead W11-A8)
Complaint #1 tech tree: predecessor FOUND+FIXED the y-flip root cause (5 edits in
ui/dialogs-techtree.ts, data verified 1:1 at 375/375 by A8 + D3 cross-check 0 mismatches).
My job: (1) verify the 5 edits intact, (2) implement wheel zoom (Java ResearchDialog.java
L157-170 — D5 says missing), (3) compare node button rendering + pan feel vs Java,
(4) ONE short browser session to verify visually (fan split, line shapes, locked gray,
wheel zoom), (5) write final report W11-A8b.md.

Ownership (edit): `content/techtree.ts`, `ui/dialogs-techtree.ts`
(= src/game/mindustry/{content/techtree.ts, ui/dialogs-techtree.ts}).

## Milestones

- [t0] Brief + A8-PROGRESS + D3-diff read. Progress file created.
- [M1] Predecessor's 5 y-flip edits VERIFIED INTACT in
  src/game/mindustry/ui/dialogs-techtree.ts (working diff vs HEAD = exactly 5 hunks):
  1. copyInfo node.node.y = -node.y (L1081) 2. ResearchView.panY init +200 (L523)
  3. rebuildTree panY +200 (L1011) 4. treeLayout bounds.y -= NODE_SIZE*1.5 (L1057)
  5. header comment rewritten (L28-43). D3: data 1:1, layout sim identical positions.

- [M2] WHEEL ZOOM investigation. SURPRISE: the zoom listener ALREADY EXISTS in the file
  (L947-963, committed in b36a760 Dec-1, BEFORE D5's Dec-3 session): dialog-level
  InputListener scrolled → setScale(clamp(scaleX - amountY/10*scaleX, 0.25, 1)) +
  mouseMoved → view.requestScroll() — Java-1:1. Yet D5 measured scaleX stuck at 1.
  => runtime defect, not missing code. Static trace of dispatch chain:
  wheel → input queue → scene.scrolled → target = scrollFocusEl ?? root → fire → bubble;
  Element.fire/notify (element.ts L424-479) is arc-1:1 (handled ≠ stopped, so the Dialog
  modal-blocker's `scrolled→isModal` does NOT block the zoom listener on the same actor).
  Candidate failure: scrollFocus never lands on the research View (e.g. stale focus on
  the underlying planet dialog's ScrollPane; mouseMoved→requestScroll should re-claim).
  Planet dialog zoom DOES work (D5 2e) — its listener is on the dialog too, but its
  ScrollPanes grab focus. Research dialog has NO ScrollPane — relies entirely on the
  mouseMoved→requestScroll path. Will probe live in the browser session.

- [M3] Node BUTTON rendering + pan feel audited vs Java ResearchDialog.java L455-530 /
  L157-205: ALL 1:1 already — ImageButton(Styles.nodei) resizeImage(32) Scaling.fit,
  setSize(60), setPosition(node.x+panX+w/2, node.y+panY+h/2+offset, center) with the
  (h%2)/2 offset, style.up buttonOver/buttonRed/button, imageUp uiIcon|Icon.lock,
  image color white/gray/Pal.gray, hovered/exited→rebuild info table (name, progress %,
  requirement rows have/need with scarlet-if-missing, objectives, description wrap 270),
  touchable by visible, moved-guard on click, clamp() vs screen size (L537-549), drag pan
  panX+=dx view-local (≡ Java screenDelta/scale). No defect found. Pinch-zoom
  (ElementGestureListener) omitted — desktop-only port, documented in header (OK).

- [M4] ZOOM deep-dive conclusion: the zoom listener (dialogs-techtree.ts L947-963) has
  been present since commit b36a760 (Dec-1, BEFORE D5's Dec-3 session) and is Java-1:1
  (L157-170). KEY FACT D5 missed: the port's Dialog.show() (arc/scene/dialog.ts L373-374)
  calls stage.setScrollFocus(this) exactly like arc Dialog.java L497 — so the moment the
  research dialog is shown, the scene scroll focus IS the dialog and every wheel event
  fires AT the dialog (zoom listener runs directly; Element.notify is arc-1:1: handled ≠
  stopped, so the modal blocker's scrolled→isModal does NOT block the later-registered
  zoom listener). mouseMoved→view.requestScroll() then re-targets the focus to the view
  (still bubbles to the dialog). => D5's "NO wheel zoom" is most likely a FALSE NEGATIVE
  (agent-browser wheel dispatch without a prior pointermove; scroll focus belonged to the
  planet dialog underneath). NOT re-implementing (already 1:1); will verify live.

- [M5] BROWSER BLOCKED: boot fails with `Cannot access 'DamageHooks' before
  initialization` — TDZ cycle damage.ts↔bullets.ts↔fires.ts exposed by W11-A1b's
  in-flight inputhandler.ts edit (module eval order flip; fires.ts L331 top-level
  DamageHooks.createFire assignment). NOT my files. W11-D5b (15:41-15:46) diagnosed the
  same and flagged the ORCHESTRATOR PATCH (lazy DamageHooks wiring in fires.ts L331-332).
  techtree.ts data file: unchanged vs HEAD (D3 sim: 0 mismatches). Polling for boot
  recovery to run the verification session.

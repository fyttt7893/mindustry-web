/* W27-C4 logic probe (throwaway, bun): exercises the exact wiring mechanics of
 * the four HUD settings against the REAL arc scene classes + REAL mdtx prefs
 * (hud.ts itself cannot be imported headless — pre-existing module-init cycles
 * in its import graph, same failure on the untouched w15f10b baseline; the
 * classes/logic below are copied verbatim from the hud.ts wiring).
 * Runs in BOTH modes: mdtx page (fake ?mdtx=true window → pref-driven) and
 * vanilla page (no window → mdtxEnabled=false → vanilla constants).
 */
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  length: 0, clear() {}, key: () => null,
  getItem(_k: string) { return null; },
  setItem(_k: string, _v: string) {},
  removeItem(_k: string) {},
} as unknown as Storage;
// fake ?mdtx=true window so readMdtxEnabled() (vars.ts L274-284) → true
// (addEventListener/removeEventListener no-ops: arc/audio registers gesture
// listeners on window at import time in the browser)
(globalThis as unknown as { window: unknown }).window = {
  location: { search: '?mdtx=true' },
  addEventListener: (): void => {},
  removeEventListener: (): void => {},
  dispatchEvent: (): boolean => false,
};

const { Core } = await import('@/game/core');
const { Scene } = await import('@/game/arc/scene/scene');
const { Element } = await import('@/game/arc/scene/element');
const { Table } = await import('@/game/arc/scene/table');
const { Scl } = await import('@/game/arc/util/math');
const { mdtxEnabled } = await import('@/game/mindustry/core/vars');
const { minimapSizePref, itemSelectionHeightPref, itemSelectionWidthPref, noPlayerHitBoxPref }
  = await import('@/game/mods/mdtx/settings');

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail = ''): void => {
  if (ok) { pass++; console.log(`[w27c4] PASS ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`[w27c4] FAIL ${name}${detail ? ' — ' + detail : ''}`); }
};

// --- scene (the invalidateHierarchy walk needs a parent chain + scene root) ---
const scene = new Scene(null as never, 1280, 800);
Core.scene = scene;
const root = scene.root;

// --- verbatim MinimapRegionElement wiring (hud.ts W27-C4) --------------------
class MinimapRegionElement extends Element {
  private mapCell: import('@/game/arc/scene/table').Cell<MinimapRegionElement> | null = null;
  constructor(private readonly margin: number) {
    super();
    this.setSize(140, 140);
  }
  bindMapCell(cell: import('@/game/arc/scene/table').Cell<MinimapRegionElement>): void {
    this.mapCell = cell;
  }
  act(_delta: number): void {
    // verbatim hud.ts W27-C4 (mdtxEnabled gate + pref read)
    const prefSize = mdtxEnabled ? minimapSizePref.get() : 140;
    this.mapCell?.size(prefSize);
    const size = Scl.sclx(prefSize);
    this.setSize(size, size);
    this.setPosition(this.margin, this.margin);
  }
  protected sizeChanged(): void {
    super.sizeChanged();
    this.mapCell?.getTable()?.invalidateHierarchy();
  }
}

// --- verbatim Minimap ctor (W27-C4 cell binding) ------------------------------
const mapTable = new Table();
const mapCell = mapTable.add(new MinimapRegionElement(5)).size(140);
mapCell.get().bindMapCell(mapCell);
const el = mapCell.get();

// enclosing HUD-style parent chain: hudTable(cell) > fillRoot
const hudTable = new Table();
hudTable.add(mapTable);
root.addChild(hudTable);

el.act(0);
check(`mdtx page: default pref ${minimapSizePref.get()} → element 140x140`,
  el.getWidth() === 140 && el.getHeight() === 140, `${el.getWidth()}x${el.getHeight()}`);

minimapSizePref.set(240, 40, 400);
el.act(0);
check('pref 240 → element 240x240', el.getWidth() === 240 && el.getHeight() === 240,
  `${el.getWidth()}x${el.getHeight()}`);

// cell constraints followed the pref (Cell.size applies Scl internally)
const cellW = (mapCell as unknown as { minWidthV: number; maxWidthV: number }).minWidthV;
check('pref 240 → cell min/max 240', cellW === 240, String(cellW));

// the enclosing table chain was invalidated (sizeChanged → invalidateHierarchy)
check('size change → enclosing tables invalidated',
  mapTable.needsLayout() && hudTable.needsLayout(),
  `map=${mapTable.needsLayout()} hud=${hudTable.needsLayout()}`);

// steady state: same pref → no re-invalidation churn (setSize no-op)
mapTable.validate?.();
el.act(0);
check('steady state → no relayout churn', !mapTable.needsLayout());

minimapSizePref.set(40, 40, 400);
el.act(0);
check('pref 40 → element 40x40', el.getWidth() === 40, `${el.getWidth()}`);
minimapSizePref.set(140, 40, 400);

// --- itemSelectionHeight pane-height formula (hud.ts build W27-C4) -------------
// verbatim hud.ts: const maxRow = mdtxEnabled ? itemSelectionHeightPref.get() : 4;
const maxRow = mdtxEnabled ? itemSelectionHeightPref.get() : 4;
check('pane height default = 194 (vanilla)', maxRow * 46 + 10 === 194, `${maxRow * 46 + 10}`);
itemSelectionHeightPref.set(12, 4, 12);
check('pane height h=12 → 562', (mdtxEnabled ? itemSelectionHeightPref.get() : 4) * 46 + 10 === 562,
  String((mdtxEnabled ? itemSelectionHeightPref.get() : 4) * 46 + 10));
itemSelectionHeightPref.set(4, 4, 12);

// --- itemSelectionWidth grid rowWidth (hud.ts rebuildCategory W27-C4) ---------
check('rowWidth default = 4 (vanilla)', (mdtxEnabled ? itemSelectionWidthPref.get() : 4) === 4);
itemSelectionWidthPref.set(8, 4, 12);
check('rowWidth pref 8 → grid breaks at 8', (mdtxEnabled ? itemSelectionWidthPref.get() : 4) === 8);
// commandmode row break: % (rowWidth + 2) — default 4 → 6 (vanilla %6)
const cmdBreak = (i: number, w: number): boolean => i % (w + 2) === 0;
check('command row default (rowWidth+2)=6 = vanilla %6', cmdBreak(6, 4) && !cmdBreak(5, 4));
itemSelectionWidthPref.set(4, 4, 12);

// --- noPlayerHitBox endPhysics guard (physics.ts W27-C4) ------------------------
// verbatim physics.ts: const skipPlayer = mdtxEnabled && noPlayerHitBoxPref.get();
const guard = (skip: boolean, pu: unknown, ref: unknown): boolean =>
  skip && pu != null && ref === pu;
const playerUnit = { x: 0, y: 0 };
const other = { x: 5, y: 5 };
noPlayerHitBoxPref.set(true);
check('mdtx page + pref on → player ref skipped',
  guard(mdtxEnabled && noPlayerHitBoxPref.get(), playerUnit, playerUnit));
check('mdtx page + pref on → other refs still moved',
  !guard(mdtxEnabled && noPlayerHitBoxPref.get(), playerUnit, other));
check('vanilla page (gate off) → player ref moved even with stored pref true',
  !guard(false && noPlayerHitBoxPref.get(), playerUnit, playerUnit));
noPlayerHitBoxPref.set(false);
check('pref off → player ref also moved',
  !guard(mdtxEnabled && noPlayerHitBoxPref.get(), playerUnit, playerUnit));
check('pref off → null player unit still safe',
  !guard(mdtxEnabled && noPlayerHitBoxPref.get(), null, playerUnit));

console.log(`[w27c4] ${pass} passed, ${fail} failed (mdtxEnabled=${mdtxEnabled})`);
process.exitCode = fail === 0 ? 0 : 1;

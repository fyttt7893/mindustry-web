/* W15-F10b UI-chain sim (throwaway): the REAL dialog chain with stub styles.
 * Play -> Custom Game (customGameDialog().show()) -> card CLICK via scene
 * touchDown/touchUp -> MapPlayDialog -> Play CLICK -> startGame -> playing?
 */
const BASE = 'http://localhost:3000';
const realFetch = globalThis.fetch.bind(globalThis);
(globalThis as unknown as { fetch: typeof fetch }).fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return realFetch(new URL(url, BASE).toString(), init);
}) as typeof fetch;
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  length: 0, clear() {}, key: () => null,
  getItem(k: string) { return (this as unknown as { _m?: Map<string, string> })._m?.get(k) ?? null; },
  setItem(k: string, v: string) { ((this as unknown as { _m?: Map<string, string> })._m ??= new Map()).set(k, v); },
  removeItem(k: string) { (this as unknown as { _m?: Map<string, string> })._m?.delete(k); },
} as unknown as Storage;

async function main(): Promise<void> {
  const log = (...a: unknown[]): void => console.log('[ui]', ...a);

  // content (launcher order)
  await import('@/game/mindustry/core/content');
  await import('@/game/mindustry/world/world');
  const { Items } = await import('@/game/mindustry/content/items');
  const { StatusEffects } = await import('@/game/mindustry/content/statuses');
  const { Liquids } = await import('@/game/mindustry/content/liquids');
  const { Bullets } = await import('@/game/mindustry/entities/bullets');
  const { UnitTypes } = await import('@/game/mindustry/content/units');
  const { Blocks } = await import('@/game/mindustry/content/blocks');
  const { applyBlockBehaviors } = await import('@/game/mindustry/world/blocks/apply');
  const { Weathers } = await import('@/game/mindustry/content/weathers');
  const { Planets, SectorPresets } = await import('@/game/mindustry/content/planets');
  const { initTechTree } = await import('@/game/mindustry/game/research');
  Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load();
  Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
  applyBlockBehaviors(); initTechTree();

  // bundles
  try { await (await import('@/game/mindustry/core/bundles')).loadBundles(); log('bundles ok'); }
  catch (e) { log('bundles FAILED (continuing):', e instanceof Error ? e.message : e); }

  // maps
  const { maps } = await import('@/game/mindustry/maps/maps');
  await maps.loadDefaultMaps();
  log('maps:', maps.all.length);

  // scene
  const { Core } = await import('@/game/core');
  const { Scene } = await import('@/game/arc/scene/scene');
  const scene = new Scene(null as never, 1280, 800);
  Core.scene = scene;

  // styles stubs (Styles.load needs fonts/GL — fill the fields the dialogs read)
  const { Styles } = await import('@/game/mindustry/ui/styles');
  const w = await import('@/game/arc/scene/widgets');
  const { ColorDrawable } = await import('@/game/arc/scene/drawable');
  const { Color } = await import('@/game/arc/graphics/color');
  const { LabelStyle } = w;
  Styles.grayt = new w.TextButtonStyle();
  Styles.flatToggleMenut = new w.TextButtonStyle();
  Styles.defaultt = new w.TextButtonStyle();
  Styles.flatTogglet = new w.TextButtonStyle();
  Styles.emptyi = new w.ImageButtonStyle();
  Styles.emptyTogglei = new w.ImageButtonStyle();
  Styles.button = new ColorDrawable(new Color(0.2, 0.2, 0.2, 1));
  Styles.whiteui = new ColorDrawable(Color.white.cpy());
  Styles.outlineLabel = new LabelStyle(null, null);
  Styles.defaultDialog = new (await import('@/game/arc/scene/dialog')).DialogStyle();

  // settings
  const { settings } = await import('@/game/arc/settings');
  Core.settings = settings;

  // UI singleton (dialogs import UI)
  const { UI } = await import('@/game/mindustry/ui/ui');

  const { state, State } = await import('@/game/mindustry/core/state');
  log('menu state: isMenu=', state.isMenu);

  // ---- show the custom game dialog (UI.custom.show() equivalent) ----
  // (UI.load() wires UI.custom = customGameDialog() in the browser; headless
  // we construct it directly and mirror the assignment so Play's
  // UI.custom.hide() works.)
  const { customGameDialog } = await import('@/game/mindustry/ui/dialogs');
  const custom = customGameDialog();
  (UI as unknown as { custom: unknown }).custom = custom;
  custom.show();
  scene.act(1 / 60);
  log('custom dialog shown; root children:', scene.getRoot?.().getChildren?.().length ?? scene.getElements().getChildren().length);

  // ---- find first map card button inside mapTable via the scene ----
  const dialog = custom as unknown as { [k: string]: unknown };
  // walk the dialog tree for TextButtons whose click leads to showMap — instead
  // find Buttons under the ScrollPane (cards are the buttons with 200 width)
  const buttons: w.Button[] = [];
  const walk = (el: unknown): void => {
    if (el instanceof w.Button) buttons.push(el);
    const ch = (el as { getChildren?: () => unknown[] }).getChildren?.() ?? [];
    for (const c of ch) walk(c);
  };
  walk(dialog);
  log('buttons in custom dialog:', buttons.length);
  const cards = buttons.filter((b) => Math.round(b.getWidth()) === 200 || Math.round(b.getWidth()) === 218);
  log('card-ish buttons:', cards.length, 'widths:', buttons.slice(0, 8).map((b) => Math.round(b.getWidth())).join(','));
  const card = cards[0];
  if (card == null) throw new Error('NO CARD BUTTON FOUND — cards never built?');
  void dialog;

  // click the card through the REAL scene pointer path
  const { Vec2 } = await import('@/game/arc/util/math');
  const { KeyCode } = await import('@/game/arc/input/input');
  const p = card.localToStageCoordinates(new Vec2(card.getWidth() / 2, card.getHeight() / 2));
  log('clicking card at stage', p.x, p.y, 'visible=', card.visible, 'w=', card.getWidth(), 'h=', card.getHeight());
  scene.touchDown(p.x, p.y, 0, KeyCode.mouseLeft);
  scene.touchUp(p.x, p.y, 0, KeyCode.mouseLeft);
  scene.act(1 / 60);

  // is the play dialog up?
  const { Dialog } = await import('@/game/arc/scene/dialog');
  const tops = scene.getElements().getChildren().filter((c) => c instanceof Dialog) as Dialog[];
  log('dialogs in scene:', tops.length, tops.map((d) => d.constructor.name).join(','));
  const playDialog = tops.find((d) => d.constructor.name === 'MapPlayDialogImpl');
  if (playDialog == null) {
    // maybe click missed: try programmatic fire as a fallback diagnostic
    log('PLAY DIALOG NOT SHOWN after scene click — trying card.fire()');
    (card as unknown as { fire(): void }).fire();
    scene.act(1 / 60);
    const tops2 = scene.getElements().getChildren().filter((c) => c instanceof Dialog) as Dialog[];
    log('dialogs after fire():', tops2.map((d) => d.constructor.name).join(','));
  }
  const pd = (scene.getElements().getChildren().find((c) => c instanceof Dialog && c.constructor.name === 'MapPlayDialogImpl') as w.Button | undefined) as unknown as { buttons: w.Button[] & { getChildren(): unknown[] } } | undefined;
  if (pd == null) throw new Error('MapPlayDialogImpl never appeared — STALL = card click');
  log('MapPlayDialogImpl is up (stall NOT at card click)');

  // ---- click the Play button (last button in pd.buttons) ----
  const playBtns: w.Button[] = [];
  walk((pd as unknown as { buttons: unknown }).buttons);
  for (const b of buttons.splice(0)) void b; // clear
  const walk2 = (el: unknown): void => {
    if (el instanceof w.Button) playBtns.push(el);
    const ch = (el as { getChildren?: () => unknown[] }).getChildren?.() ?? [];
    for (const c of ch) walk2(c);
  };
  walk2((pd as unknown as { buttons: unknown }).buttons);
  log('play dialog buttons:', playBtns.length, playBtns.map((b) => Math.round(b.getWidth())).join(','));
  const playBtn = playBtns[playBtns.length - 1];
  if (playBtn == null) throw new Error('no Play button');
  const pp = playBtn.localToStageCoordinates(new Vec2(playBtn.getWidth() / 2, playBtn.getHeight() / 2));
  log('clicking PLAY at', pp.x, pp.y, 'disabled=', playBtn.isDisabled());
  scene.touchDown(pp.x, pp.y, 0, KeyCode.mouseLeft);
  scene.touchUp(pp.x, pp.y, 0, KeyCode.mouseLeft);

  // wait for startGame (fetches map, loads world) — poll state
  for (let i = 0; i < 600; i++) {
    scene.act(1 / 60);
    await new Promise((r) => setTimeout(r, 10));
    if (state.isGame) break;
  }
  log('FINAL: isMenu=', state.isMenu, 'isGame=', state.isGame, 'state=', State[state.getState?.() ?? State.menu], 'wave=', state.wave);
  if (!state.isGame) throw new Error('STALL AFTER PLAY CLICK — game never reached playing');
  log('*** FULL CUSTOM-GAME CHAIN VERIFIED: card click -> play dialog -> play -> State.playing ***');

  // ---- Part 2: Settings -> Data tab (item 16) ----
  // return to menu first (logic.reset + quitToMenu), then open settings
  const { logic } = await import('@/game/mindustry/game/logic');
  logic.reset();
  const gameMod = await import('@/game/mindustry/core/game');
  await gameMod.quitToMenu();
  UI.showMenu();
  log('back at menu: isMenu=', state.isMenu);

  // ui.ts sets BaseDialog.backIcon = Icon.left at UI.load (W10-R3 #3) —
  // headless mirror so addCloseButton's 3-arg button(text, icon, clicked) works
  const { BaseDialog: BD } = await import('@/game/arc/scene/dialog');
  const { Icon } = await import('@/game/mindustry/ui/icons');
  BD.backIcon = (Icon as unknown as { left: unknown }).left as never;
  const { settingsDialog } = await import('@/game/mindustry/ui/dialogs');
  const settingsDlg = settingsDialog();
  settingsDlg.show();
  scene.act(1 / 60);
  // walk menu rows
  const rows: w.Button[] = [];
  const walkMenu = (el: unknown): void => {
    if (el instanceof w.Button) rows.push(el);
    const ch = (el as { getChildren?: () => unknown[] }).getChildren?.() ?? [];
    for (const c of ch) walkMenu(c);
  };
  const rootKids = scene.getElements().getChildren();
  const settingsEl = rootKids[rootKids.length - 1];
  void settingsDlg;
  walkMenu(settingsEl);
  log('settings menu rows:', rows.length);
  // find the Data row by clicking each and checking for the data dialog title
  // (data dialog title = settings.data bundle = 'Data'/'数据')
  const { Dialog: D2 } = await import('@/game/arc/scene/dialog');
  // menu children IN ORDER: game, graphics, sound, language, [controls], data, dev
  const menuEl = (settingsEl as unknown as { [k: string]: unknown });
  void menuEl;
  // find the prefs/menu tables: walk settings children for a Table whose
  // children are the 7 rows (all 300x60 buttons)
  const hitProbe = scene.hit(637, 344, true);
  log('hit probe at data row coords (637,344):', hitProbe?.constructor?.name, 'parent:', hitProbe?.parent?.constructor?.name);
  const dataRow = rows.find((b) => {
    const c = b.localToStageCoordinates(new Vec2(b.getWidth() / 2, b.getHeight() / 2));
    return Math.abs(c.x - 637) < 40 && Math.abs(c.y - 344) < 40;
  }) ?? rows[5];
  const c = dataRow.localToStageCoordinates(new Vec2(dataRow.getWidth() / 2, dataRow.getHeight() / 2));
  log('clicking DATA row at', Math.round(c.x), Math.round(c.y));
  const before = scene.getElements().getChildren().length;
  scene.touchDown(c.x, c.y, 0, KeyCode.mouseLeft);
  scene.touchUp(c.x, c.y, 0, KeyCode.mouseLeft);
  scene.act(1 / 60);
  log('children before/after:', before, scene.getElements().getChildren().length,
    'dialogs:', scene.getElements().getChildren().map((k) => k.constructor.name).join(','));
  for (const kid of scene.getElements().getChildren()) {
    if (kid instanceof D2 && kid !== settingsEl && kid !== custom) { dataDialogEl = kid; break; }
  }
  log('data dialog opened:', dataDialogEl !== null, (dataDialogEl as {constructor:{name:string}} | null)?.constructor?.name);
  if (dataDialogEl == null) throw new Error('DATA DIALOG DID NOT OPEN');
  const dataButtons: w.Button[] = [];
  const walkData = (el: unknown): void => {
    if (el instanceof w.Button) dataButtons.push(el);
    const ch = (el as { getChildren?: () => unknown[] }).getChildren?.() ?? [];
    for (const c of ch) walkData(c);
  };
  walkData(dataDialogEl);
  log('data dialog buttons (rows + close):', dataButtons.length);
  // dump row labels
  const labels: string[] = [];
  const walkLabels = (el: unknown): void => {
    if ((el as {getText?: () => string}).getText != null) {
      const t = String((el as {getText: () => string}).getText());
      if (t.length > 1) labels.push(t);
    }
    const ch = (el as { getChildren?: () => unknown[] }).getChildren?.() ?? [];
    for (const c of ch) walkLabels(c);
  };
  walkLabels(dataDialogEl);
  log('data dialog labels:', JSON.stringify(labels.slice(0, 16)));
  log('*** SETTINGS DATA TAB VERIFIED ***');
}

main().catch((e) => { console.error('[ui] FATAL', e); process.exit(1); });

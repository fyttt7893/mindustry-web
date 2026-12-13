/**
 * mdtx-bundle.ts — MindustryX mod strings (zh/en), 1:1 with upstream.
 *
 * Java sources: TinyLake/MindustryX
 *   - `assets/bundles/bundle-mdtx.properties` (zh, the upstream default)
 *     and `assets/bundles/bundle-mdtx_en.properties` (en) — the
 *     `settingV2.*` / `overlayUI.tips` / `mdtx.wave.*` keys, copied verbatim
 *     (markup included).
 *   - `src/mindustryX/bundles/UiTextBundle.kt` (zh `i(...)` inline strings)
 *     and `UiTextBundleEn.kt` L128-400 (`zhToEn` map) — every hardcoded UI
 *     string MindustryX shows (tooltips, window chrome, dialogs), with the
 *     official English translations.
 *
 * MindustryX keeps every user-visible string in its own bundles (AGENTS.md
 * "用户可见文案应走 bundle/资源文件"); this port cannot touch the game's
 * asset bundles (file ownership), so the same key→string table lives here
 * and resolves through the active game locale (bundle.getLocale(), zh* →
 * Chinese, else English — matching the upstream zh-default split).
 */
import { bundle } from '@/game/mindustry/core/bundles';

/** One string entry: [zh, en]. */
type MdtxEntry = readonly [string, string];

const STRINGS: Record<string, MdtxEntry> = {
  // -- OverlayUI (bundle overlayUI.tips + OverlayUI.kt/UIExtKt.kt i() texts) --
  'mdtx.overlay.tips': [
    '[gold]Tips:[]\n1. PC默认快捷键为Z，可在设置中修改。\n2. 面板锁定后可在游戏内显示。\n3. 并非所有面板需要锁定，左侧开关可当作折叠按钮。\n4. 面板锁定后内容区域保持不变，吸附会自动跟随。\n5. 手机可在窗口设置里面调整缩放，信息展示可以缩写，按钮可以放大。',
    '[gold]Tips:[]\n1. Default PC shortcut is Z, you can change it in settings.\n2. After locking the panel, it can be displayed in-game.\n3. Not all panels need to be locked, the left switch can be used as a collapse button.\n4. After locking, the content area remains unchanged, and will snap to the edge.\n5. On mobile, you can adjust zoom in window settings, information display can be abbreviated, buttons can be enlarged.',
  ],
  'mdtx.overlay.addPanel': ['添加面板', 'Add Panel'],
  'mdtx.overlay.notAvailable': ['当前不可用的面板:', 'Panels currently unavailable:'],
  // the built-in WindowSetting row buttons (OverlayUI.kt L91-96, UiTextBundle
  // "开关"/"锁定" → UiTextBundleEn L264 "Toggle" / L389 "Lock")
  'mdtx.overlay.enable': ['开关', 'Toggle'],
  'mdtx.overlay.lock': ['锁定', 'Lock'],
  // window titles — bundle settingV2.overlayUI.*.name
  'mdtx.overlayUI.quickTool': ['快速设置', 'Quick Settings'],
  'mdtx.overlayUI.mappingTool': ['作图工具箱', 'Mapping Toolbox'],
  'mdtx.overlayUI.coreItems': ['队伍资源显示', 'Team Resource Display'],
  'mdtx.overlayUI.waveInfo': ['新波次信息显示', 'New Wave Info Display'],
  // bundle settingV2.overlayUI.teamsStats.name
  'mdtx.overlayUI.teamsStats': ['多队伍资源显示', 'Multi-team Resource Display'],

  // -- NewToolTable.kt L39-73 button tooltips (i() → UiTextBundleEn) --------
  'mdtx.tool.blockRender': ['建筑显示', 'Block Rendering'],
  'mdtx.tool.unitShow': ['兵种显示', 'Unit Rendering'],
  'mdtx.tool.bulletShow': ['子弹显示', 'Bullet Rendering'],
  'mdtx.tool.effectsShow': ['特效显示', 'Effects Rendering'],
  'mdtx.tool.darknessShow': ['墙体阴影显示', 'Wall Shadow Rendering'],
  'mdtx.tool.minimapShow': ['小地图显示', 'Minimap'],
  'mdtx.tool.radar': ['雷达开关', 'Radar Toggle'],
  // the gear tooltip — NewToolTable.customButtons.title
  // (bundle settingV2.quickButtons.customButtons.name)
  'mdtx.tool.customButtons': ['自定义指令', 'Custom Commands'],

  // -- TimeControl.java L47-49/L69-86 (UiTextBundle + i()) -------------------
  'mdtx.speed.current': ['当前游戏速度：{0}倍', 'Current game speed: {0} times'],
  'mdtx.time.slow': ['将时间流速放慢到一半', 'Slow the flow of time to half'],
  'mdtx.time.fast': ['将时间流速加快到两倍', 'Speed up time to 2x'],
  'mdtx.time.pause': ['暂停时间', 'Pause time'],
  'mdtx.time.normal': ['恢复原速', 'Return to original speed'],
  'mdtx.time.fpsLock': ['帧率模拟', 'Frame rate simulation'],
  'mdtx.time.fpsRange': ['允许的范围：2~9999', 'Allowed range: 2~9999'],

  // -- AdvanceToolTable.kt L45/L131 (the mappingTool window) -----------------
  'mdtx.mapping.warning': ['警告：该页功能主要供单机作图使用', 'Single-player map tools only.'],
  'mdtx.mapping.hourglass': ['沙漏：', 'Hourglass:'],
  // W22-M4 completion — AdvanceToolTable.kt L47/L75/L113 i() strings
  // (UiTextBundle.kt + UiTextBundleEn.kt L200/L394/L366)
  'mdtx.mapping.unit': ['单位：', 'Unit:'],
  'mdtx.mapping.team': ['队伍：', 'Team:'],
  'mdtx.mapping.rules': ['规则：', 'Rules:'],
  'mdtx.mapping.fillCore': ['填满核心的所有资源', 'Fill core resources'],
  'mdtx.mapping.clearCore': ['清空核心的所有资源', 'Clear all core resources'],
  'mdtx.mapping.suicide': ['自杀', 'Self-Destruct'],
  'mdtx.mapping.infiniteFirepower': ['无限火力', 'Cheat'],
  'mdtx.mapping.infiniteFirepowerTip': ['开关自己队的无限火力', "Toggle your team's Cheat"],
  'mdtx.mapping.editor': ['编辑器', 'Editor'],
  'mdtx.mapping.sandbox': ['沙盒', 'Sandbox'],

  // -- TeamsStatDisplay.kt L78 (the teamsStats window) ----------------------
  'mdtx.teamsStats.addTeam': ['添加队伍', 'Add Team'],

  // -- WaveInfoDisplay.java L39-51 + patch 0060 (bundle mdtx.wave.*) --------
  'mdtx.wave.info': ['波次信息', 'Wave Info'],
  'mdtx.wave.reset': ['恢复当前波次', 'Restore current wave'],
  'mdtx.wave.jump': ['强制跳波', 'Force skip waves'],
  'mdtx.wave.jumpConfirm': [
    '[red]这是一个作弊功能[]\n快速跳转到目标波次(不刷兵)',
    '[red]This is a cheat feature[]\nJump to the target wave instantly (without spawning enemies)',
  ],
  'mdtx.wave.set': ['波次设定', 'Wave Settings'],
  'mdtx.wave.setLabel': ['设定查询波次', 'Set target wave'],
  'mdtx.wave.noEnemies': ['该波次没有敌人', 'There are no enemies in this wave'],
  // bundle mdtx.wave.legend / mdtx.wave.number (glyphs \uE86D \uE813 \uE810 \uE86E)
  'mdtx.wave.legend': [
    '\uE86D 为单位数量；\uE813 为单位血+盾；\uE810 为计算buff的血+盾；\uE86E 为预估DPS。在游戏中时会考虑地图出怪点数目',
    '\uE86D Unit count; \uE813 Unit HP+Shield; \uE810 HP+Shield with Buffs; \uE86E Estimated DPS. Spawn points are considered in-game.',
  ],
  'mdtx.wave.number': ['第[accent]{0}[]波', 'Wave [accent]{0}[]'],
  // bundle-mdtx.properties L316 mdtx.wave.loadMore
  'mdtx.wave.loadMore': ['加载更多波次', 'Load More Waves'],

  // -- SettingsV2 (bundle settingV2.*.name, category titles) ----------------
  // W22-M4b — the vanilla settings-menu category label (bundle-mdtx.properties
  // L63 settings.category.settingV2)
  'settings.category.settingV2': ['[gold]MindustryX', '[gold]MindustryX'],
  'mdtx.settings.onlyModified': ['只看已修改的设置', 'Only show modified settings'],
  // bundle-mdtx.properties L64 settingV2.reset
  'mdtx.settings.reset': ['[red]恢复默认设置', '[red]Reset to Default'],
  'mdtx.settings.cat.entityRender': ['实体渲染相关', 'Entity Rendering'],
  'mdtx.settings.cat.gameUI': ['游戏界面', 'Game UI'],
  'mdtx.settings.cat.damagePopup': ['血量跳字(伤害跳字)', 'Health Popups (Damage Popups)'],
  'mdtx.settings.cat.block': ['建筑相关设置', 'Block Settings'],
  'mdtx.settings.cat.arc': ['学术功能', 'ARC Features'],
  // bundle settingV2.arcExtra.category (W22-M4)
  'mdtx.settings.cat.arcExtra': ['ARC-扩展功能', 'ARC - Extended Features'],
  // bundle settingV2.debug.category (bundle-mdtx.properties L191; W22-M4b)
  'mdtx.settings.cat.debug': ['特殊设置(不保证稳定性)', 'Special Settings (Unstable)'],
  'mdtx.settings.entityRender.unitHide': ['隐藏单位', 'Hide Units'],
  'mdtx.settings.entityRender.unitHideExcludePlayers': ['始终显示玩家单位', 'Always Show Player Units'],
  'mdtx.settings.entityRender.noBulletShow': ['隐藏弹丸[grey]显著降低渲染(DW)开销', 'Hide Bullets [grey]Significantly reduces render (DW) cost'],
  'mdtx.settings.gameUI.spawnerWaveDisplay': ['出生点波次信息显示', 'Spawn Point Wave Info Display'],
  'mdtx.settings.gameUI.mouseInfo': ['显示鼠标坐标与距离', 'Display Mouse Info'],
  'mdtx.settings.gameUI.overlayButton': ['OverlayUI按钮[grey]推荐PC使用快捷键Z', 'OverlayUI Button [grey]PC recommended shortcut: Z'],
  'mdtx.settings.damagePopup.enable': ['开启血量跳字显示', 'Enable Health Popups'],
  'mdtx.settings.damagePopup.showHeal': ['回血跳字[grey](否则只显示伤害)', 'Show Heal Popups [grey](Otherwise Only Shows Damage)'],
  // bundle settingV2.damagePopup.playerOnly.name (W22-M4b)
  'mdtx.settings.damagePopup.playerOnly': ['仅玩家自己的(包括控制的)', 'Player Only (Includes Controlled)'],
  // bundle settingV2.damagePopup.minHealth.name (W22-M4)
  'mdtx.settings.damagePopup.minHealth': ['最低血量限制', 'Minimum Health Threshold'],
  'mdtx.settings.block.renderLevel': ['建筑渲染等级', 'Block Render Level'],
  // bundle settingV2.entityRender.unitHideMinHealth.name + block.healthBarMinHealth.name (W22-M4)
  'mdtx.settings.entityRender.unitHideMinHealth': ['隐藏低于指定血量单位', 'Hide Units Below Health Threshold'],
  'mdtx.settings.block.healthBarMinHealth': ['建筑血量显示最低血量', 'Minimum Building Health for HP Bar'],
  // bundle settingV2.arcExtra.*.name (W22-M4)
  'mdtx.settings.arcExtra.radarMode': ['雷达扫描速度', 'Radar Scan Speed'],
  'mdtx.settings.arcExtra.radarSize': ['雷达大小', 'Radar Size'],
  // -- W22-M4b P0 additions (bundle-mdtx.properties L94-193 zh +
  //    bundle-mdtx_en.properties L94-192 en, verbatim) -----------------------
  'mdtx.settings.gameUI.invertMapClick': ['反转小地图的左右键点击', 'Invert Mini-map Clicks'],
  'mdtx.settings.gameUI.itemSelectionHeight': ['建筑选择框(右下角)行数', 'Build Menu Rows (Bottom Right)'],
  'mdtx.settings.gameUI.itemSelectionWidth': ['建筑选择框(右下角)列数', 'Build Menu Columns (Bottom Right)'],
  'mdtx.settings.additionInventoryColumns': ['更宽的选择栏(额外列数)', 'Additional building inventory and item configuration columns'],
  'mdtx.settings.minimapSize': ['小地图大小', 'Minimap Size'],
  'mdtx.settings.staticShieldsBorder': ['静止力墙边界', 'Static Shield Border'],
  'mdtx.settings.allUnlocked': ['显示所有内容(含隐藏)', 'Show All Content (Including Hidden)'],
  'mdtx.settings.arcTurretPlaceCheck': ['炮台放置时显示禁建范围', 'Show No-Build Zones When Placing Turrets'],
  'mdtx.settings.arcTurretPlacementItem': ['炮台显示不同弹药射程', 'Show Different Ammo Ranges for Turrets'],
  'mdtx.settings.maxSchematicSize': ['最大选择框(蓝图)大小', 'Max Selection (Schematic) Size'],
  'mdtx.settings.autoSelectSchematic': ['蓝图自动选择      [gray]打开蓝图时自动筛选', 'Auto Schematic Select      [gray]Auto-filters when opening schematics'],
  'mdtx.settings.block.hiddenItemTransparency': ['带桥/交叉器内物品的不透明度', 'Bridge/Junction Item Opacity'],
  'mdtx.settings.block.overdriveZoneTransparency': ['超速范围的不透明度', 'Overdrive Zone Opacity'],
  'mdtx.settings.block.mendZoneTransparency': ['修复范围的不透明度', 'Repair Zone Opacity'],
  'mdtx.settings.block.logicDisplayNoBorder': ['去除显示屏边框', 'Remove Display Screen Border'],
  'mdtx.settings.debug.renderSort': ['渲染排序', 'Render Sorting'],
  // old ARC settings shown by MindustryX (bundle setting.*.name)
  'mdtx.settings.blockBars': ['建筑属性', 'Building Attributes'],
  'mdtx.settings.blockBarsMend': ['修复：进度条', 'Repair: Progress Bar'],
  'mdtx.settings.unitHealthBar': ['单位属性', 'Unit Attributes'],

  // -- RenderExt.java L80 ChoosePref block.renderLevel values ----------------
  'mdtx.blockLevel.0': ['隐藏全部建筑', 'Hide all buildings'],
  'mdtx.blockLevel.1': ['只显示建筑状态', 'Show building status only'],
  'mdtx.blockLevel.2': ['全部显示', 'Show all'],

  // -- VarsX.bundle label maps (UiTextBundle.kt L113-123 + En L86-95, W22-M4) -
  'mdtx.label.off': ['关闭', 'Off'],
  'mdtx.label.hpOrAll': ['全部显示', 'Show all'],
  'mdtx.label.radarSpeed.instant': ['瞬间完成', 'Instant'],
  'mdtx.label.radarSpeed.mult': ['[lightgray]x[white]{0}倍搜索速度', '[lightgray]x[white]{0}x scan speed'],
  'mdtx.label.radarSize.fixed': ['固定大小', 'Fixed size'],
  'mdtx.label.radarSize.mult': ['[lightgray]x[white]{0}倍', '[lightgray]x[white]{0}x'],
  // W22-M4b — VarsX.kt L86-93 labelMaps + the zhToEn "无限制"→"Unlimited" (L287)
  'mdtx.label.rows': ['行', 'rows'],
  'mdtx.label.columns': ['列', 'columns'],
  'mdtx.label.unlimited': ['无限制', 'Unlimited'],

  // -- NewCoreItemsDisplay window settings (bundle settingV2.coreItems.*) ----
  'mdtx.coreItems.showItem': ['显示核心物品', 'Show Core Items'],
  'mdtx.coreItems.showUnit': ['显示单位数量', 'Show Unit Count'],
  'mdtx.coreItems.showPlan': ['显示建筑中数量', 'Show Building Count'],
  'mdtx.coreItems.showPower': ['显示电网信息', 'Show Power Grid Info'],

  // -- W22-N4 forceJoin (bundle-mdtx.properties L16 + L389; JoinDialog 0047) --
  'forceJoin.tips': [
    '[gold]MDTX[]: 目标版本可能兼容，你可以选择伪装版本强制加入。\n如果出现[red]网络错误[]或其他问题，表示无法兼容。\n\nTIPS: 向下兼容(v146-当前版本)是MDTX独有特性哦。',
    '[gold]MDTX[]: The target version may be compatible, you can choose to disguise the version to force join.\nIf [red]network error[] or other problems occur, it means incompatible.\n\nTIPS: Backward compatibility (v146-current version) is an MDTX exclusive feature.',
  ],
  'mdtx.join.forceJoin': ['强制加入', 'Force Join'],

  // -- ArcSpawnerShow.java (countdown label) ----------------------------------
  'mdtx.spawner.ground': ['地面', 'ground'],
  'mdtx.spawner.air': ['空军', 'air'],
  // -- RenderExt.drawMouseInfo L333-342 (UiTextBundle.coordinateDistance) ----
  'mdtx.mouse.info': ['{0},{1}\n距离: {2}', '{0},{1}\nDistance: {2}'],
  // -- ArcRadar.java L88 (UiTextBundleEn ">> 雷达扫描中 <<") ------------------
  'mdtx.radar.scanning': ['>> 雷达扫描中 <<', '>> Radar Scanning <<'],
  // -- NewCoreItemsDisplay.java (bar.powerbalance / bar.powerstored) ---------
  'mdtx.power.balance': ['电力余额: {0}', 'Power balance: {0}'],
  'mdtx.power.stored': ['电力储备: {0} / {1}', 'Power stored: {0} / {1}'],
  // -- generic ----------------------------------------------------------------
  'mdtx.activated': ['[accent]MindustryX[] 客户端增强已启用', '[accent]MindustryX[] client enhancements enabled'],
};

/** i18n lookup: zh for any zh* locale, en otherwise (upstream default = zh). */
export function mdt(key: string, ...args: (string | number)[]): string {
  const entry = STRINGS[key];
  if (entry === undefined) return key;
  let pattern: string;
  try {
    pattern = bundle.getLocale().startsWith('zh') ? entry[0] : entry[1];
  } catch {
    pattern = entry[1];
  }
  if (args.length > 0) {
    // bundleFormat semantics ({0}.. placeholders, upstream bundle.format)
    for (let i = 0; i < args.length; i++) {
      pattern = pattern.split(`{${i}}`).join(String(args[i]));
    }
  }
  return pattern;
}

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
  'mdtx.settings.onlyModified': ['只看已修改的设置', 'Only show modified settings'],
  // bundle-mdtx.properties L64 settingV2.reset
  'mdtx.settings.reset': ['[red]恢复默认设置', '[red]Reset to Default'],
  'mdtx.settings.cat.entityRender': ['实体渲染相关', 'Entity Rendering'],
  'mdtx.settings.cat.gameUI': ['游戏界面', 'Game UI'],
  'mdtx.settings.cat.damagePopup': ['血量跳字(伤害跳字)', 'Health Popups (Damage Popups)'],
  'mdtx.settings.cat.block': ['建筑相关设置', 'Block Settings'],
  'mdtx.settings.cat.arc': ['学术功能', 'ARC Features'],
  'mdtx.settings.entityRender.unitHide': ['隐藏单位', 'Hide Units'],
  'mdtx.settings.entityRender.unitHideExcludePlayers': ['始终显示玩家单位', 'Always Show Player Units'],
  'mdtx.settings.entityRender.noBulletShow': ['隐藏弹丸[grey]显著降低渲染(DW)开销', 'Hide Bullets [grey]Significantly reduces render (DW) cost'],
  'mdtx.settings.gameUI.spawnerWaveDisplay': ['出生点波次信息显示', 'Spawn Point Wave Info Display'],
  'mdtx.settings.gameUI.mouseInfo': ['显示鼠标坐标与距离', 'Display Mouse Info'],
  'mdtx.settings.gameUI.overlayButton': ['OverlayUI按钮[grey]推荐PC使用快捷键Z', 'OverlayUI Button [grey]PC recommended shortcut: Z'],
  'mdtx.settings.damagePopup.enable': ['开启血量跳字显示', 'Enable Health Popups'],
  'mdtx.settings.damagePopup.showHeal': ['回血跳字[grey](否则只显示伤害)', 'Show Heal Popups [grey](Otherwise Only Shows Damage)'],
  'mdtx.settings.block.renderLevel': ['建筑渲染等级', 'Block Render Level'],
  // old ARC settings shown by MindustryX (bundle setting.*.name)
  'mdtx.settings.blockBars': ['建筑属性', 'Building Attributes'],
  'mdtx.settings.blockBarsMend': ['修复：进度条', 'Repair: Progress Bar'],
  'mdtx.settings.unitHealthBar': ['单位属性', 'Unit Attributes'],

  // -- W26-E: the full settingV2 roster (bundle-mdtx.properties L67-196) ------
  // category titles (settingV2.<category>.category)
  'mdtx.settings.cat.AutoUpdate': ['自动更新', 'Update Checker'],
  'mdtx.settings.cat.autoFill': ['快速装填', 'Quick Fill'],
  'mdtx.settings.cat.coreItems': ['队伍资源显示', 'Team Resource Display'],
  'mdtx.settings.cat.quickButtons': ['快捷按钮', 'Quick Buttons'],
  'mdtx.settings.cat.arcExtra': ['ARC-扩展功能', 'ARC - Extended Features'],
  'mdtx.settings.cat.debug': ['特殊设置(不保证稳定性)', 'Special Settings (Unstable)'],
  'mdtx.settings.cat.overlayUI': ['Overlay UI', 'Overlay UI'],
  'mdtx.settings.cat.githubAcceleration': ['GH加速配置', 'GH Acceleration'],
  'mdtx.settings.cat.logicSupport': ['逻辑辅助器', 'Logic Support'],

  // damagePopup.* (bundle L92-96)
  'mdtx.settings.damagePopup.playerOnly': ['仅玩家自己的(包括控制的)', 'Player Only (Includes Controlled)'],
  'mdtx.settings.damagePopup.minHealth': ['最低血量限制', 'Minimum Health Threshold'],
  // entityRender.* (bundle L98-103)
  'mdtx.settings.entityRender.unitHideMinHealth': ['隐藏低于指定血量单位', 'Hide Units Below Health Threshold'],
  'mdtx.settings.entityRender.payloadPreview': ['载荷拾起预览', 'Payload Pickup Preview'],
  // gameUI.* (bundle L105-126)
  'mdtx.settings.gameUI.transportScan': ['物流扫描模式', 'Transport Scan Mode'],
  'mdtx.settings.gameUI.menuFloatText': ['首页浮动标语', 'Home Floating Text'],
  'mdtx.settings.gameUI.announceRtsTake': ['当其他人分走当前控制的单位时，消息提示', 'Notify When Controlled Unit Taken by Others'],
  'mdtx.settings.gameUI.deadOverlay': ['死亡时(观战)仍然显示界面 [orange]可能闪退', 'Show UI While Dead/Spectating [orange]May Crash'],
  'mdtx.settings.gameUI.invertMapClick': ['反转小地图的左右键点击', 'Invert Mini-map Clicks'],
  'mdtx.settings.gameUI.itemSelectionHeight': ['建筑选择框(右下角)行数', 'Build Menu Rows (Bottom Right)'],
  'mdtx.settings.gameUI.itemSelectionWidth': ['建筑选择框(右下角)列数', 'Build Menu Columns (Bottom Right)'],
  'mdtx.settings.gameUI.researchViewer': ['科技树透视器', 'Tech Tree Viewer'],
  'mdtx.settings.gameUI.extendedCommandTable': ['RTS扩展按钮', 'RTS Extension Buttons'],
  // single-row categories (bundle L121-144)
  'mdtx.settings.additionInventoryColumns': ['更宽的选择栏(额外列数)', 'Additional building inventory and item configuration columns'],
  'mdtx.settings.minimapSize': ['小地图大小', 'Minimap Size'],
  'mdtx.settings.staticShieldsBorder': ['静止力墙边界', 'Static Shield Border'],
  'mdtx.settings.allUnlocked': ['显示所有内容(含隐藏)', 'Show All Content (Including Hidden)'],
  'mdtx.settings.noPlayerHitBox': ['取消玩家自身的碰撞 [gray]轻微作弊', 'Disable Player Hitbox [gray]Mild Cheat'],
  'mdtx.settings.arcTurretPlaceCheck': ['炮台放置时显示禁建范围', 'Show No-Build Zones When Placing Turrets'],
  'mdtx.settings.arcTurretPlacementItem': ['炮台显示不同弹药射程', 'Show Different Ammo Ranges for Turrets'],
  'mdtx.settings.replayRecord': ['多人游戏录像', 'Multiplayer Recording'],
  'mdtx.settings.maxSchematicSize': ['最大选择框(蓝图)大小', 'Max Selection (Schematic) Size'],
  'mdtx.settings.autoSelectSchematic': ['蓝图自动选择      [gray]打开蓝图时自动筛选', 'Auto Schematic Select      [gray]Auto-filters when opening schematics'],
  'mdtx.settings.collectMetrics': ['匿名信息采集', 'Anonymous Metrics Collection'],
  'mdtx.settings.worldCreator': ['创世神', 'God Mode Builder'],
  'mdtx.settings.terrainSchematic': ['地形蓝图', 'Terrain Schematic'],
  // arcExtra.* (bundle L147-153)
  'mdtx.settings.arcExtra.colorizedContent': ['使用彩色物品名字[grey]可读性可能下降', 'Use colored item names [grey] — may reduce readability'],
  'mdtx.settings.arcExtra.backgroundPath': ['首页-自定义背景', 'Home - Custom Background Path'],
  'mdtx.settings.arcExtra.radarMode': ['雷达扫描速度', 'Radar Scan Speed'],
  'mdtx.settings.arcExtra.radarSize': ['雷达大小', 'Radar Size'],
  'mdtx.settings.arcExtra.schematicShare': ['接收蓝图分享', 'Receive Schematic Share'],
  // block.* (bundle L155-166)
  'mdtx.settings.block.rotateCanvas': ['蓝图旋转时会旋转画板内容 [orange]可能导致崩溃，小心使用', 'Rotate Canvas When Rotating Schematic [orange]May Cause Crash, Use Cautiously'],
  'mdtx.settings.block.arcChoiceUiIcon': ['显示装卸|分类的物品图标', 'Show Unloader/Sorter Item Icons'],
  'mdtx.settings.block.hiddenItemTransparency': ['带桥/交叉器内物品的不透明度', 'Bridge/Junction Item Opacity'],
  'mdtx.settings.block.overdriveZoneTransparency': ['超速范围的不透明度', 'Overdrive Zone Opacity'],
  'mdtx.settings.block.mendZoneTransparency': ['修复范围的不透明度', 'Repair Zone Opacity'],
  'mdtx.settings.block.healthBarMinHealth': ['建筑血量显示最低血量', 'Minimum Building Health for HP Bar'],
  'mdtx.settings.block.showOtherTeamState': ['查看其他队伍建筑状态(只读)', 'View Other Team’s Building State (Read-Only)'],
  'mdtx.settings.block.editOtherBlock': ['编辑其他队伍建筑     [yellow][限单机,作弊功能]', 'Edit Other Team Buildings     [yellow][Single Player Only, Cheat Feature]'],
  'mdtx.settings.block.logicDisplayNoBorder': ['去除显示屏边框', 'Remove Display Screen Border'],
  'mdtx.settings.block.arcPlacementEffect': ['建筑放置特效', 'Building Placement Effects'],
  // autoFill.* (bundle L67-72)
  'mdtx.settings.autoFill.cooldown': ['操作冷却(ms)', 'Operation Cooldown (ms)'],
  'mdtx.settings.autoFill.minFill': ['最小装填个数', 'Minimum Fill Amount'],
  'mdtx.settings.autoFill.fillStorageBlock': ['允许往容器/仓库内填充', 'Allow Fill into Container/Vault'],
  'mdtx.settings.autoFill.fillDistribution': ['允许往塑钢/桥中填充', 'Allow Fill into Plastanium Conveyor/Bridge'],
  // coreItems.* (bundle L74-78) — same texts as mdtx.coreItems.* (reuse there)
  // AutoUpdate.* (bundle L81-86)
  'mdtx.settings.AutoUpdate.showUpdateDialog': ['检测到新版本提示', 'Notify on New Versions'],
  'mdtx.settings.AutoUpdate.useSdl3': ['使用 SDL3 桌面版([beta] 仅桌面)', 'Use SDL3 Desktop Build ([beta] desktop only)'],
  'mdtx.settings.AutoUpdate.ignoreOnce': ['跳过当前版本', 'Skip This Version'],
  'mdtx.settings.AutoUpdate.ignoreUntil': ['7天不再提示', 'Snooze for 7 Days'],
  // quickButtons.* (bundle L88-90)
  'mdtx.settings.quickButtons.customButtons': ['自定义指令', 'Custom Commands'],
  // githubAcceleration.* (bundle L129-135)
  'mdtx.settings.githubAcceleration.enabled': ['启用GitHub加速', 'Enable GitHub Acceleration'],
  'mdtx.settings.githubAcceleration.cache': ['启用静态资源缓存', 'Enable Static Asset Cache'],
  'mdtx.settings.githubAcceleration.cacheExpire': ['缓存过期时间', 'Cache Expiration'],
  'mdtx.settings.githubAcceleration.maxRetries': ['最大尝试次数', 'Max Attempts'],
  'mdtx.settings.githubAcceleration.proxies': ['镜像站列表', 'Proxy List'],
  // logicSupport.* (bundle L168-172)
  'mdtx.settings.logicSupport.visible': ['编辑器显示逻辑辅助', 'Show Logic Helpers in Editor'],
  'mdtx.settings.logicSupport.changeSplash': ['变量变动闪烁', 'Flash on Variable Change'],
  'mdtx.settings.logicSupport.memoryColumns': ['内存元显示列数', 'Memory Cell Display Columns'],
  'mdtx.settings.logicSupport.memoryDecimal': ['内存元显示精度', 'Memory Cell Decimal Precision'],
  // debug.* (bundle L191-196)
  'mdtx.settings.debug.reliableSync': ['使用TCP发送全部数据包', 'Use TCP for All Data Packets'],
  'mdtx.settings.debug.limitUpdate': ['限制更新', 'Limit Updates'],
  'mdtx.settings.debug.renderSort': ['渲染排序', 'Render Sorting'],
  // overlayUI window names (bundle L174-189; quickTool/mappingTool/coreItems/
  // waveInfo already above as mdtx.overlayUI.*)
  'mdtx.overlayUI.debug': ['Debug面板', 'Debug Panel'],
  'mdtx.overlayUI.auxiliaryTools': ['辅助按钮', 'Auxiliary Buttons'],
  'mdtx.overlayUI.advanceBuildTool': ['批量建筑工具', 'Batch Build Tool'],
  'mdtx.overlayUI.teamsStats': ['多队伍资源显示', 'Multi-team Resource Display'],
  'mdtx.overlayUI.controlGroup': ['RTS编组面板', 'RTS Control Group'],
  'mdtx.overlayUI.broadOverlay': ['服务器积分榜', 'Server Leaderboard'],
  'mdtx.overlayUI.markAndShare': ['标记与分享', 'Mark and Share'],
  'mdtx.overlayUI.replay': ['回放控制', 'Replay Controls'],

  // -- W26-E: row descriptions (bundle settingV2.<name>.description, the
  // Icon.info help buttons on those rows) --------------------------------
  'mdtx.settings.autoFill.cooldown.description': ['过小的值可能导致被服务器踢出', 'Too small value may cause server kick'],
  'mdtx.settings.gameUI.deadOverlay.description': ['观战时仍然显示界面，方便查看信息，复制蓝图', 'Keeps UI visible for viewing info and copying blueprints during spectate'],
  'mdtx.settings.gameUI.invertMapClick.description': ['反转后：左键拖动，右键打开', 'After invert: left-drag, right-open'],
  'mdtx.settings.additionInventoryColumns.description': ['涉及核心物品栏、建筑物品栏与物品配置栏、编辑器方块栏等', 'Involves core item bar, building item bar and item configuration bar, editor block bar, etc.'],
  'mdtx.settings.githubAcceleration.enabled.description': ['代理GitHub请求，支持多镜像重试与静态资源缓存', 'Proxy GitHub requests with multi-mirror retries and static asset cache'],
  'mdtx.settings.replayRecord.description': ['自动录制游玩过程，输出在saves文件夹\n录像文件较大，记得整理', 'Automatically records gameplay, output in saves folder\nRecording files may be large, remember to clean up'],
  'mdtx.settings.collectMetrics.description': ['匿名采集崩溃日记/运行环境等信息\n帮助开发者改进游戏', 'Anonymously collect crash logs, runtime environment and other information\nTo help developers improve the game'],
  'mdtx.settings.worldCreator.description': ['无视限制，能够放置、拆除任何方块', 'Lift placement restrictions; place or remove any block.'],
  'mdtx.settings.terrainSchematic.description': ['允许复制地形、墙体等到蓝图中，可配合创世神粘贴。', 'Copy terrain/walls into schematics; paste them with God Mode Builder.'],
  'mdtx.settings.arcExtra.backgroundPath.description': ['需要填写完整路径', 'Full path required'],
  'mdtx.settings.debug.renderSort.description': ['渲染过程根据贴图排序\n多图集(Mod较多)情况下能够提升50%渲染性能，但可能造成渲染错误', 'Sorts rendering by texture\nCan improve render performance by 50% in multi-atlas (mod-heavy) environments, but may cause artifacts'],
  'mdtx.settings.debug.limitUpdate.description': ['此功能可以大幅减少LG开销，但会导致视角外的一切停止运算\n强烈不建议在单人开启，在服务器里会造成不同步', 'Greatly reduces LG overhead, but halts offscreen simulation\nStrongly discouraged in single player and may desync on server'],

  // -- SliderPref labelMap helpers (UiTextBundle.kt / UiTextBundleEn.kt) ----
  // UiTextBundle.kt L116/L115/L28/L29/L117-123 (zh) — En.kt L88/89/19/20/90-96
  'mdtx.label.hp': ['{0}[red]HP', '{0}[red]HP'],
  'mdtx.label.hpOrAll': ['全部显示', 'Show all'],
  'mdtx.label.percentOrOff': ['关闭', 'Off'],
  'mdtx.label.rows': ['{0} 行', '{0} rows'],
  'mdtx.label.columns': ['{0} 列', '{0} columns'],
  'mdtx.label.radarSpeedMode.off': ['关闭', 'Off'],
  'mdtx.label.radarSpeedMode.instant': ['瞬间完成', 'Instant'],
  'mdtx.label.radarSpeedMode': ['[lightgray]x[white]{0}倍搜索速度', '[lightgray]x[white]{0}x scan speed'],
  'mdtx.label.radarSizeMode.fixed': ['固定大小', 'Fixed size'],
  'mdtx.label.radarSizeMode': ['[lightgray]x[white]{0}倍', '[lightgray]x[white]{0}x'],
  'mdtx.label.maxSchematicSize.unlimited': ['无限制', 'Unlimited'],
  'mdtx.label.cacheExpire': ['{0} min', '{0} min'],

  // -- W27-C3: RTS extended command table (bundle-mdtx.properties L401-409,
  //    PlacementFragment arcSelectUnits tooltips + announcements) -------------
  'mdtx.rts.highHealth': ['高血量单位', 'High Health Units'],
  'mdtx.rts.lowHealth': ['低血量单位', 'Low Health Units'],
  'mdtx.rts.offensive': ['进攻性单位', 'Offensive Units'],
  'mdtx.rts.support': ['辅助性单位', 'Support Units'],
  'mdtx.rts.flying': ['飞行单位', 'Flying Units'],
  'mdtx.rts.ground': ['陆军单位', 'Ground Units'],
  'mdtx.rts.naval': ['海军单位', 'Naval Units'],
  'mdtx.rts.selected': ['RTS控制器：选择{0}！', 'RTS Controller: Selected {0}!'],
  'mdtx.rts.removed': ['RTS控制器：移除{0}！', 'RTS Controller: Removed {0}!'],

  // -- W27-C3: SchematicsDialog autoSelectSchematic quick toggle
  //    (bundle-mdtx.properties L302) -------------------------------------------
  'mdtx.schematic.mustContain': ['蓝图需包含此建筑', 'Schematic Must Contain This Building'],

  // -- RenderExt.java L80 ChoosePref block.renderLevel values ----------------
  'mdtx.blockLevel.0': ['隐藏全部建筑', 'Hide all buildings'],
  'mdtx.blockLevel.1': ['只显示建筑状态', 'Show building status only'],
  'mdtx.blockLevel.2': ['全部显示', 'Show all'],

  // -- NewCoreItemsDisplay window settings (bundle settingV2.coreItems.*) ----
  'mdtx.coreItems.showItem': ['显示核心物品', 'Show Core Items'],
  'mdtx.coreItems.showUnit': ['显示单位数量', 'Show Unit Count'],
  'mdtx.coreItems.showPlan': ['显示建筑中数量', 'Show Building Count'],
  'mdtx.coreItems.showPower': ['显示电网信息', 'Show Power Grid Info'],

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
  // -- Hooks.java updateTitle (UiTextBundle.kt L32-33 / UiTextBundleEn.kt L26-27) --
  // zh: "MindustryX | 版本号 $version | mod启用$enabledMods/$totalMods | ${width}x$height"
  'mdtx.windowTitle': [
    'MindustryX | 版本号 {0} | mod启用{1}/{2} | {3}x{4}',
    'MindustryX | Version {0} | mods enabled {1}/{2} | {3}x{4}',
  ],
  // -- UnitFactoryDialog.java i() + ContentSelectDialog (UiTextBundle/En) ----
  // zh = UnitFactoryDialog.java / UiTextBundle.kt i() literals; en =
  // UiTextBundleEn.kt zhToEn map (line numbers in the comments).
  'mdtx.factory.title': ['单位工厂', 'Unit Factory'], // UiTextBundleEn L220
  'mdtx.contentSelect': ['选择内容', 'Select Content'], // bundle-mdtx.properties L9
  'mdtx.factory.entry': ['单位工厂-X', 'Unit Factory-X'], // UiTextBundleEn L221 (AdvanceToolTable.kt L72 tooltip)
  'mdtx.factory.vanilla': ['原版', 'Vanilla'], // UiTextBundleEn L224
  'mdtx.factory.reset': ['重置', 'Reset'], // UiTextBundleEn L412
  'mdtx.factory.spawn': ['[orange]生成！', '[orange]spawned!'], // UiTextBundleEn L172
  'mdtx.factory.copied': ['复制成功:{0}', 'Copied successfully:{0}'], // UiTextBundle.kt L104 / En L77
  'mdtx.factory.randDst': ['生成范围：', 'Spawn range:'], // UiTextBundleEn L353
  'mdtx.factory.randDstTip': ['在目标点附近的这个范围内随机生成', 'Randomly generated within this range near the target point'], // L263
  'mdtx.factory.tiles': ['格', 'tiles'], // UiTextBundleEn L331
  'mdtx.factory.pos': ['生成位置:', 'Spawn location:'], // UiTextBundleEn L351
  'mdtx.factory.pickCoord': ['[green]点击屏幕采集坐标', '[green]Tap the screen to capture coordinates'], // UiTextBundleEn L168
  'mdtx.factory.backClick': ['[green]点击屏幕返回', '[green]Click the screen to return'], // UiTextBundleEn L167
  'mdtx.factory.count': ['生成数量:', 'Generate quantity:'], // UiTextBundleEn L352
  'mdtx.factory.items': ['携带物品:', 'Carried item:'], // UiTextBundleEn L307
  'mdtx.factory.team': ['生成队伍:', 'Spawn Team:'], // UiTextBundleEn L355
  'mdtx.factory.teamId': ['队伍ID:', 'Team ID:'], // UiTextBundleEn L416
  'mdtx.factory.flying': ['飞行模式', 'Flight mode'], // UiTextBundleEn L427
  'mdtx.factory.flyingTip': ['[orange]生成的单位会飞起来', '[orange]spawns units that fly'], // UiTextBundleEn L171
  'mdtx.factory.health': ['[red]血量：', '[red]HP:'], // UiTextBundleEn L177
  'mdtx.factory.shield': ['[yellow]护盾：', '[yellow]Shield:'], // UiTextBundleEn L185
  'mdtx.factory.rotation': ['朝向', 'Rotation:'], // UiTextBundleEn L354
  'mdtx.factory.stat.health': ['[red]伤害', '[red]Damage'], // UiTextBundleEn L175
  'mdtx.factory.stat.hp': ['[acid]血量', '[acid]HP'], // UiTextBundleEn L164
  'mdtx.factory.stat.damage': ['[red]伤害', '[red]Damage'], // UiTextBundleEn L175
  'mdtx.factory.stat.speed': ['[cyan]移速', '[cyan]Movement speed'], // UiTextBundleEn L166
  'mdtx.factory.stat.reload': ['[violet]攻速', '[violet]Attack speed'], // UiTextBundleEn L180
  'mdtx.factory.stat.build': ['[accent]建速', '[accent]Build Speed'], // UiTextBundleEn L163
  'mdtx.factory.stat.drag': ['[purple]阻力', '[purple]Resistance'], // UiTextBundleEn L174
  'mdtx.factory.stat.armor': ['[teal]装甲', '[teal]Armor'], // UiTextBundleEn L179
  'mdtx.factory.statusPermanent': ['<永久状态>', '<Permanent Status>'], // UiTextBundleEn L154
  'mdtx.factory.statusReactive': ['<瞬间状态>', '<Temporary State>'], // UiTextBundleEn L155
  'mdtx.factory.seconds': ['秒', 'sec'], // UiTextBundleEn L364
  // -- AdvanceToolTable.kt L67 (the 单位 section label of the factory row) ----
  'mdtx.mapping.unit': ['单位：', 'Unit:'], // UiTextBundleEn L222

  // -- generic ----------------------------------------------------------------
  'mdtx.activated': ['[accent]MindustryX[] 客户端增强已启用', '[accent]MindustryX[] client enhancements enabled'],
};

/** VarsX.version — upstream reads assets/mod.hjson `version: "1.0-dev"` at init
 * (VarsX.kt L38-46); the port ships the same released value. */
export const MDTX_VERSION = '1.0-dev';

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

/** Core.bundle.get(key, fallback) — W26-E: the settings dialog's category
 * titles fall back to the raw key when the upstream bundle has no
 * `settingV2.<key>.category` entry (SettingsV2.kt L332, e.g. the single-row
 * categories worldCreator/minimapSize/…). */
export function mdtOr(key: string, fallback: string): string {
  const value = mdt(key);
  return value === key ? fallback : value;
}

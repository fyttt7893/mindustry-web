/**
 * mdtx-bundle.ts — MindustryX mod strings (zh/en).
 *
 * Java source: TinyLake/MindustryX `assets/bundles/bundle-mdtx.properties`
 * (zh, the upstream default — its `i(...)` inline helper returns Chinese) and
 * `bundle-mdtx_en.properties`. MindustryX keeps every user-visible string in
 * its own bundle files instead of hardcoding (AGENTS.md "用户可见文案应走
 * bundle/资源文件"); this port cannot touch the game's asset bundles (file
 * ownership), so the same key→string table lives here and resolves through
 * the active game locale (bundle.getLocale(), zh* → Chinese, else English —
 * matching the upstream zh-default split).
 */
import { bundle } from '@/game/mindustry/core/bundles';

/** One string entry: [zh, en]. */
type MdtxEntry = readonly [string, string];

const STRINGS: Record<string, MdtxEntry> = {
  // -- tool table (NewToolTable.kt L39-73 tooltips) --------------------------
  'mdtx.toolbar.speed': ['时间流速', 'Game speed'],
  'mdtx.toolbar.speed.half': ['将时间流速放慢到一半', 'Halve the game speed'],
  'mdtx.toolbar.speed.double': ['将时间流速加快到两倍', 'Double the game speed'],
  'mdtx.toolbar.speed.stop': ['暂停时间', 'Pause time'],
  'mdtx.toolbar.speed.normal': ['恢复原速', 'Restore normal speed'],
  'mdtx.toolbar.damagePopup': ['伤害跳字', 'Damage popups'],
  'mdtx.toolbar.waveInfo': ['波次信息', 'Wave info panel'],
  'mdtx.toolbar.spawnerShow': ['出怪点显示', 'Spawn point info'],
  'mdtx.toolbar.mouseInfo': ['鼠标坐标', 'Cursor coordinates'],
  // -- TimeControl.java L47-49 bundle.currentGameSpeed ------------------------
  'mdtx.speed.current': ['当前游戏速度: x{0}', 'Game speed: x{0}'],
  // -- WaveInfoDisplay.java L39-51 --------------------------------------------
  'mdtx.wave.prev': ['上一波', 'Previous wave'],
  'mdtx.wave.next': ['下一波', 'Next wave'],
  'mdtx.wave.reset': ['恢复当前波次', 'Back to current wave'],
  'mdtx.wave.amount': ['数量', 'Units'],
  'mdtx.wave.health': ['总血量', 'Total HP'],
  'mdtx.wave.effHealth': ['有效血量', 'Effective HP'],
  'mdtx.wave.dps': ['DPS', 'DPS'],
  // -- ArcSpawnerShow.java (countdown label) ----------------------------------
  'mdtx.spawner.ground': ['地面', 'ground'],
  'mdtx.spawner.air': ['空军', 'air'],
  'mdtx.spawner.none': ['该波次没有敌人', 'No enemies this wave'],
  // -- RenderExt.drawMouseInfo L333-342 coordinateDistance --------------------
  'mdtx.mouse.info': ['({0},{1}) 距离:{2}', '({0},{1}) dst:{2}'],
  // -- RenderExt.java L80 ChoosePref block.renderLevel names -------------------
  'mdtx.blockLevel.0': ['隐藏全部建筑', 'Hide all blocks'],
  'mdtx.blockLevel.1': ['只显示建筑状态', 'Block status only'],
  'mdtx.blockLevel.2': ['全部显示', 'Show everything'],
  // -- NewToolTable toggle tooltips (batch 2) ----------------------------------
  'mdtx.toolbar.unitHide': ['隐藏单位', 'Hide units'],
  'mdtx.toolbar.noBullet': ['隐藏弹丸', 'Hide bullets'],
  'mdtx.toolbar.blockLevel': ['建筑渲染层级', 'Block render level'],
  'mdtx.toolbar.blockBars': ['建筑血条', 'Block health bars'],
  'mdtx.toolbar.unitBars': ['单位血条', 'Unit health bars'],
  'mdtx.toolbar.radar': ['雷达', 'Radar'],
  'mdtx.toolbar.minimapExt': ['小地图增强', 'Minimap extras'],
  'mdtx.toolbar.coreItems': ['核心资源面板', 'Core resource panel'],
  // -- row-2 button shorts (R10c: distinct labels — upstream uses icons) -------
  'mdtx.toolbar.short.unitHide': ['隐单', 'UnH'],
  'mdtx.toolbar.short.noBullet': ['隐弹', 'NoB'],
  'mdtx.toolbar.short.blockBars': ['建血', 'BHp'],
  'mdtx.toolbar.short.unitBars': ['单血', 'UHp'],
  'mdtx.toolbar.short.radar': ['雷达', 'Rdr'],
  'mdtx.toolbar.short.minimapExt': ['小图', 'Map'],
  'mdtx.toolbar.short.coreItems': ['资源', 'Res'],
  // -- ArcRadar.java L88 ">> 雷达扫描中 <<" ------------------------------------
  'mdtx.radar.scanning': ['>> 雷达扫描中 <<', '>> Radar scanning <<'],
  // -- NewCoreItemsDisplay.java (bar.powerbalance / bar.powerstored semantics) --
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

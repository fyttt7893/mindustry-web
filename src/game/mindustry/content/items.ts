/**
 * Item content registry — port of mindustry.content.Items (v159.7).
 * REGISTRATION ORDER IS SAVE-CRITICAL (content ids are positional):
 * copper, lead, metaglass, graphite, sand, coal, titanium, thorium, scrap,
 * silicon, plastanium, phase-fabric, surge-alloy, spore-pod, blast-compound,
 * pyratite, beryllium, tungsten, oxide, carbide, fissile-matter, dormant-cyst.
 */
import { Color } from '../../arc/graphics/color';
import { content } from '../core/content';
import { Item } from '../type/types';

function hex(h: string): Color { return new Color().setHex(h); }

export const Items = {
  // field declaration order (Java field list):
  scrap: null as unknown as Item,
  copper: null as unknown as Item,
  lead: null as unknown as Item,
  graphite: null as unknown as Item,
  coal: null as unknown as Item,
  titanium: null as unknown as Item,
  thorium: null as unknown as Item,
  silicon: null as unknown as Item,
  plastanium: null as unknown as Item,
  phaseFabric: null as unknown as Item,
  surgeAlloy: null as unknown as Item,
  sporePod: null as unknown as Item,
  sand: null as unknown as Item,
  blastCompound: null as unknown as Item,
  pyratite: null as unknown as Item,
  metaglass: null as unknown as Item,
  beryllium: null as unknown as Item,
  tungsten: null as unknown as Item,
  oxide: null as unknown as Item,
  carbide: null as unknown as Item,
  fissileMatter: null as unknown as Item,
  dormantCyst: null as unknown as Item,

  serpuloItems: [] as Item[],
  erekirItems: [] as Item[],
  erekirOnlyItems: [] as Item[],

  load(): void {
    this.copper = content.handle(new Item('copper', hex('d99d73')));
    this.copper.hardness = 1;
    this.copper.cost = 0.5;
    this.copper.alwaysUnlocked = true;

    this.lead = content.handle(new Item('lead', hex('8c7fa9')));
    this.lead.hardness = 1;
    this.lead.cost = 0.7;

    this.metaglass = content.handle(new Item('metaglass', hex('ebeef5')));
    this.metaglass.cost = 1.5;

    this.graphite = content.handle(new Item('graphite', hex('b2c6d2')));
    this.graphite.cost = 1;

    this.sand = content.handle(new Item('sand', hex('f7cba4')));
    this.sand.lowPriority = true;
    this.sand.buildable = false;
    // needed to show up as requirement
    this.sand.alwaysUnlocked = true;

    this.coal = content.handle(new Item('coal', hex('272727')));
    this.coal.explosiveness = 0.2;
    this.coal.flammability = 1;
    this.coal.hardness = 2;
    this.coal.buildable = false;

    this.titanium = content.handle(new Item('titanium', hex('8da1e3')));
    this.titanium.hardness = 3;
    this.titanium.cost = 1;

    this.thorium = content.handle(new Item('thorium', hex('f9a3c7')));
    this.thorium.explosiveness = 0.2;
    this.thorium.hardness = 4;
    this.thorium.radioactivity = 1;
    this.thorium.cost = 1.1;
    this.thorium.healthScaling = 0.2;

    this.scrap = content.handle(new Item('scrap', hex('777777')));
    this.scrap.cost = 0.5;

    this.silicon = content.handle(new Item('silicon', hex('53565c')));
    this.silicon.cost = 0.8;

    this.plastanium = content.handle(new Item('plastanium', hex('cbd97f')));
    this.plastanium.flammability = 0.1;
    this.plastanium.explosiveness = 0.2;
    this.plastanium.cost = 1.3;
    this.plastanium.healthScaling = 0.1;

    this.phaseFabric = content.handle(new Item('phase-fabric', hex('f4ba6e')));
    this.phaseFabric.cost = 1.3;
    this.phaseFabric.radioactivity = 0.6;
    this.phaseFabric.healthScaling = 0.25;

    this.surgeAlloy = content.handle(new Item('surge-alloy', hex('f3e979')));
    this.surgeAlloy.cost = 1.2;
    this.surgeAlloy.charge = 0.75;
    this.surgeAlloy.healthScaling = 0.25;

    this.sporePod = content.handle(new Item('spore-pod', hex('7457ce')));
    this.sporePod.flammability = 1.15;
    this.sporePod.buildable = false;

    this.blastCompound = content.handle(new Item('blast-compound', hex('ff795e')));
    this.blastCompound.flammability = 0.4;
    this.blastCompound.explosiveness = 1.2;
    this.blastCompound.buildable = false;

    this.pyratite = content.handle(new Item('pyratite', hex('ffaa5f')));
    this.pyratite.flammability = 1.4;
    this.pyratite.explosiveness = 0.4;
    this.pyratite.buildable = false;

    this.beryllium = content.handle(new Item('beryllium', hex('3a8f64')));
    this.beryllium.hardness = 3;
    this.beryllium.cost = 1.2;
    this.beryllium.healthScaling = 0.6;

    this.tungsten = content.handle(new Item('tungsten', hex('768a9a')));
    this.tungsten.hardness = 5;
    this.tungsten.cost = 1.5;
    this.tungsten.healthScaling = 0.8;

    this.oxide = content.handle(new Item('oxide', hex('e4ffd6')));
    this.oxide.cost = 1.2;
    this.oxide.healthScaling = 0.5;

    this.carbide = content.handle(new Item('carbide', hex('89769a')));
    this.carbide.cost = 1.4;
    this.carbide.healthScaling = 1.1;

    this.fissileMatter = content.handle(new Item('fissile-matter', hex('5e988d')));
    this.fissileMatter.radioactivity = 1.5;
    this.fissileMatter.hidden = true;

    this.dormantCyst = content.handle(new Item('dormant-cyst', hex('df824d')));
    this.dormantCyst.flammability = 0.1;
    this.dormantCyst.hidden = true;

    this.serpuloItems.push(
      this.scrap, this.copper, this.lead, this.graphite, this.coal, this.titanium, this.thorium, this.silicon,
      this.plastanium, this.phaseFabric, this.surgeAlloy, this.sporePod, this.sand, this.blastCompound,
      this.pyratite, this.metaglass
    );

    this.erekirItems.push(
      this.graphite, this.thorium, this.silicon, this.phaseFabric, this.surgeAlloy, this.sand,
      this.beryllium, this.tungsten, this.oxide, this.carbide, this.fissileMatter, this.dormantCyst
    );

    this.erekirOnlyItems = this.erekirItems.filter((it) => !this.serpuloItems.includes(it));
  },
};

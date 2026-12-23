/**
 * Liquid content registry — port of mindustry.content.Liquids (v159.7).
 * REGISTRATION ORDER IS SAVE-CRITICAL: water, slag, oil, cryofluid, neoplasm,
 * arkycite, gallium, ozone, hydrogen, nitrogen, cyanogen.
 */
import { Color } from '../../arc/graphics/color';
import { content, ContentType } from '../core/content';
import { CellLiquid, Liquid } from '../type/types';
import { StatusEffects } from './statuses';

function hex(h: string): Color { return new Color().setHex(h); }
function grays(v: number): Color { return new Color(v, v, v, 1); }

export const Liquids = {
  water: null as unknown as Liquid,
  slag: null as unknown as Liquid,
  oil: null as unknown as Liquid,
  cryofluid: null as unknown as Liquid,
  neoplasm: null as unknown as CellLiquid,
  arkycite: null as unknown as Liquid,
  gallium: null as unknown as Liquid,
  ozone: null as unknown as Liquid,
  hydrogen: null as unknown as Liquid,
  nitrogen: null as unknown as Liquid,
  cyanogen: null as unknown as Liquid,

  load(): void {
    this.water = content.handle(new Liquid('water', hex('596ab8')));
    this.water.heatCapacity = 0.4;
    this.water.effect = StatusEffects.wet;
    this.water.boilPoint = 0.5;
    this.water.gasColor = grays(0.9);
    this.water.alwaysUnlocked = true;

    this.slag = content.handle(new Liquid('slag', hex('ffa166')));
    this.slag.temperature = 1;
    this.slag.viscosity = 0.7;
    this.slag.effect = StatusEffects.melting;
    this.slag.lightColor = hex('f0511d').aof(0.4);

    this.oil = content.handle(new Liquid('oil', hex('313131')));
    this.oil.viscosity = 0.75;
    this.oil.flammability = 1.2;
    this.oil.explosiveness = 1.2;
    this.oil.heatCapacity = 0.7;
    this.oil.barColor = hex('6b675f');
    this.oil.effect = StatusEffects.tarred;
    this.oil.boilPoint = 0.65;
    this.oil.gasColor = grays(0.4);
    this.oil.canStayOn.add(this.water);

    this.cryofluid = content.handle(new Liquid('cryofluid', hex('6ecdec')));
    this.cryofluid.heatCapacity = 0.9;
    this.cryofluid.temperature = 0.25;
    this.cryofluid.effect = StatusEffects.freezing;
    this.cryofluid.lightColor = hex('0097f5').aof(0.2);
    this.cryofluid.boilPoint = 0.55;
    this.cryofluid.gasColor = hex('c1e8f5');

    this.neoplasm = content.handle(new CellLiquid('neoplasm', hex('c33e2b')));
    this.neoplasm.heatCapacity = 0.4;
    this.neoplasm.temperature = 0.54;
    this.neoplasm.viscosity = 0.85;
    this.neoplasm.flammability = 0;
    this.neoplasm.capPuddles = false;
    this.neoplasm.spreadTarget = this.water;
    this.neoplasm.moveThroughBlocks = true;
    this.neoplasm.incinerable = false;
    this.neoplasm.blockReactive = false;
    this.neoplasm.canStayOn.add(this.water);
    this.neoplasm.canStayOn.add(this.oil);
    this.neoplasm.canStayOn.add(this.cryofluid);
    this.neoplasm.colorFrom = hex('e8803f');
    this.neoplasm.colorTo = hex('8c1225');

    this.arkycite = content.handle(new Liquid('arkycite', hex('84a94b')));
    this.arkycite.flammability = 0.4;
    this.arkycite.viscosity = 0.7;
    this.neoplasm.canStayOn.add(this.arkycite);

    this.gallium = content.handle(new Liquid('gallium', hex('9a9dbf')));
    this.gallium.coolant = false;
    this.gallium.hidden = true;

    this.ozone = content.handle(new Liquid('ozone', hex('fc81dd')));
    this.ozone.gas = true;
    this.ozone.barColor = hex('d699f0');
    this.ozone.explosiveness = 1;
    this.ozone.flammability = 1;

    this.hydrogen = content.handle(new Liquid('hydrogen', hex('9eabf7')));
    this.hydrogen.gas = true;
    this.hydrogen.flammability = 1;

    this.nitrogen = content.handle(new Liquid('nitrogen', hex('efe3ff')));
    this.nitrogen.gas = true;

    this.cyanogen = content.handle(new Liquid('cyanogen', hex('89e8b6')));
    this.cyanogen.gas = true;
    this.cyanogen.flammability = 2;

    // Java init() phase (gas post-processing); idempotent.
    for (const l of content.byType(ContentType.liquid)) (l as Liquid).init();
  },
};

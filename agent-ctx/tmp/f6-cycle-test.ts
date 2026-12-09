// W12-F6 cycle smoke test: effects <-> damage module-eval order must not TDZ.
import { Fx } from '@/game/mindustry/entities/effects';
import { Damage } from '@/game/mindustry/entities/damage';
import { BuildingFxHooks } from '@/game/mindustry/world/building-hooks';
console.log('modules evaluated OK; Fx.dynamicExplosion =', typeof Fx.dynamicExplosion, '; Damage.dynamicExplosion =', typeof Damage.dynamicExplosion);
console.log('rubble hook wired:', BuildingFxHooks.rubble.toString().length > 30, '; destroyed hook wired:', BuildingFxHooks.destroyed.toString().length > 30, '; playDestroySound wired:', BuildingFxHooks.playDestroySound.toString().length > 30);

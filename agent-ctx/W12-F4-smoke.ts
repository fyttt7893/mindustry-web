// import order matters for the pre-existing blockrenderer<->renderer cycle:
// renderer first initializes its imports (incl. blockrenderer) fully.
import { renderer } from '../src/game/mindustry/graphics/renderer';
import { blockrenderer, animateWaterOn } from '../src/game/mindustry/graphics/blockrenderer';
console.log('renderer-first import ok');
console.log('animateWaterOn:', animateWaterOn());
console.log('renderer.blocks === blockrenderer:', renderer.blocks === blockrenderer);
console.log('updateDarkness:', typeof blockrenderer.updateDarkness);
console.log('draw params:', blockrenderer.draw.length);

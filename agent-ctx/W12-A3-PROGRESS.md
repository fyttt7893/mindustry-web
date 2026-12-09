# W12-A3 Progress — Power lasers (Drawf.laser + textured Lines + PowerNode/BeamNode)

Task: Fix Erekir power connection lines (round-6 complaint #4). Port Java Drawf.laser,
Lines.textured line, PowerNode.draw/drawLaser, BeamNode draw exactly.

Ownership: `src/game/mindustry/world/blocks/powerblocks.ts`, `src/game/mindustry/graphics/drawf.ts`
(new or existing), arc Lines textured/dash impl, laser-drawing parts only.

## Milestones

### 2025-06-14 — Research complete (all Java refs read + port inventory)

**Java facts verified (v159.7):**
- `Drawf.laser` chain ends at Drawf.java L521-541: `scl=8f*scale*Draw.scl`, `rot=Mathf.angle(x2-x,y2-y)`
  (arc angle = std atan2(y,x), matches our `Mathf.angleDeg`), caps via `Draw.rect(start,x,y,start.width*scale*start.scl(),...,rot+180)`
  / `Draw.rect(end,x2,y2,...,rot)` gated by `lod` (Lod.alpha1/2) and `a=Draw.getColorAlpha()>=1/255`,
  then `Lines.stroke(12f*scale); Lines.line(line,x+vx,y+vy,x2-vx,y2-vy,false); Lines.stroke(1f)`.
- `TextureRegion.scl() = region.scale(=1, nothing sets it) * Draw.scl` (arc TextureRegion.java L311-312).
  Our Draw.scl = 0.25 (4x atlas, renderer.initGL) — so laser-end caps 72px*0.25*0.25 = 4.5wu, line stroke 3wu.
- `Lines.line(region,...,cap=false)` = quad (arc Lines.java L114-131): texture u-axis ACROSS the line,
  v-axis (48px) STRETCHED ALONG it. **Our port already has this**: batch.ts L1246 `Lines.lineRegion`
  + L1252 `lineRegionColors` (verified 1:1) and L1373 `dashLine`. No arc changes needed.
- `Lod` (mindustry/graphics/Lod.java, whole file): threshold1=1.4, threshold2=0.8, fade=0.2;
  `scale = graphics.getWidth() / camera.width` (= camerascale, ~4 default → alpha1=alpha2=1; fades out
  when zoomed out < 1.4/< 0.8 px per world unit). Java updates it per frame (Renderer.java L201).
  `start.width*scale*scl()` = 4.5 < 10 → power-node laser caps use Lod.**alpha1**; setupColor line color
  uses Lod.**alpha2**.
- `PowerNode` fields: laserScale=0.25, useLod=true, drawRange=true, sameBlockConnection=false,
  laserColor1=white, laserColor2=Pal.powerLight(fbd367). @Load L31-32: laser=`name+"-laser"` fallback
  `"laser"`, laserEnd fallback `"laser-end"`. draw() L496-513 (sprite via drawCached + lasers only,
  guard `Mathf.zero(laserOpacity)||isPayload()||team==derelict`); setupColor L183-185
  (`.a(laserOpacity * (useLod?Lod.alpha2:1))`); drawLaser L191-197 (endpoint insets
  `size*tilesize/2-1.5f` along axis); drawPlace L159-176; drawSelect L445-455; drawConfigure L458-488;
  drawPlanConfigTop L335-351 (light=false).
- `LongPowerNode` (beam-link): load() L25-26 overrides sprites to `name+"-beam"`/`"power-beam"`,
  `name+"-beam-end"`/`"power-beam-end"`; draw glow L40-46 (`Drawf.additive(glow, c.set(glowColor)
  .mula(warmup).mula(1-glowMag+absin(glowScl,glowMag)), x, y)`, glowColor cbfd81 a .45, glowScl 16,
  glowMag .6; warmup lerpDelta .05 toward links>0). blocks-def LongPowerNodeBlock: laserScale=0.8,
  useLod=false, laserColor2 ffd9c2, drawRange=false.
- `BeamNode` (beam-node/beam-tower): laser=`name+"-beam"` fallback `"power-beam"`, laserEnd fallback
  `"power-beam-end"` (L31-32); laserColor2=ffd9c2, pulseScl=7, pulseMag=.05, laserWidth=.4.
  draw() L207-233: `Draw.color(laserColor1, laserColor2, (1-satisfaction)*0.86+absin(3,.1))`,
  `Draw.alpha(laserOpacity)`, `w=laserWidth+absin(pulseScl,pulseMag)`, per-direction guard
  `!(link instanceof BeamNode) || (different row/col) || (link.id>id && range>=node.range) || range>node.range`,
  `dst>1+size/2` then `Drawf.laser(laser, laserEnd, x+poff*size*d.x, y+poff*size*d.y,
  dest.worldx()-poff*d.x, dest.worldy()-poff*d.y, w)` (poff=tilesize/2). drawPlace L72-105 (4-dir dashLine
  Pal.placing + square). links[i].wasVisible is true in practice (set on first update; no fog → immediate).
- `Renderer.laserOpacity` static default 0.5, per-frame `settings.getInt("lasersopacity")/100` (slider
  default 100 → runtime 1). **Our port already has it**: renderer.ts L107 + wired in inputhandler L569 +
  dialogs L556. No renderer edit needed.
- `Drawf.circles` L406-416 (3px gray + 1px color ring), `Drawf.square` L426-440 (bg square radius+1*scaling
  then color square, default rotation 45 for Color overload), `Drawf.dashLine` L223-234 (3px gray pass +
  1px color pass, segments default `(int)(max(|dx|,|dy|)/tilesize*2)`), `dashLineDst` L219-221 (dst/tilesize*1.6),
  `Drawf.additive` L160-192 (blend SRC_ALPHA,ONE + Draw.z(layer) + restore).
- Sprites verified in public/assets/sprites/sprites.aatls: `laser` 4x48, `laser-end` 72x72,
  `power-beam` 4x48, `power-beam-end` 72x72, `beam-link-glow` FOUND. NO per-node "-laser" variants
  (vanilla: fallbacks always win for power nodes).
- Port inventory: NO graphics/drawf.ts yet; ad-hoc laser impls live in apply.ts (drawfLaser, BeamDrill),
  inputhandler.ts (mining laser), unitrenderer.ts (sap bullet). Shared Drawf in entities/effects.ts L1027
  (tri/light no-op/shadow/squareShadow/square only — no laser/dashLine/circles). Pal (full, incl
  powerLight) exported from entities/effects.ts L227 + ui/styles.ts. PowerGraph.getSatisfaction exists
  (power.ts L218). drawSelect()/drawConfigure() hooks exist on Building (drawConfigure invoked NOWHERE —
  transport2 defines it; blockconfig UI never calls it). Inputhandler drawPlan does NOT call any block
  drawPlace (infra A4/A8 will wire). z-ordering: port is pass-ordered (single late flushZ);
  bridges (distribution.ts L1551) draw inline at Draw.z(Layer.power-1) — same approach for lasers.
- Cycle safety verified: powerblocks/drawf → graphics/renderer → blockrenderer → world/* has no path
  back to blocks/powerblocks (distribution.ts already imports renderer — precedent).

**Plan:** new graphics/drawf.ts (canonical: Lod + laser chain + dashLine/dashLineDst + circles + square +
additive + light no-op, generic for A4); powerblocks.ts: laser sprite resolver (PowerNode/LongPowerNode/
BeamNode rules), PowerNodeBuild setupColor/drawLaser/draw(1:1)/drawSelect/drawConfigure + beam-link glow,
BeamNodeBuild draw(1:1)+drawLaser(L142-153), drawPlace helpers exported for A8 wiring;
getPotentialLinks generalized to (tile,team) params (Java static L221-274 — used by placed AND drawPlace).

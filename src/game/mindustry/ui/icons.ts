/**
 * Icons + Iconc — port of the generated mindustry.gen.{Icon, Iconc} classes
 * (built by AssetsProcess from assets-raw/fontgen/config.json + assets/icons/icons.properties)
 * and of mindustry.ui.Fonts.getGlyph/registerIcon/loadContentIcons.
 *
 * - `Iconc` maps icon names to their icon-font character codes (E800-F8FF PUA range).
 * - `Icon` holds TextureRegionDrawables rendered from the icon font's glyph
 *   cache (icon.ttf), exactly like Java's `Icon.load()` via `Fonts.getGlyph`.
 * - `registerContentIcons()` is Fonts.loadContentIcons: it registers every
 *   "block-*-ui" atlas region as a glyph of the default/outline fonts so
 *   content icons can be embedded in labels/chat (e.g. "[accent]\uF8D4").
 *
 * NOTE: there are NO "icon-*" regions in the atlas — Mindustry v7 UI icons
 * come from the icon FONT, not from sprites (verified by atlas parse).
 */
import { Core } from '@/game/core';
import { Font, type Glyph } from '@/game/arc/graphics/font';
import { Color } from '@/game/arc/graphics/color';
import { TextureRegion } from '@/game/arc/graphics/region';
import { BaseDrawable } from '@/game/arc/scene/drawable';
import type { Drawable } from '@/game/arc/scene/drawable';
import { Draw } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { Team } from '../core/teams';


// icons.properties (v159.7, 626 entries) — embedded because it is not part of
// the deployed web assets (only used at Java annotation-processing time).
const ICONS_PROPERTIES = `63743=spawn|block-spawn-ui
63742=deepwater|block-deepwater-ui
63741=shallow-water|block-shallow-water-ui
63740=tainted-water|block-tainted-water-ui
63739=darksand-tainted-water|block-darksand-tainted-water-ui
63738=sand-water|block-sand-water-ui
63737=darksand-water|block-darksand-water-ui
63736=tar|block-tar-ui
63735=stone|block-stone-ui
63734=craters|block-craters-ui
63733=char|block-char-ui
63732=ignarock|block-ignarock-ui
63731=hotrock|block-hotrock-ui
63730=magmarock|block-magmarock-ui
63729=sand|block-sand-ui
63728=darksand|block-darksand-ui
63726=grass|block-grass-ui
63725=salt|block-salt-ui
63724=snow|block-snow-ui
63723=ice|block-ice-ui
63722=ice-snow|block-ice-snow-ui
63721=cliffs|block-cliffs-ui
63718=rock|block-rock-ui
63717=snowrock|block-snowrock-ui
63711=spore-pine|block-spore-pine-ui
63710=snow-pine|block-snow-pine-ui
63709=pine|block-pine-ui
63708=shrubs|block-shrubs-ui
63707=white-tree-dead|block-white-tree-dead-ui
63706=white-tree|block-white-tree-ui
63705=spore-cluster|block-spore-cluster-ui
63704=shale|block-shale-ui
63702=shale-boulder|block-shale-boulder-ui
63701=sand-boulder|block-sand-boulder-ui
63700=moss|block-moss-ui
63699=spore-moss|block-spore-moss-ui
63698=metal-floor|block-metal-floor-ui
63697=metal-floor-damaged|block-metal-floor-damaged-ui
63696=metal-floor-2|block-metal-floor-2-ui
63695=metal-floor-3|block-metal-floor-3-ui
63694=metal-floor-5|block-metal-floor-5-ui
63693=dark-panel-1|block-dark-panel-1-ui
63692=dark-panel-2|block-dark-panel-2-ui
63691=dark-panel-3|block-dark-panel-3-ui
63690=dark-panel-4|block-dark-panel-4-ui
63689=dark-panel-5|block-dark-panel-5-ui
63688=dark-panel-6|block-dark-panel-6-ui
63687=dark-metal|block-dark-metal-ui
63686=pebbles|block-pebbles-ui
63685=tendrils|block-tendrils-ui
63684=ore-copper|block-ore-copper-ui
63683=ore-lead|block-ore-lead-ui
63682=ore-scrap|block-ore-scrap-ui
63681=ore-coal|block-ore-coal-ui
63680=ore-titanium|block-ore-titanium-ui
63679=ore-thorium|block-ore-thorium-ui
63678=graphite-press|block-graphite-press-ui
63677=multi-press|block-multi-press-ui
63676=silicon-smelter|block-silicon-smelter-ui
63675=kiln|block-kiln-ui
63674=plastanium-compressor|block-plastanium-compressor-ui
63673=phase-weaver|block-phase-weaver-ui
63672=surge-smelter|block-surge-smelter-ui
63671=cryofluid-mixer|block-cryofluid-mixer-ui
63670=blast-mixer|block-blast-mixer-ui
63669=pyratite-mixer|block-pyratite-mixer-ui
63668=melter|block-melter-ui
63667=separator|block-separator-ui
63666=spore-press|block-spore-press-ui
63665=pulverizer|block-pulverizer-ui
63664=coal-centrifuge|block-coal-centrifuge-ui
63663=incinerator|block-incinerator-ui
63662=copper-wall|block-copper-wall-ui
63661=copper-wall-large|block-copper-wall-large-ui
63660=titanium-wall|block-titanium-wall-ui
63659=titanium-wall-large|block-titanium-wall-large-ui
63658=plastanium-wall|block-plastanium-wall-ui
63657=plastanium-wall-large|block-plastanium-wall-large-ui
63656=thorium-wall|block-thorium-wall-ui
63655=thorium-wall-large|block-thorium-wall-large-ui
63654=phase-wall|block-phase-wall-ui
63653=phase-wall-large|block-phase-wall-large-ui
63652=surge-wall|block-surge-wall-ui
63651=surge-wall-large|block-surge-wall-large-ui
63650=door|block-door-ui
63649=door-large|block-door-large-ui
63648=scrap-wall|block-scrap-wall-ui
63647=scrap-wall-large|block-scrap-wall-large-ui
63646=scrap-wall-huge|block-scrap-wall-huge-ui
63645=scrap-wall-gigantic|block-scrap-wall-gigantic-ui
63644=thruster|block-thruster-ui
63643=mender|block-mender-ui
63642=mend-projector|block-mend-projector-ui
63641=overdrive-projector|block-overdrive-projector-ui
63640=force-projector|block-force-projector-ui
63639=shock-mine|block-shock-mine-ui
63638=conveyor|block-conveyor-ui
63637=titanium-conveyor|block-titanium-conveyor-ui
63636=armored-conveyor|block-armored-conveyor-ui
63635=junction|block-junction-ui
63634=bridge-conveyor|block-bridge-conveyor-ui
63633=phase-conveyor|block-phase-conveyor-ui
63632=sorter|block-sorter-ui
63631=inverted-sorter|block-inverted-sorter-ui
63630=router|block-router-ui
63629=distributor|block-distributor-ui
63628=overflow-gate|block-overflow-gate-ui
63627=mass-driver|block-mass-driver-ui
63626=mechanical-pump|block-mechanical-pump-ui
63625=rotary-pump|block-rotary-pump-ui
63624=impulse-pump|block-impulse-pump-ui
63623=conduit|block-conduit-ui
63622=pulse-conduit|block-pulse-conduit-ui
63621=plated-conduit|block-plated-conduit-ui
63620=liquid-router|block-liquid-router-ui
63619=liquid-tank|block-liquid-tank-ui
63618=liquid-junction|block-liquid-junction-ui
63617=bridge-conduit|block-bridge-conduit-ui
63616=phase-conduit|block-phase-conduit-ui
63615=power-node|block-power-node-ui
63614=power-node-large|block-power-node-large-ui
63613=surge-tower|block-surge-tower-ui
63612=diode|block-diode-ui
63611=battery|block-battery-ui
63610=battery-large|block-battery-large-ui
63609=combustion-generator|block-combustion-generator-ui
63608=thermal-generator|block-thermal-generator-ui
63607=steam-generator|block-steam-generator-ui
63606=differential-generator|block-differential-generator-ui
63605=rtg-generator|block-rtg-generator-ui
63604=solar-panel|block-solar-panel-ui
63603=solar-panel-large|block-solar-panel-large-ui
63602=thorium-reactor|block-thorium-reactor-ui
63601=impact-reactor|block-impact-reactor-ui
63600=mechanical-drill|block-mechanical-drill-ui
63599=pneumatic-drill|block-pneumatic-drill-ui
63598=laser-drill|block-laser-drill-ui
63597=blast-drill|block-blast-drill-ui
63596=water-extractor|block-water-extractor-ui
63595=cultivator|block-cultivator-ui
63594=oil-extractor|block-oil-extractor-ui
63593=core-shard|block-core-shard-ui
63592=core-foundation|block-core-foundation-ui
63591=core-nucleus|block-core-nucleus-ui
63590=vault|block-vault-ui
63589=container|block-container-ui
63588=unloader|block-unloader-ui
63587=launch-pad|block-launch-pad-ui
63586=launch-pad-large|block-launch-pad-large-ui
63585=duo|block-duo-ui
63584=scatter|block-scatter-ui
63583=scorch|block-scorch-ui
63582=hail|block-hail-ui
63581=wave|block-wave-ui
63580=lancer|block-lancer-ui
63579=arc|block-arc-ui
63578=swarmer|block-swarmer-ui
63577=salvo|block-salvo-ui
63576=fuse|block-fuse-ui
63575=ripple|block-ripple-ui
63574=cyclone|block-cyclone-ui
63573=spectre|block-spectre-ui
63572=meltdown|block-meltdown-ui
63571=draug-factory|block-draug-factory-ui
63570=spirit-factory|block-spirit-factory-ui
63569=phantom-factory|block-phantom-factory-ui
63568=command-center|block-command-center-ui
63567=wraith-factory|block-wraith-factory-ui
63566=ghoul-factory|block-ghoul-factory-ui
63565=revenant-factory|block-revenant-factory-ui
63564=dagger-factory|block-dagger-factory-ui
63563=crawler-factory|block-crawler-factory-ui
63562=titan-factory|block-titan-factory-ui
63561=fortress-factory|block-fortress-factory-ui
63560=repair-point|block-repair-point-ui
63559=dart-mech-pad|block-dart-mech-pad-ui
63558=delta-mech-pad|block-delta-mech-pad-ui
63557=tau-mech-pad|block-tau-mech-pad-ui
63556=omega-mech-pad|block-omega-mech-pad-ui
63555=javelin-ship-pad|block-javelin-ship-pad-ui
63554=trident-ship-pad|block-trident-ship-pad-ui
63553=glaive-ship-pad|block-glaive-ship-pad-ui
63552=power-source|block-power-source-ui
63551=power-void|block-power-void-ui
63550=item-source|block-item-source-ui
63549=item-void|block-item-void-ui
63548=liquid-source|block-liquid-source-ui
63547=liquid-void|block-liquid-void-ui
63546=message|block-message-ui
63545=illuminator|block-illuminator-ui
63544=copper|item-copper-ui
63543=lead|item-lead-ui
63542=metaglass|item-metaglass-ui
63541=graphite|item-graphite-ui
63540=sand|item-sand-ui
63539=coal|item-coal-ui
63538=titanium|item-titanium-ui
63537=thorium|item-thorium-ui
63536=scrap|item-scrap-ui
63535=silicon|item-silicon-ui
63534=plastanium|item-plastanium-ui
63533=phase-fabric|item-phase-fabric-ui
63532=surge-alloy|item-surge-alloy-ui
63531=spore-pod|item-spore-pod-ui
63530=blast-compound|item-blast-compound-ui
63529=pyratite|item-pyratite-ui
63528=water|liquid-water-ui
63527=slag|liquid-slag-ui
63526=oil|liquid-oil-ui
63525=cryofluid|liquid-cryofluid-ui
63524=underflow-gate|block-underflow-gate-ui
63523=dart-ship-pad|block-dart-ship-pad-ui
63522=alpha-mech-pad|block-alpha-mech-pad-ui
63521=cliff|block-cliff-ui
63520=legacy-mech-pad|block-legacy-mech-pad-ui
63519=ground-factory|block-ground-factory-ui
63518=legacy-unit-factory|block-legacy-unit-factory-ui
63517=mass-conveyor|block-mass-conveyor-ui
63516=legacy-command-center|block-legacy-command-center-ui
63515=block-forge|block-block-forge-ui
63514=block-launcher|block-block-launcher-ui
63513=plastanium-conveyor|block-plastanium-conveyor-ui
63512=crater|crater
63511=naval-factory|block-naval-factory-ui
63510=air-factory|block-air-factory-ui
63509=basic-reconstructor|block-basic-reconstructor-ui
63508=block-loader|block-block-loader-ui
63507=block-unloader|block-block-unloader-ui
63506=core-silo|block-core-silo-ui
63505=data-processor|block-data-processor-ui
63504=payload-router|block-payload-router-ui
63503=silicon-crucible|block-silicon-crucible-ui
63502=segment|block-segment-ui
63501=large-overdrive-projector|block-large-overdrive-projector-ui
63500=disassembler|block-disassembler-ui
63494=additive-reconstructor|block-additive-reconstructor-ui
63493=multiplicative-reconstructor|block-multiplicative-reconstructor-ui
63492=exponential-reconstructor|block-exponential-reconstructor-ui
63491=tetrative-reconstructor|block-tetrative-reconstructor-ui
63490=resupply-point|block-resupply-point-ui
63489=parallax|block-parallax-ui
63488=dagger|unit-dagger-ui
63487=mace|unit-mace-ui
63486=fortress|unit-fortress-ui
63485=nova|unit-nova-ui
63484=pulsar|unit-pulsar-ui
63483=quasar|unit-quasar-ui
63482=crawler|unit-crawler-ui
63481=atrax|unit-atrax-ui
63480=spiroct|unit-spiroct-ui
63479=arkyid|unit-arkyid-ui
63478=flare|unit-flare-ui
63477=horizon|unit-horizon-ui
63476=zenith|unit-zenith-ui
63475=antumbra|unit-antumbra-ui
63474=eclipse|unit-eclipse-ui
63473=mono|unit-mono-ui
63472=poly|unit-poly-ui
63471=mega|unit-mega-ui
63470=risse|unit-risse-ui
63469=minke|unit-minke-ui
63468=bryde|unit-bryde-ui
63467=alpha|unit-alpha-ui
63466=beta|unit-beta-ui
63465=gamma|unit-gamma-ui
63464=block|unit-block-ui
63463=risso|unit-risso-ui
63462=overdrive-dome|block-overdrive-dome-ui
63461=logic-processor|block-logic-processor-ui
63460=micro-processor|block-micro-processor-ui
63459=logic-display|block-logic-display-ui
63458=switch|block-switch-ui
63457=memory-cell|block-memory-cell-ui
63456=payload-conveyor|block-payload-conveyor-ui
63455=hyper-processor|block-hyper-processor-ui
63454=toxopid|unit-toxopid-ui
63453=vestige|unit-vestige-ui
63452=cataclyst|unit-cataclyst-ui
63451=scepter|unit-scepter-ui
63450=reign|unit-reign-ui
63449=dirt|block-dirt-ui
63447=stone-wall|block-stone-wall-ui
63446=spore-wall|block-spore-wall-ui
63445=ice-wall|block-ice-wall-ui
63444=snow-wall|block-snow-wall-ui
63443=dune-wall|block-dune-wall-ui
63442=sand-wall|block-sand-wall-ui
63441=salt-wall|block-salt-wall-ui
63440=shale-wall|block-shale-wall-ui
63439=dirt-wall|block-dirt-wall-ui
63437=basalt|block-basalt-ui
63436=dacite|block-dacite-ui
63435=boulder|block-boulder-ui
63434=snow-boulder|block-snow-boulder-ui
63433=dacite-wall|block-dacite-wall-ui
63432=dacite-boulder|block-dacite-boulder-ui
63431=large-logic-display|block-large-logic-display-ui
63430=omura|unit-omura-ui
63429=mud|block-mud-ui
63428=sei|unit-sei-ui
63427=quad|unit-quad-ui
63426=oct|unit-oct-ui
63425=vela|unit-vela-ui
63424=corvus|unit-corvus-ui
63423=memory-bank|block-memory-bank-ui
63422=foreshadow|block-foreshadow-ui
63421=tsunami|block-tsunami-ui
63420=space|block-space-ui
63419=legacy-unit-factory-air|block-legacy-unit-factory-air-ui
63418=legacy-unit-factory-ground|block-legacy-unit-factory-ground-ui
63417=interplanetary-accelerator|block-interplanetary-accelerator-ui
63416=basalt-boulder|block-basalt-boulder-ui
63415=none|status-none-ui
63414=burning|status-burning-ui
63413=freezing|status-freezing-ui
63412=unmoving|status-unmoving-ui
63411=slow|status-slow-ui
63410=wet|status-wet-ui
63409=muddy|status-muddy-ui
63408=melting|status-melting-ui
63407=sapped|status-sapped-ui
63406=spore-slowed|status-spore-slowed-ui
63405=tarred|status-tarred-ui
63404=overdrive|status-overdrive-ui
63403=overclock|status-overclock-ui
63402=shielded|status-shielded-ui
63401=boss|status-boss-ui
63400=shocked|status-shocked-ui
63399=blasted|status-blasted-ui
63398=corroded|status-corroded-ui
63397=disarmed|status-disarmed-ui
63385=duct|block-duct-ui
63376=repair-turret|block-repair-turret-ui
63374=payload-incinerator|block-payload-incinerator-ui
63373=payload-void|block-payload-void-ui
63372=payload-source|block-payload-source-ui
63368=retusa|unit-retusa-ui
63366=duct-router|block-duct-router-ui
63365=duct-bridge|block-duct-bridge-ui
63364=oxynoe|unit-oxynoe-ui
63363=cyerce|unit-cyerce-ui
63362=aegires|unit-aegires-ui
63361=electrified|status-electrified-ui
63360=navanax|unit-navanax-ui
63353=silicon-arc-furnace|block-silicon-arc-furnace-ui
63352=metal-floor-4|block-metal-floor-4-ui
63351=invincible|status-invincible-ui
63356=sharded|team-sharded
63357=crux|team-crux
63358=derelict|team-derelict
63350=deep-water|block-deep-water-ui
63348=molten-slag|block-molten-slag-ui
63347=crater-stone|block-crater-stone-ui
63346=deep-tainted-water|block-deep-tainted-water-ui
63345=pooled-cryofluid|block-pooled-cryofluid-ui
63344=empty|block-empty-ui
63343=liquid-container|block-liquid-container-ui
63342=deconstructor|block-deconstructor-ui
63341=constructor|block-constructor-ui
63340=large-constructor|block-large-constructor-ui
63339=payload-loader|block-payload-loader-ui
63338=payload-unloader|block-payload-unloader-ui
63337=rhyolite|block-rhyolite-ui
63336=rhyolite-crater|block-rhyolite-crater-ui
63335=regolith|block-regolith-ui
63334=yellow-stone|block-yellow-stone-ui
63333=carbon-stone|block-carbon-stone-ui
63332=ferric-stone|block-ferric-stone-ui
63331=ferric-craters|block-ferric-craters-ui
63330=beryllic-stone|block-beryllic-stone-ui
63329=red-ice|block-red-ice-ui
63328=redmat|block-redmat-ui
63327=bluemat|block-bluemat-ui
63326=regolith-wall|block-regolith-wall-ui
63325=yellow-stone-wall|block-yellow-stone-wall-ui
63324=rhyolite-wall|block-rhyolite-wall-ui
63323=carbon-wall|block-carbon-wall-ui
63322=ferric-stone-wall|block-ferric-stone-wall-ui
63321=beryllic-stone-wall|block-beryllic-stone-wall-ui
63320=red-ice-wall|block-red-ice-wall-ui
63319=redweed|block-redweed-ui
63318=pur-bush|block-pur-bush-ui
63317=yellowcoral|block-yellowcoral-ui
63315=carbon-boulder|block-carbon-boulder-ui
63314=ferric-boulder|block-ferric-boulder-ui
63313=beryllic-boulder|block-beryllic-boulder-ui
63312=wall-ore-beryllium|block-wall-ore-beryllium-ui
63311=graphitic-wall|block-graphitic-wall-ui
63310=cell-synthesis-chamber|block-cell-synthesis-chamber-ui
63309=cliff-crusher|block-cliff-crusher-ui
63308=beam-drill|block-beam-drill-ui
63307=nuclear-warhead|block-nuclear-warhead-ui
63306=warhead-assembler|block-warhead-assembler-ui
63305=ballistic-silo|block-ballistic-silo-ui
63304=beryllium|item-beryllium-ui
63303=fissile-matter|item-fissile-matter-ui
63302=dormant-cyst|item-dormant-cyst-ui
63301=neoplasm|liquid-neoplasm-ui
63297=plasma-bore|block-plasma-bore-ui
63296=steam-vent|block-steam-vent-ui
63295=pressure-turbine|block-pressure-turbine-ui
63294=turbine-condenser|block-turbine-condenser-ui
63293=beam-node|block-beam-node-ui
63291=beam-tower|block-beam-tower-ui
63290=build-tower|block-build-tower-ui
63289=tungsten|item-tungsten-ui
63288=ore-tungsten|block-ore-tungsten-ui
63287=impact-drill|block-impact-drill-ui
63286=carbide|item-carbide-ui
63285=evoke|unit-evoke-ui
63284=carbide-crucible|block-carbide-crucible-ui
63283=surge-duct|block-surge-duct-ui
63282=surge-conveyor|block-surge-conveyor-ui
63281=duct-unloader|block-duct-unloader-ui
63280=surge-router|block-surge-router-ui
63279=reinforced-conduit|block-reinforced-conduit-ui
63278=reinforced-liquid-router|block-reinforced-liquid-router-ui
63277=reinforced-liquid-container|block-reinforced-liquid-container-ui
63275=reinforced-liquid-tank|block-reinforced-liquid-tank-ui
63274=reinforced-bridge-conduit|block-reinforced-bridge-conduit-ui
63272=core-citadel|block-core-citadel-ui
63271=core-acropolis|block-core-acropolis-ui
63270=heat-reactor|block-heat-reactor-ui
63269=core-bastion|block-core-bastion-ui
63268=incite|unit-incite-ui
63267=oxidizer|block-oxidizer-ui
63266=reinforced-pump|block-reinforced-pump-ui
63265=oxide|item-oxide-ui
63264=oxygen|liquid-oxygen-ui
63263=hydrogen|liquid-hydrogen-ui
63262=electrolyzer|block-electrolyzer-ui
63261=ozone|liquid-ozone-ui
63260=reinforced-liquid-junction|block-reinforced-liquid-junction-ui
63259=oxidation-chamber|block-oxidation-chamber-ui
63258=surge-crucible|block-surge-crucible-ui
63257=emanate|unit-emanate-ui
63256=overflow-duct|block-overflow-duct-ui
63255=large-plasma-bore|block-large-plasma-bore-ui
63253=cyanogen-synthesizer|block-cyanogen-synthesizer-ui
63252=cyanogen|liquid-cyanogen-ui
63251=gallium|liquid-gallium-ui
63250=slag-centrifuge|block-slag-centrifuge-ui
63248=slag-incinerator|block-slag-incinerator-ui
63247=phase-synthesizer|block-phase-synthesizer-ui
63246=sublimate|block-sublimate-ui
63245=reinforced-container|block-reinforced-container-ui
63244=reinforced-vault|block-reinforced-vault-ui
63243=nitrogen|liquid-nitrogen-ui
63242=atmospheric-concentrator|block-atmospheric-concentrator-ui
63241=unit-cargo-loader|block-unit-cargo-loader-ui
63240=unit-cargo-unload-point|block-unit-cargo-unload-point-ui
63239=manifold|unit-manifold-ui
63238=arkycite-floor|block-arkycite-floor-ui
63237=arkycite|liquid-arkycite-ui
63236=chemical-combustion-chamber|block-chemical-combustion-chamber-ui
63235=arkyic-stone|block-arkyic-stone-ui
63234=yellow-stone-boulder|block-yellow-stone-boulder-ui
63233=pyrolysis-generator|block-pyrolysis-generator-ui
63232=wall-ore-tungsten|block-wall-ore-tungsten-ui
63231=regen-projector|block-regen-projector-ui
63230=titan|block-titan-ui
63228=small-deconstructor|block-small-deconstructor-ui
63227=barrier-projector|block-barrier-projector-ui
63225=vent-condenser|block-vent-condenser-ui
63224=electric-heater|block-electric-heater-ui
63223=phase-heater|block-phase-heater-ui
63222=arkyic-wall|block-arkyic-wall-ui
63221=heat-redirector|block-heat-redirector-ui
63220=vanquish|unit-vanquish-ui
63219=tungsten-wall|block-tungsten-wall-ui
63218=tungsten-wall-large|block-tungsten-wall-large-ui
63217=tank-assembler|block-tank-assembler-ui
63216=assembly-drone|unit-assembly-drone-ui
63214=beryllium-wall|block-beryllium-wall-ui
63213=beryllium-wall-large|block-beryllium-wall-large-ui
63212=quell|unit-quell-ui
63211=breach|block-breach-ui
63210=eruption-drill|block-eruption-drill-ui
63209=ship-assembler|block-ship-assembler-ui
63208=quell-missile|unit-quell-missile-ui
63206=mech-assembler|block-mech-assembler-ui
63205=ore-crystal-thorium|block-ore-crystal-thorium-ui
63204=ore-wall-beryllium|block-ore-wall-beryllium-ui
63203=ore-wall-tungsten|block-ore-wall-tungsten-ui
63202=arkyic-boulder|block-arkyic-boulder-ui
63201=crystalline-stone|block-crystalline-stone-ui
63200=crystalline-stone-wall|block-crystalline-stone-wall-ui
63199=crystal-cluster|block-crystal-cluster-ui
63198=crystalline-boulder|block-crystalline-boulder-ui
63197=crystal-floor|block-crystal-floor-ui
63196=vibrant-crystal-cluster|block-vibrant-crystal-cluster-ui
63195=red-ice-boulder|block-red-ice-boulder-ui
63194=crystal-blocks|block-crystal-blocks-ui
63193=yellow-stone-plates|block-yellow-stone-plates-ui
63192=rough-rhyolite|block-rough-rhyolite-ui
63191=rhyolite-boulder|block-rhyolite-boulder-ui
63190=red-stone|block-red-stone-ui
63189=dense-red-stone|block-dense-red-stone-ui
63188=red-stone-wall|block-red-stone-wall-ui
63186=red-stone-boulder|block-red-stone-boulder-ui
63185=red-diamond-wall|block-red-diamond-wall-ui
63184=crystal-orbs|block-crystal-orbs-ui
63183=conquer|unit-conquer-ui
63182=disrupt|unit-disrupt-ui
63180=disrupt-missile|unit-disrupt-missile-ui
63179=rhyolite-vent|block-rhyolite-vent-ui
63178=arkyic-vent|block-arkyic-vent-ui
63177=yellow-stone-vent|block-yellow-stone-vent-ui
63176=red-stone-vent|block-red-stone-vent-ui
63175=carbon-vent|block-carbon-vent-ui
63174=shield-projector|block-shield-projector-ui
63173=beam-link|block-beam-link-ui
63171=effect-drone|unit-effect-drone-ui
63170=world-processor|block-world-processor-ui
63169=reinforced-payload-conveyor|block-reinforced-payload-conveyor-ui
63168=reinforced-payload-router|block-reinforced-payload-router-ui
63167=disperse|block-disperse-ui
63166=large-shield-projector|block-large-shield-projector-ui
63165=payload-mass-driver|block-payload-mass-driver-ui
63164=world-cell|block-world-cell-ui
63163=carbide-wall|block-carbide-wall-ui
63162=carbide-wall-large|block-carbide-wall-large-ui
63160=ore-wall-thorium|block-ore-wall-thorium-ui
63159=core-zone|block-core-zone-ui
63158=fabricator|block-fabricator-ui
63157=stell|unit-stell-ui
63156=ore-beryllium|block-ore-beryllium-ui
63155=locus|unit-locus-ui
63154=avert|unit-avert-ui
63153=cleroi|unit-cleroi-ui
63152=tank-reconstructor|block-tank-reconstructor-ui
63151=mech-reconstructor|block-mech-reconstructor-ui
63150=ship-reconstructor|block-ship-reconstructor-ui
63149=radar|block-radar-ui
63148=turret-unit-build-tower|unit-turret-unit-build-tower-ui
63147=blast-door|block-blast-door-ui
63146=alphaaaa|alphaaaa
63145=malis|team-malis
63144=canvas|block-canvas-ui
63143=armored-duct|block-armored-duct-ui
63142=anthicus|unit-anthicus-ui
63141=anthicus-missile|unit-anthicus-missile-ui
63139=obviate|unit-obviate-ui
63138=tank-fabricator|block-tank-fabricator-ui
63137=mech-fabricator|block-mech-fabricator-ui
63136=ship-fabricator|block-ship-fabricator-ui
63135=unit-repair-tower|block-unit-repair-tower-ui
63134=merui|unit-merui-ui
63133=osc|unit-osc-ui
63132=precept|unit-precept-ui
63131=diffuse|block-diffuse-ui
63130=basic-assembler-module|block-basic-assembler-module-ui
63129=tecta|unit-tecta-ui
63128=collaris|unit-collaris-ui
63127=elude|unit-elude-ui
63126=refabricator|block-refabricator-ui
63125=prime-refabricator|block-prime-refabricator-ui
63124=latum|unit-latum-ui
63123=reinforced-surge-wall|block-reinforced-surge-wall-ui
63122=reinforced-surge-wall-large|block-reinforced-surge-wall-large-ui
63121=tank-refabricator|block-tank-refabricator-ui
63120=mech-refabricator|block-mech-refabricator-ui
63119=ship-refabricator|block-ship-refabricator-ui
63118=slag-heater|block-slag-heater-ui
63117=afflict|block-afflict-ui
63116=shielded-wall|block-shielded-wall-ui
63115=fracture|block-fracture-ui
63114=renale|unit-renale-ui
63113=lustre|block-lustre-ui
63112=scathe|block-scathe-ui
63111=scathe-missile|unit-scathe-missile-ui
63110=ravage|block-ravage-ui
63109=underflow-duct|block-underflow-duct-ui
63108=malign|block-malign-ui
63107=smite|block-smite-ui
63106=shockwave-tower|block-shockwave-tower-ui
63105=heat-source|block-heat-source-ui
63104=flux-reactor|block-flux-reactor-ui
63103=neoplasia-reactor|block-neoplasia-reactor-ui
63102=sand-floor|block-sand-floor-ui
63101=crystalline-vent|block-crystalline-vent-ui
63100=heat-router|block-heat-router-ui
63099=large-payload-mass-driver|block-large-payload-mass-driver-ui
63098=reinforced-message|block-reinforced-message-ui
63097=world-message|block-world-message-ui
63096=fast|status-fast-ui
63095=ranai|ranai
63094=cat|cat
63093=world-switch|block-world-switch-ui
63092=dynamic|status-dynamic-ui
63091=remove-wall|block-remove-wall-ui
63090=remove-ore|block-remove-ore-ui
63089=small-heat-redirector|block-small-heat-redirector-ui
63088=large-cliff-crusher|block-large-cliff-crusher-ui
63087=scathe-missile-phase|unit-scathe-missile-phase-ui
63086=scathe-missile-surge|unit-scathe-missile-surge-ui
63085=scathe-missile-surge-split|unit-scathe-missile-surge-split-ui
63084=advanced-launch-pad|block-advanced-launch-pad-ui
63083=landing-pad|block-landing-pad-ui
63082=stone-vent|block-stone-vent-ui
63081=basalt-vent|block-basalt-vent-ui
63080=tile-logic-display|block-tile-logic-display-ui
63079=metal-tiles-1|block-metal-tiles-1-ui
63078=metal-tiles-2|block-metal-tiles-2-ui
63077=metal-tiles-3|block-metal-tiles-3-ui
63076=metal-tiles-4|block-metal-tiles-4-ui
63075=colored-floor|block-colored-floor-ui
63074=metal-tiles-5|block-metal-tiles-5-ui
63073=metal-tiles-6|block-metal-tiles-6-ui
63072=metal-tiles-7|block-metal-tiles-7-ui
63071=metal-tiles-8|block-metal-tiles-8-ui
63070=metal-tiles-9|block-metal-tiles-9-ui
63069=metal-tiles-10|block-metal-tiles-10-ui
63068=colored-wall|block-colored-wall-ui
63067=metal-tiles-11|block-metal-tiles-11-ui
63066=metal-tiles-12|block-metal-tiles-12-ui
63065=character-overlay|block-character-overlay-ui
63064=character-overlay-white|block-character-overlay-white-ui
63063=rune-overlay-crux|block-rune-overlay-crux-ui
63062=rune-overlay|block-rune-overlay-ui
63061=metal-wall-1|block-metal-wall-1-ui
63060=metal-wall-2|block-metal-wall-2-ui
63059=metal-tiles-13|block-metal-tiles-13-ui
63058=metal-wall-3|block-metal-wall-3-ui
63057=ore-wall-graphite|block-ore-wall-graphite-ui
63056=large-canvas|block-large-canvas-ui`;

const FONT_GLYPHS: [name: string, css: string, code: number][] = [
  ['fileTextFill', 'file-text-fill', 61788],
  ['file', 'file', 61787],
  ['fileText', 'file-text', 61686],
  ['left', 'left', 59394],
  ['right', 'right', 59395],
  ['up', 'up', 59396],
  ['down', 'down', 59397],
  ['home', 'home', 59399],
  ['ok', 'ok', 59392],
  ['image', 'image', 59400],
  ['star', 'star', 59401],
  ['resize', 'resize', 59403],
  ['wrench', 'wrench', 59407],
  ['githubSquare', 'github-square', 62208],
  ['fileImage', 'file-image', 61893],
  ['add', 'add', 59411],
  ['edit', 'edit', 59414],
  ['chartBar', 'chart-bar', 59417],
  ['planeOutline', 'plane-outline', 59418],
  ['filter', 'filter', 61616],
  ['folder', 'folder', 59421],
  ['steam', 'steam', 59426],
  ['downOpen', 'down-open', 59428],
  ['leftOpen', 'left-open', 59429],
  ['upOpen', 'up-open', 59430],
  ['map', 'map', 59431],
  ['rotate', 'rotate', 59427],
  ['play', 'play', 59433],
  ['pause', 'pause', 59398],
  ['list', 'list', 59409],
  ['cancel', 'cancel', 59413],
  ['move', 'move', 59416],
  ['terminal', 'terminal', 61728],
  ['undo', 'undo', 59445],
  ['redo', 'redo', 59446],
  ['info', 'info', 61737],
  ['infoCircle', 'info-circle', 59447],
  ['rightOpenOut', 'right-open-out', 59449],
  ['rightOpen', 'right-open', 59450],
  ['waves', 'waves', 59451],
  ['filters', 'filters', 59454],
  ['layers', 'layers', 59455],
  ['eraser', 'eraser', 61741],
  ['bookOpen', 'book-open', 59393],
  ['grid', 'grid', 61481],
  ['flipX', 'flip-x', 59410],
  ['flipY', 'flip-y', 59458],
  ['diagonal', 'diagonal', 59460],
  ['discord', 'discord_', 59405],
  ['redditAlien', 'reddit-alien', 62081],
  ['github', 'github_', 62216],
  ['googleplay', 'googleplay', 59453],
  ['android', 'android', 59461],
  ['trello', 'trello', 61825],
  ['logic', 'logic', 59406],
  ['distribution', 'distribution', 59412],
  ['hammer', 'hammer', 59415],
  ['save', 'save', 59419],
  ['link', 'link', 59420],
  ['itchio', 'itchio', 59434],
  ['line', 'line', 59435],
  ['admin', 'admin', 59436],
  ['spray1', 'spray-1', 59437],
  ['crafting', 'crafting', 59440],
  ['fill', 'fill', 59468],
  ['paste', 'paste', 59474],
  ['effect', 'effect', 59475],
  ['book', 'book', 59483],
  ['liquid', 'liquid', 59484],
  ['host', 'host', 59485],
  ['production', 'production', 59486],
  ['exit', 'exit', 59487],
  ['modePvp', 'mode-pvp', 59489],
  ['modeAttack', 'mode-attack', 59493],
  ['refresh1', 'refresh-1', 59495],
  ['none', 'none', 59496],
  ['pencil', 'pencil_', 59497],
  ['refresh', 'refresh', 59498],
  ['modeSurvival', 'mode-survival', 59499],
  ['commandRally', 'command-rally', 59500],
  ['units', 'units', 59501],
  ['commandAttack', 'command-attack', 59502],
  ['trash', 'trash', 59503],
  ['chat', 'chat', 59504],
  ['turret', 'turret', 59505],
  ['players', 'players', 59506],
  ['editor', 'editor', 59507],
  ['copy', 'copy', 59508],
  ['tree', 'tree', 59509],
  ['lockOpen', 'lock-open', 59510],
  ['pick', 'pick', 59511],
  ['export', 'export', 59512],
  ['download', 'download', 59513],
  ['upload', 'upload', 59515],
  ['settings', 'settings', 59516],
  ['spray', 'spray', 59517],
  ['zoom', 'zoom', 59530],
  ['powerOld', 'power_old', 59531],
  ['power', 'power_', 59408],
  ['menu', 'menu', 59532],
  ['lock', 'lock', 59533],
  ['eye', 'eye', 59534],
  ['eyeOff', 'eye-off', 59535],
  ['warning', 'warning', 9888],
  ['terrain', 'terrain', 59492],
  ['defense', 'defense', 59469],
  ['planet', 'planet', 59443],
  ['arrowNote', 'arrow-note', 59444],
  ['music', 'music', 59402],
  ['fileAudio', 'file-audio', 61895],
  ['volumeOff', 'volume-off', 59404],
  ['volumeDown', 'volume-down', 59423],
  ['volumeUp', 'volume-up', 59424],
  ['tag', 'tag', 59425],
  ['tags', 'tags', 59432],
  ['battery4', 'battery-4', 62016],
  ['battery3', 'battery-3', 62017],
  ['battery2', 'battery-2', 62018],
  ['battery1', 'battery-1', 62019],
  ['battery0', 'battery-0', 62020],
  ['fileCode', 'file-code', 61897],
  ['fileVideo', 'file-video', 61896],
  ['fileArchive', 'file-archive', 61894],
  ['folderOpen', 'folder-open', 59438],
  ['folderEmpty', 'folder-empty', 61716],
  ['folderOpenEmpty', 'folder-open-empty', 61717],
  ['inbox', 'inbox', 59439],
  ['sitemap', 'sitemap', 61672],
  ['cloud', 'cloud', 59441],
  ['uploadCloud', 'upload-cloud', 61678],
  ['downloadCloud', 'download-cloud', 61677],
  ['rain', 'rain', 59442],
  ['cloudSun', 'cloud-sun', 59448],
  ['drizzle', 'drizzle', 59452],
  ['cloudFlash', 'cloud-flash', 59456],
  ['cloudWind', 'cloud-wind', 59457],
  ['box', 'box', 59422],
  ['chartAlt', 'chart-alt', 59459],
];

/** Every generated Icon field (name + nameSmall variants). */
export interface IconFields {
  fileTextFill: Drawable;
  fileTextFillSmall: Drawable;
  file: Drawable;
  fileSmall: Drawable;
  fileText: Drawable;
  fileTextSmall: Drawable;
  left: Drawable;
  leftSmall: Drawable;
  right: Drawable;
  rightSmall: Drawable;
  up: Drawable;
  upSmall: Drawable;
  down: Drawable;
  downSmall: Drawable;
  home: Drawable;
  homeSmall: Drawable;
  ok: Drawable;
  okSmall: Drawable;
  image: Drawable;
  imageSmall: Drawable;
  star: Drawable;
  starSmall: Drawable;
  resize: Drawable;
  resizeSmall: Drawable;
  wrench: Drawable;
  wrenchSmall: Drawable;
  githubSquare: Drawable;
  githubSquareSmall: Drawable;
  fileImage: Drawable;
  fileImageSmall: Drawable;
  add: Drawable;
  addSmall: Drawable;
  edit: Drawable;
  editSmall: Drawable;
  chartBar: Drawable;
  chartBarSmall: Drawable;
  planeOutline: Drawable;
  planeOutlineSmall: Drawable;
  filter: Drawable;
  filterSmall: Drawable;
  folder: Drawable;
  folderSmall: Drawable;
  steam: Drawable;
  steamSmall: Drawable;
  downOpen: Drawable;
  downOpenSmall: Drawable;
  leftOpen: Drawable;
  leftOpenSmall: Drawable;
  upOpen: Drawable;
  upOpenSmall: Drawable;
  map: Drawable;
  mapSmall: Drawable;
  rotate: Drawable;
  rotateSmall: Drawable;
  play: Drawable;
  playSmall: Drawable;
  pause: Drawable;
  pauseSmall: Drawable;
  list: Drawable;
  listSmall: Drawable;
  cancel: Drawable;
  cancelSmall: Drawable;
  move: Drawable;
  moveSmall: Drawable;
  terminal: Drawable;
  terminalSmall: Drawable;
  undo: Drawable;
  undoSmall: Drawable;
  redo: Drawable;
  redoSmall: Drawable;
  info: Drawable;
  infoSmall: Drawable;
  infoCircle: Drawable;
  infoCircleSmall: Drawable;
  rightOpenOut: Drawable;
  rightOpenOutSmall: Drawable;
  rightOpen: Drawable;
  rightOpenSmall: Drawable;
  waves: Drawable;
  wavesSmall: Drawable;
  filters: Drawable;
  filtersSmall: Drawable;
  layers: Drawable;
  layersSmall: Drawable;
  eraser: Drawable;
  eraserSmall: Drawable;
  bookOpen: Drawable;
  bookOpenSmall: Drawable;
  grid: Drawable;
  gridSmall: Drawable;
  flipX: Drawable;
  flipXSmall: Drawable;
  flipY: Drawable;
  flipYSmall: Drawable;
  diagonal: Drawable;
  diagonalSmall: Drawable;
  discord: Drawable;
  discordSmall: Drawable;
  redditAlien: Drawable;
  redditAlienSmall: Drawable;
  github: Drawable;
  githubSmall: Drawable;
  googleplay: Drawable;
  googleplaySmall: Drawable;
  android: Drawable;
  androidSmall: Drawable;
  trello: Drawable;
  trelloSmall: Drawable;
  logic: Drawable;
  logicSmall: Drawable;
  distribution: Drawable;
  distributionSmall: Drawable;
  hammer: Drawable;
  hammerSmall: Drawable;
  save: Drawable;
  saveSmall: Drawable;
  link: Drawable;
  linkSmall: Drawable;
  itchio: Drawable;
  itchioSmall: Drawable;
  line: Drawable;
  lineSmall: Drawable;
  admin: Drawable;
  adminSmall: Drawable;
  spray1: Drawable;
  spray1Small: Drawable;
  crafting: Drawable;
  craftingSmall: Drawable;
  fill: Drawable;
  fillSmall: Drawable;
  paste: Drawable;
  pasteSmall: Drawable;
  effect: Drawable;
  effectSmall: Drawable;
  book: Drawable;
  bookSmall: Drawable;
  liquid: Drawable;
  liquidSmall: Drawable;
  host: Drawable;
  hostSmall: Drawable;
  production: Drawable;
  productionSmall: Drawable;
  exit: Drawable;
  exitSmall: Drawable;
  modePvp: Drawable;
  modePvpSmall: Drawable;
  modeAttack: Drawable;
  modeAttackSmall: Drawable;
  refresh1: Drawable;
  refresh1Small: Drawable;
  none: Drawable;
  noneSmall: Drawable;
  pencil: Drawable;
  pencilSmall: Drawable;
  refresh: Drawable;
  refreshSmall: Drawable;
  modeSurvival: Drawable;
  modeSurvivalSmall: Drawable;
  commandRally: Drawable;
  commandRallySmall: Drawable;
  units: Drawable;
  unitsSmall: Drawable;
  commandAttack: Drawable;
  commandAttackSmall: Drawable;
  trash: Drawable;
  trashSmall: Drawable;
  chat: Drawable;
  chatSmall: Drawable;
  turret: Drawable;
  turretSmall: Drawable;
  players: Drawable;
  playersSmall: Drawable;
  editor: Drawable;
  editorSmall: Drawable;
  copy: Drawable;
  copySmall: Drawable;
  tree: Drawable;
  treeSmall: Drawable;
  lockOpen: Drawable;
  lockOpenSmall: Drawable;
  pick: Drawable;
  pickSmall: Drawable;
  export: Drawable;
  exportSmall: Drawable;
  download: Drawable;
  downloadSmall: Drawable;
  upload: Drawable;
  uploadSmall: Drawable;
  settings: Drawable;
  settingsSmall: Drawable;
  spray: Drawable;
  spraySmall: Drawable;
  zoom: Drawable;
  zoomSmall: Drawable;
  powerOld: Drawable;
  powerOldSmall: Drawable;
  power: Drawable;
  powerSmall: Drawable;
  menu: Drawable;
  menuSmall: Drawable;
  lock: Drawable;
  lockSmall: Drawable;
  eye: Drawable;
  eyeSmall: Drawable;
  eyeOff: Drawable;
  eyeOffSmall: Drawable;
  warning: Drawable;
  warningSmall: Drawable;
  terrain: Drawable;
  terrainSmall: Drawable;
  defense: Drawable;
  defenseSmall: Drawable;
  planet: Drawable;
  planetSmall: Drawable;
  arrowNote: Drawable;
  arrowNoteSmall: Drawable;
  music: Drawable;
  musicSmall: Drawable;
  fileAudio: Drawable;
  fileAudioSmall: Drawable;
  volumeOff: Drawable;
  volumeOffSmall: Drawable;
  volumeDown: Drawable;
  volumeDownSmall: Drawable;
  volumeUp: Drawable;
  volumeUpSmall: Drawable;
  tag: Drawable;
  tagSmall: Drawable;
  tags: Drawable;
  tagsSmall: Drawable;
  battery4: Drawable;
  battery4Small: Drawable;
  battery3: Drawable;
  battery3Small: Drawable;
  battery2: Drawable;
  battery2Small: Drawable;
  battery1: Drawable;
  battery1Small: Drawable;
  battery0: Drawable;
  battery0Small: Drawable;
  fileCode: Drawable;
  fileCodeSmall: Drawable;
  fileVideo: Drawable;
  fileVideoSmall: Drawable;
  fileArchive: Drawable;
  fileArchiveSmall: Drawable;
  folderOpen: Drawable;
  folderOpenSmall: Drawable;
  folderEmpty: Drawable;
  folderEmptySmall: Drawable;
  folderOpenEmpty: Drawable;
  folderOpenEmptySmall: Drawable;
  inbox: Drawable;
  inboxSmall: Drawable;
  sitemap: Drawable;
  sitemapSmall: Drawable;
  cloud: Drawable;
  cloudSmall: Drawable;
  uploadCloud: Drawable;
  uploadCloudSmall: Drawable;
  downloadCloud: Drawable;
  downloadCloudSmall: Drawable;
  rain: Drawable;
  rainSmall: Drawable;
  cloudSun: Drawable;
  cloudSunSmall: Drawable;
  drizzle: Drawable;
  drizzleSmall: Drawable;
  cloudFlash: Drawable;
  cloudFlashSmall: Drawable;
  cloudWind: Drawable;
  cloudWindSmall: Drawable;
  box: Drawable;
  boxSmall: Drawable;
  chartAlt: Drawable;
  chartAltSmall: Drawable;
}

/** Iconc: icon name → character (generated Iconc constants). */
export const Iconc: IconcFields = {
  codes: new Map<string, number>(),
  codeToName: new Map<number, string>(),
  /** Java Fonts.unicodeToName (Fonts.java L142: `unicodeToName.put(ch,
   * regionName)`) — code → icon REGION name, NOT the icon name (the LogicBlock
   * iconTag chain looks large icons up by region). */
  codeToRegion: new Map<number, string>(),
  all: '',
  fileTextFill: '\uf15c',
  file: '\uf15b',
  fileText: '\uf0f6',
  left: '\ue802',
  right: '\ue803',
  up: '\ue804',
  down: '\ue805',
  home: '\ue807',
  ok: '\ue800',
  image: '\ue808',
  star: '\ue809',
  resize: '\ue80b',
  wrench: '\ue80f',
  githubSquare: '\uf300',
  fileImage: '\uf1c5',
  add: '\ue813',
  edit: '\ue816',
  chartBar: '\ue819',
  planeOutline: '\ue81a',
  filter: '\uf0b0',
  folder: '\ue81d',
  steam: '\ue822',
  downOpen: '\ue824',
  leftOpen: '\ue825',
  upOpen: '\ue826',
  map: '\ue827',
  rotate: '\ue823',
  play: '\ue829',
  pause: '\ue806',
  list: '\ue811',
  cancel: '\ue815',
  move: '\ue818',
  terminal: '\uf120',
  undo: '\ue835',
  redo: '\ue836',
  info: '\uf129',
  infoCircle: '\ue837',
  rightOpenOut: '\ue839',
  rightOpen: '\ue83a',
  waves: '\ue83b',
  filters: '\ue83e',
  layers: '\ue83f',
  eraser: '\uf12d',
  bookOpen: '\ue801',
  grid: '\uf029',
  flipX: '\ue812',
  flipY: '\ue842',
  diagonal: '\ue844',
  discord: '\ue80d',
  redditAlien: '\uf281',
  github: '\uf308',
  googleplay: '\ue83d',
  android: '\ue845',
  trello: '\uf181',
  logic: '\ue80e',
  distribution: '\ue814',
  hammer: '\ue817',
  save: '\ue81b',
  link: '\ue81c',
  itchio: '\ue82a',
  line: '\ue82b',
  admin: '\ue82c',
  spray1: '\ue82d',
  crafting: '\ue830',
  fill: '\ue84c',
  paste: '\ue852',
  effect: '\ue853',
  book: '\ue85b',
  liquid: '\ue85c',
  host: '\ue85d',
  production: '\ue85e',
  exit: '\ue85f',
  modePvp: '\ue861',
  modeAttack: '\ue865',
  refresh1: '\ue867',
  none: '\ue868',
  pencil: '\ue869',
  refresh: '\ue86a',
  modeSurvival: '\ue86b',
  commandRally: '\ue86c',
  units: '\ue86d',
  commandAttack: '\ue86e',
  trash: '\ue86f',
  chat: '\ue870',
  turret: '\ue871',
  players: '\ue872',
  editor: '\ue873',
  copy: '\ue874',
  tree: '\ue875',
  lockOpen: '\ue876',
  pick: '\ue877',
  export: '\ue878',
  download: '\ue879',
  upload: '\ue87b',
  settings: '\ue87c',
  spray: '\ue87d',
  zoom: '\ue88a',
  powerOld: '\ue88b',
  power: '\ue810',
  menu: '\ue88c',
  lock: '\ue88d',
  eye: '\ue88e',
  eyeOff: '\ue88f',
  warning: '\u26a0',
  terrain: '\ue864',
  defense: '\ue84d',
  planet: '\ue833',
  arrowNote: '\ue834',
  music: '\ue80a',
  fileAudio: '\uf1c7',
  volumeOff: '\ue80c',
  volumeDown: '\ue81f',
  volumeUp: '\ue820',
  tag: '\ue821',
  tags: '\ue828',
  battery4: '\uf240',
  battery3: '\uf241',
  battery2: '\uf242',
  battery1: '\uf243',
  battery0: '\uf244',
  fileCode: '\uf1c9',
  fileVideo: '\uf1c8',
  fileArchive: '\uf1c6',
  folderOpen: '\ue82e',
  folderEmpty: '\uf114',
  folderOpenEmpty: '\uf115',
  inbox: '\ue82f',
  sitemap: '\uf0e8',
  cloud: '\ue831',
  uploadCloud: '\uf0ee',
  downloadCloud: '\uf0ed',
  rain: '\ue832',
  cloudSun: '\ue838',
  drizzle: '\ue83c',
  cloudFlash: '\ue840',
  cloudWind: '\ue841',
  box: '\ue81e',
  chartAlt: '\ue843',
};

/** Iconc type: named constants + lookup maps. */
export interface IconcFields {
  codes: Map<string, number>;
  codeToName: Map<number, string>;
  codeToRegion: Map<number, string>;
  all: string;
  [name: string]: string | Map<string, number> | Map<number, string>;
}

/** Icon registry type: generated fields + the icons map + load(). */
export interface IconRegistry extends IconFields {
  icons: Map<string, Drawable>;
  load(iconFont: Font, defFont: Font): void;
  /**
   * String index (noImplicitAny-off access used by load()/generic lookups):
   * every field is a Drawable; `icons` and `load` are the structural members.
   */
  [name: string]: Drawable | Map<string, Drawable> | ((iconFont: Font, defFont: Font) => void);
}

// Fonts.getUnicode / getUnicodeStr equivalents
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Fonts.getGlyph equivalent — a drawable that renders one font glyph at its
// natural size, centered in the given box (mindustry.ui.Fonts.getGlyph).
// ---------------------------------------------------------------------------

const tmpColor = new Color();
const tmpRegion = new TextureRegion();

class GlyphDrawable extends BaseDrawable {
  public readonly tintColor = new Color(1, 1, 1, 1);

  constructor(public glyph: Glyph) {
    super();
    const size = Math.max(glyph.width, glyph.height);
    this.setMinWidth(size);
    this.setMinHeight(size);
  }

  imageSize(): number { return Math.max(this.glyph.width, this.glyph.height); }

  draw(_batch: SpriteBatch, x: number, y: number, width: number, height: number): void {
    const g = this.glyph;
    if (g.texture == null) return;
    tmpRegion.texture = g.texture;
    tmpRegion.u = g.u; tmpRegion.v = g.v; tmpRegion.u2 = g.u2; tmpRegion.v2 = g.v2;
    tmpRegion.width = g.width; tmpRegion.height = g.height;

    const cur = Draw.getColor();
    tmpColor.set(this.tintColor.r * cur.r, this.tintColor.g * cur.g, this.tintColor.b * cur.b, this.tintColor.a * cur.a);
    Draw.color(tmpColor);

    let cx = x + width / 2 - g.width / 2;
    let cy = y + height / 2 - g.height / 2;
    cx = cx | 0;
    cy = cy | 0;
    Draw.rect(tmpRegion, cx + g.width / 2, cy + g.height / 2, g.width, g.height);
    Draw.color(cur);
  }

  /**
   * Rotated/scaled draw (Image with rotation, e.g. the build-bar rotate button
   * arrow) — Java Fonts.getGlyph's anonymous TextureRegionDrawable override,
   * verbatim: the glyph is drawn at its NATURAL size × scale, centered in the
   * (already scale-multiplied) box, with the rotation origin at the glyph's
   * half size — never stretched to the cell (that was the "oversized icon"
   * bug: the cell w/h was used instead of g.width/g.height).
   */
  drawTransformed(_batch: SpriteBatch, x: number, y: number, _originX: number, _originY: number,
    width: number, height: number, scaleX: number, scaleY: number, rotation: number): void {
    const g = this.glyph;
    if (g.texture == null) return;
    tmpRegion.texture = g.texture;
    tmpRegion.u = g.u; tmpRegion.v = g.v; tmpRegion.u2 = g.u2; tmpRegion.v2 = g.v2;
    tmpRegion.width = g.width; tmpRegion.height = g.height;

    const cur = Draw.getColor();
    tmpColor.set(this.tintColor.r * cur.r, this.tintColor.g * cur.g, this.tintColor.b * cur.b, this.tintColor.a * cur.a);
    Draw.color(tmpColor);

    const w = width * scaleX, h = height * scaleY;
    let cx = x + w / 2 - g.width / 2;
    let cy = y + h / 2 - g.height / 2;
    cx |= 0;
    cy |= 0;
    // Draw.rect 7-arg: (x, y) = quad center, origin relative to the quad's
    // first corner (arc Draw.java L389-391).
    Draw.rect(tmpRegion, cx + g.width / 2, cy + g.height / 2,
      g.width * scaleX, g.height * scaleY, g.width / 2, g.height / 2, rotation);
    Draw.color(cur);
  }
}

// ---------------------------------------------------------------------------
// Icon — generated fields, populated by load() (mindustry.gen.Icon)
// ---------------------------------------------------------------------------

/**
 * Placeholder drawable present on every field before load() (Java leaves the
 * static fields null; a no-op drawable keeps pre-load access safe).
 */
const unloadedIconDrawable = new BaseDrawable();

/**
 * Icon drawables from the icon font. Field set is EXACTLY the generated
 * v159.7 set (138 icons); each gets a "name" (icon font, 30px) and
 * "nameSmall" (def font size) variant, and all are registered in `Icon.icons`
 * under both keys. load() overwrites every field with the real glyph drawable.
 */
const iconFieldDefaults: IconFields = Object.fromEntries(
  FONT_GLYPHS.flatMap(([name]): [string, Drawable][] => [
    [name, unloadedIconDrawable],
    [`${name}Small`, unloadedIconDrawable],
  ]),
) as unknown as IconFields;

export const Icon: IconRegistry = {
  ...iconFieldDefaults,
  icons: new Map<string, Drawable>(),

  load(iconFont: Font, defFont: Font): void {
    for (const [name, , code] of FONT_GLYPHS) {
      const ch = String.fromCharCode(code);
      iconFont.ensureGlyphs(ch);
      defFont.ensureGlyphs(ch);
      const big = iconFont.data.getGlyph(code);
      const small = defFont.data.getGlyph(code);
      if (big != null) {
        const d = new GlyphDrawable(big);
        this[name] = d;
        this.icons.set(name, d);
      }
      if (small != null) {
        const d = new GlyphDrawable(small);
        this[name + 'Small'] = d;
        this.icons.set(name + 'Small', d);
      }
    }
    // Iconc static init (generated Iconc static block)
    for (const [name, , code] of FONT_GLYPHS) {
      Iconc.codes.set(name, code);
      Iconc.codeToName.set(code, name);
      Iconc.all += String.fromCharCode(code);
    }
  },
};

/** Fonts.getUnicode — the character code for a content icon name (0 if absent). */
export function getUnicode(content: string): number {
  return Iconc.codes.get(content) ?? 0;
}

/** Fonts.getUnicodeStr — the icon character for a content name ('' if absent). */
export function getUnicodeStr(content: string): string {
  const code = Iconc.codes.get(content);
  return code === undefined ? '' : String.fromCharCode(code);
}

export function hasUnicodeStr(content: string): boolean {
  return Iconc.codes.has(content);
}

/** Fonts.unicodeToName — code → icon REGION name (registerIcon L142 puts
 * regionName, NOT the icon name — W14-R1 L5; no consumers yet: the logic
 * iconTag chain is unported). */
export function unicodeToName(unicode: number): string | null {
  return Iconc.codeToRegion.get(unicode) ?? null;
}

// ---------------------------------------------------------------------------
// Fonts.loadContentIcons — register "-ui" atlas regions as def/outline glyphs
// ---------------------------------------------------------------------------

/**
 * Parses the embedded icons.properties (code = name | texture) and registers
 * every region that lives on the same atlas page as "logo" as a glyph of the
 * default and outline fonts (Java Fonts.registerIcon). Also fills Iconc.codes
 * for content names and Team.emoji for the base teams.
 */
export function registerContentIcons(def: Font, outline: Font): void {
  const atlas = Core.atlas;
  if (atlas == null) return;
  const uitex = atlas.opt('logo')?.texture ?? null;

  for (const line of ICONS_PROPERTIES.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.substring(0, eq).trim();
    const value = trimmed.substring(eq + 1).trim();
    const split = value.split('|');
    if (split.length < 2) continue;
    const name = split[0];
    const texture = split[1];
    const code = parseInt(key, 10);
    if (!Number.isFinite(code)) continue;

    Iconc.codes.set(name, code);
    Iconc.codeToName.set(code, name);
    Iconc.codeToRegion.set(code, texture); // Java registerIcon L142

    const region = atlas.opt(texture);
    if (region == null || region.texture !== uitex) continue;

    // Java Fonts.registerIcon L138-163: size=(int)(lineHeight/scaleY);
    // Vec2 out = Scaling.fit.apply(w, h, size, size) — constrains BOTH dims,
    // can upscale (W12-R1 D2: 74/538 icons were too tall without it).
    const size = Math.trunc(def.data.lineHeight / def.data.scaleY);
    const fit = Math.min(size / region.width, size / region.height);
    const outW = Math.trunc(region.width * fit);
    const outH = Math.trunc(region.height * fit);

    const glyph: Glyph = {
      id: code,
      // page -1: texture is the atlas page itself (not the font glyph cache);
      // Font.initGL only repatches glyphs with page >= 0.
      page: -1,
      // informational pixel coords of the region inside its atlas page
      srcX: Math.round(region.u * (region.texture?.width ?? 1)),
      srcY: Math.round(region.v * (region.texture?.height ?? 1)),
      srcW: outW, srcH: outH,
      // Java xoffset=(size-w)/2 (int div). yoffset is arc's y-UP formula
      // "(size-h)/2 - size" — this port is y-DOWN, so the equivalent is
      // (size-h) - trunc((size-h)/2) - data.ascent (W12-R1 D1: using the
      // y-up value verbatim drew icons a full lineHeight too high).
      xoffset: Math.trunc((size - outW) / 2),
      yoffset: (size - outH) - Math.trunc((size - outH) / 2) - def.data.ascent,
      xadvance: size,
      width: outW, height: outH,
      // region.ts convention: v = image BOTTOM, v2 = TOP (arc is the
      // reverse); no swap here (W12-R1 D3: the Java swap upside-downs us).
      u: region.u, v: region.v, u2: region.u2, v2: region.v2,
      texture: region.texture,
      fixedWidth: true,
    };
    def.data.setGlyph(code, glyph);
    outline.data.setGlyph(code, glyph);
  }

  // Java Fonts.java L188/230 — "alphachan" aliases the alphaaaa icon char
  // (stringIcons.put("alphachan", stringIcons.get("alphaaaa")) — port's
  // stringIcons ≙ Iconc.codes; W14-R1 L4).
  const alphaaaa = Iconc.codes.get('alphaaaa');
  if (alphaaaa !== undefined) Iconc.codes.set('alphachan', alphaaaa);

  for (const team of Team.baseTeams) {
    if (team != null) team.emoji = getUnicodeStr(team.name);
  }
}

/** UI.formatIcons — replaces :name: tokens with icon characters (core subset). */
export function formatIcons(text: string): string {
  return text.replace(/:([a-zA-Z0-9-_]+):/g, (whole, name: string) => {
    const uni = getUnicodeStr(name);
    return uni.length > 0 ? uni : whole;
  });
}

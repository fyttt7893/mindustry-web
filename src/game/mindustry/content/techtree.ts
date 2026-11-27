/**
 * Tech tree data — port of mindustry.content.{SerpuloTechTree,ErekirTechTree}.java
 * (v159.7) as pure data. Structure only: no TechNode runtime class, no unlock
 * state (the campaign/research module builds those).
 *
 * Conventions:
 * - `content` is the REGISTERED content name (item/liquid/block/unit/sector
 *   preset), resolvable via content.getByName(...) once Blocks/UnitTypes load.
 *   Java field -> content name differences used here: itemBridge -> 'bridge-conveyor',
 *   switchBlock -> 'switch', largeSolarPanel -> 'solar-panel-large',
 *   caldera preset -> 'caldera-erekir', items phaseFabric -> 'phase-fabric',
 *   surgeAlloy -> 'surge-alloy', sporePod -> 'spore-pod', blastCompound ->
 *   'blast-compound'.
 * - `children` mirrors node(...) nesting exactly (verified against source
 *   indentation).
 * - `requirements` is the explicit research-cost override (Java node(content,
 *   ItemStack[], ...) form). All other nodes derive their research cost from
 *   the content's build requirements at runtime (Java TechTree behavior).
 * - `objectives` are unlock prerequisites (Java mindustry.game.Objectives):
 *   Research / SectorComplete / OnSector / OnPlanet.
 * - `produce: true` marks nodeProduce(...) entries (content production tree;
 *   no research cost).
 */

export interface TechObjective {
  type: 'research' | 'sectorComplete' | 'onSector' | 'onPlanet';
  /** content name of the referenced unlockable (or planet for onPlanet) */
  content: string;
}

export interface TechRequirement {
  item: string;
  amount: number;
}

export interface TechNode {
  /** registered content name of this node's unlockable */
  content: string;
  children?: TechNode[];
  /** explicit research cost override (rare; most nodes derive from build cost) */
  requirements?: TechRequirement[];
  objectives?: TechObjective[];
  /** nodeProduce(...) entry — content production, not research */
  produce?: boolean;
  /** nodeRoot(...) marker */
  isRoot?: boolean;
  /** nodeRoot(name, ...) — tree name ('serpulo' / 'erekir') */
  rootName?: string;
  /** nodeRoot(name, content, requireUnlock, ...) — erekir passes true */
  requireUnlock?: boolean;
  /** planet this tree belongs to ('serpulo' | 'erekir') — set on the root */
  planet?: string;
  /** per-item research cost multipliers applied to this subtree
   *  (Java: context().researchCostMultipliers — set on the erekir root) */
  researchCostMultipliers?: Record<string, number>;
}

const research = (content: string): TechObjective => ({ type: 'research', content });
const complete = (content: string): TechObjective => ({ type: 'sectorComplete', content });
const onSector = (content: string): TechObjective => ({ type: 'onSector', content });
const onPlanet = (content: string): TechObjective => ({ type: 'onPlanet', content });

// ---------------------------------------------------------------------------
// SerpuloTechTree — root: core-shard
// ---------------------------------------------------------------------------
const serpuloRoot: TechNode = {
  content: 'core-shard',
  isRoot: true,
  rootName: 'serpulo',
  planet: 'serpulo',
  children: [
    {
      content: 'conveyor',
      children: [
        {
          content: 'junction',
          children: [
            {
              content: 'router',
              children: [
                {
                  content: 'advanced-launch-pad',
                  objectives: [complete('extractionOutpost')],
                  children: [
                    {
                      content: 'landing-pad',
                      children: [
                        {
                          content: 'interplanetary-accelerator',
                          objectives: [complete('planetaryTerminal')],
                        },
                      ],
                    },
                  ],
                },
                { content: 'distributor' },
                {
                  content: 'sorter',
                  children: [
                    { content: 'inverted-sorter' },
                    {
                      content: 'overflow-gate',
                      children: [{ content: 'underflow-gate' }],
                    },
                  ],
                },
                {
                  content: 'container',
                  objectives: [complete('biomassFacility')],
                  children: [
                    { content: 'unloader' },
                    { content: 'vault', objectives: [complete('stainedMountains')] },
                  ],
                },
                {
                  content: 'bridge-conveyor',
                  children: [
                    {
                      content: 'titanium-conveyor',
                      objectives: [complete('crateredBattleground')],
                      children: [
                        {
                          content: 'mass-driver',
                          objectives: [complete('tarFields')],
                          children: [{ content: 'phase-conveyor' }],
                        },
                        {
                          content: 'payload-conveyor',
                          children: [{ content: 'payload-router' }],
                        },
                        {
                          content: 'plastanium-conveyor',
                          children: [{ content: 'armored-conveyor' }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      content: 'core-foundation',
      children: [{ content: 'core-nucleus' }],
    },
    {
      content: 'mechanical-drill',
      children: [
        {
          content: 'mechanical-pump',
          children: [
            {
              content: 'conduit',
              children: [
                {
                  content: 'liquid-junction',
                  children: [
                    {
                      content: 'liquid-router',
                      children: [
                        {
                          content: 'liquid-container',
                          children: [{ content: 'liquid-tank' }],
                        },
                        { content: 'bridge-conduit' },
                        {
                          content: 'pulse-conduit',
                          objectives: [complete('windsweptIslands')],
                          children: [
                            { content: 'phase-conduit' },
                            { content: 'plated-conduit' },
                            {
                              content: 'rotary-pump',
                              children: [{ content: 'impulse-pump' }],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          content: 'graphite-press',
          children: [
            {
              content: 'pneumatic-drill',
              objectives: [complete('frozenForest')],
              children: [
                { content: 'cultivator', objectives: [complete('biomassFacility')] },
                {
                  content: 'laser-drill',
                  children: [
                    { content: 'blast-drill', objectives: [complete('nuclearComplex')] },
                    {
                      content: 'water-extractor',
                      objectives: [complete('saltFlats')],
                      children: [{ content: 'oil-extractor' }],
                    },
                  ],
                },
              ],
            },
            {
              content: 'pyratite-mixer',
              objectives: [complete('crateredBattleground')],
              children: [
                { content: 'blast-mixer', objectives: [complete('facility32m')] },
              ],
            },
            {
              content: 'silicon-smelter',
              objectives: [complete('frozenForest')],
              children: [
                {
                  content: 'spore-press',
                  children: [
                    {
                      content: 'coal-centrifuge',
                      children: [
                        {
                          content: 'multi-press',
                          children: [{ content: 'silicon-crucible' }],
                        },
                      ],
                    },
                    {
                      content: 'plastanium-compressor',
                      objectives: [complete('windsweptIslands')],
                      children: [
                        { content: 'phase-weaver', objectives: [complete('impact0078')] },
                      ],
                    },
                  ],
                },
                {
                  content: 'kiln',
                  objectives: [onSector('crateredBattleground')],
                  children: [
                    {
                      content: 'pulverizer',
                      children: [
                        {
                          content: 'incinerator',
                          children: [
                            {
                              content: 'melter',
                              children: [
                                { content: 'surge-smelter', objectives: [complete('coastline')] },
                                {
                                  content: 'separator',
                                  children: [{ content: 'disassembler' }],
                                },
                                { content: 'cryofluid-mixer' },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  content: 'micro-processor',
                  children: [
                    {
                      content: 'switch',
                      children: [
                        {
                          content: 'message',
                          children: [
                            {
                              content: 'logic-display',
                              children: [
                                { content: 'large-logic-display' },
                                { content: 'tile-logic-display' },
                              ],
                            },
                            {
                              content: 'memory-cell',
                              children: [{ content: 'memory-bank' }],
                            },
                          ],
                        },
                        {
                          content: 'logic-processor',
                          children: [{ content: 'hyper-processor' }],
                        },
                      ],
                    },
                  ],
                },
                { content: 'illuminator' },
              ],
            },
          ],
        },
        {
          content: 'combustion-generator',
          objectives: [research('coal')],
          children: [
            {
              content: 'power-node',
              children: [
                {
                  content: 'power-node-large',
                  children: [
                    {
                      content: 'diode',
                      children: [{ content: 'surge-tower' }],
                    },
                  ],
                },
                {
                  content: 'battery',
                  children: [{ content: 'battery-large' }],
                },
                {
                  content: 'mender',
                  children: [
                    {
                      content: 'mend-projector',
                      children: [
                        {
                          content: 'force-projector',
                          objectives: [complete('impact0078')],
                          children: [
                            {
                              content: 'overdrive-projector',
                              objectives: [complete('impact0078')],
                              children: [
                                { content: 'overdrive-dome', objectives: [complete('desolateRift')] },
                              ],
                            },
                          ],
                        },
                        {
                          content: 'repair-point',
                          children: [{ content: 'repair-turret' }],
                        },
                      ],
                    },
                  ],
                },
                {
                  content: 'steam-generator',
                  objectives: [complete('crateredBattleground')],
                  children: [
                    {
                      content: 'thermal-generator',
                      children: [
                        {
                          content: 'differential-generator',
                          children: [
                            {
                              content: 'thorium-reactor',
                              objectives: [research('cryofluid'), onSector('nuclearComplex')],
                              children: [
                                { content: 'impact-reactor' },
                                { content: 'rtg-generator' },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  content: 'solar-panel',
                  children: [{ content: 'solar-panel-large' }],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      content: 'duo',
      children: [
        {
          content: 'copper-wall',
          children: [
            {
              content: 'copper-wall-large',
              children: [
                {
                  content: 'scrap-wall',
                  children: [
                    {
                      content: 'scrap-wall-large',
                      children: [
                        {
                          content: 'scrap-wall-huge',
                          children: [{ content: 'scrap-wall-gigantic' }],
                        },
                      ],
                    },
                  ],
                },
                {
                  content: 'titanium-wall',
                  children: [
                    { content: 'titanium-wall-large' },
                    {
                      content: 'door',
                      children: [{ content: 'door-large' }],
                    },
                    {
                      content: 'plastanium-wall',
                      children: [{ content: 'plastanium-wall-large' }],
                    },
                    {
                      content: 'thorium-wall',
                      children: [
                        { content: 'thorium-wall-large' },
                        {
                          content: 'surge-wall',
                          children: [
                            { content: 'surge-wall-large' },
                            {
                              content: 'phase-wall',
                              children: [{ content: 'phase-wall-large' }],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          content: 'scatter',
          children: [
            {
              content: 'hail',
              objectives: [complete('crateredBattleground')],
              children: [
                {
                  content: 'salvo',
                  children: [
                    {
                      content: 'swarmer',
                      children: [
                        {
                          content: 'cyclone',
                          children: [
                            { content: 'spectre', objectives: [complete('nuclearComplex')] },
                          ],
                        },
                      ],
                    },
                    {
                      content: 'ripple',
                      children: [{ content: 'fuse' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          content: 'arc',
          objectives: [onSector('frozenForest')],
          children: [
            {
              content: 'scorch',
              children: [
                {
                  content: 'wave',
                  children: [
                    {
                      content: 'parallax',
                      children: [{ content: 'segment' }],
                    },
                    { content: 'tsunami', objectives: [complete('navalFortress')] },
                  ],
                },
                {
                  content: 'lancer',
                  children: [
                    {
                      content: 'meltdown',
                      children: [{ content: 'foreshadow' }],
                    },
                    { content: 'shock-mine' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      content: 'ground-factory',
      children: [
        {
          content: 'dagger',
          children: [
            {
              content: 'mace',
              children: [
                {
                  content: 'fortress',
                  children: [
                    {
                      content: 'scepter',
                      children: [
                        { content: 'reign', objectives: [complete('desolateRift')] },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              content: 'nova',
              objectives: [complete('fungalPass')],
              children: [
                {
                  content: 'pulsar',
                  children: [
                    {
                      content: 'quasar',
                      children: [
                        {
                          content: 'vela',
                          children: [{ content: 'corvus' }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              // override research requirements to have graphite, not coal
              content: 'crawler',
              requirements: [
                { item: 'silicon', amount: 400 },
                { item: 'graphite', amount: 400 },
              ],
              children: [
                {
                  content: 'atrax',
                  children: [
                    {
                      content: 'spiroct',
                      children: [
                        {
                          content: 'arkyid',
                          children: [
                            { content: 'toxopid', objectives: [complete('mycelialBastion')] },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          content: 'air-factory',
          children: [
            {
              content: 'flare',
              children: [
                {
                  content: 'horizon',
                  children: [
                    {
                      content: 'zenith',
                      children: [
                        {
                          content: 'antumbra',
                          children: [{ content: 'eclipse' }],
                        },
                      ],
                    },
                  ],
                },
                {
                  content: 'mono',
                  children: [
                    {
                      content: 'poly',
                      children: [
                        {
                          content: 'mega',
                          children: [
                            {
                              content: 'quad',
                              children: [{ content: 'oct' }],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              content: 'naval-factory',
              objectives: [complete('ruinousShores')],
              children: [
                {
                  content: 'risso',
                  children: [
                    {
                      content: 'minke',
                      children: [
                        {
                          content: 'bryde',
                          children: [
                            {
                              content: 'sei',
                              children: [
                                { content: 'omura', objectives: [complete('littoralShipyard')] },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                    {
                      content: 'retusa',
                      objectives: [complete('windsweptIslands')],
                      children: [
                        {
                          content: 'oxynoe',
                          objectives: [complete('coastline')],
                          children: [
                            {
                              content: 'cyerce',
                              objectives: [complete('perilousHarbor')],
                              children: [
                                {
                                  content: 'aegires',
                                  children: [
                                    { content: 'navanax', objectives: [complete('navalFortress')] },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          content: 'additive-reconstructor',
          objectives: [complete('fungalPass')],
          children: [
            {
              content: 'multiplicative-reconstructor',
              objectives: [complete('frontier')],
              children: [
                {
                  content: 'exponential-reconstructor',
                  objectives: [complete('overgrowth')],
                  children: [
                    {
                      content: 'tetrative-reconstructor',
                      objectives: [complete('mycelialBastion')],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      content: 'groundZero',
      children: [
        {
          content: 'frozenForest',
          objectives: [complete('groundZero'), research('junction'), research('router')],
          children: [
            {
              content: 'crateredBattleground',
              objectives: [
                complete('frozenForest'), research('mender'), research('combustion-generator'),
              ],
              children: [
                {
                  content: 'ruinousShores',
                  objectives: [
                    complete('crateredBattleground'), research('graphite-press'), research('kiln'),
                    research('mechanical-pump'),
                  ],
                  children: [
                    {
                      content: 'windsweptIslands',
                      objectives: [
                        complete('ruinousShores'), research('pneumatic-drill'), research('hail'),
                        research('silicon-smelter'), research('steam-generator'),
                      ],
                      children: [
                        {
                          content: 'saltFlats',
                          objectives: [
                            complete('windsweptIslands'), complete('fungalPass'), complete('frontier'),
                            research('ground-factory'), research('additive-reconstructor'),
                            research('air-factory'), research('door'),
                          ],
                          children: [
                            {
                              content: 'tarFields',
                              objectives: [
                                complete('saltFlats'), research('coal-centrifuge'), research('conduit'),
                                research('wave'),
                              ],
                              children: [
                                {
                                  content: 'impact0078',
                                  objectives: [
                                    complete('tarFields'), research('thorium'), research('lancer'),
                                    research('salvo'), research('core-foundation'),
                                  ],
                                  children: [
                                    {
                                      content: 'desolateRift',
                                      objectives: [
                                        complete('impact0078'), research('thermal-generator'),
                                        research('thorium-reactor'), research('core-nucleus'),
                                      ],
                                      children: [
                                        {
                                          content: 'planetaryTerminal',
                                          objectives: [
                                            complete('desolateRift'), complete('nuclearComplex'),
                                            complete('extractionOutpost'), complete('mycelialBastion'),
                                            complete('littoralShipyard'), research('omura'),
                                            research('advanced-launch-pad'), research('mass-driver'),
                                            research('impact-reactor'), research('tetrative-reconstructor'),
                                          ],
                                        },
                                      ],
                                    },
                                  ],
                                },
                                {
                                  content: 'coastline',
                                  objectives: [
                                    complete('tarFields'), complete('saltFlats'),
                                    research('naval-factory'), research('payload-conveyor'),
                                  ],
                                  children: [
                                    {
                                      content: 'testingGrounds',
                                      objectives: [
                                        complete('coastline'), research('cryofluid-mixer'),
                                        research('cryofluid'), research('water-extractor'), research('ripple'),
                                      ],
                                    },
                                    {
                                      content: 'navalFortress',
                                      objectives: [
                                        complete('coastline'), complete('extractionOutpost'),
                                        research('core-nucleus'), research('mass-driver'), research('oxynoe'),
                                        research('minke'), research('bryde'), research('cyclone'),
                                        research('ripple'),
                                      ],
                                      children: [
                                        {
                                          content: 'sunkenPier',
                                          objectives: [
                                            complete('navalFortress'), complete('coastline'),
                                            research('multiplicative-reconstructor'),
                                          ],
                                        },
                                        {
                                          content: 'weatheredChannels',
                                          objectives: [
                                            complete('impact0078'), complete('navalFortress'),
                                            research('bryde'), research('surge-smelter'),
                                            research('overdrive-projector'),
                                          ],
                                        },
                                      ],
                                    },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                // biomassFacility is a child of crateredBattleground
                // (sibling of ruinousShores)
                {
                  content: 'biomassFacility',
                      objectives: [
                        complete('crateredBattleground'), research('power-node'),
                        research('steam-generator'), research('scatter'), research('graphite-press'),
                      ],
                      children: [
                        {
                          content: 'stainedMountains',
                          objectives: [
                            complete('biomassFacility'), research('pneumatic-drill'),
                            research('silicon-smelter'),
                          ],
                          children: [
                            {
                              content: 'facility32m',
                              objectives: [
                                research('plastanium-compressor'), research('lancer'), research('salvo'),
                                complete('stainedMountains'), complete('windsweptIslands'),
                              ],
                            },
                            {
                              content: 'infestedCanyons',
                              objectives: [
                                complete('fungalPass'), complete('frontier'), research('naval-factory'),
                                research('risso'), research('minke'), research('additive-reconstructor'),
                              ],
                              children: [
                                {
                                  content: 'nuclearComplex',
                                  objectives: [
                                    complete('infestedCanyons'), research('thermal-generator'),
                                    research('laser-drill'), research('plastanium'), research('swarmer'),
                                  ],
                                },
                                {
                                  content: 'taintedWoods',
                                  objectives: [
                                    complete('infestedCanyons'), research('spore-pod'),
                                    research('plastanium'), research('wave'),
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                        {
                          content: 'fungalPass',
                          objectives: [research('ground-factory'), research('dagger')],
                          children: [
                            {
                              content: 'frontier',
                              objectives: [
                                complete('biomassFacility'), complete('fungalPass'),
                                research('ground-factory'), research('air-factory'),
                                research('additive-reconstructor'), research('mace'), research('mono'),
                              ],
                              children: [
                                {
                                  content: 'perilousHarbor',
                                  objectives: [
                                    complete('biomassFacility'), complete('frontier'),
                                    research('naval-factory'), research('risso'), research('retusa'),
                                    research('steam-generator'), research('cultivator'),
                                    research('coal-centrifuge'),
                                  ],
                                  children: [
                                    {
                                      content: 'extractionOutpost',
                                      objectives: [
                                        complete('windsweptIslands'), complete('perilousHarbor'),
                                        complete('facility32m'), research('multiplicative-reconstructor'),
                                        research('risso'), research('minke'), research('fortress'),
                                      ],
                                      children: [
                                        {
                                          content: 'atolls',
                                          objectives: [
                                            complete('extractionOutpost'), research('poly'), research('mega'),
                                          ],
                                        },
                                      ],
                                    },
                                  ],
                                },
                                {
                                  content: 'overgrowth',
                                  objectives: [
                                    complete('frontier'), complete('windsweptIslands'),
                                    research('multiplicative-reconstructor'), research('fortress'),
                                    research('ripple'), research('salvo'), research('cultivator'),
                                    research('spore-press'),
                                  ],
                                  children: [
                                    {
                                      content: 'mycelialBastion',
                                      objectives: [
                                        research('atrax'), research('spiroct'), research('arkyid'),
                                        research('multiplicative-reconstructor'),
                                        research('exponential-reconstructor'),
                                      ],
                                      children: [
                                        {
                                          content: 'littoralShipyard',
                                          objectives: [
                                            complete('desolateRift'), complete('navalFortress'),
                                            complete('mycelialBastion'), research('risso'), research('minke'),
                                            research('bryde'), research('sei'), research('spectre'),
                                            research('additive-reconstructor'),
                                            research('exponential-reconstructor'),
                                          ],
                                        },
                                      ],
                                    },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
    {
      content: 'copper',
      produce: true,
      children: [
        { content: 'water', produce: true },
        {
          content: 'lead',
          produce: true,
          children: [
            {
              content: 'titanium',
              produce: true,
              children: [
                { content: 'cryofluid', produce: true },
                {
                  content: 'thorium',
                  produce: true,
                  children: [
                    { content: 'surge-alloy', produce: true },
                    { content: 'phase-fabric', produce: true },
                  ],
                },
              ],
            },
            { content: 'metaglass', produce: true },
          ],
        },
        {
          content: 'sand',
          produce: true,
          children: [
            {
              content: 'scrap',
              produce: true,
              children: [{ content: 'slag', produce: true }],
            },
            {
              content: 'coal',
              produce: true,
              children: [
                {
                  content: 'graphite',
                  produce: true,
                  children: [{ content: 'silicon', produce: true }],
                },
                {
                  content: 'pyratite',
                  produce: true,
                  children: [{ content: 'blast-compound', produce: true }],
                },
                { content: 'spore-pod', produce: true },
                {
                  content: 'oil',
                  produce: true,
                  children: [{ content: 'plastanium', produce: true }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

export const SerpuloTechTree: TechNode[] = [serpuloRoot];

// ---------------------------------------------------------------------------
// ErekirTechTree — root: core-bastion (requireUnlock)
// ---------------------------------------------------------------------------

/**
 * Java ErekirTechTree.load(): all items 0.9, hard-to-make items reduced
 * (by item content name).
 */
export const ErekirCostMultipliers: Record<string, number> = {
  oxide: 0.5,
  'surge-alloy': 0.7,
  carbide: 0.3,
  'phase-fabric': 0.2,
};

/**
 * Java ErekirTechTree.rebalance(): every ErekirUnitType weapon bullet (and
 * erekir turret ammo with non-serpulo costs) gets damage * 0.75, once per
 * bullet type. The units/bullets agent applies this after content load.
 */
export const ErekirRebalanceFactor = 0.75;

const erekirRoot: TechNode = {
  content: 'core-bastion',
  isRoot: true,
  rootName: 'erekir',
  planet: 'erekir',
  requireUnlock: true,
  // Java: costMultipliers = {every item: 0.9}, then oxide 0.5 / surge-alloy 0.7 /
  // carbide 0.3 / phase-fabric 0.2. Convention: the 'default' key applies to
  // any item not listed.
  researchCostMultipliers: { default: 0.9, ...ErekirCostMultipliers },
  children: [
    {
      content: 'duct',
      objectives: [onPlanet('erekir')],
      children: [
        {
          content: 'duct-router',
          children: [
            {
              content: 'duct-bridge',
              children: [
                {
                  content: 'armored-duct',
                  children: [
                    {
                      content: 'surge-conveyor',
                      children: [{ content: 'surge-router' }],
                    },
                  ],
                },
                {
                  content: 'unit-cargo-loader',
                  children: [{ content: 'unit-cargo-unload-point' }],
                },
              ],
            },
            {
              content: 'overflow-duct',
              objectives: [onSector('aegis')],
              children: [
                { content: 'underflow-duct' },
                {
                  content: 'reinforced-container',
                  children: [
                    { content: 'duct-unloader' },
                    { content: 'reinforced-vault' },
                  ],
                },
              ],
            },
            {
              content: 'reinforced-message',
              objectives: [onSector('aegis')],
              children: [
                {
                  content: 'canvas',
                  children: [{ content: 'large-canvas' }],
                },
              ],
            },
          ],
        },
        {
          content: 'reinforced-payload-conveyor',
          objectives: [onSector('atlas')],
          children: [
            {
              content: 'payload-mass-driver',
              objectives: [research('silicon-arc-furnace'), onSector('split')],
              children: [
                {
                  content: 'payload-loader',
                  children: [
                    {
                      content: 'payload-unloader',
                      children: [{ content: 'large-payload-mass-driver' }],
                    },
                  ],
                },
                {
                  content: 'constructor',
                  objectives: [onSector('split')],
                  children: [
                    {
                      content: 'small-deconstructor',
                      objectives: [onSector('peaks')],
                      children: [
                        { content: 'large-constructor', objectives: [onSector('siege')] },
                        { content: 'deconstructor', objectives: [onSector('siege')] },
                      ],
                    },
                  ],
                },
              ],
            },
            { content: 'reinforced-payload-router' },
          ],
        },
      ],
    },
    {
      content: 'plasma-bore',
      children: [
        {
          content: 'impact-drill',
          objectives: [onSector('aegis')],
          children: [
            {
              content: 'large-plasma-bore',
              objectives: [onSector('caldera-erekir')],
              children: [
                { content: 'eruption-drill', objectives: [onSector('stronghold')] },
                { content: 'large-cliff-crusher', objectives: [onSector('stronghold')] },
              ],
            },
          ],
        },
      ],
    },
    {
      content: 'turbine-condenser',
      children: [
        {
          content: 'beam-node',
          children: [
            {
              content: 'vent-condenser',
              objectives: [onSector('aegis')],
              children: [
                {
                  content: 'chemical-combustion-chamber',
                  objectives: [onSector('basin')],
                  children: [
                    {
                      content: 'pyrolysis-generator',
                      objectives: [onSector('crevice')],
                      children: [
                        {
                          content: 'flux-reactor',
                          objectives: [onSector('crossroads'), research('cyanogen-synthesizer')],
                          children: [
                            { content: 'neoplasia-reactor', objectives: [onSector('karst')] },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  content: 'beam-tower',
                  objectives: [onSector('peaks')],
                  children: [
                    { content: 'beam-link', objectives: [onSector('crossroads')] },
                  ],
                },
                {
                  content: 'regen-projector',
                  objectives: [onSector('peaks')],
                  children: [
                    {
                      content: 'build-tower',
                      objectives: [onSector('stronghold')],
                      children: [
                        { content: 'shockwave-tower', objectives: [onSector('siege')] },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              content: 'reinforced-conduit',
              objectives: [onSector('aegis')],
              children: [
                { content: 'reinforced-pump', objectives: [onSector('basin')] },
                {
                  content: 'reinforced-liquid-junction',
                  children: [
                    { content: 'reinforced-bridge-conduit' },
                    {
                      content: 'reinforced-liquid-router',
                      children: [
                        {
                          content: 'reinforced-liquid-container',
                          children: [
                            {
                              content: 'reinforced-liquid-tank',
                              objectives: [complete('intersect')],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              content: 'cliff-crusher',
              children: [
                {
                  content: 'silicon-arc-furnace',
                  children: [
                    {
                      content: 'electrolyzer',
                      objectives: [onSector('atlas')],
                      children: [
                        {
                          content: 'oxidation-chamber',
                          objectives: [research('tank-refabricator'), onSector('marsh')],
                          children: [
                            { content: 'surge-crucible', objectives: [onSector('ravine')] },
                            {
                              content: 'heat-redirector',
                              objectives: [onSector('ravine')],
                              children: [
                                {
                                  content: 'electric-heater',
                                  objectives: [onSector('ravine'), research('afflict')],
                                  children: [
                                    { content: 'slag-heater', objectives: [onSector('caldera-erekir')] },
                                    {
                                      content: 'atmospheric-concentrator',
                                      objectives: [onSector('caldera-erekir')],
                                      children: [
                                        {
                                          content: 'cyanogen-synthesizer',
                                          objectives: [onSector('siege')],
                                        },
                                      ],
                                    },
                                    {
                                      content: 'carbide-crucible',
                                      objectives: [onSector('crevice')],
                                      children: [
                                        {
                                          content: 'phase-synthesizer',
                                          objectives: [onSector('karst')],
                                          children: [
                                            {
                                              content: 'phase-heater',
                                              objectives: [research('phase-synthesizer')],
                                            },
                                          ],
                                        },
                                      ],
                                    },
                                    {
                                      content: 'heat-router',
                                      children: [{ content: 'small-heat-redirector' }],
                                    },
                                  ],
                                },
                              ],
                            },
                            { content: 'slag-incinerator', objectives: [onSector('basin')] },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      content: 'breach',
      objectives: [research('silicon-arc-furnace'), research('tank-fabricator')],
      children: [
        {
          content: 'beryllium-wall',
          children: [
            { content: 'beryllium-wall-large' },
            {
              content: 'tungsten-wall',
              children: [
                {
                  content: 'tungsten-wall-large',
                  children: [{ content: 'blast-door' }],
                },
                {
                  content: 'reinforced-surge-wall',
                  children: [
                    {
                      content: 'reinforced-surge-wall-large',
                      children: [{ content: 'shielded-wall' }],
                    },
                  ],
                },
                {
                  content: 'carbide-wall',
                  children: [{ content: 'carbide-wall-large' }],
                },
              ],
            },
          ],
        },
        {
          content: 'diffuse',
          objectives: [onSector('lake')],
          children: [
            {
              content: 'sublimate',
              objectives: [onSector('marsh')],
              children: [
                {
                  content: 'afflict',
                  objectives: [onSector('ravine')],
                  children: [
                    {
                      content: 'titan',
                      objectives: [onSector('stronghold')],
                      children: [
                        {
                          content: 'lustre',
                          objectives: [onSector('crevice')],
                          children: [
                            { content: 'smite', objectives: [onSector('karst')] },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  content: 'disperse',
                  objectives: [onSector('stronghold')],
                  children: [
                    {
                      content: 'scathe',
                      objectives: [onSector('siege')],
                      children: [
                        { content: 'malign', objectives: [complete('karst')] },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          content: 'radar',
          objectives: [
            research('beam-node'), research('turbine-condenser'), research('tank-fabricator'),
            onSector('aegis'),
          ],
        },
      ],
    },
    {
      content: 'core-citadel',
      objectives: [complete('peaks')],
      children: [
        { content: 'core-acropolis', objectives: [complete('siege')] },
      ],
    },
    {
      content: 'tank-fabricator',
      objectives: [research('silicon-arc-furnace'), research('plasma-bore'), research('turbine-condenser')],
      children: [
        { content: 'stell' },
        {
          content: 'unit-repair-tower',
          objectives: [onSector('ravine'), research('mech-refabricator')],
        },
        {
          content: 'ship-fabricator',
          objectives: [onSector('lake')],
          children: [
            { content: 'elude' },
            {
              content: 'mech-fabricator',
              objectives: [onSector('intersect')],
              children: [
                { content: 'merui' },
                {
                  content: 'tank-refabricator',
                  objectives: [onSector('atlas')],
                  children: [
                    { content: 'locus' },
                    {
                      content: 'mech-refabricator',
                      objectives: [onSector('basin')],
                      children: [
                        { content: 'cleroi' },
                        {
                          content: 'ship-refabricator',
                          objectives: [onSector('peaks')],
                          children: [
                            { content: 'avert' },
                            {
                              content: 'prime-refabricator',
                              objectives: [onSector('stronghold')],
                              children: [
                                { content: 'precept' },
                                { content: 'anthicus' },
                                { content: 'obviate' },
                              ],
                            },
                            {
                              content: 'tank-assembler',
                              objectives: [
                                onSector('siege'), research('constructor'),
                                research('atmospheric-concentrator'),
                              ],
                              children: [
                                {
                                  content: 'vanquish',
                                  children: [
                                    { content: 'conquer', objectives: [onSector('karst')] },
                                  ],
                                },
                                {
                                  content: 'ship-assembler',
                                  objectives: [onSector('crossroads')],
                                  children: [
                                    {
                                      content: 'quell',
                                      children: [
                                        { content: 'disrupt', objectives: [onSector('karst')] },
                                      ],
                                    },
                                  ],
                                },
                                {
                                  content: 'mech-assembler',
                                  objectives: [onSector('crossroads')],
                                  children: [
                                    {
                                      content: 'tecta',
                                      children: [
                                        { content: 'collaris', objectives: [onSector('karst')] },
                                      ],
                                    },
                                  ],
                                },
                                {
                                  content: 'basic-assembler-module',
                                  objectives: [complete('karst')],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      content: 'onset',
      children: [
        {
          content: 'aegis',
          objectives: [complete('onset'), research('duct-router'), research('duct-bridge')],
          children: [
            { content: 'lake', objectives: [complete('aegis')] },
            {
              content: 'intersect',
              objectives: [
                complete('aegis'), complete('lake'), research('vent-condenser'),
                research('ship-fabricator'),
              ],
              children: [
                {
                  content: 'atlas',
                  objectives: [complete('intersect'), research('mech-fabricator')],
                  children: [
                    {
                      content: 'split',
                      objectives: [
                        complete('atlas'), research('reinforced-payload-conveyor'),
                        research('reinforced-container'),
                      ],
                    },
                    {
                      content: 'basin',
                      objectives: [complete('atlas')],
                      children: [
                        {
                          content: 'marsh',
                          objectives: [complete('basin')],
                          children: [
                            {
                              content: 'ravine',
                              objectives: [complete('marsh'), research('slag')],
                              children: [
                                {
                                  content: 'caldera-erekir',
                                  objectives: [
                                    complete('peaks'), complete('ravine'), research('heat-redirector'),
                                  ],
                                  children: [
                                    {
                                      content: 'stronghold',
                                      objectives: [complete('caldera-erekir'), research('core-citadel')],
                                      children: [
                                        {
                                          content: 'crevice',
                                          objectives: [complete('stronghold')],
                                          children: [
                                            {
                                              content: 'siege',
                                              objectives: [complete('crevice')],
                                              children: [
                                                {
                                                  content: 'crossroads',
                                                  objectives: [complete('siege')],
                                                  children: [
                                                    {
                                                      content: 'karst',
                                                      objectives: [
                                                        complete('crossroads'), research('core-acropolis'),
                                                      ],
                                                      children: [
                                                        {
                                                          content: 'origin',
                                                          objectives: [
                                                            complete('karst'), research('core-acropolis'),
                                                            research('vanquish'), research('disrupt'),
                                                            research('collaris'), research('malign'),
                                                            research('basic-assembler-module'),
                                                            research('neoplasia-reactor'),
                                                          ],
                                                        },
                                                      ],
                                                    },
                                                  ],
                                                },
                                              ],
                                            },
                                          ],
                                        },
                                      ],
                                    },
                                  ],
                                },
                                {
                                  content: 'peaks',
                                  objectives: [complete('marsh'), complete('split')],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      content: 'beryllium',
      produce: true,
      children: [
        {
          content: 'sand',
          produce: true,
          children: [
            {
              content: 'silicon',
              produce: true,
              children: [{ content: 'oxide', produce: true }],
            },
          ],
        },
        {
          content: 'water',
          produce: true,
          children: [
            {
              content: 'ozone',
              produce: true,
              children: [
                {
                  content: 'hydrogen',
                  produce: true,
                  children: [
                    { content: 'nitrogen', produce: true },
                    {
                      content: 'cyanogen',
                      produce: true,
                      children: [{ content: 'neoplasm', produce: true }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          content: 'graphite',
          produce: true,
          children: [
            {
              content: 'tungsten',
              produce: true,
              children: [
                { content: 'slag', produce: true },
                { content: 'arkycite', produce: true },
                {
                  content: 'thorium',
                  produce: true,
                  children: [{ content: 'carbide', produce: true }],
                },
                {
                  content: 'surge-alloy',
                  produce: true,
                  children: [{ content: 'phase-fabric', produce: true }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

export const ErekirTechTree: TechNode[] = [erekirRoot];

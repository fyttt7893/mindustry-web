/**
 * EntityIO — the world-entity serialization hook implementation for the save
 * "entities" region (SaveVersion.writeWorldEntities / readWorldEntities).
 *
 * This is the port of what the generated mindustry.gen.EntityMapping + Groups
 * provide on desktop v159.7:
 * - `idMap` / `mapByName` stand in for EntityMapping.idMap / EntityMapping.map
 *   (classId -> entity constructor; name -> constructor for the custom-id map).
 * - `entities()` returns everything written to the region, in Java order:
 *   desktop writes the serializing Groups.all members (fires, puddles — none
 *   exist in this port) and THEN all units. The web port additionally appends
 *   bullets: Java's BulletComp is @EntityDef(serialize = false), so desktop
 *   saves never contain them, but the port has no net respawn to rebuild
 *   in-flight bullets from, so they are kept (documented deviation).
 * - `afterReadAll()` resolves the deferred cross-entity references once every
 *   entity of the region has been read (Java: Groups.*.each(afterReadAll)).
 *
 * Chunk layout per entity (SaveVersion.writeEntity / readWorldEntities):
 *   chunk { ub classId, i id, <entity body> } where the body starts with a
 *   short revision and then the entity fields in codegen (alphabetical) order
 *   — see Unit.write / Bullet.write.
 *
 * DEVIATIONS from Java (documented):
 * - Desktop has one generated entity class (and classId, from
 *   classids.properties) per unit TYPE; this port has a single Unit class, so
 *   it registers two port-reserved classIds (254/255 — desktop's generated
 *   idMap uses ~0..110). Consequence: desktop saves load with their units
 *   skipped (unknown classIds → chunks skipped), and desktop Mindustry skips
 *   this port's entities the same way — the region FORMAT is identical, only
 *   the classId -> entity mapping is port-local.
 * - Entity ids: desktop has one global counter (EntityGroup.nextId) and keeps
 *   the saved ids (EntityGroup.checkNextId bumps the counter past them). The
 *   port has independent per-kind counters (units/bullets can share a numeric
 *   id), so loaded entities keep their freshly assigned constructor ids and a
 *   remap table (oldId -> newId) fixes cross-references (bullet owner,
 *   pierce bookkeeping) in afterReadAll().
 */
import type { SaveEntityReader, SaveEntityWriter, WorldEntityIO } from './saveio';
import { Groups } from '../entities/groups';
import { Unit } from '../entities/unit';
import { Bullet } from '../entities/bullets';
import { UnitTypes } from '../content/units';
import { Team } from '../core/teams';
import { world } from '../world/world';
import type { Building } from '../world/building';

/** Port-reserved class ids (desktop's generated idMap occupies ~0..110). */
export const unitClassId = 254;
export const bulletClassId = 255;

/** EntityMapping names (used by a save's custom-id map region — future-proofing). */
export const unitEntityName = 'mindustry-web/unit';
export const bulletEntityName = 'mindustry-web/bullet';

/** saved unit id -> loaded unit id (ids are remapped on load; see header). */
const unitRemap = new Map<number, number>();
/** Bullets whose owner id still needs resolution (consumed by afterReadAll). */
const pendingOwnerBullets: Bullet[] = [];

function findUnitById(id: number): Unit | null {
  for (const unit of Groups.unit.all) {
    if (unit.id === id) return unit;
  }
  return null;
}

function findBuildById(id: number): Building | null {
  for (const build of world.builds()) {
    if (build.id === id) return build;
  }
  return null;
}

// ---------------------------------------------------------------------------
// readers (Java: the Prov<Entityc> the mapping produces + readWorldEntities'
// "entity.id(id); entity.read(in); entity.add()" tail)
// ---------------------------------------------------------------------------

const unitReader: SaveEntityReader = (savedId, read) => {
  // Java creates the entity through a no-arg Prov (default type alpha) and
  // lets read() + afterRead re-derive everything from the loaded `type` field.
  const unit = new Unit(UnitTypes.alpha, Team.derelict);
  unit.mounts = []; // fresh desktop entities hold no mounts — see Unit.read
  unit.read(read); // fields + the UnitComp.afterRead tail (setType etc.)
  unit.add(); // TeamData count bookkeeping + Groups.unit registration
  if (savedId !== unit.id) unitRemap.set(savedId, unit.id);
};

const bulletReader: SaveEntityReader = (_savedId, read) => {
  const bullet = new Bullet(); // fresh, collision-free id from the live counter
  bullet.read(read); // sets `type` before any use
  bullet.add(); // Groups.bullet registration + BulletType.initBullet
  if (bullet.savedOwnerId !== -1) pendingOwnerBullets.push(bullet);
};

// ---------------------------------------------------------------------------
// EntityMapping.idMap stand-in (256 slots like the generated one)
// ---------------------------------------------------------------------------

const idMap: (SaveEntityReader | null)[] = new Array(256).fill(null);
idMap[unitClassId] = unitReader;
idMap[bulletClassId] = bulletReader;

/** The WorldEntityIO implementation registered by saveio.ts at module init. */
export const entityIO: WorldEntityIO = {
  idMap,

  /** EntityMapping.map(name) — custom-id map lookups (mods use this region). */
  mapByName(name: string): SaveEntityReader | null {
    if (name === unitEntityName) return unitReader;
    if (name === bulletEntityName) return bulletReader;
    return null;
  },

  /**
   * SaveVersion.writeWorldEntities order: serializing Groups.all members
   * (fires/puddles on desktop — none in this port), then all units; bullets
   * are the port's extension (see the file header).
   */
  entities(): SaveEntityWriter[] {
    const out: SaveEntityWriter[] = [];

    for (const unit of Groups.unit.all) {
      out.push({
        classId: () => unitClassId,
        id: () => unit.id,
        beforeWrite: () => undefined, // UnitComp.beforeWrite is a no-op on desktop
        write: (w) => unit.write(w),
      });
    }

    for (const bullet of Groups.bullet.all) {
      out.push({
        classId: () => bulletClassId,
        id: () => bullet.id,
        beforeWrite: () => undefined,
        write: (w) => bullet.write(w),
      });
    }

    return out;
  },

  /** Resets the per-load state (called at the top of readWorldEntities). */
  beginRead(): void {
    unitRemap.clear();
    pendingOwnerBullets.length = 0;
  },

  /**
   * Java readWorldEntities tail: Groups.all/unit/build each(afterReadAll) —
   * resolve deferred entity references now that everything is loaded.
   */
  afterReadAll(): void {
    for (const bullet of pendingOwnerBullets) {
      const ownerId = bullet.savedOwnerId;
      bullet.savedOwnerId = -1;

      // unit ids were remapped on load; building ids were not (the map region
      // read them with their own counter before the entities region)
      const mapped = unitRemap.get(ownerId) ?? ownerId;
      const unit = findUnitById(mapped);
      if (unit != null) {
        bullet.owner = unit;
        bullet.shooter = unit;
      } else {
        const build = findBuildById(ownerId);
        bullet.owner = build;
        bullet.shooter = build;
      }

      for (let i = 0; i < bullet.collided.length; i++) {
        const remapped = unitRemap.get(bullet.collided[i]);
        if (remapped !== undefined) bullet.collided[i] = remapped;
      }
    }

    pendingOwnerBullets.length = 0;
    unitRemap.clear();
  },
};

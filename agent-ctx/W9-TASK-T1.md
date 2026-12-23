# W9-T1 — Tech tree data + research logic (Task ID: W9-T1)

Read W9-SHARED-BRIEF.md first. You are agent 9 of 17 (tech tree task 1 of 2; the UI dialog is W9-T2 — coordinate via reports, don't edit each other's files).

MISSION: The tech tree is missing. Implement the tech tree DATA + RESEARCH LOGIC layer 1:1:
- TechNode runtime class (content, parent, requirements, objectives, children) — Java mindustry/game/TechTree.java
- Research state: researched content set, persisted per-campaign (localStorage universe), unlock checks (block buildability requires research in campaign)
- Research costs: derive from content build requirements (Java: TechTree.getRequirements) unless explicit override
- Objectives: Research/SectorComplete/OnSector/OnPlanet gating (data already modeled in content/techtree.ts TechObjective)
- Database integration: content unlocked() checks research state

OWNED FILES: src/game/mindustry/content/techtree.ts (data exists — 1665 lines Serpulo+Erekir trees); NEW src/game/mindustry/game/research.ts (runtime); minimal wiring edits elsewhere (note them; campaign state files belong to others — coordinate)

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/game/TechTree.java (TechNode class, getRequirements, research logic), /home/z/mindustry-ref/mindustry/core/src/mindustry/game/Objectives.java, content/TechTreeNodes? (SerpuloTechTree.java + ErekirTechTree.java), core/GameState.java + Universe.java (persistence), ctype/UnlockableContent.java (unlocked/research logic: techNode, alwaysUnlocked).

STEPS:
1. Read content/techtree.ts fully (data structure: TechNode interface with content/children/requirements/objectives/produce) + Java TechTree.java.
2. Implement game/research.ts: build TechNode graph from data (resolve content names via content.getByName), root nodes per planet, getRequirements (explicit or derived from block build cost × multiplier — Java exact formula), research(content) → deducts sector resources... NOTE: Java deducts from the SECTOR's core items when researching on a planet (PlanetDialog research button) — port that call path; persistence via localStorage key like "mindustry-universe" (check if a universe/save system exists in the port — search localStorage usage).
3. Unlock integration: UnlockableContent.unlocked in campaign should reflect research (Java: content.techNode != null ? state.rules.researchIncluded... see Java alwaysUnlocked/researched); sandbox keeps everything unlocked (PlacementFragment already has sandbox handling).
4. Verify via __game eval: research a node programmatically, check unlock propagates + persists across reload (localStorage).
5. Expose a clean API for W9-T2's dialog (document it in the report: function signatures).
6. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-T1.md + W9-T1-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-T1-*.png (eval results as screenshots or console output).

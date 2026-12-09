# W14-F5 PROGRESS (patch set 3)

Task: apply verified report patches from D2b (P1 global.properties, P2 ability registry),
M2b (6 mobile wiring patches), A3b (P1/P2), A8 (debris position).

## Ownership
- bundle loader files (io/core), public/assets/bundles/ (add global.properties)
- dialogs-info.ts (ability registry section ONLY — A6c owns rest; re-read before edit)
- input/mobileinput.ts (buildUI gate only), core/vars.ts, graphics/renderer.ts (targetscale line)
- arc/scene/scene.ts (tooltip), graphics/minimap.ts, ui/hud.ts (pause-key gate)
- world/blocks/buildblock.ts or blockrenderer.ts (debris)

## Milestones
- [x] D2b-P1 global.properties: copied vanilla core/assets/bundles/global.properties → public/assets/bundles/
      (md5 8708da2d… identical); manifest.json files+hashes entries added manually (minimal diff, no
      bogus 'global' locale in manifest.bundles); bundles.ts loadBundles step 4b merges it over the
      locale bundle (global wins) — Java Vars.java L565-567 putAll. Credit getter (content.ts L99,
      sector.<name>.credit via getOrNull) now resolves for all 33 sectors. tsc: clean (skills-only pre-existing).
- [x] D2b-P2 ability registry: dialogs-info.ts abilityKind() instanceof registry (12 classes) replaces
      constructor.name at abilityBundle() + abilityAddStats switch (kind strings match vanilla bundle keys
      verified: forcefield/shieldregenfield/repairfield/statusfield/energyfield/suppressionfield/regen/
      liquidregen/liquidexplode/spawndeath/shieldarc/moveeffect). Java Ability.java L62-64. tsc clean.
      NOTE: file is A6c-concurrent; section re-read immediately before edit, edits confined to ability block.
- [x] M2b-1 mobileinput.ts buildUI(): first-statement early-return on globalThis.__W14M2_POLISHED_MOBILE_UI__
      (flag set at mobileui.ts module init) — prevents duplicate button sets. tsc clean.
- [x] M2b-2 vars.ts early Scl.set after Vars object (before renderer.ts module-eval `new RendererImpl()`
      reads Scl): mobile branch of arc Scl.java L20-34, addition=0/product=1 (Vars.java L516). Desktop Scl=1.
- [x] M2b-3 renderer.ts targetscale = Scl.sclx(4) (Java Renderer.java L59 `targetscale = Scl.scl(4)`).
      EXTENDED per Java L521-527: minScale()/maxScale() now Scl.sclx-scaled too — without it the
      every-frame clamp (L471) would clamp mobile targetscale (e.g. 8 at Scl=2) straight back to 6,
      making the patch inert; desktop Scl=1 → identical values.
- [x] M2b-4 scene.ts tooltip: mobile y-offset + Scl.sclx(60) (Java UI.java L139-142 Tooltips.offsetY +=
      Scl.scl(60)). Arc layer must NOT import mindustry → new boot global __mindustryMobile__ set in
      vars.ts (same pattern as __mindustryBundle); scene reads it lazily per draw. Desktop offset unchanged.
- [x] M2b-5 minimap.ts camera-bounds rect gate fullView → fullView && !Vars.mobile (Java
      MinimapRenderer.java L243-250, verbatim comment "you can't shift it by tapping anyway").
- [x] M2b-6 vars.ts keyboardPref(): mobile resolution now ?device= > settings 'keyboard' > UA
      (Java SettingsMenuDialog.java L378-386 mobile keyboard pref swaps in DesktopInput; port is
      boot-fixed so saved pref applies on reload — contract already documented in dialogs.ts L946-948).
      All 6 tsc-clean.
- [x] A3b-P1 hud.ts pause-key: added !renderer.isCutscene() to the Space gate (Java Control.java L731;
      kills the 1-frame pause flicker during cutscenes — logic.ts auto-resume is Control L726-728).
- [x] A3b-P2 inputhandler.ts respawnAt: removed invented getSound('coreLand').play(0.6) — Java
      CoreBlock.playerSpawn L94-100 has NO sound (Fx.spawn only, wasVisible-gated); it doubled the
      landing cutscene's coreLand.ogg. getSound import retained (3 other uses). tsc clean.
- [x] A8 debris patch (F2-verified): blockrenderer.ts draw() inserts
      Effect.renderRange(Layer.debris=20, Layer.blockUnder=29.5) right after renderDecals (exact Java
      sorted spot: decals 10 → debris 20 → shadows 29); renderer.ts DELETED the approximation
      renderRange(-Infinity, Layer.blockProp) (would double-draw). Partition re-verified: all
      setLayer values enumerated (effects.ts only: debris/bullet±/turret-5/overlayUI/groundUnit+/
      flyingUnitLow±/darkness-1/shields/effect+1) — nothing in [−∞,20)∪[29.5,32); DrawPart
      p.layer fields are unit-part draws, not Effect states. tsc clean (my files).

## Final state
ALL 11 patches applied (D2b P1/P2, M2b 1-6, A3b P1/P2, A8 debris). tsc clean per-patch;
lint ONCE at end: exit 0, zero findings. Final report: agent-ctx/W14-F5.md.
Doc headers updated (renderer frame-order 5/5b, blockrenderer draw doc) to reflect the
debris sub-pass move. No browser (policy).

/**
 * shiftreplace.ts — port of MindustryX placeShiftReplacement (传送带快速替换).
 *
 * Java source: TinyLake/MindustryX
 *   `patches/client/0062-HC-placeShiftReplacement.patch`
 *   (core/src/mindustry/input/InputHandler.java updateLine):
 *   while the custom keybind `BindingExt.placeRouterReplacement` is held
 *   (BindingExt.kt L27: default KeyCode.shiftLeft), the line-placement block
 *   is temporarily swapped —
 *     duct              → ductRouter (single tile) / ductBridge (line)
 *     conveyor | titanium-conveyor → router / itemBridge(bridge-conveyor)
 *     conduit | pulse-conduit      → liquidRouter / bridgeConduit
 *     reinforced-conduit           → reinforcedLiquidRouter / reinforcedBridgeConduit
 *   — and restored after the plans are built (`block = old`), so only the
 *   generated line uses the replacement.
 *
 * Integration (mods-only rule): a runtime wrapper on the public
 * `control.input.updateLinePlans()` (the port of InputHandler.updateLine,
 * inputhandler.ts L2376-2407) — the selected block is swapped around the
 * original call. Vanilla behavior is untouched while Shift is not held.
 *
 * Deviations (documented):
 *   - Java decides router-vs-bridge by `x1 == x2 & y1 == y2` (the line start
 *   equals its end — a single-tile "line"); the port compares the drag start
 *   tile with the current cursor tile (same condition at this call site).
 *   - The custom keybind system (BindingExt + modifier combinations) is not
 *   ported — the port's bindings are the vanilla set, so the fixed default
 *   key (left Shift) is used directly, exactly the upstream default.
 */
import { Core } from '@/game/core';
import { KeyCode } from '@/game/arc/input/input';
import { Blocks } from '@/game/mindustry/content/blocks';
import { control } from '@/game/mindustry/input/inputhandler';
import type { Block } from '@/game/mindustry/world/block';

/** The 0062 replacement table (block identity pairs). */
function replacementFor(block: Block, single: boolean): Block | null {
  if (block === Blocks.duct) {
    return single ? Blocks.ductRouter : Blocks.ductBridge;
  }
  if (block === Blocks.conveyor || block === Blocks.titaniumConveyor) {
    return single ? Blocks.router : Blocks.itemBridge;
  }
  if (block === Blocks.conduit || block === Blocks.pulseConduit) {
    return single ? Blocks.liquidRouter : Blocks.bridgeConduit;
  }
  if (block === Blocks.reinforcedConduit) {
    return single ? Blocks.reinforcedLiquidRouter : Blocks.reinforcedBridgeConduit;
  }
  return null;
}

/** Installs the updateLinePlans wrapper (idempotent; Shift-gated per call). */
export function initShiftReplace(): void {
  const impl = control.input as unknown as {
    updateLinePlans(): void;
    block: Block | null;
    selectX: number;
    selectY: number;
    cursorTileX(): number;
    cursorTileY(): number;
  };
  const orig = impl.updateLinePlans.bind(impl);
  impl.updateLinePlans = () => {
    const input = Core.input;
    // BindingExt.placeRouterReplacement.keyDown() — default shiftLeft
    if (input === null || !input.keyDown(KeyCode.shiftLeft) || impl.block === null) {
      orig();
      return;
    }
    // Java: `block = (x1 == x2 & y1 == y2) ? router : bridge`
    const single = impl.selectX === impl.cursorTileX() && impl.selectY === impl.cursorTileY();
    const swap = replacementFor(impl.block, single);
    if (swap === null) {
      orig();
      return;
    }
    const old = impl.block;
    impl.block = swap;
    try {
      orig();
    } finally {
      impl.block = old; // Java: `block = old` after handlePlacementLine
    }
  };
}

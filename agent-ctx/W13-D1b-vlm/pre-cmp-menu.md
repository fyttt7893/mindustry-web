# pre-cmp-menu

1. **Menu button label weight — IMG2-slightly-bolder.** In IMG1, "Database" and "Settings" have thin, crisp stems roughly 1–1.5px wide relative to a ~28px cap height (stem/cap ratio ≈ 0.05). IMG2's labels are rendered at a larger scale (~36px caps) with stems ~3px wide (ratio ≈ 0.08), plus visibly softer/anti-aliased edges that make the glyphs read a touch heavier than the vanilla font weight.

2. **Version text — match (slightly crisper in IMG1).** IMG1's "custom build" is orange with a subtle dark outline and slightly compressed/pixelated look; IMG2's "release build 159.7 (c9686eb5)" is the same orange, same outline style and stroke-to-height proportion, just at a larger scale due to UI zoom. Style fidelity is correct; only sharpness differs marginally, which is scale-related.

3. **Outline rings — match, minor softness in IMG2.** Both images show a clean single dark outline ring around white text with no doubling or ghosting. IMG2's outline edge is slightly blurrier (gradient falloff over ~2px vs IMG1's harder ~1px transition), suggesting the outline is being drawn at higher resolution rather than pixel-snapped, but there is no bleed or double-ring artifact.

4. **Other text-rendering differences — hint arrow: IMG2-slightly-bolder.** The white play-triangle hint beside "Play" is small and slightly rounded/soft in IMG2 versus the sharper-edged triangle in IMG1. Also, IMG2's glyphs show consistent sub-pixel anti-aliasing across all labels where IMG1's bitmap-style font has hard pixel edges — a texture-filtering difference (linear vs nearest) rather than a font-weight difference.

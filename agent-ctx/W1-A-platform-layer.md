# W1-A — Platform layer + arc utils (work record)

Task: platform layer + arc utils for the Mindustry v159.7 web port.
All 8 assigned files written, lint-clean, tsc-clean, tests pass (see FINAL REPORT section).

## Files created (owned by W1-A)

| File | Purpose |
|---|---|
| `src/game/arc/util/deflate.ts` | zlib deflate/inflate via CompressionStream('deflate'); validates zlib header (0x78, %31, no FDICT), empty→empty, throws `Error('Invalid zlib stream')` |
| `src/game/arc/util/properties.ts` | `parseProperties(text): Map<string,string>` — exact port of arc `PropertiesUtils.load` state machine (comments, =/:/whitespace separators, \n \r \t \f \b \\ \uXXXX escapes, continuations, KEY_DONE semantics) |
| `src/game/arc/util/time.ts` | `Time` object port of arc.util.Time (delta/time/globalTime/timeRaw/globalTimeRaw/scale, merged `update(deltaSeconds?)`, run/runTask, mark/elapsed, nanos/millis helpers, setDeltaProvider) |
| `src/game/arc/util/noise.ts` | `Simplex` (class wrapper w/ seed number\|bigint\|string + faithful statics raw2d/raw3d/raw4d/rawTiled/noise2d/3d/4d/perm/fastfloor), `Ridged` (+ full VectorTable), `Noise` Perlin (perm table shuffled with Java-compatible `Rand`) |
| `src/game/arc/files/fi.ts` | `Fi` (path/name/ext/child/parent/sibling, async exists/read/write/append/list/length/delete/copyTo/moveTo/sha256/readJson/writeJson), `WebFiles` (internal=fetch `/assets/...` w/ module-level byte+exists caches; local/absolute/external=IndexedDB `mindustry-web`/`files`; internal dir listing from `manifest.json`; `dataDirectory` = Fi('saves/','local'), `cacheDirectory` = Fi('cache/','local')) |
| `src/game/arc/settings.ts` | `Settings` on localStorage (single JSON object under `arc-settings`, sync API, autosave on every put; get/putBool/Int/Float/String/Object/Json, has/remove/clearAll/toggle/getBoolOnce/defaults/name()/loadDefaults), `export const settings` |
| `src/game/platform/webapp.ts` | `WebApplication implements Application` — rAF loop (delta cap 0.1s → graphics.update → Time.update → posted runnables → listener.update → listener.render → updateTasks), visibilitychange pause/resume, beforeunload pause, ResizeObserver (clientWidth×DPR → canvas.width → listener.resize), clipboard w/ execCommand fallbacks, exit() overlay "Game exited. Refresh to restart." (no alert) |
| `src/game/platform/graphics.ts` | `WebGraphics implements GraphicsApi` — WebGL2 context ({antialias:false, alpha:false, powerPreference:'high-performance'}), descriptive error when unsupported, setSize/getDeltaTime, rolling 0.5s FPS counter, setTitle, requestCursor, fullscreen |

## API notes for downstream agents

- `Time.update(deltaSeconds)` merges Java `updateGlobal+update` (WebApplication calls it once per frame). `Time.update()` (no arg) = tick only. Default delta provider = `min(deltaSeconds*60*scale, 3)`; Mindustry's ClientLauncher provider should be installed at boot via `Time.setDeltaProvider` (clamp 0.0001..maxDeltaClient=4) for full fidelity.
- `Simplex.noise2d/noise3d(seed, octaves, persistence, scale, x, y[, z])` are the exact Java statics the planet generators call. When porting Java float literals (`0.03f`, `1f/55f`), pass `Math.fround(...)` for bit-exact terrain (documented in noise.ts header).
- `Fi.path()` is a METHOD (Java API); the stored path is private (`filePath`). `type` is a public readonly field. All IO is async.
- `WebFiles.internal(path)` accepts both `sprites/sprites.png` and `assets/sprites/...` (prefix normalized). Internal `list()` reads `/assets/manifest.json` (cached promise); `exists()` caches misses too.
- `WebApplication` constructor takes `(canvas, graphics?)` — pass the `WebGraphics` instance so the FPS counter/delta and resize sizes stay in sync. Mount into `Core.app`/`Core.graphics` from `boot/launcher.ts`.
- Settings `getBoolOnce(name, run?)` returns boolean and runs `run` once (covers both Java overloads). `name<T>(key, def?)` registers a default and returns `SettingKey<T>` `{settingName, settingDefault}`.

## Verification evidence (all reproducible)

- `bun /tmp/w1a-test.ts` — ALL PASS (see file for full list):
  - bundle_zh_CN.properties → 2896 keys in ~7ms; `play` = `开始游戏`; `\n` and `\uXXXX` escapes verified.
  - Full-file diff of `parseProperties` vs the REAL `java.util.Properties` (JVM 21, UTF-8 reader): **0 differences across all 2896 entries** (scripts in /tmp/propverify).
  - deflate→inflate roundtrip (256KB random), zlib header checks, bad header throws.
  - modified-UTF8: `readUTFBytes` decodes JVM-generated `DataOutputStream.writeUTF` bytes (5 samples incl. CJK, emoji surrogate pair, NUL); `writeUTFBytes` payload byte-identical to JVM.
  - Simplex determinism (same seed ×2 identical, different seed differs, string/bigint seeds deterministic).
  - **Bit-exact parity with arc Java sources run on the JVM: 29/29 reference values** (raw2d×10, raw3d×5, raw4d×3, noise2d/3d/4d, rawTiled, Ridged 2d/3d, Perlin rawNoise 1d/2d/3d, nnoise) — reference generation scripts in /tmp/javaverify.
  - Time.run/scale, Settings, Fi path logic.
- `bunx tsc --noEmit` — no errors from my 8 files (other agents' in-progress files still have errors, expected).
- `bunx eslint <my 8 files>` — clean. (Repo-wide `bun run lint` currently fails only in OTHER agents' files: scene/element.ts, scene/widgets.ts.)

## Issues found in SHARED modules (lead action requested — I did not modify them)

1. **`src/game/arc/util/io.ts` `writeUTFBytes` length prefix is WRONG** (breaks all Java-string roundtrips):
   - Current: `if (c >= 0x80 || c === 0) utflen += c >= 0x800 ? 2 : 1;` — ASCII chars are not counted at all and multi-byte counts are off by one.
   - Correct (per `java.io.DataOutputStream.writeUTF`):
     ```ts
     if (c >= 0x01 && c <= 0x7f) utflen += 1;
     else if (c >= 0x800) utflen += 3;
     else utflen += 2; // U+0000 and U+0080..U+07FF
     ```
   - The payload encoder and `readUTFBytes` are correct (verified against JVM bytes). This bug will corrupt every `.aatls` parse (region names), save file strings and net packets until fixed. **CRITICAL for W1-B+ agents.**
2. `tsconfig.json` target is ES2017 → `BigInt` literals (`0x5deece66dn` in shared math.ts) fail tsc (TS2737). Either bump target to ES2020 or convert shared math.ts literals to `BigInt(...)` calls (I used the `BigInt()` call style in my files so they compile under ES2017).
3. Minor: arc `Ridged.noise3d` Java has no persistence overload (only frequency / octaves+frequency) — my `Ridged.noise3d` matches Java; `Ridged.noise2d` supports all three Java overloads via arity dispatch.

## Deviations from task contract (documented)

- Task said "expect >4000 keys" for bundle_zh_CN.properties — the official v159.7 file has 2896 entries (verified: my parser output == java.util.Properties output, entry-for-entry).
- Task asked to print `menu.play` zh value — no such key exists in v159.7 (menu buttons use plain keys: `play`/`menu`); printed `play` = `开始游戏` instead.
- `class Simplex` per contract: statics are the faithful port; the instance side is a thin seeded wrapper (arc's Simplex is stateless — hash-based; the "permutation table from seed with Rand" lives in arc's Perlin `Noise`, which is ported with our `Rand`).
- Time.elapsed(since, thresholdMs=1000) — boolean with default 1s threshold (contract gave `elapsed(since): boolean` without a threshold); Java's mark()/elapsed() pair also available as `mark()`/`elapsedMillis()`.

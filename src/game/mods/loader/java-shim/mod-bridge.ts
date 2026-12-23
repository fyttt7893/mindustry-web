/**
 * mod-bridge.ts — Mindustry class library + mod-main lifecycle bridge (W27-B2).
 *
 * Binds the reflect.ts machinery to the actual port content classes, so a
 * simulated Java mod can register REAL content through reflection:
 *
 * 1. `defineBuiltinClasses(registry)` seeds the registry with the Mindustry
 *    classes a mod touches (Mod / Plugin / Content / Block / Item / Liquid),
 *    with *native* constructors whose JS bodies are the bridge: `new Block(n)`
 *    + `content.handle(...)` reproduces Java's self-registration chain
 *    (Content ctor L20-23 id+handleContent, MappableContent ctor L10-13
 *    transformName+handleMappableContent).
 *
 * 2. `instantiateModMain(meta, …)` is the JS equivalent of the Java mod
 *    loading path (Mods.java L1189-1204):
 *      platform.loadJar → Class.forName(mainClass, true, loader)  (L1191)
 *      mainMod = (Mod)main.getDeclaredConstructor().newInstance() (L1204)
 *    then exposes the lifecycle hooks:
 *      loadContent — Mods.java L839-844 (content.setCurrentMod(mod) around
 *        mod.main.loadContent(); the port mirrors with
 *        registry.setCurrentMod for name prefixing)
 *      init — ClientLauncher.java L243 (mods.eachClass(Mod::init) at client
 *        load finish), Mod.java L21-23 default no-op body
 *    Hook bodies are either explicitly-declared JS (registry.define /
 *    setMethodBody) or pending bytecode — `invokeHook` reports which
 *    (pending=true ⇒ W27-B4 interpreter not wired yet). That is the B4/B5
 *    integration surface; return values bridge straight through.
 *
 * Java field metadata below is quoted with real v160.8 line numbers
 * (Block.java L193/195/218/…, Item.java L19-49, …) — the registry's field
 * list is the diagnostic subset mods actually set, not the full .java surface.
 */

import { Block } from '@/game/mindustry/world/block';
import { Item, Liquid } from '@/game/mindustry/type/types';
import type { Color } from '@/game/arc/graphics/color';
import { content, ContentType } from '@/game/mindustry/core/content';
import { resolveMainClass } from './java-shim';
import type { ClassScan } from './class-scanner';
import {
  JavaClass, JavaClassRegistry, defaultJavaRegistry,
  JavaReflectError, JavaMethodBodyPendingError, NoSuchMethodException, InvocationTargetException,
  type JavaClassMetaInput, type JavaCurrentMod,
} from './reflect';

// ---------------------------------------------------------------------------
// Builtin Mindustry class library (the "mindustry.* classpath")
// ---------------------------------------------------------------------------

/**
 * The mod currently loading content (mirrors ContentLoader.currentMod +
 * transformName L184-185). Prefixes every content name created while set:
 * `<internalName>-<name>`, exactly like the port's content-parser and Java's
 * LoadedMod.name (L1250 is the internal name).
 */
function withCurrentMod<T>(registry: JavaClassRegistry, mod: JavaCurrentMod | null, fn: () => T): T {
  const saved = registry.getCurrentMod();
  registry.setCurrentMod(mod);
  try {
    return fn();
  } finally {
    registry.setCurrentMod(saved);
  }
}

/** Identity-hash approximation for java.lang.Object.hashCode (WeakMap counter). */
const identityHashes = new WeakMap<object, number>();
let identityCounter = 0;
function identityHash(obj: object): number {
  let hash = identityHashes.get(obj);
  if (hash === undefined) {
    hash = ++identityCounter;
    identityHashes.set(obj, hash);
  }
  return hash;
}

/**
 * Seeds a registry with the Mindustry core classes. Pure metadata + factory
 * closures — nothing is constructed or registered until a mod instantiates
 * content through it.
 */
export function defineBuiltinClasses(registry: JavaClassRegistry): string[] {
  const nameOf = (self: unknown): string =>
    registry.instanceClassName(self) ?? 'java.lang.Object';

  const defs: JavaClassMetaInput[] = [
    // ---- java.lang.Object — the allocation root ----
    {
      name: 'java.lang.Object',
      superClass: null,
      constructors: [{ parameterTypes: [], body: () => ({}) }],
      methods: [
        {
          name: 'toString', returnType: 'java.lang.String',
          body: (self) => `${nameOf(self)}@${self == null || typeof self !== 'object' ? 0 : identityHash(self)}`,
        },
        {
          name: 'equals', parameterTypes: ['java.lang.Object'], returnType: 'boolean',
          body: (self, args) => self === args[0],
        },
        {
          name: 'hashCode', returnType: 'int',
          body: (self) => (self == null || typeof self !== 'object' ? 0 : identityHash(self)),
        },
        {
          name: 'getClass', returnType: 'java.lang.Class',
          body: (self) => registry.forName(nameOf(self)),
        },
      ],
    },

    // ---- mindustry.ctype.* (Content.java / MappableContent.java) ----
    {
      // Content.java L14/L16/L18 fields; L20-23 ctor registers (handled by
      // the native Block/Item/Liquid roots — abstract here).
      name: 'mindustry.ctype.Content', superClass: 'java.lang.Object', abstract: true,
      fields: [
        { name: 'id', type: 'short' },                    // L14
        { name: 'removed', type: 'boolean', defaultValue: false }, // L18
      ],
      methods: [
        { name: 'init', returnType: 'void', body: () => undefined },               // L36
        { name: 'removeContent', returnType: 'void', body: () => undefined },      // L33
        { name: 'getContentType', returnType: 'mindustry.ctype.ContentType', body: () => null },
      ],
    },
    {
      name: 'mindustry.ctype.MappableContent', superClass: 'mindustry.ctype.Content', abstract: true,
      fields: [{ name: 'name', type: 'java.lang.String', final: true }], // MappableContent.java L8
      methods: [
        { name: 'toString', returnType: 'java.lang.String', body: (self) => String((self as { name?: string }).name ?? '') }, // L16-18
      ],
    },
    {
      name: 'mindustry.ctype.UnlockableContent', superClass: 'mindustry.ctype.MappableContent', abstract: true,
      fields: [
        { name: 'localizedName', type: 'java.lang.String' },   // UnlockableContent.java L30
        { name: 'alwaysUnlocked', type: 'boolean', defaultValue: false },
      ],
    },
    {
      // Compatibility entry: ContentList existed in Mindustry ≤ v7 builds
      // (mindustry.ctype.ContentList, `void load()`); removed from v160.8
      // core — kept so legacy-mod class graphs resolve.
      name: 'mindustry.ctype.ContentList', isInterface: true,
      methods: [{ name: 'load', returnType: 'void' }],
    },

    // ---- mindustry.world.Block (Block.java L447 ctor) ----
    {
      name: 'mindustry.world.Block',
      superClass: 'mindustry.ctype.UnlockableContent',
      // Block.java L447-448 `public Block(String name){ super(name); }` —
      // the native body IS the Java super-chain: transformName (MappableContent
      // L11) + handleContent/handleMappableContent (Content L20-23,
      // MappableContent L12) collapse into content.handle(new Block(...)).
      constructors: [{
        parameterTypes: ['java.lang.String'],
        body: (args) => {
          const raw = typeof args[0] === 'string' ? args[0] : String(args[0] ?? '');
          const block = new Block(registry.transformName(raw));
          return content.handle(block); // Java: ctor self-registers + ids itself
        },
      }],
      fields: [
        { name: 'name', type: 'java.lang.String', final: true },          // MappableContent L8
        { name: 'localizedName', type: 'java.lang.String' },               // UnlockableContent L30
        { name: 'health', type: 'int', defaultValue: -1 },                // Block.java L193
        { name: 'armor', type: 'float', defaultValue: 0 },                // L195
        { name: 'size', type: 'int', defaultValue: 1 },                   // L218
        { name: 'sizeOffset', type: 'int', defaultValue: 0 },             // L222
        { name: 'squareSprite', type: 'boolean', defaultValue: true },     // L162
        { name: 'teamPassable', type: 'boolean', defaultValue: false },   // L118
        { name: 'requirements', type: 'mindustry.type.ItemStack[]', defaultValue: [] }, // L361
        { name: 'category', type: 'mindustry.type.Category' },            // L363 (distribution default)
        { name: 'buildVisibility', type: 'mindustry.world.meta.BuildVisibility' }, // L367
        { name: 'deconstructThreshold', type: 'float', defaultValue: 0 }, // L371
      ],
      methods: [
        { name: 'init', returnType: 'void', body: (self) => { (self as Block).init(); } },
        {
          name: 'toString', returnType: 'java.lang.String',
          body: (self) => String((self as { name?: string }).name ?? ''),
        },
      ],
    },

    // ---- mindustry.type.Item (Item.java L51/L56 ctors, L19-49 fields) ----
    {
      name: 'mindustry.type.Item',
      superClass: 'mindustry.ctype.UnlockableContent',
      constructors: [
        {
          // L51 public Item(String name, Color color)
          parameterTypes: ['java.lang.String', 'arc.graphics.Color'],
          body: (args) => {
            const item = new Item(
              registry.transformName(String(args[0] ?? '')),
              args.length > 1 ? (args[1] as Color | undefined) : undefined,
            );
            return content.handle(item);
          },
        },
        {
          // L56 public Item(String name) → this(name, new Color(black))
          parameterTypes: ['java.lang.String'],
          body: (args) => {
            const item = new Item(registry.transformName(String(args[0] ?? '')));
            return content.handle(item);
          },
        },
      ],
      fields: [
        { name: 'name', type: 'java.lang.String', final: true },
        { name: 'color', type: 'arc.graphics.Color' },                    // Item.java L19
        { name: 'explosiveness', type: 'float', defaultValue: 0 },         // L22
        { name: 'flammability', type: 'float', defaultValue: 0 },          // L24
        { name: 'radioactivity', type: 'float', defaultValue: 0 },        // L26
        { name: 'charge', type: 'float', defaultValue: 0 },               // L28
        { name: 'hardness', type: 'int', defaultValue: 0 },                // L30
        { name: 'cost', type: 'float', defaultValue: 1 },                  // L35
        { name: 'buildable', type: 'boolean', defaultValue: true },        // L48
        { name: 'hidden', type: 'boolean', defaultValue: false },          // L49
      ],
    },

    // ---- mindustry.type.Liquid (Liquid.java L72/L78 ctors, L28-48 fields) ----
    {
      name: 'mindustry.type.Liquid',
      superClass: 'mindustry.ctype.UnlockableContent',
      constructors: [
        {
          // L72 public Liquid(String name, Color color)
          parameterTypes: ['java.lang.String', 'arc.graphics.Color'],
          body: (args) => {
            const liquid = new Liquid(
              registry.transformName(String(args[0] ?? '')),
              args.length > 1 ? (args[1] as Color | undefined) : undefined,
            );
            return content.handle(liquid);
          },
        },
        {
          // L78 public Liquid(String name) → this(name, black)
          parameterTypes: ['java.lang.String'],
          body: (args) => {
            const liquid = new Liquid(registry.transformName(String(args[0] ?? '')));
            return content.handle(liquid);
          },
        },
      ],
      fields: [
        { name: 'name', type: 'java.lang.String', final: true },
        { name: 'gas', type: 'boolean', defaultValue: false },              // Liquid.java L28
        { name: 'color', type: 'arc.graphics.Color' },                     // L30
        { name: 'temperature', type: 'float', defaultValue: 0.5 },        // L40
        { name: 'heatCapacity', type: 'float', defaultValue: 0.5 },        // L42
        { name: 'viscosity', type: 'float', defaultValue: 0.5 },           // L44
        { name: 'blockReactive', type: 'boolean', defaultValue: true },    // L48
      ],
    },

    // ---- mindustry.mod.Mod (Mod.java L8, hooks L21-41 with no-op bodies) ----
    {
      name: 'mindustry.mod.Mod', superClass: 'java.lang.Object', abstract: true,
      constructors: [{ parameterTypes: [], body: () => ({}) }],
      methods: [
        { name: 'init', returnType: 'void', body: () => undefined },                  // L21-23
        { name: 'loadContent', returnType: 'void', body: () => undefined },           // L26-28
        { name: 'packSprites', parameterTypes: ['arc.graphics.g2d.MultiPacker'], returnType: 'void', body: () => undefined }, // L31
        { name: 'registerServerCommands', parameterTypes: ['mindustry.net.CommandHandler'], returnType: 'void', body: () => undefined }, // L36
        { name: 'registerClientCommands', parameterTypes: ['mindustry.net.CommandHandler'], returnType: 'void', body: () => undefined }, // L41
      ],
    },
    {
      // Plugin.java — "a special type of mod that is always hidden".
      name: 'mindustry.mod.Plugin', superClass: 'mindustry.mod.Mod',
      constructors: [{ parameterTypes: [], body: () => ({}) }],
    },
  ];

  registry.defineAll(defs);
  return defs.map((d) => d.name);
}

// Seed the default registry so console probes can
// JavaClass.forName('mindustry.world.Block') immediately after import.
defineBuiltinClasses(defaultJavaRegistry);

// ---------------------------------------------------------------------------
// Mod main-class instantiation (Mods.java L1189-1204 equivalent)
// ---------------------------------------------------------------------------

/** mod.hjson subset the bridge needs (parseFullModMeta supplies the rest). */
export interface ModMainSource {
  /** mod display name (meta.name). */
  name: string;
  /** meta.main — FQCN of the main class, null = L1122 convention applies. */
  main: string | null;
  /** pre-derived internal name; defaults to lower(name) with spaces→'-'. */
  internalName?: string;
}

/** Result of one lifecycle-hook invocation through reflection. */
export interface JavaHookOutcome {
  /** hook name that was invoked. */
  hook: string;
  /** true when a body actually ran (including Mod's default no-op). */
  invoked: boolean;
  /** true when the method exists but its bytecode body is pending (B4). */
  pending: boolean;
  /** bridged return value of the hook body. */
  returned: unknown;
  /** InvocationTargetException cause message when the body threw. */
  error: string | null;
}

/** An instantiated Java mod main class + its lifecycle surface. */
export interface ModMainHandle {
  source: ModMainSource;
  internalName: string;
  /** resolved main-class FQCN (java-shim resolveMainClass, Java L1122). */
  mainClass: string;
  /** zip entry of the main .class when a scan matched it (diagnostics). */
  mainClassEntry: string | null;
  registry: JavaClassRegistry;
  /** Class wrapper of the main class. */
  cls: JavaClass;
  /** the constructed mod main instance (backing object). */
  instance: object;
  /** Invokes one lifecycle hook (init / loadContent / packSprites / …). */
  invokeHook(hook: string): JavaHookOutcome;
}

/** Options for instantiateModMain. */
export interface InstantiateModMainOptions {
  /** registry to use; defaults to a fresh one seeded with builtins. */
  registry?: JavaClassRegistry;
  /** .class scans imported as skeletons BEFORE forName (real mod jars). */
  classScans?: ClassScan[];
}

/**
 * The JS equivalent of Java's mod classloading chain (Mods.java L1189-1204):
 * scans (skeleton classes) → Class.forName(mainClass) →
 * getDeclaredConstructor().newInstance() → (Mod) cast check.
 * Throws the reflect exceptions on failure — ClassNotFoundException when the
 * main class is neither declared nor scanned, NoSuchMethodException when the
 * no-arg <init> is missing.
 */
export function instantiateModMain(source: ModMainSource, opts: InstantiateModMainOptions = {}): ModMainHandle {
  const registry = opts.registry ?? new JavaClassRegistry();
  defineBuiltinClasses(registry);
  registry.importScans(opts.classScans ?? []);

  const mainClass = resolveMainClass(source.name, source.main);
  const mainClassEntry = (opts.classScans ?? []).find(
    (s) => s.valid && s.thisClass === mainClass.replaceAll('.', '/'),
  )?.path ?? null;

  // L1191: Class.forName(mainClass, true, loader) — initializes the class.
  const cls = JavaClass.forName(mainClass, true, null, registry);

  // L1204: mainMod = (Mod)main.getDeclaredConstructor().newInstance();
  const instance = cls.getDeclaredConstructor().newInstance();

  // L1204's implicit (Mod) cast: ClassCastException when the chain misses Mod.
  const chain = registry.classChain(mainClass);
  if (!chain.includes('mindustry.mod.Mod')) {
    throw new JavaReflectError(
      `mindustry.mod.Mod — ${mainClass} does not extend mindustry.mod.Mod (java.lang.ClassCastException)`,
    );
  }

  const internalName = source.internalName ?? source.name.toLowerCase().replaceAll(' ', '-');

  const invokeHook = (hook: string): JavaHookOutcome => {
    try {
      const method = cls.getMethod(hook);
      // Mods.java L839-844: content.setCurrentMod(mod) wraps mod.main.loadContent()
      // — the bridge prefixes content names during content hooks only.
      const wrap = hook === 'loadContent';
      const mod: JavaCurrentMod = { name: source.name, internalName };
      const returned = wrap
        ? withCurrentMod(registry, mod, () => method.invokeWithArgs(instance, []))
        : method.invokeWithArgs(instance, []);
      return { hook, invoked: true, pending: false, returned, error: null };
    } catch (e) {
      if (e instanceof JavaMethodBodyPendingError) {
        return { hook, invoked: false, pending: true, returned: null, error: null };
      }
      if (e instanceof NoSuchMethodException) {
        return { hook, invoked: false, pending: false, returned: null, error: null };
      }
      if (e instanceof InvocationTargetException) {
        const cause = e.cause;
        return {
          hook, invoked: false, pending: false, returned: null,
          error: cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause),
        };
      }
      throw e;
    }
  };

  return { source, internalName, mainClass, mainClassEntry, registry, cls, instance, invokeHook };
}

// ---------------------------------------------------------------------------
// Console probe (pattern: __modsDebug / __mindustryBundle)
// ---------------------------------------------------------------------------

/** Debug surface for the browser console / agent-browser evaluation. */
export const javaReflectDebug = {
  /** JavaClass.forName on the default (builtin-seeded) registry. */
  forName: (name: string): unknown => JavaClass.forName(name),
  /** the default registry (metaspace summary: classes/initialized/currentMod). */
  defaultRegistry: defaultJavaRegistry,
  /** instantiate a mod main class from a {name, main} pair. */
  instantiateModMain,
  /** count of registered content per ContentType in the real port loader. */
  contentCounts: (): Record<string, number> => ({
    item: content.count(ContentType.item),
    block: content.count(ContentType.block),
    liquid: content.count(ContentType.liquid),
    bullet: content.count(ContentType.bullet),
  }),
};

if (typeof globalThis !== 'undefined') {
  (globalThis as unknown as { __javaReflect?: typeof javaReflectDebug }).__javaReflect = javaReflectDebug;
}

# Mindustry Web — 1:1 Browser Port

A faithful browser port of [Mindustry](https://github.com/Anuken/Mindustry) v159.7 (Serpulo +
Erekir campaigns, all blocks/units/turrets, tech tree, campaign map, map editor, world-processors,
fog of war, mobile + desktop input), written in TypeScript on Next.js 16 + React 19. All game code
is 100% client-side and ported 1:1 from the Java original (logic, rendering order, UI layout,
fonts, bundles and sprite atlas are byte/behavior-matched where possible).

## Run locally

```bash
bun install
bunx prisma generate
bun run dev        # http://localhost:3000
```

- `?device=mobile` forces the mobile UI/input scheme (auto-detected from UA/pointer otherwise).
- `?device=desktop` forces desktop.

## Production build

```bash
bun run build      # Next.js standalone output into .next/standalone
bun run start      # serves the standalone build
```

CI (GitHub Actions) builds the standalone release on every push and uploads it as an artifact:
see the **Release Build** job in [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

## Architecture

See [GAME_ARCHITECTURE.md](GAME_ARCHITECTURE.md).

## Credits

- Original game by Anuken (Anuke Dewd) — GPL-3.0. This port is for research/educational use.
- Java reference: Mindustry v159.7 + Arc engine (commit 208a754044).

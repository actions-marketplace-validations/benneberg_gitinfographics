# Contributing

Thanks for helping! The most valuable contribution is a README that produces a bad infographic: open a ["bad output" issue](https://github.com/benneberg/gitinfographics/issues/new/choose) with a link.

## Setup

```bash
npm ci
npm run dev     # studio at http://localhost:3000
npm test        # unit, golden-file and security tests
npm run lint    # type check
```

## Where things live

- `packages/parser`, `packages/analyzer`, `packages/renderer`: the engine (the single source of truth).
- `packages/cli`: the command-line tool (bundled with esbuild).
- `src/`: the React studio. It imports the engine from the packages.
- `test/`: golden snapshots, fixtures and security tests.
- `brand/`: logo sources and exports. Edit `scripts/build-brand.mjs` and run `npm run brand`; do not edit the generated files by hand.

## Changing rendering on purpose

Golden snapshots in `test/__snapshots__` make output changes visible. If a change is intended, run `npx vitest run -u`, review the SVG diffs and include them in the pull request.

## Before opening a PR

`npm run lint && npm test && npm run build && npm run build:packages && npm run verify:packages && npm run smoke`

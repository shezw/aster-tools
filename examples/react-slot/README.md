# react-slot

Built with **Aster Web Tools** (`@asteros/plugin-react + @asteros/optimizer`).

## Quick Start (pnpm)

```bash
# Install dependencies
pnpm install

# Inspect static SLOT coverage & CSS embedded diagnostics
pnpm inspect

# Build optimized offline Aster bundle (dist/index.html + dist/app.js)
pnpm build
```

## What This Template Optimizes
- Compiles source templates/JSX ahead-of-time into binary `.astb` blueprints consumed directly by Aster C `globalThis.aster.slot` runtime (zero DOM wrappers on hot paths).
- Runs `@asteros/optimizer` JS `-O2` static optimization and CSS minification/diagnostics on the final bundle.

# vanilla-js-css

Built with **Aster Web Tools** (`@asteros/optimizer`).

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
- Bundles pure TypeScript/JS + CSS with zero framework runtime overhead.
- Runs `@asteros/optimizer` JS `-O2` closed-world small-function inlining, `hasOwnProperty` -> `Object.hasOwn`, constant folding, CSS dead-rule pruning, and embedded MCU CSS diagnostics.

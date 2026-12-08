# vanilla

Built with **Aster Web Tools** (`@asteros/optimizer`).

## Quick Start (pnpm)

```bash
# Install dependencies
pnpm install

# Inspect build coverage & embedded CSS diagnostics
pnpm inspect

# Build optimized offline Aster bundle (dist/index.html + dist/app.js)
pnpm build
```

## How It Works
- Bundles pure TypeScript/JS + CSS with zero framework runtime overhead.
- Runs `@asteros/optimizer` JS `-O2` closed-world small-function inlining, `hasOwnProperty` -> `Object.hasOwn`, constant folding, CSS dead-rule pruning, and embedded MCU CSS diagnostics.

# vue

Built with **Aster Web Tools** (`@asteros/plugin-vue + @asteros/optimizer`).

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
- Write standard Vue 3 SFC code with zero Aster-specific APIs.
- At build time, `@asteros/plugin-vue` automatically compiles templates/JSX into Aster `.astb` blueprints and runs `@asteros/optimizer` over the final bundle.

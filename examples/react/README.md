# react

Built with **Aster Web Tools** (`@asteros/plugin-react + @asteros/optimizer`).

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
- Write standard React TSX code with zero Aster-specific APIs.
- At build time, `@asteros/plugin-react` automatically compiles templates/JSX into Aster `.astb` blueprints and runs `@asteros/optimizer` over the final bundle.

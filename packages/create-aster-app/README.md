# `create-aster-app`

Official project scaffold and `aster` build/inspect CLI for **Aster** embedded Web apps — supporting standard **Vue 3**, **React**, **Vanilla JS/CSS**, and Aster-native **Kernel SLOT ABI** apps, compatible with **npm**, **pnpm**, and **bun**.

## Create a New Project

```bash
# npm
npm create aster-app my-app -- --template vue
npm create aster-app my-app -- --template react
npm create aster-app my-app -- --template vanilla
npm create aster-app my-app -- --template slot

# pnpm
pnpm create aster-app my-app --template vue
pnpm create aster-app my-app --template react
pnpm create aster-app my-app --template vanilla
pnpm create aster-app my-app --template slot

# bun
bun create aster-app my-app --template vue
bun create aster-app my-app --template react
bun create aster-app my-app --template vanilla
bun create aster-app my-app --template slot
```

- `vue` / `react`: Write standard Vue 3 SFC or React TSX; `@asteros/plugin-vue` / `@asteros/plugin-react` optimize and compile templates automatically at build time.
- `vanilla`: Pure JS/TS + CSS optimized by `@asteros/optimizer`.
- `slot`: Direct Aster **Kernel SLOT ABI v1** usage (`BlueprintBuilder`, `createSlotRuntime`, `syncList`, `flush`) with zero framework overhead.

## `aster` CLI Commands

```bash
# Analyze SLOT ABI coverage, bailouts, and embedded CSS diagnostics
aster inspect

# Build optimized offline bundle (dist/index.html + dist/app.js)
aster build

# Build with unused CSS pruning or without optimization
aster build --prune-css
aster build --no-minify --no-optimize
```

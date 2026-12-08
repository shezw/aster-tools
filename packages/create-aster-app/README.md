# `create-aster-app`

Official project scaffold and `aster` build/inspect CLI for **Aster** embedded Web apps — supporting **Vue 3**, **React**, and **Vanilla JS/CSS**, compatible with **npm**, **pnpm**, and **bun**.

## Create a New Project

```bash
# npm
npm create aster-app my-app -- --template vue
npm create aster-app my-app -- --template react
npm create aster-app my-app -- --template vanilla

# pnpm
pnpm create aster-app my-app --template vue
pnpm create aster-app my-app --template react
pnpm create aster-app my-app --template vanilla

# bun
bun create aster-app my-app --template vue
bun create aster-app my-app --template react
bun create aster-app my-app --template vanilla
```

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

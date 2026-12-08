# aster-tools

English | [简体中文](README.zh-CN.md)

Official Web optimization toolchain, compiler plugins, and project scaffolds for **[Aster](https://github.com/shezw/Aster)** embedded Web apps (Vue 3, React, and Vanilla JS/CSS). Published to the npm Registry and compatible with **npm**, **pnpm**, and **bun**.

## Quick Start

```bash
# Standard Vue 3 (automatically compiled & optimized by @asteros/plugin-vue)
npm create aster-app my-vue-app -- --template vue
pnpm create aster-app my-vue-app --template vue
bun create aster-app my-vue-app --template vue

# Standard React TSX (automatically compiled & optimized by @asteros/plugin-react)
pnpm create aster-app my-react-app --template react

# Vanilla JS/TS + CSS (JS -O2 static optimizer + CSS pruner/diagnostics)
pnpm create aster-app my-vanilla-app --template vanilla

# Aster Kernel SLOT ABI v1 (direct BlueprintBuilder + createSlotRuntime, zero framework)
pnpm create aster-app my-slot-app --template slot
```

Then inside the created project:

```bash
pnpm install
pnpm inspect   # SLOT coverage, bailouts, and embedded CSS MCU diagnostics
pnpm build     # Outputs optimized dist/index.html + dist/app.js
```

## Packages

| Package | Directory | Purpose |
| --- | --- | --- |
| [`@asteros/kernel-abi`](packages/kernel-abi/README.md) | `packages/kernel-abi` | Aster Kernel SLOT ABI v1 constants, TypeScript definitions, and `.astb` binary codec. |
| [`@asteros/compiler-core`](packages/compiler-core/README.md) | `packages/compiler-core` | Framework-agnostic SLOT IR, `.astb` blueprint builder, diagnostics, and zero-wrapper commit runtime. |
| [`@asteros/optimizer`](packages/optimizer/README.md) | `packages/optimizer` | Closed-world JS `-O2` static optimizer (`Object.hasOwn`, small-function inlining, folding) + CSS minifier/pruner/MCU diagnostics + `esbuild`/`Vite` plugins + `aster-opt` CLI. |
| [`@asteros/plugin-vue`](packages/plugin-vue/README.md) | `packages/plugin-vue` | Vue 3 SFC -> SLOT ABI v1 compiler & fine-grained runtime (`esbuild` / `Vite` / `Bun`). |
| [`@asteros/plugin-react`](packages/plugin-react/README.md) | `packages/plugin-react` | React TSX/JSX -> SLOT ABI v1 compiler & zero-VDOM hook runtime (`esbuild` / `Vite` / `Bun`). |
| [`create-aster-app`](packages/create-aster-app/README.md) | `packages/create-aster-app` | `npm`/`pnpm`/`bun` project scaffold (`vue` / `react` / `vanilla`) and `aster` CLI (`build` / `inspect`). |

## Samples

Every scaffold template and integration mode has a verified runnable sample under `examples/`:

- [`examples/vue`](examples/vue/README.md) — Standard Vue 3 SFC app; `@asteros/plugin-vue` compiles templates automatically at build time.
- [`examples/react`](examples/react/README.md) — Standard React TSX app; `@asteros/plugin-react` compiles JSX automatically at build time.
- [`examples/vanilla`](examples/vanilla/README.md) — Pure TS/JS + CSS optimized with `@asteros/optimizer` (including unused CSS pruning).
- [`examples/vite-plugin`](examples/vite-plugin/README.md) — Drop-in `@asteros/plugin-vue` + `@asteros/optimizer` inside an existing Vite project.
- [`examples/slot-abi`](examples/slot-abi/README.md) — Explicit Aster **Kernel SLOT ABI v1** sample using `@asteros/kernel-abi` + `@asteros/compiler-core` (`BlueprintBuilder`, `createSlotRuntime`, `syncList`, `flush`) directly.
- [`examples/aster-css`](examples/aster-css/README.md) — Aster **`--aster-*` Policy CSS** sample demonstrating `--aster-xscroll`, `--aster-element: card|static`, `--aster-layer: force|none`, `--aster-container: boundary`, `--aster-scroll-trailing`, and `--aster-scroll-effect`.

## Development & Release (npm OIDC Trusted Publishing)

```bash
pnpm install
pnpm test              # Unit + E2E scaffold/build/inspect tests for vue, react, vanilla
pnpm run build:examples
pnpm run pack:check    # Audits packed tarballs for zero workspace:* leaks & OIDC metadata
```

### Publishing with npm Trusted Publishing (OIDC)

1. **One-time initial bootstrap (`0.1.0`)** — npm requires a package to exist before Trusted Publishers can be bound:
   ```bash
   npm login
   pnpm run publish:bootstrap
   ```
2. **Bind Trusted Publisher on npmjs.com** — For each of the 6 packages (`@asteros/kernel-abi`, `@asteros/compiler-core`, `@asteros/optimizer`, `@asteros/plugin-vue`, `@asteros/plugin-react`, `create-aster-app`), open **Package Settings → Trusted Publishers → GitHub Actions**:
   - Organization / user: `shezw`
   - Repository: `aster-tools`
   - Workflow filename: `release.yml`
3. **Future releases (zero `NPM_TOKEN`)**:
   ```bash
   pnpm run bump 0.1.1
   git commit -am "chore(release): v0.1.1"
   git tag v0.1.1 && git push origin main --tags
   ```
   Publish the GitHub Release for `v0.1.1` (or trigger `Release to npm (OIDC Trusted Publishing)` via Actions `workflow_dispatch`), and GitHub Actions automatically verifies and publishes all updated packages with `--provenance`.

## License

[BSD-3-Clause](LICENSE)

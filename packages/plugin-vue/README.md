# `@asteros/plugin-vue`

Compile Vue 3 Single-File Components (`.vue`) directly to **Aster Kernel SLOT ABI v1** (`.astb` binary blueprints + fine-grained reactivity effects with zero DOM wrappers on hot paths). Works with `esbuild`, `Vite`, and `Bun`.

## Install

```bash
pnpm add vue @asteros/plugin-vue @asteros/compiler-core @asteros/kernel-abi
```

## esbuild

```js
import { build } from 'esbuild';
import { asterVueSlotPlugin } from '@asteros/plugin-vue';

await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'iife',
  outfile: 'dist/app.js',
  plugins: [asterVueSlotPlugin()],
});
```

## Vite

```js
import { defineConfig } from 'vite';
import { asterVueVitePlugin } from '@asteros/plugin-vue';

export default defineConfig({
  plugins: [asterVueVitePlugin()],
});
```

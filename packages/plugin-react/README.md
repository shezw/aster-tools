# `@asteros/plugin-react`

Compile React `.tsx`/`.jsx` components directly to **Aster Kernel SLOT ABI v1** (`.astb` SlotBlocks + zero-VDOM hook runtime). Works with `esbuild`, `Vite`, and `Bun`.

## Install

```bash
pnpm add @asteros/plugin-react @asteros/compiler-core @asteros/kernel-abi
```

## esbuild

```js
import { build } from 'esbuild';
import { asterReactSlotPlugin } from '@asteros/plugin-react';

await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  format: 'iife',
  outfile: 'dist/app.js',
  plugins: [asterReactSlotPlugin()],
});
```

## Vite

```js
import { defineConfig } from 'vite';
import { asterReactVitePlugin } from '@asteros/plugin-react';

export default defineConfig({
  plugins: [asterReactVitePlugin()],
});
```

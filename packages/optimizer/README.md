# `@asteros/optimizer`

Offline JS `-O2/-Os` closed-world static optimizer and CSS minifier / conservative dead-rule pruner / embedded MCU diagnostics for Aster Web apps.

## Features

- **JS `-O2` Optimizer (`optimizeJs`)**: Closed-world small-function inlining, static `Object.prototype.hasOwnProperty` -> `Object.hasOwn` lowering, post-inline constant folding, dead-branch elimination, and `esbuild` syntax/whitespace minification.
- **CSS Optimizer (`optimizeCss` / `diagnoseCss`)**: Minification via `esbuild`, optional conservative top-level unused selector pruning against HTML/JS tokens, and embedded performance warnings (`@import`, remote `url(http...)`, `backdrop-filter`, oversized `box-shadow` blur, `filter: blur()`).
- **Bundler Plugins**: `asterOptimizerEsbuildPlugin()` and `asterOptimizerVitePlugin()`.
- **Standalone CLI (`aster-opt`)**: Optimize standalone JS/CSS files or an entire built `dist/` bundle.

## CLI Usage

```bash
npx aster-opt js dist/app.js dist/app.opt.js --stats
npx aster-opt css src/styles.css dist/styles.min.css --prune index.html dist/app.js --stats
npx aster-opt bundle dist --prune-css --stats
```

## Programmatic / Vite Usage

```js
import { defineConfig } from 'vite';
import { asterOptimizerVitePlugin } from '@asteros/optimizer';

export default defineConfig({
  plugins: [asterOptimizerVitePlugin({ pruneUnusedCss: true })],
});
```

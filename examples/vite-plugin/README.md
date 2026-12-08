# Vite Existing-Project Integration Sample

Demonstrates adding `@asteros/plugin-vue` (Vue 3 SFC -> Aster SLOT ABI v1) and `@asteros/optimizer` (JS `-O2` + CSS unused-selector pruning & minification) to an existing Vite project without migrating away from Vite.

For React projects, swap `asterVueVitePlugin()` for `asterReactVitePlugin()` from `@asteros/plugin-react`.

```bash
pnpm install
pnpm build
```

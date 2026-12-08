import { defineConfig } from 'vite';
import { asterVueVitePlugin } from '@asteros/plugin-vue';
import { asterOptimizerVitePlugin } from '@asteros/optimizer';

export default defineConfig({
  plugins: [
    asterVueVitePlugin(),
    asterOptimizerVitePlugin({
      pruneUnusedCss: true,
      onJsStats(file, s) {
        console.log(`[vite:aster-opt] ${file}: ${s.bytesBefore} B -> ${s.bytesAfter} B (inlined=${s.inlined})`);
      },
      onCssStats(file, s, warnings) {
        console.log(`[vite:aster-opt] ${file}: ${s.bytesBefore} B -> ${s.bytesAfter} B (pruned=${s.prunedSelectors}, warnings=${warnings.length})`);
      },
    }),
  ],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
  },
});

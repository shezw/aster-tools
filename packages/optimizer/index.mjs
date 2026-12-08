/* Aster | @asteros/optimizer | Public API + esbuild & Vite Plugins */
import { optimizeJs } from './js-opt.mjs';
import { optimizeCss, diagnoseCss, collectUsedTokens } from './css-opt.mjs';

export { optimizeJs, optimizeCss, diagnoseCss, collectUsedTokens };

/**
 * Optimize an in-memory { js, css, html } Aster app bundle in one pass.
 */
export function optimizeBundle({ js = '', css = '', html = '' }, options = {}) {
  const jsRes = js ? optimizeJs(js, options.js) : { code: '', stats: null };
  const cssOpts = {
    ...(options.css || {}),
    ...(options.pruneUnusedCss ? { pruneUnused: true, contentSources: [html, jsRes.code || js] } : {}),
  };
  const cssRes = css ? optimizeCss(css, cssOpts) : { code: '', warnings: [], stats: null };
  return {
    js: jsRes.code,
    css: cssRes.code,
    jsStats: jsRes.stats,
    cssStats: cssRes.stats,
    cssWarnings: cssRes.warnings,
  };
}

/**
 * esbuild plugin that runs @asteros/optimizer over emitted JS/CSS outputFiles
 * (requires esbuild `write: false` or `onEnd` post-processing).
 */
export function asterOptimizerEsbuildPlugin(options = {}) {
  return {
    name: 'aster-optimizer',
    setup(builder) {
      builder.onEnd((result) => {
        if (!result.outputFiles || result.errors?.length) return;
        const jsTexts = [];
        for (const f of result.outputFiles) {
          if (f.path.endsWith('.js') || f.path.endsWith('.mjs')) {
            const out = optimizeJs(f.text, { filename: f.path, ...(options.js || {}) });
            const buf = Buffer.from(out.code, 'utf8');
            f.contents = new Uint8Array(buf);
            jsTexts.push(out.code);
            if (options.onJsStats) options.onJsStats(f.path, out.stats);
          }
        }
        for (const f of result.outputFiles) {
          if (f.path.endsWith('.css')) {
            const out = optimizeCss(f.text, {
              filename: f.path,
              ...(options.css || {}),
              ...(options.pruneUnusedCss ? { pruneUnused: true, contentSources: [...(options.extraContent || []), ...jsTexts] } : {}),
            });
            const buf = Buffer.from(out.code, 'utf8');
            f.contents = new Uint8Array(buf);
            if (options.onCssStats) options.onCssStats(f.path, out.stats, out.warnings);
          }
        }
      });
    },
  };
}

/**
 * Vite plugin that optimizes emitted JS chunks and CSS assets during `generateBundle`.
 */
export function asterOptimizerVitePlugin(options = {}) {
  return {
    name: 'aster-optimizer-vite',
    apply: 'build',
    generateBundle(_outputOptions, bundle) {
      const contentSources = [];
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk' && typeof item.code === 'string') {
          const out = optimizeJs(item.code, { filename: item.fileName, ...(options.js || {}) });
          item.code = out.code;
          contentSources.push(out.code);
          if (options.onJsStats) options.onJsStats(item.fileName, out.stats);
        } else if (item.type === 'asset' && item.fileName.endsWith('.html') && typeof item.source === 'string') {
          contentSources.push(item.source);
        }
      }
      for (const item of Object.values(bundle)) {
        if (item.type === 'asset' && item.fileName.endsWith('.css')) {
          const raw = typeof item.source === 'string' ? item.source : Buffer.from(item.source).toString('utf8');
          const out = optimizeCss(raw, {
            filename: item.fileName,
            ...(options.css || {}),
            ...(options.pruneUnusedCss ? { pruneUnused: true, contentSources } : {}),
          });
          item.source = out.code;
          if (options.onCssStats) options.onCssStats(item.fileName, out.stats, out.warnings);
        }
      }
    },
  };
}

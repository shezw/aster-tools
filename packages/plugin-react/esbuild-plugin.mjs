// Aster @asteros/plugin-react — esbuild / Vite / Bun Plugin for React TSX/JSX -> Kernel SLOT ABI v1
import { readFile } from 'node:fs/promises';
import { dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CompilerReport } from '@asteros/compiler-core';
import { compileJsxToSlot } from './compile-jsx.mjs';

const RUNTIME_PATH = fileURLToPath(new URL('./runtime-react.mjs', import.meta.url));

export function createReactSlotCompiler(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const report = options.report ?? new CompilerReport();

  async function transformFile(filePath) {
    const source = await readFile(filePath, 'utf8');
    const rel = relative(rootDir, filePath);
    const warnings = report.scanReadbackRisks(rel, source);
    const res = compileJsxToSlot(source, rel);
    res.stats.warnings = warnings;
    if (res.transformed) report.addFile(res.stats);
    const loader = filePath.endsWith('.tsx') ? 'ts' : 'js';
    return { code: res.code, loader };
  }

  return { transformFile, report };
}

/**
 * esbuild / Bun plugin
 */
export function asterReactSlotPlugin(options = {}) {
  const compiler = createReactSlotCompiler(options);
  return {
    name: 'aster-react-slot',
    setup(builder) {
      // Redirect react / react-dom / react-dom/client and @asteros/plugin-react/runtime to the zero-VDOM SLOT hook runtime
      builder.onResolve({ filter: /^(react|react-dom|react-dom\/client|react\/jsx-runtime|@asteros\/plugin-react\/runtime)$/ }, () => ({
        path: RUNTIME_PATH,
      }));

      builder.onLoad({ filter: /\.(tsx|jsx)$/, namespace: 'file' }, async ({ path }) => {
        const res = await compiler.transformFile(path);
        return { contents: res.code, loader: res.loader, resolveDir: dirname(path) };
      });

      if (options.onReport) {
        builder.onEnd(() => {
          options.onReport(compiler.report);
        });
      }
    },
  };
}

/**
 * Vite plugin
 */
export function asterReactVitePlugin(options = {}) {
  const compiler = createReactSlotCompiler(options);
  return {
    name: 'aster-react-slot-vite',
    enforce: 'pre',
    resolveId(id) {
      if (id === 'react' || id === 'react-dom' || id === 'react-dom/client' ||
          id === 'react/jsx-runtime' || id === '@asteros/plugin-react/runtime') {
        return RUNTIME_PATH;
      }
      return null;
    },
    async transform(_code, id) {
      if (id.endsWith('.tsx') || id.endsWith('.jsx')) {
        const res = await compiler.transformFile(id);
        return { code: res.code, map: null };
      }
      return null;
    },
  };
}

// Aster @asteros/plugin-vue — esbuild / Vite / Bun Plugin for Vue 3 SFC -> Kernel SLOT ABI v1
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, relative, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { CompilerReport } from '@asteros/compiler-core';
import { compileVueTemplateToSlot } from './compile-template.mjs';

const VUE_RUNTIME_PATH = fileURLToPath(new URL('./runtime-vue.mjs', import.meta.url));

function loadVueCompilers(rootDir) {
  const pkgReq = createRequire(import.meta.url);
  let appReq = null;
  try {
    appReq = createRequire(join(rootDir, 'package.json'));
  } catch {}
  const load = (id) => {
    if (appReq) {
      try { return appReq(id); } catch {}
    }
    return pkgReq(id);
  };
  return {
    sfc: load('@vue/compiler-sfc'),
    dom: load('@vue/compiler-dom'),
  };
}

export function createVueSlotCompiler(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const report = options.report ?? new CompilerReport();
  const { sfc: { parse, compileScript, compileStyle, compileTemplate }, dom: compilerDom } = loadVueCompilers(rootDir);

  async function loadDescriptor(filePath) {
    const source = await readFile(filePath, 'utf8');
    const { descriptor, errors } = parse(source, { filename: filePath });
    if (errors.length) throw new Error(errors.join('\n'));
    const rel = relative(rootDir, filePath);
    const id = 'data-v-' + createHash('sha256').update(rel).digest('hex').slice(0, 8);
    return { descriptor, source, id, rel };
  }

  async function transformSfc(filePath) {
    const { descriptor, source, id, rel } = await loadDescriptor(filePath);
    const scoped = descriptor.styles.some((s) => s.scoped);
    const warnings = report.scanReadbackRisks(rel, source);

    const script = descriptor.script || descriptor.scriptSetup
      ? compileScript(descriptor, {
          id,
          genDefaultAs: '__sfc__',
          inlineTemplate: false,
        })
      : { content: 'const __sfc__ = {};', bindings: {} };

    const styleImport = descriptor.styles.length ? `import ${JSON.stringify('aster-sfc-css:' + filePath)};` : '';
    const scopeLine = scoped ? `__sfc__.__scopeId = ${JSON.stringify(id)};` : '';

    if (!descriptor.template) {
      return {
        code: [script.content, styleImport, scopeLine, 'export default __sfc__;'].join('\n'),
        loader: 'ts',
      };
    }

    const templateAst = compilerDom.baseParse(descriptor.template.content, {
      isNativeTag: () => true,
    });
    const compiled = compileVueTemplateToSlot(templateAst, script.bindings || {}, rel);
    compiled.stats.warnings = warnings;
    report.addFile(compiled.stats);

    if (compiled.bailedOut) {
      // Automatic fallback to standard Vue template compilation
      const fallback = compileTemplate({
        source: descriptor.template.content,
        filename: filePath,
        id,
        scoped,
        compilerOptions: { hoistStatic: true, bindingMetadata: script.bindings },
      });
      if (fallback.errors.length) throw new Error(fallback.errors.join('\n'));
      return {
        code: [
          script.content,
          fallback.code,
          '__sfc__.render = render;',
          styleImport,
          scopeLine,
          'export default __sfc__;',
        ].join('\n'),
        loader: 'ts',
      };
    }

    const runtimeImport = `import { getSharedSlotRuntime as __getSlotRt, createScope as __createScope, mountEscapeComponent as __mountEscape, wrapSlotSfc as __wrapSlotSfc, unref as __u } from '@asteros/plugin-vue/runtime';`;
    const code = [
      runtimeImport,
      script.content,
      compiled.code,
      styleImport,
      scopeLine,
      'export default __wrapSlotSfc(__sfc__, __mountSlot);',
    ].join('\n');

    return { code, loader: 'ts' };
  }

  async function transformStyle(filePath) {
    const { descriptor, id } = await loadDescriptor(filePath);
    const sections = descriptor.styles.map((style) => {
      const compiled = compileStyle({ filename: filePath, source: style.content, id, scoped: style.scoped });
      if (compiled.errors.length) throw new Error(compiled.errors.join('\n'));
      return compiled.code;
    });
    return sections.join('\n');
  }

  return { transformSfc, transformStyle, report };
}

/**
 * esbuild / Bun plugin
 */
export function asterVueSlotPlugin(options = {}) {
  const compiler = createVueSlotCompiler(options);
  return {
    name: 'aster-vue-slot',
    setup(builder) {
      builder.onResolve({ filter: /^@asteros\/plugin-vue\/runtime$/ }, () => ({
        path: VUE_RUNTIME_PATH,
      }));
      builder.onLoad({ filter: /\.vue$/, namespace: 'file' }, async ({ path }) => {
        const res = await compiler.transformSfc(path);
        return { contents: res.code, loader: res.loader, resolveDir: dirname(path) };
      });
      builder.onResolve({ filter: /^aster-sfc-css:/ }, ({ path }) => ({
        path: path.slice('aster-sfc-css:'.length),
        namespace: 'aster-sfc-css',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'aster-sfc-css' }, async ({ path }) => {
        const css = await compiler.transformStyle(path);
        return { contents: css, loader: 'css', resolveDir: dirname(path), watchFiles: [path] };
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
export function asterVueVitePlugin(options = {}) {
  const compiler = createVueSlotCompiler(options);
  const CSS_PREFIX = 'aster-sfc-css:';
  const RESOLVED_PREFIX = '\0aster-sfc-css:';
  return {
    name: 'aster-vue-slot-vite',
    enforce: 'pre',
    report: compiler.report,
    resolveId(id) {
      if (id === '@asteros/plugin-vue/runtime') {
        return VUE_RUNTIME_PATH;
      }
      if (id.startsWith(CSS_PREFIX)) {
        return RESOLVED_PREFIX + id.slice(CSS_PREFIX.length) + '.css';
      }
      return null;
    },
    async load(id) {
      if (id.startsWith(RESOLVED_PREFIX)) {
        const sfcPath = id.slice(RESOLVED_PREFIX.length, -4);
        return await compiler.transformStyle(sfcPath);
      }
      return null;
    },
    async transform(_code, id) {
      const cleanId = id.split('?', 1)[0];
      if (cleanId.endsWith('.vue')) {
        const res = await compiler.transformSfc(cleanId);
        // Vite only runs its built-in TS stripper on .ts/.tsx IDs, so transpile
        // <script lang="ts"> output to plain ESM JS before handing off to Rollup.
        const out = ts.transpileModule(res.code, {
          fileName: cleanId + '.ts',
          compilerOptions: {
            target: ts.ScriptTarget.ES2020,
            module: ts.ModuleKind.ESNext,
            verbatimModuleSyntax: false,
          },
        });
        return { code: out.outputText, map: null };
      }
      return null;
    },
  };
}

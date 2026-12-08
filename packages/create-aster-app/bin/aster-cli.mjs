#!/usr/bin/env node
// Aster CLI (`aster build` / `aster inspect`) — npm, pnpm & bun compatible
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile, stat } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { CompilerReport } from '@asteros/compiler-core';
import { optimizeJs, optimizeCss, diagnoseCss } from '@asteros/optimizer';
import { asterVueSlotPlugin, createVueSlotCompiler } from '@asteros/plugin-vue';
import { asterReactSlotPlugin, createReactSlotCompiler } from '@asteros/plugin-react';

const BINARY_EXTS = new Set(['.pbt', '.cssb', '.jsb', '.astbc', '.astb', '.astf']);

function findAccelDriver(cwd) {
  const candidates = [
    process.env.ASTER_ACCEL_SCRIPT,
    resolve(cwd, '../Aster/tools/aster_accel.py'),
    resolve(cwd, '../../Aster/tools/aster_accel.py'),
    resolve(dirname(fileURLToPath(import.meta.url)), '../../../../Aster/tools/aster_accel.py'),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || null;
}

function runAccelDriver(cwd, accelArgs) {
  const driver = findAccelDriver(cwd);
  if (!driver) {
    throw new Error('aster_accel.py not found (set ASTER_ACCEL_SCRIPT or run inside an Aster workspace)');
  }
  execFileSync('python3', [driver, ...accelArgs], { stdio: 'inherit' });
}

async function loadConfig(cwd, configPath) {
  const p = resolve(cwd, configPath || 'aster.config.mjs');
  try {
    const mod = await import(pathToFileURL(p).href);
    return mod.default || mod;
  } catch {
    return null;
  }
}

async function walkSourceFiles(dir, out = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) await walkSourceFiles(full, out);
    else if (/\.(vue|tsx|jsx|css)$/.test(e.name)) out.push(full);
  }
  return out;
}

export async function runInspect(cwd, targetArg, { json = false, binary = false, toolsDir } = {}) {
  const target = resolve(cwd, targetArg || '.');
  const st = await stat(target);
  if (binary || (st.isFile() && BINARY_EXTS.has(extname(target).toLowerCase()))) {
    const accelArgs = ['inspect', target];
    if (toolsDir) accelArgs.push('--tools-dir', toolsDir);
    runAccelDriver(cwd, accelArgs);
    return null;
  }
  const files = st.isDirectory() ? await walkSourceFiles(target) : [target];
  const report = new CompilerReport();
  const vueFiles = files.filter((f) => f.endsWith('.vue'));
  const reactFiles = files.filter((f) => /\.(tsx|jsx)$/.test(f));
  const cssFiles = files.filter((f) => f.endsWith('.css'));

  if (vueFiles.length > 0) {
    const vc = createVueSlotCompiler({ rootDir: cwd, report });
    for (const f of vueFiles) await vc.transformSfc(f);
  }
  if (reactFiles.length > 0) {
    const rc = createReactSlotCompiler({ rootDir: cwd, report });
    for (const f of reactFiles) await rc.transformFile(f);
  }

  const cssWarnings = [];
  for (const f of cssFiles) {
    const src = await readFile(f, 'utf8');
    cssWarnings.push(...diagnoseCss(src, basename(f)));
  }

  if (json) {
    console.log(JSON.stringify({ ...report.summary(), cssWarnings }, null, 2));
  } else {
    if (vueFiles.length > 0 || reactFiles.length > 0) {
      console.log(report.formatText());
    }
    if (cssWarnings.length > 0) {
      console.log(`\nCSS Diagnostics (${cssWarnings.length}):`);
      for (const w of cssWarnings) {
        console.log(`  [WARN] ${w.file}:${w.line} (${w.code}): ${w.message}`);
      }
    } else if (cssFiles.length > 0) {
      console.log(`CSS Diagnostics: 0 warnings across ${cssFiles.length} file(s).`);
    }
  }
  return { report, cssWarnings };
}

export async function runBuild(cwd, flags = {}) {
  const cfg = (await loadConfig(cwd, flags.config)) || {};
  const framework = flags.framework || cfg.framework || 'vue';
  if (!['vue', 'react', 'vanilla', 'slot'].includes(framework)) {
    throw new Error(`Unsupported framework "${framework}". Use "vue", "react", "vanilla", or "slot".`);
  }
  const defaultEntry = framework === 'react' ? 'src/main.tsx' : 'src/main.ts';
  const entry = resolve(cwd, flags.entry || cfg.entry || defaultEntry);
  const htmlPath = resolve(cwd, flags.html || cfg.html || 'index.html');
  const outDir = resolve(cwd, flags.outDir || cfg.outDir || 'dist');
  const minify = flags.noMinify ? false : (cfg.minify ?? true);
  const optimize = flags.noOptimize ? false : (flags.optimize ?? cfg.optimize ?? true);
  const pruneCss = flags.pruneCss ?? cfg.pruneCss ?? false;

  let finalReport = null;
  const plugins = [];
  if (framework === 'vue') {
    plugins.push(asterVueSlotPlugin({ rootDir: cwd, onReport: (r) => { finalReport = r; } }));
  } else if (framework === 'react') {
    plugins.push(asterReactSlotPlugin({ rootDir: cwd, onReport: (r) => { finalReport = r; } }));
  }

  const define = {
    'process.env.NODE_ENV': '"production"',
    ...(framework === 'vue'
      ? {
          __VUE_OPTIONS_API__: 'false',
          __VUE_PROD_DEVTOOLS__: 'false',
          __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
        }
      : {}),
  };

  const res = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    minify,
    write: false,
    outfile: join(outDir, 'app.js'),
    assetNames: '[name]-[hash]',
    loader: { '.png': 'file', '.jpg': 'file', '.jpeg': 'file', '.webp': 'file', '.ttf': 'file', '.otf': 'file' },
    define,
    plugins,
  });

  await mkdir(outDir, { recursive: true });
  const jsFile = res.outputFiles.find((f) => f.path.endsWith('/app.js') || f.path.endsWith('\\app.js'));
  const cssFile = res.outputFiles.find((f) => f.path.endsWith('/app.css') || f.path.endsWith('\\app.css'));
  for (const f of res.outputFiles) {
    if (f === jsFile || f === cssFile) continue;
    await writeFile(join(outDir, basename(f.path)), f.contents);
  }

  const htmlTpl = await readFile(htmlPath, 'utf8');
  let jsCode = jsFile.text;
  let cssCode = cssFile?.text ?? '';
  let jsOptStats = null;
  let cssOptStats = null;
  let cssWarnings = [];

  if (optimize) {
    const jsOpt = optimizeJs(jsCode, { filename: 'app.js', target: 'es2022' });
    jsCode = jsOpt.code;
    jsOptStats = jsOpt.stats;
    if (cssCode) {
      const cssOpt = optimizeCss(cssCode, {
        filename: 'app.css',
        minify,
        pruneUnused: pruneCss,
        contentSources: pruneCss ? [htmlTpl, jsCode] : [],
      });
      cssCode = cssOpt.code;
      cssOptStats = cssOpt.stats;
      cssWarnings = cssOpt.warnings;
    }
  }

  await writeFile(join(outDir, 'app.js'), jsCode, 'utf8');
  const htmlOut = htmlTpl.includes('<!-- app-css -->')
    ? htmlTpl.replace('<!-- app-css -->', () => (cssCode ? `<style>${cssCode}</style>` : ''))
    : htmlTpl;
  await writeFile(join(outDir, 'index.html'), htmlOut, 'utf8');

  const jsBytes = Buffer.byteLength(jsCode, 'utf8');
  const cssBytes = Buffer.byteLength(cssCode, 'utf8');

  if (flags.json) {
    console.log(JSON.stringify({
      framework,
      outDir,
      jsBytes,
      cssBytes,
      report: finalReport ? finalReport.summary() : null,
      jsOpt: jsOptStats,
      cssOpt: cssOptStats,
      cssWarnings,
    }, null, 2));
  } else {
    if (finalReport) console.log(finalReport.formatText());
    if (jsOptStats) {
      console.log(`[aster-opt:js] ${jsOptStats.bytesBefore} B -> ${jsOptStats.bytesAfter} B | inlined=${jsOptStats.inlined} hasOwn=${jsOptStats.hasOwnAlias + jsOptStats.hasOwnMethod}`);
    }
    if (cssOptStats) {
      console.log(`[aster-opt:css] ${cssOptStats.bytesBefore} B -> ${cssOptStats.bytesAfter} B | pruned=${cssOptStats.prunedSelectors} warnings=${cssOptStats.warningCount}`);
    }
    for (const w of cssWarnings) {
      console.warn(`[aster-opt:css] ${w.file}:${w.line} (${w.code}): ${w.message}`);
    }
    const modeTag = framework === 'vanilla'
      ? 'vanilla-opt'
      : framework === 'slot'
        ? 'slot-abi'
        : framework;
    console.log(`\nBuilt [${modeTag}] -> ${outDir} (app.js: ${(jsBytes / 1024).toFixed(1)} KB, css: ${(cssBytes / 1024).toFixed(1)} KB)`);
  }

  if (flags.accel || flags.astp || flags.astbc) {
    const accelArgs = ['build', outDir];
    if (flags.arch) accelArgs.push('--arch', flags.arch);
    if (flags.toolsDir) accelArgs.push('--tools-dir', flags.toolsDir);
    if (flags.astbc) accelArgs.push('--astbc');
    if (flags.astp) accelArgs.push('--astp', resolve(cwd, flags.astp));
    runAccelDriver(cwd, accelArgs);
  }

  return { outDir, jsBytes, cssBytes, report: finalReport, jsOptStats, cssOptStats, cssWarnings };
}

function usage() {
  console.log(`Aster Web Optimization & SLOT CLI (npm, pnpm & bun compatible)

Commands:
  aster build [--config <file>] [--framework vue|react|vanilla|slot]
              [--no-minify] [--no-optimize] [--prune-css] [--json]
              [--accel] [--arch host|arm64|arm32|x86_64|riscv64|riscv32|none]
              [--astbc] [--astp <out.astp>] [--tools-dir <dir>]
      Build Vue, React, Vanilla JS/CSS, or Kernel SLOT ABI app with offline JS -O2 & CSS optimization

  aster inspect [path] [--json] [--binary] [--tools-dir <dir>]
      Analyze SLOT coverage, CSS MCU diagnostics, or validate binary artifacts (.pbt/.cssb/.jsb/.astbc/.astb/.astf)`);
}

function flagValue(args, name) {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const flags = {
    json: args.includes('--json'),
    noMinify: args.includes('--no-minify'),
    noOptimize: args.includes('--no-optimize'),
    optimize: args.includes('--optimize') ? true : undefined,
    pruneCss: args.includes('--prune-css') ? true : undefined,
    accel: args.includes('--accel'),
    astbc: args.includes('--astbc'),
    binary: args.includes('--binary'),
    framework: flagValue(args, '--framework'),
    config: flagValue(args, '--config'),
    arch: flagValue(args, '--arch'),
    astp: flagValue(args, '--astp'),
    toolsDir: flagValue(args, '--tools-dir'),
  };
  if (cmd === 'build') {
    await runBuild(process.cwd(), flags);
  } else if (cmd === 'inspect') {
    const valueFlags = new Set(['--config', '--framework', '--arch', '--astp', '--tools-dir']);
    let target;
    for (let i = 1; i < args.length; i++) {
      if (valueFlags.has(args[i])) { i++; continue; }
      if (!args[i].startsWith('-')) { target = args[i]; break; }
    }
    await runInspect(process.cwd(), target, flags);
  } else {
    usage();
    process.exit(cmd === '-h' || cmd === '--help' ? 0 : 1);
  }
}

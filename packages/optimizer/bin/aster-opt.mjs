#!/usr/bin/env node
/* Aster | @asteros/optimizer CLI (`aster-opt`) */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { optimizeJs } from '../js-opt.mjs';
import { optimizeCss } from '../css-opt.mjs';

function usage() {
  console.log(`Usage:
  aster-opt js <in.js> <out.js> [--stats] [--mangle]
  aster-opt css <in.css> <out.css> [--prune <html-or-js> ...] [--stats]
  aster-opt bundle <dist-dir> [--prune-css] [--stats]`);
}

const args = process.argv.slice(2);
const cmd = args[0];
if (!cmd || cmd === '-h' || cmd === '--help') {
  usage();
  process.exit(cmd ? 0 : 1);
}

const showStats = args.includes('--stats');

if (cmd === 'js') {
  const pos = args.slice(1).filter((a) => !a.startsWith('-'));
  if (pos.length < 2) { usage(); process.exit(2); }
  const src = await readFile(pos[0], 'utf8');
  const res = optimizeJs(src, {
    filename: pos[0],
    minifyIdentifiers: args.includes('--mangle'),
  });
  await writeFile(pos[1], res.code, 'utf8');
  if (showStats) {
    const s = res.stats;
    console.log(`[aster-opt:js] ${s.bytesBefore} B -> ${s.bytesAfter} B | inlined=${s.inlined} (candidates=${s.candidates}) hasOwnAlias=${s.hasOwnAlias} hasOwnMethod=${s.hasOwnMethod}`);
  }
} else if (cmd === 'css') {
  const pos = [];
  const pruneFiles = [];
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--prune' && args[i + 1]) {
      pruneFiles.push(args[++i]);
    } else if (!args[i].startsWith('-')) {
      pos.push(args[i]);
    }
  }
  if (pos.length < 2) { usage(); process.exit(2); }
  const src = await readFile(pos[0], 'utf8');
  const contentSources = [];
  for (const pf of pruneFiles) contentSources.push(await readFile(pf, 'utf8'));
  const res = optimizeCss(src, {
    filename: pos[0],
    pruneUnused: contentSources.length > 0,
    contentSources,
  });
  await writeFile(pos[1], res.code, 'utf8');
  for (const w of res.warnings) {
    console.warn(`[aster-opt:css] ${w.file}:${w.line} ${w.code}: ${w.message}`);
  }
  if (showStats) {
    const s = res.stats;
    console.log(`[aster-opt:css] ${s.bytesBefore} B -> ${s.bytesAfter} B | pruned=${s.prunedSelectors} warnings=${s.warningCount}`);
  }
} else if (cmd === 'bundle') {
  const dirArg = args.slice(1).find((a) => !a.startsWith('-'));
  if (!dirArg) { usage(); process.exit(2); }
  const dir = resolve(dirArg);
  const jsPath = join(dir, 'app.js');
  const htmlPath = join(dir, 'index.html');
  const pruneCss = args.includes('--prune-css');
  let jsCode = '';
  if (existsSync(jsPath)) {
    const src = await readFile(jsPath, 'utf8');
    const res = optimizeJs(src, { filename: jsPath });
    jsCode = res.code;
    await writeFile(jsPath, res.code, 'utf8');
    if (showStats) {
      const s = res.stats;
      console.log(`[aster-opt:js] app.js: ${s.bytesBefore} B -> ${s.bytesAfter} B | inlined=${s.inlined} hasOwn=${s.hasOwnAlias + s.hasOwnMethod}`);
    }
  }
  if (existsSync(htmlPath)) {
    let html = await readFile(htmlPath, 'utf8');
    html = html.replace(/<style>([\s\S]*?)<\/style>/gi, (_m, css) => {
      const res = optimizeCss(css, {
        filename: 'index.html:<style>',
        pruneUnused: pruneCss,
        contentSources: pruneCss ? [html, jsCode] : [],
      });
      for (const w of res.warnings) {
        console.warn(`[aster-opt:css] ${w.file}:${w.line} ${w.code}: ${w.message}`);
      }
      if (showStats) {
        console.log(`[aster-opt:css] inline <style>: ${res.stats.bytesBefore} B -> ${res.stats.bytesAfter} B | pruned=${res.stats.prunedSelectors}`);
      }
      return `<style>${res.code}</style>`;
    });
    await writeFile(htmlPath, html, 'utf8');
  }
} else {
  usage();
  process.exit(2);
}

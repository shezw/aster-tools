import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ASTER_SLOT_ABI_VERSION, NodeKind, encodeAstb, decodeAstb } from '@asteros/kernel-abi';
import { optimizeJs, optimizeCss, diagnoseCss } from '@asteros/optimizer';
import { scaffoldProject, detectPm } from '../packages/create-aster-app/bin/create-aster-app.mjs';
import { runBuild, runInspect } from '../packages/create-aster-app/bin/aster-cli.mjs';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../..');

test('@asteros/kernel-abi ASTB v1 binary encode/decode round-trip', () => {
  assert.equal(ASTER_SLOT_ABI_VERSION, 1);
  const bytes = encodeAstb({
    nodes: [
      { kind: NodeKind.HTML, name: 'div', parent: null, cls: 'shell', attrs: [['data-id', '1']] },
      { kind: NodeKind.TEXT, name: 'Hello Aster', parent: 0, attrs: [] },
    ],
    slots: [0, 1],
  });
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes[0], 0x41); // 'A'
  assert.equal(bytes[1], 0x53); // 'S'
  assert.equal(bytes[2], 0x54); // 'T'
  assert.equal(bytes[3], 0x42); // 'B'
  const decoded = decodeAstb(bytes);
  assert.equal(decoded.version, 1);
  assert.deepEqual(decoded.slots, [0, 1]);
  assert.equal(decoded.nodes.length, 2);
  assert.equal(decoded.nodes[0].name, 'div');
  assert.equal(decoded.nodes[0].cls, 'shell');
  assert.equal(decoded.nodes[1].name, 'Hello Aster');
});

test('@asteros/optimizer JS -O2 inlining, Object.hasOwn lowering, and semantic equivalence', () => {
  const input = `
    const hasOwn = Object.prototype.hasOwnProperty;
    function addOne(x) { return x + 1; }
    function label(on) { return on ? "ON" : "OFF"; }
    function run(obj) {
      const present = hasOwn.call(obj, "v") && obj.hasOwnProperty("v");
      return present ? label(true) + ":" + addOne(obj.v) : label(false);
    }
    return [run({ v: 41 }), run({})];
  `;
  const wrapped = `(function(){\n${input}\n})()`;
  const res = optimizeJs(wrapped, { filename: 'sample.js' });
  assert.ok(res.stats.inlined >= 2, `expected >=2 inlined calls, got ${res.stats.inlined}`);
  assert.equal(res.stats.hasOwnAlias, 1);
  assert.equal(res.stats.hasOwnMethod, 1);
  assert.ok(res.code.includes('Object.hasOwn'));

  const beforeVal = new Function(`return ${wrapped}`)();
  const afterVal = new Function(`return ${res.code}`)();
  assert.deepEqual(afterVal, beforeVal);
  assert.deepEqual(afterVal, ['ON:42', 'OFF']);
});

test('@asteros/optimizer CSS minification, unused-rule pruning, and embedded MCU diagnostics', () => {
  const css = `
    @import url("https://cdn.example.com/font.css");
    .shell { display: flex; padding: 12px; }
    .dead-rule { color: magenta; padding: 80px; }
    .glass { backdrop-filter: blur(12px); box-shadow: 0px 8px 32px rgba(0,0,0,0.4); }
  `;
  const warnings = diagnoseCss(css, 'app.css');
  const codes = new Set(warnings.map((w) => w.code));
  assert.ok(codes.has('CSS_AT_IMPORT'));
  assert.ok(codes.has('CSS_REMOTE_URL'));
  assert.ok(codes.has('CSS_BACKDROP_FILTER'));
  assert.ok(codes.has('CSS_LARGE_SHADOW'));

  const opt = optimizeCss(css, {
    filename: 'app.css',
    pruneUnused: true,
    contentSources: ['<div class="shell glass">ok</div>'],
  });
  assert.equal(opt.stats.prunedSelectors, 1);
  assert.ok(!opt.code.includes('dead-rule'));
  assert.ok(opt.code.includes('.shell'));
  assert.ok(opt.code.includes('.glass'));
});

test('@asteros/optimizer validates --aster-* policy CSS hints and preserves them in output', async () => {
  const bad = `
    .track { --aster-xscroll: strict; --aster-typoo: 1; --aster-layer: bogus; }
  `;
  const badCodes = new Set(diagnoseCss(bad, 'bad.css').map((w) => w.code));
  assert.ok(badCodes.has('ASTER_UNKNOWN_PROP'));
  assert.ok(badCodes.has('ASTER_INVALID_VALUE'));
  assert.ok(badCodes.has('ASTER_SCROLL_USER_SELECT'));

  const sampleCss = await readFile(join(REPO_ROOT, 'examples/aster-css/src/styles.css'), 'utf8');
  assert.deepEqual(diagnoseCss(sampleCss, 'styles.css'), []);

  const res = optimizeCss(sampleCss, { filename: 'styles.css', minify: true });
  for (const [prop, val] of [
    ['--aster-element', 'static'],
    ['--aster-container', 'viewport'],
    ['--aster-xscroll', 'strict'],
    ['--aster-overscan', '1card'],
    ['--aster-cache-budget', '10'],
    ['--aster-prefetch', '2'],
    ['--aster-scroll-trailing', 'spring'],
    ['--aster-scroll-effect', 'scale-in(.92)'],
    ['--aster-layer', 'force'],
    ['--aster-layer', 'none'],
    ['--aster-container', 'boundary'],
  ]) {
    const escaped = val.replace(/[().]/g, '\\$&');
    assert.match(res.code, new RegExp(`${prop}:\\s*${escaped}`), `minified CSS must preserve ${prop}: ${val}`);
  }
});

test('create-aster-app detectPm supports npm, pnpm, and bun', () => {
  assert.equal(detectPm('npm'), 'npm');
  assert.equal(detectPm('pnpm'), 'pnpm');
  assert.equal(detectPm('bun'), 'bun');
});

for (const template of ['vue', 'react', 'vanilla', 'slot']) {
  test(`create-aster-app E2E scaffold + inspect + build (${template})`, async () => {
    const tmp = await mkdtemp(join(tmpdir(), `aster-${template}-`));
    try {
      const projectDir = join(tmp, `demo-${template}`);
      const res = await scaffoldProject({
        dir: projectDir,
        template,
        pm: 'pnpm',
        localPackages: join(REPO_ROOT, 'packages'),
        force: true,
      });
      assert.equal(res.template, template);
      assert.equal(res.pm, 'pnpm');
      await symlink(join(REPO_ROOT, 'node_modules'), join(projectDir, 'node_modules'), 'dir');

      const inspectRes = await runInspect(projectDir, '.', { json: true });
      assert.ok(inspectRes);
      assert.equal(inspectRes.cssWarnings.length, 0);

      const buildRes = await runBuild(projectDir, { json: true });
      assert.ok(buildRes.jsBytes > 100, 'app.js must be non-empty');
      assert.ok(buildRes.cssBytes > 100, 'css must be non-empty');
      assert.ok(buildRes.jsOptStats, 'JS -O2 optimizer must run by default');

      const distHtml = await readFile(join(projectDir, 'dist', 'index.html'), 'utf8');
      const distJs = await readFile(join(projectDir, 'dist', 'app.js'), 'utf8');
      assert.ok(distHtml.includes('<style>'));
      assert.ok(distJs.length > 100);
      if (template === 'vue' || template === 'react') {
        assert.ok(buildRes.report, 'SLOT report should exist');
        assert.equal(buildRes.report.summary().bailouts, 0, 'zero SLOT bailouts expected');
        assert.equal(buildRes.report.summary().coveragePct, 100, '100% SLOT coverage expected');
      }
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
}

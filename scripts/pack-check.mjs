#!/usr/bin/env node
/* Verify pnpm pack tarballs have zero workspace:* leaks and valid npm OIDC metadata. */
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const PACKAGES = [
  'packages/kernel-abi',
  'packages/compiler-core',
  'packages/optimizer',
  'packages/plugin-vue',
  'packages/plugin-react',
  'packages/create-aster-app',
];

const work = await mkdtemp(join(tmpdir(), 'aster-pack-check-'));
let failed = false;

try {
  for (const rel of PACKAGES) {
    const dir = join(ROOT, rel);
    const outDir = join(work, rel.replace(/\//g, '_'));
    execFileSync('pnpm', ['pack', '--pack-destination', outDir], { cwd: dir, stdio: 'pipe' });
    const files = await readdir(outDir);
    const tgz = files.find((f) => f.endsWith('.tgz'));
    if (!tgz) throw new Error(`No tarball generated for ${rel}`);

    const pkgText = execFileSync('tar', ['-xOzf', join(outDir, tgz), 'package/package.json'], { encoding: 'utf8' });
    const pkg = JSON.parse(pkgText);

    if (pkgText.includes('workspace:')) {
      console.error(`[FAIL] ${pkg.name}: workspace: protocol leaked into packed package.json`);
      failed = true;
    }
    if (pkg.repository?.url !== 'git+https://github.com/shezw/aster-tools.git') {
      console.error(`[FAIL] ${pkg.name}: repository.url must match GitHub repo for OIDC provenance`);
      failed = true;
    }
    if (pkg.repository?.directory !== rel) {
      console.error(`[FAIL] ${pkg.name}: repository.directory expected "${rel}", got "${pkg.repository?.directory}"`);
      failed = true;
    }
    if (pkg.publishConfig?.access !== 'public') {
      console.error(`[FAIL] ${pkg.name}: publishConfig.access must be "public"`);
      failed = true;
    }
    if (!pkg.license) {
      console.error(`[FAIL] ${pkg.name}: missing license`);
      failed = true;
    }
    console.log(`[PASS] ${pkg.name}@${pkg.version} (${tgz})`);
  }
} finally {
  await rm(work, { recursive: true, force: true });
}

if (failed) process.exit(1);
console.log('\nAll 6 packed tarballs verified cleanly.');

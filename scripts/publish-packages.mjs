#!/usr/bin/env node
/* Publish all @asteros/* packages + create-aster-app in topological order (idempotent).
 * Used both for local first-time bootstrap (`--no-provenance`) and GitHub Actions OIDC (`--provenance`). */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const ORDERED_PACKAGES = [
  'packages/kernel-abi',
  'packages/compiler-core',
  'packages/optimizer',
  'packages/plugin-vue',
  'packages/plugin-react',
  'packages/create-aster-app',
];

const dryRun = process.argv.includes('--dry-run');
const useProvenance = process.argv.includes('--provenance') && !process.argv.includes('--no-provenance');

async function isPublished(name, version) {
  // Note: npm registry only supports /<pkg>/<version> for unscoped packages;
  // scoped packages must query the abbreviated packument and check `versions`.
  const url = `https://registry.npmjs.org/${name}`;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/vnd.npm.install-v1+json' },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 404) return false;
      if (res.status === 200) {
        const data = await res.json();
        return Boolean(data?.versions && Object.prototype.hasOwnProperty.call(data.versions, version));
      }
      throw new Error(`HTTP ${res.status} querying ${url}`);
    } catch (err) {
      if (attempt === 4) throw err;
      const waitMs = attempt * 2000;
      console.warn(`[WARN] registry check for ${name} failed (attempt ${attempt}/4): ${err.cause?.code || err.message}; retrying in ${waitMs}ms...`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  return false;
}

for (const rel of ORDERED_PACKAGES) {
  const dir = join(ROOT, rel);
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
  const exists = await isPublished(pkg.name, pkg.version);
  if (exists) {
    console.log(`[SKIP] ${pkg.name}@${pkg.version} already published on npm`);
    continue;
  }

  const args = ['publish', '--access', 'public', '--no-git-checks'];
  if (useProvenance) args.push('--provenance');
  if (dryRun) args.push('--dry-run');

  console.log(`[PUBLISH${dryRun ? ':DRY-RUN' : ''}] ${pkg.name}@${pkg.version} (${rel})`);
  execFileSync('pnpm', args, { cwd: dir, stdio: 'inherit' });
}

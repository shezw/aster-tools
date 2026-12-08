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
  const encoded = name.startsWith('@') ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name);
  const url = `https://registry.npmjs.org/${encoded}/${encodeURIComponent(version)}`;
  const res = await fetch(url, { method: 'GET' });
  return res.status === 200;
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

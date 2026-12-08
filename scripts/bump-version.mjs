#!/usr/bin/env node
/* Sync version across all publishable packages/* in aster-tools. */
import { readFile, writeFile } from 'node:fs/promises';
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

const nextVer = process.argv[2];
if (!nextVer || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(nextVer)) {
  console.error('Usage: pnpm run bump <semver>  (e.g. pnpm run bump 0.1.1)');
  process.exit(2);
}

for (const rel of PACKAGES) {
  const p = join(ROOT, rel, 'package.json');
  const pkg = JSON.parse(await readFile(p, 'utf8'));
  const prev = pkg.version;
  pkg.version = nextVer;
  await writeFile(p, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  console.log(`${pkg.name}: ${prev} -> ${nextVer}`);
}

console.log(`\nNext:\n  git commit -am "chore(release): v${nextVer}"\n  git tag v${nextVer}\n  git push origin main --tags`);

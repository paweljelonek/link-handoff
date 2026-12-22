// Packages the built extension (packages/extension/dist) as a ZIP for Microsoft
// Edge Add-ons: artifacts/link-handoff-extension-<version>.zip. The store signs
// the extension with its own key, so the development "key" field and the
// source maps are left out. Run `npm run build` first.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZip } from './lib/zip.mjs';

const distDir = fileURLToPath(new URL('../packages/extension/dist/', import.meta.url));
const artifactsDir = new URL('../artifacts/', import.meta.url);

const manifest = JSON.parse(await readFile(`${distDir}manifest.json`, 'utf8'));
const storeManifest = { ...manifest };
delete storeManifest.key;

const entries = [
  { name: 'manifest.json', data: Buffer.from(`${JSON.stringify(storeManifest, null, 2)}\n`) },
];
for (const entry of await readdir(distDir, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || entry.name === 'manifest.json' || entry.name.endsWith('.map')) {
    continue;
  }
  const path = `${entry.parentPath}/${entry.name}`;
  const name = relative(distDir, path).split('\\').join('/');
  entries.push({ name, data: await readFile(path) });
}
entries.sort((a, b) => a.name.localeCompare(b.name));

await mkdir(artifactsDir, { recursive: true });
const output = new URL(`link-handoff-extension-${manifest.version}.zip`, artifactsDir);
await writeFile(output, createZip(entries));
process.stdout.write(`${fileURLToPath(output)} (${entries.length} files)\n`);

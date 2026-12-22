import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const packageDir = fileURLToPath(new URL('.', import.meta.url));
const outDir = fileURLToPath(new URL('dist/', import.meta.url));

async function readJson(relativePath) {
  return JSON.parse(await readFile(new URL(relativePath, import.meta.url), 'utf8'));
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

await build({
  absWorkingDir: packageDir,
  entryPoints: { background: 'src/background/index.ts', options: 'src/options/options.ts' },
  outdir: 'dist',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'chrome120',
  sourcemap: true,
  logLevel: 'info',
});

await cp(new URL('icons/', import.meta.url), new URL('icons/', `file://${outDir}`), {
  recursive: true,
});
for (const page of ['options.html', 'options.css']) {
  await cp(new URL(`src/options/${page}`, import.meta.url), new URL(page, `file://${outDir}`));
}

// The manifest version always follows the package version.
const { version } = await readJson('package.json');
const manifest = { ...(await readJson('manifest.json')), version };
await writeFile(
  new URL('manifest.json', `file://${outDir}`),
  `${JSON.stringify(manifest, null, 2)}\n`,
);

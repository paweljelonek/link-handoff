// Packages built native host executables with their installer scripts:
// artifacts/link-handoff-host-<platform>-<arch>-<version>.zip.
// Usage: node scripts/package-host.mjs [native-host/dist/link-handoff-host-<platform>-<arch>[.exe] ...]
// Without arguments it packages every executable in native-host/dist/.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZip } from './lib/zip.mjs';

const INSTALLER_DIRS = { linux: 'linux', darwin: 'macos', win32: 'windows' };
const EXECUTABLE = 0o755;
const REGULAR_FILE = 0o644;
const BINARY_NAME =
  /^link-handoff-host-(?<platform>linux|darwin|win32)-(?<arch>x64|arm64)(?:\.exe)?$/;

const root = new URL('../', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));

async function defaultBinaries() {
  const dist = fileURLToPath(new URL('native-host/dist/', root));
  const names = await readdir(dist).catch(() => []);
  return names.filter((name) => BINARY_NAME.test(name)).map((name) => join(dist, name));
}

async function packageBinary(binaryPath) {
  const match = BINARY_NAME.exec(basename(binaryPath));
  if (match?.groups === undefined) {
    throw new Error(
      'Usage: node scripts/package-host.mjs <path>/link-handoff-host-<platform>-<arch>[.exe]',
    );
  }
  const { platform, arch } = match.groups;
  const installersDir = new URL(`installers/${INSTALLER_DIRS[platform]}/`, root);
  const entries = [
    { name: basename(binaryPath), data: await readFile(binaryPath), mode: EXECUTABLE },
  ];
  for (const name of (await readdir(installersDir)).sort()) {
    entries.push({
      name,
      data: await readFile(new URL(name, installersDir)),
      mode: name.endsWith('.sh') ? EXECUTABLE : REGULAR_FILE,
    });
  }
  entries.push({ name: 'LICENSE', data: await readFile(new URL('LICENSE', root)) });

  const artifactsDir = new URL('artifacts/', root);
  await mkdir(artifactsDir, { recursive: true });
  const output = new URL(`link-handoff-host-${platform}-${arch}-${version}.zip`, artifactsDir);
  await writeFile(output, createZip(entries));
  process.stdout.write(
    `${fileURLToPath(output)} (${entries.map((entry) => entry.name).join(', ')})\n`,
  );
}

const requested = process.argv.slice(2);
const binaries = requested.length > 0 ? requested : await defaultBinaries();
if (binaries.length === 0) {
  throw new Error('No executables in native-host/dist/; run "npm run build:host" first.');
}
for (const binary of binaries) {
  await packageBinary(binary);
}

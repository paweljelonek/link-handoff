// Packages a built native host executable with its installer scripts:
// artifacts/link-handoff-host-<platform>-<arch>-<version>.zip.
// Usage: node scripts/package-host.mjs packages/native-host/dist/sea/link-handoff-host-<platform>-<arch>[.exe]
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZip } from './lib/zip.mjs';

const INSTALLER_DIRS = { linux: 'linux', darwin: 'macos', win32: 'windows' };
const EXECUTABLE = 0o755;
const BINARY_NAME =
  /^link-handoff-host-(?<platform>linux|darwin|win32)-(?<arch>x64|arm64)(?:\.exe)?$/;

const [binaryPath] = process.argv.slice(2);
const match = binaryPath === undefined ? null : BINARY_NAME.exec(basename(binaryPath));
if (match?.groups === undefined) {
  throw new Error(
    'Usage: node scripts/package-host.mjs <path>/link-handoff-host-<platform>-<arch>[.exe]',
  );
}
const { platform, arch } = match.groups;
const { version } = JSON.parse(
  await readFile(new URL('../packages/native-host/package.json', import.meta.url), 'utf8'),
);

const installersDir = new URL(`../installers/${INSTALLER_DIRS[platform]}/`, import.meta.url);
const entries = [
  { name: basename(binaryPath), data: await readFile(binaryPath), mode: EXECUTABLE },
];
for (const name of (await readdir(installersDir)).sort()) {
  entries.push({
    name,
    data: await readFile(new URL(name, installersDir)),
    mode: name.endsWith('.sh') ? EXECUTABLE : 0o644,
  });
}
entries.push({ name: 'LICENSE', data: await readFile(new URL('../LICENSE', import.meta.url)) });

const artifactsDir = new URL('../artifacts/', import.meta.url);
await mkdir(artifactsDir, { recursive: true });
const output = new URL(`link-handoff-host-${platform}-${arch}-${version}.zip`, artifactsDir);
await writeFile(output, createZip(entries));
process.stdout.write(
  `${fileURLToPath(output)} (${entries.map((entry) => entry.name).join(', ')})\n`,
);

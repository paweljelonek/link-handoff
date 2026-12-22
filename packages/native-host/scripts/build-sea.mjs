// Builds the native host as a Node single executable application for the
// current platform and architecture: dist/sea/link-handoff-host-<platform>-<arch>[.exe].
// Each release target is built on its own operating system (see release workflow).
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const packageDir = fileURLToPath(new URL('../', import.meta.url));
const seaDir = fileURLToPath(new URL('../dist/sea/', import.meta.url));
const extension = process.platform === 'win32' ? '.exe' : '';
const output = `${seaDir}link-handoff-host-${process.platform}-${process.arch}${extension}`;
const configPath = `${seaDir}sea-config.json`;

execFileSync(process.execPath, ['build.mjs'], { cwd: packageDir, stdio: 'inherit' });

await rm(seaDir, { recursive: true, force: true });
await mkdir(seaDir, { recursive: true });
await writeFile(
  configPath,
  JSON.stringify(
    {
      main: `${packageDir}dist/host.cjs`,
      output,
      disableExperimentalSEAWarning: true,
      // Built on the target platform, so the code cache is valid and speeds up start-up.
      useCodeCache: true,
      useSnapshot: false,
    },
    null,
    2,
  ),
);

execFileSync(process.execPath, ['--build-sea', configPath], { stdio: 'inherit' });

if (process.platform === 'darwin') {
  // Ad-hoc signature, required to run on Apple silicon. Notarization comes before the public beta.
  execFileSync('codesign', ['--sign', '-', '--force', output], { stdio: 'inherit' });
}

process.stdout.write(`${output}\n`);

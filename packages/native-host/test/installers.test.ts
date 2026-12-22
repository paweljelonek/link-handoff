import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const installersDir = fileURLToPath(new URL('../../../installers/', import.meta.url));
const shellAvailable = process.platform !== 'win32';
const macArch = process.arch === 'arm64' ? 'arm64' : 'x64';

let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'link-handoff-installer-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Puts a script next to a fake host binary that prints the arguments it receives. */
function prepare(script: string, binaryName: string | null): string {
  const target = join(dir, 'script.sh');
  copyFileSync(join(installersDir, script), target);
  chmodSync(target, 0o755);
  if (binaryName !== null) {
    writeFileSync(join(dir, binaryName), '#!/bin/sh\necho "args: $*"\n');
  }
  return target;
}

describe.skipIf(!shellAvailable)('installer shell scripts', () => {
  it.each([
    ['linux/install.sh', 'link-handoff-host-linux-x64', 'install'],
    ['linux/uninstall.sh', 'link-handoff-host-linux-x64', 'uninstall'],
    ['macos/install.sh', `link-handoff-host-darwin-${macArch}`, 'install'],
    ['macos/uninstall.sh', `link-handoff-host-darwin-${macArch}`, 'uninstall'],
  ])('%s runs the bundled host with %s', (script, binary, command) => {
    const output = execFileSync(prepare(script, binary), ['--browser', 'edge'], {
      encoding: 'utf8',
    });
    expect(output).toContain(`args: ${command} --browser edge`);
  });

  it.each(['linux/install.sh', 'linux/uninstall.sh', 'macos/install.sh', 'macos/uninstall.sh'])(
    '%s explains a missing host binary',
    (script) => {
      expect(() => execFileSync(prepare(script, null), { stdio: 'pipe' })).toThrow(/not found/);
    },
  );
});

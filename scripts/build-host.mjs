// Builds the Go native host for one or more targets into native-host/dist/.
// Usage: node scripts/build-host.mjs [--test] [--target <platform>-<arch>|current|all]
//   --test   includes the test opener (build tag linkhandoff_test), output in native-host/dist-test/
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const MODULE = 'github.com/paweljelonek/link-handoff/native-host';
const BUILDINFO = `${MODULE}/internal/buildinfo`;
const TARGETS = {
  'linux-x64': { goos: 'linux', goarch: 'amd64' },
  'linux-arm64': { goos: 'linux', goarch: 'arm64' },
  'darwin-x64': { goos: 'darwin', goarch: 'amd64' },
  'darwin-arm64': { goos: 'darwin', goarch: 'arm64' },
  'win32-x64': { goos: 'windows', goarch: 'amd64' },
  'win32-arm64': { goos: 'windows', goarch: 'arm64' },
};
const NODE_ARCH = { x64: 'x64', arm64: 'arm64' };

const { values } = parseArgs({
  options: {
    test: { type: 'boolean', default: false },
    target: { type: 'string', default: 'current' },
  },
});

function currentTarget() {
  const arch = NODE_ARCH[process.arch];
  const name = `${process.platform}-${arch}`;
  if (arch === undefined || !(name in TARGETS)) {
    throw new Error(`No Go target for ${process.platform}-${process.arch}`);
  }
  return name;
}

function selectTargets(target) {
  if (target === 'all') {
    return ['linux-x64', 'win32-x64', 'darwin-arm64', 'darwin-x64'];
  }
  const name = target === 'current' ? currentTarget() : target;
  if (!(name in TARGETS)) {
    throw new Error(`Unknown target ${name}; use one of: ${Object.keys(TARGETS).join(', ')}`);
  }
  return [name];
}

const root = new URL('../', import.meta.url);
const moduleDir = fileURLToPath(new URL('native-host/', root));
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const idConfig = JSON.parse(await readFile(new URL('config/extension-ids.json', root), 'utf8'));
const extensionIds = Object.entries(idConfig)
  .filter(([key, value]) => !key.startsWith('$') && typeof value === 'string' && value !== '')
  .map(([, value]) => value);

const outDir = values.test ? 'dist-test' : 'dist';
const ldflags = [
  '-s',
  '-w',
  `-X ${BUILDINFO}.version=${version}`,
  `-X ${BUILDINFO}.extensionIDs=${extensionIds.join(',')}`,
].join(' ');

for (const name of selectTargets(values.target)) {
  const { goos, goarch } = TARGETS[name];
  const output = `${outDir}/link-handoff-host-${name}${goos === 'windows' ? '.exe' : ''}`;
  const args = ['build', '-trimpath', '-buildvcs=false', '-ldflags', ldflags, '-o', output];
  if (values.test) {
    args.push('-tags', 'linkhandoff_test');
  }
  args.push('./cmd/link-handoff-host');
  execFileSync('go', args, {
    cwd: moduleDir,
    stdio: 'inherit',
    env: { ...process.env, CGO_ENABLED: '0', GOOS: goos, GOARCH: goarch, GOFLAGS: '-mod=readonly' },
  });
  process.stdout.write(`Built native-host/${output}\n`);
}

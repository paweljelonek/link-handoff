// Runs the Go native host tests and enforces the coverage threshold for internal packages.
// Usage: node scripts/test-host.mjs [--no-race]
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MIN_COVERAGE_PERCENT = 90;
const moduleDir = fileURLToPath(new URL('../native-host/', import.meta.url));
// The race detector needs cgo, which is not available everywhere (for example Windows without gcc).
const race = !process.argv.includes('--no-race');

function goTest(extra) {
  const args = ['test', '-count=1', '-cover', ...(race ? ['-race'] : []), ...extra, './...'];
  const result = spawnSync('go', args, {
    cwd: moduleDir,
    encoding: 'utf8',
    env: race ? { ...process.env, CGO_ENABLED: '1' } : process.env,
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
  return result;
}

// Release build first (coverage is measured here), then the test build with the recording opener.
const result = goTest([]);
goTest(['-tags', 'linkhandoff_test']);

const COVERAGE_LINE = /^ok\s+(?<pkg>\S+)\s.*coverage: (?<percent>[\d.]+)% of statements/;
const low = [];
for (const line of result.stdout.split('\n')) {
  const match = COVERAGE_LINE.exec(line);
  if (match?.groups !== undefined && match.groups.pkg.includes('/internal/')) {
    const percent = Number(match.groups.percent);
    if (percent < MIN_COVERAGE_PERCENT) {
      low.push(`${match.groups.pkg}: ${String(percent)}%`);
    }
  }
}
if (low.length > 0) {
  process.stderr.write(
    `Coverage below ${String(MIN_COVERAGE_PERCENT)}% in:\n  ${low.join('\n  ')}\n`,
  );
  process.exit(1);
}

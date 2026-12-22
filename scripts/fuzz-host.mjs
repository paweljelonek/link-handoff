// Runs every fuzz target of the Go native host for a short time.
// Usage: node scripts/fuzz-host.mjs [fuzztime, default 30s]
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TARGETS = [
  ['./internal/codec', 'FuzzReadFirstMessage'],
  ['./internal/protocol', 'FuzzParseRequest'],
  ['./internal/urlcheck', 'FuzzValidate'],
];
const fuzzTime = process.argv[2] ?? '30s';
const moduleDir = fileURLToPath(new URL('../native-host/', import.meta.url));

for (const [pkg, target] of TARGETS) {
  process.stdout.write(`Fuzzing ${target} in ${pkg} for ${fuzzTime}\n`);
  execFileSync('go', ['test', '-run', '^$', '-fuzz', `^${target}$`, '-fuzztime', fuzzTime, pkg], {
    cwd: moduleDir,
    stdio: 'inherit',
  });
}

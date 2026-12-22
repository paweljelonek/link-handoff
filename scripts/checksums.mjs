// Writes SHA256SUMS.txt for every file in a directory (default: artifacts/),
// in the format read by `sha256sum --check`.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const SUMS_FILE = 'SHA256SUMS.txt';
const dir = process.argv[2] ?? 'artifacts';

async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

const files = (await readdir(dir, { withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name !== SUMS_FILE)
  .map((entry) => entry.name)
  .sort();
const lines = [];
for (const name of files) {
  lines.push(`${await sha256(join(dir, name))}  ${name}`);
}
await writeFile(join(dir, SUMS_FILE), `${lines.join('\n')}\n`);
process.stdout.write(`${lines.join('\n')}\n`);

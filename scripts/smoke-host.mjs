// Smoke test for a built host executable: sends a ping the way a browser does
// and checks the pong. Usage: node scripts/smoke-host.mjs <path-to-host>
import { spawn } from 'node:child_process';

const FRAME_HEADER_BYTES = 4;
const TIMEOUT_MS = 30_000;
const ORIGIN = 'chrome-extension://ijllemnldlcjjdehfbgepcheidlfendp/';

const [hostPath] = process.argv.slice(2);
if (hostPath === undefined) {
  throw new Error('Usage: node scripts/smoke-host.mjs <path-to-host>');
}

const body = Buffer.from(JSON.stringify({ v: 1, id: 'smoke', type: 'ping' }), 'utf8');
const header = Buffer.alloc(FRAME_HEADER_BYTES);
header.writeUInt32LE(body.length);

const child = spawn(hostPath, [ORIGIN], { stdio: ['pipe', 'pipe', 'inherit'] });
const timer = setTimeout(() => {
  child.kill();
  throw new Error(`No answer within ${TIMEOUT_MS} ms`);
}, TIMEOUT_MS);
const chunks = [];
child.stdout.on('data', (chunk) => chunks.push(chunk));
child.on('exit', (code) => {
  clearTimeout(timer);
  const data = Buffer.concat(chunks);
  const response = JSON.parse(data.subarray(FRAME_HEADER_BYTES).toString('utf8'));
  if (code !== 0 || response.ok !== true || response.type !== 'pong') {
    throw new Error(`Unexpected result (exit ${code}): ${JSON.stringify(response)}`);
  }
  process.stdout.write(`OK: host ${response.host.version} on ${response.host.platform}\n`);
});
child.stdin.write(Buffer.concat([header, body]));

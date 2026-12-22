import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FRAME_HEADER_BYTES, encodeFrame } from '../../src/codec.ts';

const packageDir = fileURLToPath(new URL('../../', import.meta.url));
const testBundle = join(packageDir, 'dist-test', 'host.cjs');
const releaseBundle = join(packageDir, 'dist', 'host.cjs');
const ORIGIN = 'chrome-extension://ijllemnldlcjjdehfbgepcheidlfendp/';
const BUILD_TIMEOUT_MS = 60_000;

let workDir = '';

function frame(message: unknown): Buffer {
  const encoded = encodeFrame(message, Number.MAX_SAFE_INTEGER);
  if (!encoded.ok) {
    throw new Error('encoding failed');
  }
  return encoded.value;
}

interface HostRun {
  readonly response: unknown;
  readonly exitCode: number | null;
}

/** Starts the bundled host like a browser does and sends one request, keeping stdin open. */
function runBundledHost(bundle: string, request: Buffer, extraEnv: Record<string, string> = {}) {
  return new Promise<HostRun>((resolve, reject) => {
    const child = spawn(process.execPath, [bundle, ORIGIN], {
      env: {
        ...process.env,
        HOME: workDir,
        XDG_STATE_HOME: join(workDir, 'state'),
        LOCALAPPDATA: join(workDir, 'local'),
        ...extraEnv,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const output: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => output.push(chunk));
    child.on('error', reject);
    child.on('exit', (exitCode) => {
      const data = Buffer.concat(output);
      const length = data.length >= FRAME_HEADER_BYTES ? data.readUInt32LE(0) : 0;
      const body = data.subarray(FRAME_HEADER_BYTES, FRAME_HEADER_BYTES + length).toString('utf8');
      resolve({ response: body === '' ? undefined : (JSON.parse(body) as unknown), exitCode });
    });
    // Deliberately not ending stdin: the browser keeps it open while waiting.
    child.stdin.write(request);
  });
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'link-handoff-host-'));
  for (const args of [['build.mjs', '--test'], ['build.mjs']]) {
    execFileSync(process.execPath, args, { cwd: packageDir, stdio: 'ignore' });
  }
}, BUILD_TIMEOUT_MS);

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('bundled native host process', () => {
  it('answers a ping and exits', async () => {
    const { response, exitCode } = await runBundledHost(
      testBundle,
      frame({ v: 1, id: 'ping-1', type: 'ping' }),
    );
    expect(exitCode).toBe(0);
    expect(response).toEqual({
      v: 1,
      id: 'ping-1',
      ok: true,
      type: 'pong',
      host: { version: '0.1.0', platform: process.platform, protocol: { min: 1, max: 1 } },
    });
  });

  it('opens a valid URL through the opener and writes the log', async () => {
    const record = join(workDir, 'opened.txt');
    const { response } = await runBundledHost(
      testBundle,
      frame({ v: 1, id: 'open-1', type: 'open', url: 'https://example.com/a?b=1&c=2' }),
      { LINK_HANDOFF_TEST_OPENER_LOG: record },
    );
    expect(response).toEqual({ v: 1, id: 'open-1', ok: true, type: 'opened' });
    expect(readFileSync(record, 'utf8')).toBe('https://example.com/a?b=1&c=2\n');
  });

  it('refuses a dangerous URL without opening anything', async () => {
    const record = join(workDir, 'refused.txt');
    const { response } = await runBundledHost(
      testBundle,
      frame({ v: 1, id: 'open-2', type: 'open', url: 'file:///etc/passwd' }),
      { LINK_HANDOFF_TEST_OPENER_LOG: record },
    );
    expect(response).toEqual(
      expect.objectContaining({
        ok: false,
        error: expect.objectContaining({ code: 'UNSUPPORTED_SCHEME' }) as unknown,
      }),
    );
    expect(() => readFileSync(record, 'utf8')).toThrow();
  });

  it('rejects an oversized frame', async () => {
    const header = Buffer.alloc(FRAME_HEADER_BYTES);
    header.writeUInt32LE(1_000_000);
    const { response } = await runBundledHost(testBundle, header);
    expect(response).toEqual(
      expect.objectContaining({
        ok: false,
        error: expect.objectContaining({ code: 'MESSAGE_TOO_LARGE' }) as unknown,
      }),
    );
  });

  it('leaves the test opener out of the release build', () => {
    const release = readFileSync(releaseBundle, 'utf8');
    expect(release).not.toContain('LINK_HANDOFF_TEST_OPENER_LOG');
    expect(release).not.toContain('RecordingOpener');
  });
});

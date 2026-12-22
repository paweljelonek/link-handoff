import { EventEmitter } from 'node:events';
import type { SpawnOptions } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { SpawnOpener, type ChildProcessLike, type SpawnFn } from '../../src/opener/spawnOpener.ts';

class FakeChild extends EventEmitter implements ChildProcessLike {
  unrefCalled = false;

  unref(): void {
    this.unrefCalled = true;
  }
}

interface SpawnCall {
  command: string;
  args: readonly string[];
  options: SpawnOptions;
}

function recordingSpawn(behaviour: (child: FakeChild) => void) {
  const calls: SpawnCall[] = [];
  const children: FakeChild[] = [];
  const spawn: SpawnFn = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new FakeChild();
    children.push(child);
    queueMicrotask(() => {
      behaviour(child);
    });
    return child;
  };
  return { spawn, calls, children };
}

describe('SpawnOpener', () => {
  it('starts the opener detached, without a shell, and does not wait for it to exit', async () => {
    const { spawn, calls, children } = recordingSpawn((child) => child.emit('spawn'));
    const opener = new SpawnOpener(spawn, 'linux', { PATH: '/usr/bin', CHROME_DESKTOP: 'x' });

    expect(await opener.open('https://example.com/')).toEqual({ ok: true, value: undefined });
    expect(calls).toEqual([
      {
        command: 'xdg-open',
        args: ['https://example.com/'],
        options: {
          shell: false,
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          env: { PATH: '/usr/bin' },
        },
      },
    ]);
    expect(children[0]?.unrefCalled).toBe(true);
  });

  it('uses the Windows command on Windows', async () => {
    const { spawn, calls } = recordingSpawn((child) => child.emit('spawn'));
    await new SpawnOpener(spawn, 'win32', { SystemRoot: 'C:\\Windows' }).open('https://e.com/');
    expect(calls[0]?.command).toBe('C:\\Windows\\System32\\rundll32.exe');
    expect(calls[0]?.args).toEqual(['url.dll,FileProtocolHandler', 'https://e.com/']);
  });

  it('reports a process that cannot start', async () => {
    const { spawn } = recordingSpawn((child) =>
      child.emit('error', new Error('spawn xdg-open ENOENT')),
    );
    expect(await new SpawnOpener(spawn, 'linux', {}).open('https://example.com/')).toEqual({
      ok: false,
      error: { message: 'Could not start xdg-open: spawn xdg-open ENOENT' },
    });
  });

  it('reports spawn throwing synchronously', async () => {
    const spawn: SpawnFn = () => {
      throw new TypeError('bad argument');
    };
    expect(await new SpawnOpener(spawn, 'darwin', {}).open('https://example.com/')).toEqual({
      ok: false,
      error: { message: 'Could not start /usr/bin/open: bad argument' },
    });
  });

  it('reports a thrown non-error value', async () => {
    const spawn: SpawnFn = () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- testing defensive handling
      throw 'odd';
    };
    const result = await new SpawnOpener(spawn, 'linux', {}).open('https://example.com/');
    expect(result.ok ? null : result.error.message).toBe('Could not start xdg-open: odd');
  });
});

import { err, ok, type Platform, type Result } from '@link-handoff/core';
import type { SpawnOptions } from 'node:child_process';
import type { OpenFailure, UrlOpener } from '../ports.ts';
import { childEnvironment, openCommand, type Environment } from './command.ts';

/** The part of a child process the opener uses. */
export interface ChildProcessLike {
  once(event: 'spawn', listener: () => void): unknown;
  once(event: 'error', listener: (error: Error) => void): unknown;
  unref(): void;
}

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcessLike;

/**
 * Starts the platform opener detached and reports success as soon as the
 * process has started. It does not wait for the opener to exit: `xdg-open`
 * may block until the browser it started is closed.
 */
export class SpawnOpener implements UrlOpener {
  readonly #spawn: SpawnFn;
  readonly #platform: Platform;
  readonly #env: Environment;

  constructor(spawn: SpawnFn, platform: Platform, env: Environment) {
    this.#spawn = spawn;
    this.#platform = platform;
    this.#env = env;
  }

  open(url: string): Promise<Result<void, OpenFailure>> {
    const { command, args } = openCommand(this.#platform, url, this.#env);
    return new Promise((resolve) => {
      let child: ChildProcessLike;
      try {
        child = this.#spawn(command, args, {
          shell: false,
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          env: childEnvironment(this.#env),
        });
      } catch (error: unknown) {
        resolve(err({ message: describe(command, error) }));
        return;
      }
      child.once('error', (error) => {
        resolve(err({ message: describe(command, error) }));
      });
      child.once('spawn', () => {
        child.unref();
        resolve(ok(undefined));
      });
    });
  }
}

function describe(command: string, error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  return `Could not start ${command}: ${reason}`;
}

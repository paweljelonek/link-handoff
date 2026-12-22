import {
  PRODUCT_NAME,
  SUPPORTED_PROTOCOL,
  installLayout,
  isPlatform,
  type Platform,
  type UserDirectories,
} from '@link-handoff/core';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { isSea } from 'node:sea';
import { nodeLogFileSystem, writeAll } from './adapters/node.ts';
import { runCli } from './cli/cli.ts';
import {
  RegExeRegistry,
  nodeExec,
  nodeInstallFileSystem,
  unavailableRegistry,
} from './install/nodeInstallAdapters.ts';
import { FileLogger } from './logger.ts';
import { RecordingOpener } from './opener/recordingOpener.ts';
import { SpawnOpener } from './opener/spawnOpener.ts';
import type { UrlOpener } from './ports.ts';
import { runHost } from './runHost.ts';

// Replaced at build time by esbuild `define`.
declare const LINK_HANDOFF_VERSION: string;
declare const LINK_HANDOFF_TEST_BUILD: boolean;
declare const LINK_HANDOFF_EXTENSION_IDS: readonly string[];

const EXIT_OK = 0;
const EXIT_UNSUPPORTED_PLATFORM = 69;
const BROWSER_ORIGIN_PREFIX = 'chrome-extension://';
/** `node host.cjs …` and the single executable both put two entries before the arguments. */
const FIRST_ARGUMENT_INDEX = 2;
/** Test builds only: file that receives URLs instead of opening them. */
const TEST_OPENER_LOG_VARIABLE = 'LINK_HANDOFF_TEST_OPENER_LOG';

function createOpener(platform: Platform): UrlOpener {
  if (LINK_HANDOFF_TEST_BUILD) {
    const file = process.env[TEST_OPENER_LOG_VARIABLE];
    if (file !== undefined && file !== '') {
      return new RecordingOpener(file);
    }
  }
  return new SpawnOpener(spawn, platform, process.env);
}

function userDirectories(): UserDirectories {
  return {
    home: homedir(),
    xdgConfigHome: process.env['XDG_CONFIG_HOME'],
    xdgDataHome: process.env['XDG_DATA_HOME'],
    xdgStateHome: process.env['XDG_STATE_HOME'],
    localAppData: process.env['LOCALAPPDATA'],
  };
}

async function runHostMode(platform: Platform): Promise<number> {
  const { logDir } = installLayout(platform, userDirectories());
  const logger = new FileLogger(
    nodeLogFileSystem,
    platform,
    logDir,
    () => new Date(),
    (message) => {
      process.stderr.write(message);
    },
  );
  await runHost(
    { input: process.stdin, write: (frame) => writeAll(process.stdout, frame) },
    {
      opener: createOpener(platform),
      logger,
      hostInfo: { version: LINK_HANDOFF_VERSION, platform, protocol: SUPPORTED_PROTOCOL },
    },
  );
  return EXIT_OK;
}

async function main(args: readonly string[]): Promise<number> {
  const platform = process.platform;
  if (!isPlatform(platform)) {
    process.stderr.write(`${PRODUCT_NAME} does not support ${platform}\n`);
    return EXIT_UNSUPPORTED_PLATFORM;
  }
  const [first] = args;
  // Browsers start the host with the caller's origin as the first argument.
  if (first?.startsWith(BROWSER_ORIGIN_PREFIX) === true) {
    return runHostMode(platform);
  }
  return runCli(args, {
    platform,
    dirs: userDirectories(),
    fs: nodeInstallFileSystem,
    registry:
      platform === 'win32'
        ? new RegExeRegistry(nodeExec, process.env['SystemRoot'])
        : unavailableRegistry,
    version: LINK_HANDOFF_VERSION,
    executablePath: process.execPath,
    isSingleExecutable: isSea(),
    defaultExtensionIds: LINK_HANDOFF_EXTENSION_IDS,
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  });
}

main(process.argv.slice(FIRST_ARGUMENT_INDEX)).then(
  (code) => {
    // Exit explicitly: stdin stays open while the browser waits, which would keep the process alive.
    process.exit(code);
  },
  (error: unknown) => {
    process.stderr.write(
      `${PRODUCT_NAME}: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  },
);

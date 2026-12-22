import { defineConfig } from 'vitest/config';

/** Minimum coverage per area, in percent. The Go host checks its own (scripts/test-host.mjs). */
const CORE_COVERAGE = 90;
const EXTENSION_COVERAGE = 80;

const allMetrics = (percent: number) => ({
  lines: percent,
  functions: percent,
  branches: percent,
  statements: percent,
});

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'core',
          root: 'packages/core',
          include: ['test/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'extension',
          root: 'packages/extension',
          include: ['test/**/*.test.ts'],
          environment: 'node',
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      include: ['packages/*/src/**/*.ts'],
      exclude: [
        // Composition roots and pages only wire tested modules to browser APIs.
        'packages/extension/src/background/index.ts',
        'packages/extension/src/options/options.ts',
      ],
      thresholds: {
        'packages/core/src/**/*.ts': allMetrics(CORE_COVERAGE),
        'packages/extension/src/**/*.ts': allMetrics(EXTENSION_COVERAGE),
      },
    },
  },
});

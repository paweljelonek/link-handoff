import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const packageDir = fileURLToPath(new URL('.', import.meta.url));
const { values } = parseArgs({ options: { test: { type: 'boolean', default: false } } });
const { version } = JSON.parse(await readFile(new URL('package.json', import.meta.url), 'utf8'));
const extensionIdConfig = JSON.parse(
  await readFile(new URL('../../config/extension-ids.json', import.meta.url), 'utf8'),
);
// Every non-empty id in config/extension-ids.json may call the host.
const extensionIds = Object.entries(extensionIdConfig)
  .filter(([key, id]) => !key.startsWith('$') && typeof id === 'string' && id !== '')
  .map(([, id]) => id);

// The test build can record URLs instead of opening them (see main.ts); the
// release build drops that code entirely because the flag is a constant false.
await build({
  absWorkingDir: packageDir,
  entryPoints: ['src/main.ts'],
  outfile: values.test ? 'dist-test/host.cjs' : 'dist/host.cjs',
  bundle: true,
  // CommonJS: Node single executable applications run a CommonJS entry script.
  format: 'cjs',
  platform: 'node',
  target: 'node26',
  sourcemap: values.test,
  // Removes branches made constant by `define`, such as the test opener.
  minifySyntax: true,
  legalComments: 'none',
  define: {
    LINK_HANDOFF_VERSION: JSON.stringify(version),
    LINK_HANDOFF_TEST_BUILD: JSON.stringify(values.test),
    LINK_HANDOFF_EXTENSION_IDS: JSON.stringify(extensionIds),
  },
  logLevel: 'info',
});

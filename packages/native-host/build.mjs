import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const packageDir = fileURLToPath(new URL('.', import.meta.url));

// CommonJS output: Node single executable applications run a CommonJS entry script.
await build({
  absWorkingDir: packageDir,
  entryPoints: ['src/main.ts'],
  outfile: 'dist/host.cjs',
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node26',
  sourcemap: true,
  logLevel: 'info',
});

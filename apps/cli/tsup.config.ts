// The workspace bundle. Nothing publishes it: the compiled binary is the only
// artefact (ADR 0065). It stays because the regression suite spawns
// dist/cli.mjs and the docs site imports `macup/meta` (dist/meta.mjs) through
// the pnpm workspace.
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/cli.ts', 'src/meta.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  outDir: 'dist',
  outExtension: () => ({ js: '.mjs' }),
  dts: { entry: 'src/meta.ts' },
  clean: true,
  sourcemap: true,
  shims: false,
  splitting: false,
  minify: false,
  onSuccess: 'chmod +x dist/cli.mjs',
});

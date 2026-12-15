// The workspace bundle. Nothing publishes it: the compiled binary is the only
// artefact (ADR 0065). It stays because the regression suite spawns
// dist/cli.mjs and the docs site imports `macup/meta` (dist/meta.mjs) through
// the pnpm workspace.
import { defineConfig } from 'tsup';
import { buildCommit, commitDefine } from './scripts/build-commit';

export default defineConfig({
  entry: ['src/cli.ts', 'src/meta.ts'],
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  outDir: 'dist',
  outExtension: () => ({ js: '.mjs' }),
  dts: { entry: 'src/meta.ts' },
  clean: true,
  // The build tag beside the version (src/version.ts).
  define: { __MACUP_COMMIT__: commitDefine(buildCommit()) },
  sourcemap: true,
  shims: false,
  // The dashboard is a dynamic import() (ADR 0064). Without splitting, esbuild
  // inlines it and hoists its package imports to the top of cli.mjs, so every
  // verb would load OpenTUI. Splitting keeps it in a chunk of its own.
  splitting: true,
  minify: false,
  onSuccess: 'chmod +x dist/cli.mjs',
});

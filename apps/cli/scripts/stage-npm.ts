#!/usr/bin/env tsx
// Stages the three npm packages the release publishes (ADR 0065, ADR 0070):
//
//   dist/npm/macup-darwin-arm64  the compiled binary for Apple silicon
//   dist/npm/macup-darwin-x64    the compiled binary for Intel
//   dist/npm/macup               the launcher, which lists both as optional
//                                dependencies and runs the one installed
//   dist/npm/publish-order.txt   the package names, one per line, in the
//                                order to publish them
//
// The release workflow and scripts/npm-smoke.sh read publish-order.txt, so the
// list of packages to publish, and their order, is set here and nowhere else.
//
// All three take their version from apps/cli/package.json, the version the
// binary embeds, so they always move together. apps/cli itself is private:
// its manifest describes the workspace (the tsup bundle the tests and the docs
// site read), and nothing publishes it.
//
// Run after `pnpm build:binary --all`:
//   pnpm --filter macup stage:npm

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';

const CLI_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// The binary bundles OpenTUI's native library, so each binary package carries
// its LGPL text and the source pointer (#249).
const LICENSES = join(CLI_ROOT, 'licenses');
const ARCHES = ['arm64', 'x64'] as const;
/** The file under `out` that lists the package names in publish order. */
const PUBLISH_ORDER_FILE = 'publish-order.txt';

/** The fields of apps/cli/package.json the published manifests copy. */
export const CliManifest = z.looseObject({
  version: z.string().min(1),
  description: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  author: z.string().optional(),
  license: z.string().optional(),
  repository: z.unknown().optional(),
  bugs: z.unknown().optional(),
  homepage: z.string().optional(),
});
export type CliManifest = z.infer<typeof CliManifest>;

export interface StageOptions {
  /** apps/cli/package.json, parsed. */
  readonly manifest: CliManifest;
  /** The directory holding `macup-darwin-<arch>` for every architecture. */
  readonly binaries: string;
  readonly readme: string;
  readonly license: string;
  /** Emptied, then filled with one directory per package. */
  readonly out: string;
}

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function copyExecutable(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  chmodSync(to, 0o755);
}

/**
 * Write the three packages under `out`, and their names in publish order to
 * `out/publish-order.txt`.
 * @returns the package directories in the order to publish them: the binary
 * packages first, so the launcher never names a version that is not public.
 * @throws Error when a binary is missing from `binaries`.
 */
export function stageNpmPackages(opts: StageOptions): string[] {
  const { manifest, out } = opts;
  const { version } = manifest;
  const shared = {
    version,
    author: manifest.author,
    license: manifest.license,
    homepage: manifest.homepage,
    repository: manifest.repository,
    bugs: manifest.bugs,
  };

  rmSync(out, { recursive: true, force: true });
  const staged: string[] = [];

  for (const arch of ARCHES) {
    const name = `macup-darwin-${arch}`;
    const binary = join(opts.binaries, name);
    if (!existsSync(binary)) {
      throw new Error(
        `stage-npm: ${binary} does not exist. Build both binaries first with \`pnpm --filter macup build:binary --all\`.`,
      );
    }
    const dir = join(out, name);
    copyExecutable(binary, join(dir, 'bin', 'macup'));
    writeJson(join(dir, 'package.json'), {
      name,
      ...shared,
      description: `The macup binary for macOS on ${arch}. Install \`macup\`, which picks this package for you.`,
      os: ['darwin'],
      cpu: [arch],
      files: ['bin/macup', 'licenses', 'README.md', 'LICENSE.md'],
    });
    writeFileSync(
      join(dir, 'README.md'),
      `# ${name}\n\nThe compiled macup binary for macOS on ${arch}. Install [\`macup\`](https://www.npmjs.com/package/macup) instead: it depends on this package and runs it.\n`,
      'utf8',
    );
    copyFileSync(opts.license, join(dir, 'LICENSE.md'));
    mkdirSync(join(dir, 'licenses'), { recursive: true });
    for (const file of readdirSync(LICENSES)) {
      copyFileSync(join(LICENSES, file), join(dir, 'licenses', file));
    }
    staged.push(dir);
  }

  const dir = join(out, 'macup');
  copyExecutable(join(CLI_ROOT, 'npm', 'launcher.cjs'), join(dir, 'bin', 'macup.cjs'));
  writeJson(join(dir, 'package.json'), {
    name: 'macup',
    ...shared,
    description: manifest.description,
    keywords: manifest.keywords,
    os: ['darwin'],
    preferGlobal: true,
    bin: { macup: 'bin/macup.cjs' },
    files: ['bin/macup.cjs', 'README.md', 'LICENSE.md'],
    optionalDependencies: Object.fromEntries(
      ARCHES.map((arch) => [`macup-darwin-${arch}`, version]),
    ),
  });
  copyFileSync(opts.readme, join(dir, 'README.md'));
  copyFileSync(opts.license, join(dir, 'LICENSE.md'));
  staged.push(dir);

  writeFileSync(
    join(out, PUBLISH_ORDER_FILE),
    `${staged.map((pkg) => basename(pkg)).join('\n')}\n`,
    'utf8',
  );
  return staged;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const repo = resolve(CLI_ROOT, '..', '..');
  const staged = stageNpmPackages({
    manifest: CliManifest.parse(JSON.parse(readFileSync(join(CLI_ROOT, 'package.json'), 'utf8'))),
    binaries: join(CLI_ROOT, 'dist'),
    readme: join(repo, 'README.md'),
    license: join(repo, 'LICENSE.md'),
    out: join(CLI_ROOT, 'dist', 'npm'),
  });
  for (const dir of staged) console.log(dir);
}

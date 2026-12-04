// The release publishes three npm packages from what `stageNpmPackages`
// writes (ADR 0065): one per architecture holding the compiled binary, and the
// `macup` launcher that lists them. Their versions must move together, or the
// launcher would pull a binary from another release.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stageNpmPackages } from '../../../scripts/stage-npm';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'macup-stage-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const read = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, 'utf8'));

describe('stageNpmPackages', () => {
  it('writes two binary packages and a launcher that pins them, all at the CLI version', () => {
    const binaries = join(dir, 'dist');
    mkdirSync(binaries);
    for (const arch of ['arm64', 'x64']) {
      writeFileSync(join(binaries, `macup-darwin-${arch}`), `binary for ${arch}`, { mode: 0o755 });
    }
    const docs = join(dir, 'docs');
    mkdirSync(docs);
    writeFileSync(join(docs, 'README.md'), '# macup\n');
    writeFileSync(join(docs, 'LICENSE.md'), 'MIT\n');
    const out = join(dir, 'out');

    const staged = stageNpmPackages({
      manifest: {
        name: 'macup',
        version: '2.3.4',
        description: 'Keeps macOS dev packages current.',
        license: 'MIT',
        exports: { '.': './dist/cli.mjs', './meta': './dist/meta.mjs' },
        engines: { node: '>=20' },
        dependencies: { zod: '^4.0.0' },
      },
      binaries,
      readme: join(docs, 'README.md'),
      license: join(docs, 'LICENSE.md'),
      out,
    });

    // Binary packages first, so a launcher is never public before what it runs.
    // The release and npm-smoke.sh read the order from the file, not a copy.
    const order = ['macup-darwin-arm64', 'macup-darwin-x64', 'macup'];
    expect(staged).toEqual(order.map((n) => join(out, n)));
    expect(readFileSync(join(out, 'publish-order.txt'), 'utf8')).toBe(`${order.join('\n')}\n`);
    for (const arch of ['arm64', 'x64']) {
      const pkg = join(out, `macup-darwin-${arch}`);
      expect(read(join(pkg, 'package.json'))).toMatchObject({
        name: `macup-darwin-${arch}`,
        version: '2.3.4',
        os: ['darwin'],
        cpu: [arch],
      });
      expect(readFileSync(join(pkg, 'bin', 'macup'), 'utf8')).toBe(`binary for ${arch}`);
      expect(statSync(join(pkg, 'bin', 'macup')).mode & 0o111).not.toBe(0);
      // The binary bundles OpenTUI's native library, so its LGPL text ships too.
      expect(readFileSync(join(pkg, 'licenses', 'LGPL-2.1.txt'), 'utf8')).toContain(
        'LESSER GENERAL PUBLIC LICENSE',
      );
      expect(existsSync(join(pkg, 'licenses', 'OPENTUI-NATIVE.txt'))).toBe(true);
    }

    const launcher = read(join(out, 'macup', 'package.json'));
    expect(launcher).toMatchObject({
      name: 'macup',
      version: '2.3.4',
      description: 'Keeps macOS dev packages current.',
      bin: { macup: 'bin/macup.cjs' },
      optionalDependencies: { 'macup-darwin-arm64': '2.3.4', 'macup-darwin-x64': '2.3.4' },
    });
    // No `macup/meta`, no Node floor, and nothing to install beside the binary.
    for (const key of ['exports', 'main', 'engines', 'dependencies']) {
      expect(launcher).not.toHaveProperty(key);
    }
    expect(statSync(join(out, 'macup', 'bin', 'macup.cjs')).mode & 0o111).not.toBe(0);
    expect(readFileSync(join(out, 'macup', 'README.md'), 'utf8')).toBe('# macup\n');
  });
});

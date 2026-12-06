// src/bundles/ sits below src/commands/: the command layer imports the bundle
// modules, never the other way round (#399 part 9, #426 part 4). A bundle
// module that reaches up for a shared type or helper means that helper belongs
// lower down, as the detection pass and the mutation report now do in plugins/.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = resolve(fileURLToPath(new URL('../../../src', import.meta.url)));
const BUNDLES = join(SRC, 'bundles');
const COMMANDS = join(SRC, 'commands') + sep;
const SPECIFIER = /\bfrom\s+'([^']+)'|\bimport\(\s*'([^']+)'\s*\)/g;

describe('src/bundles/ layering', () => {
  it('imports nothing from src/commands/', () => {
    const upward = readdirSync(BUNDLES, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) =>
        [...readFileSync(join(BUNDLES, f), 'utf8').matchAll(SPECIFIER)]
          .map((m) => (m[1] ?? m[2]) as string)
          .filter((spec) => resolve(dirname(join(BUNDLES, f)), spec).startsWith(COMMANDS))
          .map((spec) => `${f}: ${spec}`),
      );
    expect(upward).toEqual([]);
  });
});

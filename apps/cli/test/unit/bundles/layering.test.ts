// src/bundles/ sits below src/commands/: the command layer imports the bundle
// modules, never the other way round (#399 part 9, #426 part 4). A bundle
// module that reaches up for a shared type or helper means that helper belongs
// lower down, as the detection pass and the mutation report now do in plugins/.

import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const BUNDLES = resolve(fileURLToPath(new URL('../../../src/bundles', import.meta.url)));
const SPECIFIER = /\bfrom\s+'([^']+)'|\bimport\(\s*'([^']+)'\s*\)/g;

describe('src/bundles/ layering', () => {
  it('imports nothing from src/commands/', () => {
    const upward = readdirSync(BUNDLES)
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) =>
        [...readFileSync(join(BUNDLES, f), 'utf8').matchAll(SPECIFIER)]
          .map((m) => m[1] ?? m[2])
          .filter((spec) => spec?.startsWith('../commands/'))
          .map((spec) => `${f}: ${spec}`),
      );
    expect(upward).toEqual([]);
  });
});

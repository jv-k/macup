// #349 part 2: the example bundles the docs guide links parse as bundle
// files, so a reader who copies one gets a file macup accepts (ADR 0041).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { BundleSchema } from '../../../src/bundles/schema';

const examples = fileURLToPath(new URL('../../../../../examples/bundles/', import.meta.url));

describe('the example bundles (#349)', () => {
  it.each(['base', 'team-baseline'])('%s.yaml parses with BundleSchema', async (name) => {
    const text = await readFile(`${examples}${name}.yaml`, 'utf8');
    const body = BundleSchema.parse(YAML.parse(text));
    // The filename is the identity, and a `name:` that is there must agree.
    expect(body.name ?? name).toBe(name);
  });
});

// The pill style and `notify` as the Settings window writes them (#698).
// Driven at the operation with a real ConfigStore over a mkdtemp applist,
// reading the file back after the write.

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { type PreferenceChange, writePreference } from '../../../src/plugins/operations';
import { writeApplistStore } from '../../fixtures/applist-store';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'macup-preference-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('writePreference', () => {
  // Catches a write that loses the person's comments, puts the key in the
  // wrong place, or leaves the change staged but unsaved.
  it.each<[PreferenceChange, unknown]>([
    [{ key: 'pills', value: 'square' }, { ui: { theme: 'nord', pills: 'square' } }],
    [
      { key: 'notify', value: true },
      { ui: { theme: 'nord' }, notify: true },
    ],
    [
      { key: 'notify', value: false },
      { ui: { theme: 'nord' }, notify: false },
    ],
  ])('writes %o and keeps the comments', async (change, written) => {
    const store = await writeApplistStore(
      dir,
      '# my tools\nversion: 1\nnpm: [typescript] # the compiler\nui:\n  theme: nord # my pick\n',
    );
    const result = await writePreference(store, change);
    expect(result.saved).toBe(true);
    const text = await readFile(join(dir, 'applist.yaml'), 'utf8');
    expect(text).toContain('# my tools');
    expect(text).toContain('# the compiler');
    expect(text).toContain('# my pick');
    expect(parse(text)).toEqual({ version: 1, npm: ['typescript'], ...(written as object) });
  });
});

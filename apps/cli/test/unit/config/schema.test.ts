import { describe, expect, it } from 'vitest';
import {
  ApplistSchema,
  SCHEMA_VERSION,
  formatApplistIssueLines,
  unknownApplistKeys,
} from '../../../src/config/schema';

describe('ApplistSchema', () => {
  it('accepts an empty object, defaulting all arrays and maps', () => {
    const result = ApplistSchema.parse({});
    expect(result).toEqual({
      version: SCHEMA_VERSION,
      appstore: [],
      npm: [],
      pnpm: [],
      pip: [],
      go: [],
      cargo: [],
      brew: { formulas: [], casks: [] },
      pins: {},
      skip: {},
      bundles: [],
      'bundle-definitions': {},
    });
  });

  it('defaults version on a file that predates the field (read as v1)', () => {
    expect(ApplistSchema.parse({ npm: ['typescript'] }).version).toBe(SCHEMA_VERSION);
  });

  it('preserves an explicit version', () => {
    expect(ApplistSchema.parse({ version: 1, npm: [] }).version).toBe(1);
  });

  it('rejects a non-integer or non-positive version', () => {
    expect(() => ApplistSchema.parse({ version: 0 })).toThrow();
    expect(() => ApplistSchema.parse({ version: 1.5 })).toThrow();
  });

  it('round-trips a full applist with packages, pins, and skip entries', () => {
    const input = {
      version: SCHEMA_VERSION,
      appstore: ['Xcode'],
      npm: ['typescript'],
      pnpm: ['prettier'],
      pip: ['ruff'],
      go: ['golang.org/x/tools/gopls'],
      cargo: ['ripgrep'],
      brew: { formulas: ['git'], casks: ['visual-studio-code'] },
      pins: { npm: { typescript: '5.3.3' } },
      skip: { brew: ['legacy-dep'] },
    };
    expect(ApplistSchema.parse(input)).toEqual({ ...input, bundles: [], 'bundle-definitions': {} });
  });

  it('rejects non-string entries in package lists', () => {
    expect(() => ApplistSchema.parse({ npm: [123] })).toThrow();
  });

  it('rejects non-string entries in nested brew lists', () => {
    expect(() => ApplistSchema.parse({ brew: { formulas: [123] } })).toThrow();
  });

  it('rejects non-string pin versions', () => {
    expect(() => ApplistSchema.parse({ pins: { npm: { typescript: 5.3 } } })).toThrow();
  });

  it('rejects non-array skip values', () => {
    expect(() => ApplistSchema.parse({ skip: { brew: 'not-an-array' } })).toThrow();
  });

  it('reads plugins.disabled, and names the valid ids for one it does not know (ADR 0099)', () => {
    expect(ApplistSchema.parse({ plugins: { disabled: ['pip'] } }).plugins).toEqual({
      disabled: ['pip'],
    });
    const bad = ApplistSchema.safeParse({ plugins: { disabled: ['nope'] } });
    expect(bad.success).toBe(false);
    expect(bad.error && formatApplistIssueLines(bad.error)).toEqual([
      'plugins.disabled[0]: unknown plugin `nope`: expected one of brew, npm, pnpm, pip, go, cargo, appstore, xcode, system',
    ]);
  });
});

describe('ApplistSchema: appstore entries (#730)', () => {
  // Catches a name-only applist that stops loading, an id read as a number,
  // and an entry with no name or a non-numeric id that loads anyway.
  it.each([
    ['a name', ['Bear'], ['Bear']],
    [
      'a name with a bare id',
      [{ name: 'Things 3', id: 904280696 }],
      [{ name: 'Things 3', id: '904280696' }],
    ],
    [
      'a name with a quoted id',
      [{ name: 'Things 3', id: '904280696' }],
      [{ name: 'Things 3', id: '904280696' }],
    ],
    ['an id that is not a number', [{ name: 'Things 3', id: 'abc' }], undefined],
    ['a negative id', [{ name: 'Things 3', id: -1 }], undefined],
    ['an id with no name', [{ id: 904280696 }], undefined],
  ])('reads %s', (_case, appstore, read) => {
    const result = ApplistSchema.safeParse({ appstore });
    expect(result.success ? result.data.appstore : undefined).toEqual(read);
  });
});

// #732: zod drops a top-level key it does not know, so a misspelt one tracked
// nothing in silence. Every key the schema declares is known, whichever plugin
// it belongs to and whether that plugin is disabled or on PATH.
describe('unknownApplistKeys', () => {
  it.each([
    { file: { brw: { formulas: ['jq'] } }, unknown: [{ key: 'brw', closest: 'brew' }] },
    {
      file: { npm: [], 'bundle-defintions': {} },
      unknown: [{ key: 'bundle-defintions', closest: 'bundle-definitions' }],
    },
    { file: { pip: ['black'], plugins: { disabled: ['pip'] }, ui: {}, notify: true }, unknown: [] },
    { file: null, unknown: [] },
  ])('finds $unknown in $file', ({ file, unknown }) => {
    expect(unknownApplistKeys(file)).toEqual(unknown);
  });
});

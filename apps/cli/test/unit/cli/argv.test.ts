import { describe, expect, it } from 'vitest';
import {
  extractApplistFlag,
  extractThemeFlag,
  extractVerbosityFlags,
  findUnknownTopLevelFlags,
  hasJsonFlag,
  prepareArgv,
  rewriteDeprecatedVerbAliases,
  rewriteFlagAliases,
} from '../../../src/cli/argv';
import { ErrUsage } from '../../../src/errors';

const KNOWN = new Set(['--verbose', '--debug', '--applist', '--log', '-h', '--help']);
const PLUGIN_IDS = new Set(['brew', 'npm']);

// argv is [node, script, ...userArgs], so the plugin sits at index 2 and the
// verb at index 3.
const argv = (...userArgs: string[]): string[] => ['node', 'cli.mjs', ...userArgs];

describe('hasJsonFlag (ADR 0056 rule 6)', () => {
  it.each([
    { argv: ['node', 'macup', 'brew', 'update', '--json'], json: true },
    { argv: ['node', 'macup', 'brew', 'update'], json: false },
    { argv: ['node', 'macup', 'brew', 'install', '--', '--json'], json: false },
  ])('$argv → $json, and leaves argv for the command to parse', ({ argv, json }) => {
    const before = [...argv];
    expect(hasJsonFlag(argv)).toBe(json);
    expect(argv).toEqual(before);
  });
});

describe('findUnknownTopLevelFlags', () => {
  it('flags an unknown --option (A-1)', () => {
    expect(findUnknownTopLevelFlags(['--bogus-flag'], KNOWN)).toEqual(['--bogus-flag']);
  });

  it('accepts a known flag', () => {
    expect(findUnknownTopLevelFlags(['--verbose'], KNOWN)).toEqual([]);
  });

  it('ignores the =value when matching (--applist=work.yaml)', () => {
    expect(findUnknownTopLevelFlags(['--applist=work.yaml'], KNOWN)).toEqual([]);
  });

  it('ignores positionals (non-dash tokens)', () => {
    expect(findUnknownTopLevelFlags(['brew', 'list'], KNOWN)).toEqual([]);
  });

  it('stops at the -- end-of-flags marker', () => {
    expect(findUnknownTopLevelFlags(['--', '--whatever'], KNOWN)).toEqual([]);
  });

  it('returns every unknown flag', () => {
    expect(findUnknownTopLevelFlags(['--a', '--debug', '--b'], KNOWN)).toEqual(['--a', '--b']);
  });
});

describe('rewriteDeprecatedVerbAliases (ADR 0031)', () => {
  it('rewrites `<plugin> add` to `track` and returns the deprecation notice', () => {
    const a = argv('brew', 'add', 'ripgrep');
    const notice = rewriteDeprecatedVerbAliases(a, PLUGIN_IDS);
    expect(a).toEqual(argv('brew', 'track', 'ripgrep'));
    expect(notice).toBe('add is deprecated; use track');
  });

  it('rewrites `<plugin> remove` to `untrack` and returns the deprecation notice', () => {
    const a = argv('npm', 'remove', 'typescript');
    const notice = rewriteDeprecatedVerbAliases(a, PLUGIN_IDS);
    expect(a).toEqual(argv('npm', 'untrack', 'typescript'));
    expect(notice).toBe('remove is deprecated; use untrack');
  });

  it('leaves argv untouched when the first token is not a known plugin', () => {
    const a = argv('restore', 'add');
    expect(rewriteDeprecatedVerbAliases(a, PLUGIN_IDS)).toBeNull();
    expect(a).toEqual(argv('restore', 'add'));
  });

  it('only rewrites the verb slot — a package literally named `add` is left alone', () => {
    const a = argv('brew', 'install', 'add');
    expect(rewriteDeprecatedVerbAliases(a, PLUGIN_IDS)).toBeNull();
    expect(a).toEqual(argv('brew', 'install', 'add'));
  });

  it('ignores a non-deprecated verb', () => {
    const a = argv('brew', 'list');
    expect(rewriteDeprecatedVerbAliases(a, PLUGIN_IDS)).toBeNull();
    expect(a).toEqual(argv('brew', 'list'));
  });

  it('returns null when there is no verb token', () => {
    const a = argv('brew');
    expect(rewriteDeprecatedVerbAliases(a, PLUGIN_IDS)).toBeNull();
    expect(a).toEqual(argv('brew'));
  });
});

describe('extractApplistFlag (#17)', () => {
  it('reads the space-separated spelling and strips both tokens', () => {
    const a = argv('--applist', 'work.yaml', 'brew', 'list');
    expect(extractApplistFlag(a)).toBe('work.yaml');
    expect(a).toEqual(argv('brew', 'list'));
  });

  it('reads the --applist=<path> spelling and strips the one token', () => {
    const a = argv('--applist=work.yaml', 'brew', 'list');
    expect(extractApplistFlag(a)).toBe('work.yaml');
    expect(a).toEqual(argv('brew', 'list'));
  });

  it('returns undefined and leaves argv alone when the flag is absent', () => {
    const a = argv('brew', 'list');
    expect(extractApplistFlag(a)).toBeUndefined();
    expect(a).toEqual(argv('brew', 'list'));
  });

  it('keeps a path that looks like a flag when spelled with =', () => {
    const a = argv('--applist=--weird.yaml', 'brew', 'list');
    expect(extractApplistFlag(a)).toBe('--weird.yaml');
    expect(a).toEqual(argv('brew', 'list'));
  });

  it('rejects a trailing --applist with no value', () => {
    expect(() => extractApplistFlag(argv('--applist'))).toThrow(ErrUsage);
  });

  it('rejects --applist followed by another flag rather than eating it', () => {
    expect(() => extractApplistFlag(argv('--applist', '--json'))).toThrow(ErrUsage);
  });

  it('rejects an empty value in either spelling', () => {
    expect(() => extractApplistFlag(argv('--applist='))).toThrow(ErrUsage);
    expect(() => extractApplistFlag(argv('--applist', ''))).toThrow(ErrUsage);
  });

  it('exits non-zero for a usage error', () => {
    try {
      extractApplistFlag(argv('--applist'));
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ErrUsage);
      expect((err as ErrUsage).exitCode).toBe(1);
    }
  });

  it('takes the last --applist when repeated, matching flag convention', () => {
    const a = argv('--applist', 'a.yaml', 'brew', '--applist=b.yaml', 'list');
    expect(extractApplistFlag(a)).toBe('b.yaml');
    expect(a).toEqual(argv('brew', 'list'));
  });

  it('leaves an --applist after the -- end-of-flags marker for the command', () => {
    const a = argv('brew', 'track', '--', '--applist', 'x.yaml');
    expect(extractApplistFlag(a)).toBeUndefined();
    expect(a).toEqual(argv('brew', 'track', '--', '--applist', 'x.yaml'));
  });
});

// #248: --theme rides the same extraction as --applist, which the block above
// covers rule by rule. What differs is the name and the word in the error.
describe('extractThemeFlag (#248)', () => {
  it.each([
    ['--theme <name>', ['--theme', 'nord', 'brew', 'list'], 'nord'],
    ['--theme=<name>', ['brew', 'list', '--theme=nord'], 'nord'],
  ])('reads %s and strips it', (_spelling, args, theme) => {
    const a = argv(...args);
    expect(extractThemeFlag(a)).toBe(theme);
    expect(a).toEqual(argv('brew', 'list'));
  });

  it.each([
    ['a bare --theme', ['--theme']],
    ['an empty --theme=', ['--theme=']],
    ['--theme followed by a flag', ['--theme', '--json']],
  ])('refuses %s, naming a theme name as what is missing', (_case, args) => {
    try {
      extractThemeFlag(argv(...args));
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ErrUsage);
      expect((err as ErrUsage).exitCode).toBe(1);
      expect((err as ErrUsage).message).toBe('--theme requires a theme name (e.g. --theme nord)');
    }
  });
});

// The startup order (#150): the global modifiers come out of argv before
// either alias rewrite reads its slot. Both rewrites inspect fixed positions
// (argv[2], argv[3]), so a leading `--applist w.yaml` or `--verbose` left in
// place would push the word they look for out of reach.
describe('prepareArgv strips the global modifiers before the alias rewrites', () => {
  it.each([
    {
      given: ['--applist', 'w.yaml', 'version'],
      args: ['--version'],
      applist: 'w.yaml',
      notice: null,
    },
    {
      given: ['--debug', 'version'],
      args: ['--version'],
      flags: { debug: true, verbose: false },
      notice: null,
    },
    {
      given: ['--verbose', 'brew', 'add', 'rg'],
      args: ['brew', 'track', 'rg'],
      flags: { debug: false, verbose: true },
      notice: 'add is deprecated; use track',
    },
    {
      given: ['--log', 'x.log', 'brew', 'remove', 'rg'],
      args: ['brew', 'untrack', 'rg'],
      log: 'x.log',
      notice: 'remove is deprecated; use untrack',
    },
  ])('$given', ({ given, args, applist, log, flags, notice }) => {
    const a = argv(...given);
    const prepared = prepareArgv(a, PLUGIN_IDS);
    expect(a).toEqual(argv(...args));
    expect(prepared).toEqual({
      applist,
      log,
      theme: undefined,
      dashboard: false,
      flags: flags ?? { debug: false, verbose: false },
      deprecatedVerbNotice: notice,
    });
  });
});

// #146: `install`/`update` no longer declare a per-command `verbose` flag, so
// `--verbose` after the verb is the global stripper's to consume, wherever it
// sits. Nothing accepted before the removal stops being accepted.
describe('--verbose is stripped wherever it appears (#146)', () => {
  it('consumes a trailing --verbose after the verb and its packages', () => {
    const a = argv('brew', 'update', 'ripgrep', '--verbose');
    expect(extractVerbosityFlags(a)).toEqual({ debug: false, verbose: true });
    expect(a).toEqual(argv('brew', 'update', 'ripgrep'));
  });

  it('consumes the -V short form between the verb and a package', () => {
    const a = argv('brew', 'install', '-V', 'ripgrep');
    expect(extractVerbosityFlags(a)).toEqual({ debug: false, verbose: true });
    expect(a).toEqual(argv('brew', 'install', 'ripgrep'));
  });

  it('leaves -v alone: that spelling is the version flag, not verbosity', () => {
    const a = argv('brew', 'install', '-v');
    expect(extractVerbosityFlags(a)).toEqual({ debug: false, verbose: false });
    expect(a).toEqual(argv('brew', 'install', '-v'));
  });
});

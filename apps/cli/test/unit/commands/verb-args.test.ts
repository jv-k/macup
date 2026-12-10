// #437: one module reads a plugin verb's command line, and each verb's Subtype
// default lives on the catalogue. The table uses a synthetic alpha/beta
// subtype table, so a rule that reads brew's flag names by literal name
// fails here. The args come from citty's own parse over the verb's ArgsDef,
// the same object the command tree hands a run body.

import { parseArgs } from 'citty';
import { describe, expect, it } from 'vitest';
import { type SubtypeDefault, pluginSurface } from '../../../src/cli/surface';
import { readSubtypeArgs, readVerbArgs } from '../../../src/commands/verb-args';
import { ErrUsage } from '../../../src/errors';
import type { Plugin, PluginManifest } from '../../../src/plugins/types';

function mkPlugin(id: string, subtypes?: PluginManifest['subtypes']): Plugin {
  return {
    manifest: {
      id,
      displayName: id,
      supportedOS: ['darwin'],
      requires: [],
      configKeys: ['npm', 'pnpm'],
      ...(subtypes ? { subtypes } : {}),
      capabilities: {
        list: true,
        install: true,
        update: true,
        track: true,
        untrack: true,
        outdated: true,
      },
    },
    check: async () => {},
    list: async () => [],
  };
}

const widget = mkPlugin('widget', [
  { id: 'alpha', displayName: 'Alpha', kind: 'alpha', configKey: 'npm', flag: 'alpha' },
  { id: 'beta', displayName: 'Beta', kind: 'beta', configKey: 'pnpm', flag: 'beta' },
]);
const plain = mkPlugin('plain');
const solo = mkPlugin('solo', [
  { id: 'alpha', displayName: 'Alpha', kind: 'alpha', configKey: 'npm', flag: 'alpha' },
]);
const PLUGINS = { widget, plain, solo };
type PluginId = keyof typeof PLUGINS;

// One verb per Subtype default, each taking names so every row can carry one.
const VERB_FOR: Record<SubtypeDefault, 'list' | 'install' | 'skip'> = {
  every: 'list',
  first: 'install',
  flat: 'skip',
};

// What `fn` throws, or undefined when it returns.
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  return undefined;
}

function read(plugin: Plugin, subtypeDefault: SubtypeDefault, rawArgs: string[]) {
  const verb = pluginSurface(plugin.manifest).verbs.find(
    (v) => v.name === VERB_FOR[subtypeDefault],
  );
  if (!verb) throw new Error(`no ${VERB_FOR[subtypeDefault]} verb`);
  expect(verb.subtypeDefault).toBe(subtypeDefault);
  return readVerbArgs(plugin, verb, { args: parseArgs(rawArgs, verb.args), rawArgs });
}

describe('readVerbArgs', () => {
  // [rawArgs, plugin, the subtype under every, under first, under flat, the names]
  type Row = [
    string[],
    PluginId,
    string | undefined,
    string | undefined,
    string | undefined,
    string[],
  ];
  const rows: Row[] = [
    [['foo'], 'widget', undefined, 'alpha', undefined, ['foo']],
    [['--subtype=beta', 'foo'], 'widget', 'beta', 'beta', 'beta', ['foo']],
    [['--subtype', 'beta', 'foo'], 'widget', 'beta', 'beta', 'beta', ['foo']],
    [['--beta', 'foo'], 'widget', 'beta', 'beta', 'beta', ['foo']],
    [['--alpha', 'foo'], 'widget', 'alpha', 'alpha', 'alpha', ['foo']],
    [['foo', '--subtype='], 'widget', undefined, 'alpha', undefined, ['foo']],
    [['--beta', 'foo', '--', 'bar'], 'widget', 'beta', 'beta', 'beta', ['foo', 'bar']],
    [['foo'], 'plain', undefined, undefined, undefined, ['foo']],
    [['foo'], 'solo', undefined, undefined, undefined, ['foo']],
  ];

  it.each(rows)(
    '%j on %s: a flag names the subtype, else the verb default does',
    (rawArgs, id, every, first, flat, names) => {
      const expected = { every, first, flat };
      for (const d of ['every', 'first', 'flat'] as const) {
        expect(read(PLUGINS[id], d, rawArgs), d).toEqual({ subtype: expected[d], names });
      }
    },
  );

  const errors: [string[], PluginId, RegExp][] = [
    [['--alpha', '--beta', 'foo'], 'widget', /^--alpha and --beta are mutually exclusive$/],
    [
      ['--subtype=bogus', 'foo'],
      'widget',
      /^unknown subtype "bogus" for widget\. Valid: alpha, beta$/,
    ],
    [['foo', '--x'], 'widget', /^unknown option --x for `macup widget (list|install|skip)`$/],
    // The flag check runs first, so an unknown flag wins over a bad subtype.
    [['foo', '--subtype=bogus', '--x'], 'widget', /^unknown option --x for/],
    [
      ['foo', '--', '-rf'],
      'widget',
      /^-rf is not a package name: a name cannot start with a dash$/,
    ],
    [['--subtype=alpha', 'foo'], 'plain', /^unknown option --subtype for/],
  ];

  it.each(errors)('%j on %s is an ErrUsage under every default', (rawArgs, id, message) => {
    for (const d of ['every', 'first', 'flat'] as const) {
      const err = thrown(() => read(PLUGINS[id], d, rawArgs));
      expect(err, d).toBeInstanceOf(ErrUsage);
      expect(err, d).toMatchObject({ exitCode: 1, message: expect.stringMatching(message) });
    }
  });
});

describe('readSubtypeArgs', () => {
  it('applies the default it is given, and rejects --subtype on a plugin with none', () => {
    expect(readSubtypeArgs(widget, {}, 'first')).toBe('alpha');
    const err = thrown(() => readSubtypeArgs(plain, { subtype: 'x' }, 'first'));
    expect(err).toBeInstanceOf(ErrUsage);
    expect(err).toMatchObject({
      exitCode: 1,
      message: 'plugin "plain" has no subtypes; --subtype=x is invalid',
    });
  });
});

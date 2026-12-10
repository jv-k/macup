// #438: the completion model holds every slot decision, so the three shells
// cannot disagree about what TAB offers. Each test here is a slot rule, read
// once off the model over the built-ins, the composite and a synthetic
// subtyped plugin. The renderer tests prove each shell writes every node.

import { describe, expect, it } from 'vitest';
import {
  BUNDLE_NAME_LOOKUP,
  BUNDLE_VERBS,
  COMPLETABLE_COMMANDS,
  DISABLED_PLUGIN_LOOKUP,
  ENABLED_PLUGIN_LOOKUP,
  GLOBAL_FLAGS,
  nounFlags,
  nounVerbFlags,
  pluginSurface,
} from '../../../src/cli/surface';
import { withComposite } from '../../../src/commands/composite';
import { SUPPORTED_SHELLS } from '../../../src/commands/shell';
import {
  type HeadNode,
  type NounNode,
  type VerbNounNode,
  completionModel,
} from '../../../src/completions/model';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import type { Plugin } from '../../../src/plugins/types';

// A subtyped plugin no built-in resembles, so the model is shown to read the
// manifest table rather than to know brew (#138).
const widget: Plugin = {
  manifest: {
    id: 'widget',
    displayName: 'Widget',
    supportedOS: ['darwin'],
    requires: [],
    configKeys: ['npm', 'pnpm'],
    subtypes: [
      { id: 'alpha', displayName: 'Alpha', kind: 'alpha', configKey: 'npm', flag: 'alpha' },
      { id: 'beta', displayName: 'Beta', kind: 'beta', configKey: 'pnpm', flag: 'beta' },
    ],
    capabilities: {
      list: true,
      install: true,
      update: false,
      track: true,
      untrack: false,
      outdated: false,
    },
  },
  check: async () => {},
  list: async () => [],
};

const plugins = withComposite([...BUILTIN_PLUGINS, widget]);
const model = completionModel(plugins);
const head = (word: string): HeadNode | undefined => model.heads.find((h) => h.word === word);
const verbsOf = (word: string) => {
  const node = head(word);
  return node && node.kind !== 'noun' ? node.verbs : [];
};
const nouns = model.heads.filter((h): h is NounNode => h.kind === 'noun');

describe('completionModel', () => {
  it('the root offers every plugin with its display name, `all` included, every noun with its description, and every global flag with its alias', () => {
    expect(
      model.heads.filter((h) => h.kind === 'plugin').map((h) => [h.word, h.description]),
    ).toEqual(plugins.map((p) => [p.manifest.id, p.manifest.displayName]));
    expect(head('all')?.kind).toBe('plugin');
    expect(
      model.heads.filter((h) => h.kind !== 'plugin').map((h) => [h.word, h.description]),
    ).toEqual(COMPLETABLE_COMMANDS.map((c) => [c.name, c.description]));
    expect(head('help')).toBeUndefined();
    expect(model.globalFlags.map((f) => [f.word, f.alias, f.description])).toEqual(
      GLOBAL_FLAGS.map((f) => [`--${f.name}`, f.alias && `-${f.alias}`, f.description]),
    );
  });

  // #146, #148: a plugin offers exactly the verbs its manifest admits, and a
  // verb exactly the flags the parser accepts, with the subtype shortcuts in
  // place of `--subtype`.
  it('a disabled plugin is still offered after the rest, marked disabled (ADR 0099)', () => {
    const pip = BUILTIN_PLUGINS.find((p) => p.manifest.id === 'pip') as Plugin;
    const enabled = BUILTIN_PLUGINS.filter((p) => p !== pip);
    const heads = completionModel(withComposite(enabled), [pip]).heads.filter(
      (h) => h.kind === 'plugin',
    );
    expect(heads.at(-1)).toMatchObject({ word: 'pip', description: 'pip (global) (disabled)' });
  });

  it('each plugin holds its surface verbs, and each verb its completable flags (#146)', () => {
    for (const plugin of plugins) {
      expect(head(plugin.manifest.id)?.kind).toBe('plugin');
      expect(verbsOf(plugin.manifest.id), plugin.manifest.id).toEqual(
        pluginSurface(plugin.manifest).verbs.map((v) => ({
          word: v.name,
          flags: v.flags.filter((f) => f.inCompletions).map((f) => f.flag),
        })),
      );
    }
    expect(verbsOf('widget').find((v) => v.word === 'pin')?.flags).toEqual(['--alpha', '--beta']);
  });

  // #347, ADR 0082 decision 9: the verbs that take an existing bundle's name
  // look the names up at TAB time. `create` takes a new name and `fetch` a
  // reference, so they look up nothing.
  it('bundle holds its verbs, each with its flags, and the name lookup on the verbs that take a name (#347)', () => {
    const bundle = head('bundle') as VerbNounNode;
    expect(bundle.kind).toBe('verb-noun');
    expect(bundle.verbs).toEqual(
      BUNDLE_VERBS.map((v) => ({
        word: v.name,
        description: v.description,
        flags: nounVerbFlags(v).map((f) => f.flag),
        ...(v.names ? { names: v.names } : {}),
      })),
    );
    expect(bundle.verbs.filter((v) => v.names).map((v) => v.word)).toEqual([
      'show',
      'install',
      'uninstall',
      'add',
      'remove',
      'export',
      'update',
      'diff',
    ]);
  });

  // ADR 0099, #696: each verb completes the ids it can act on, so the two
  // verbs never share a lookup.
  it('plugins holds disable and enable, the enabled ids after disable and the disabled after enable', () => {
    const verbs = (head('plugins') as VerbNounNode).verbs;
    // Each takes several ids, so every slot after the verb offers them.
    expect(verbs.map((v) => [v.word, v.names, v.flags, v.repeatNames])).toEqual([
      ['disable', ENABLED_PLUGIN_LOOKUP, ['--dry-run', '--json'], true],
      ['enable', DISABLED_PLUGIN_LOOKUP, ['--dry-run', '--json'], true],
    ]);
    expect(model.lookups).toEqual([
      ENABLED_PLUGIN_LOOKUP,
      DISABLED_PLUGIN_LOOKUP,
      BUNDLE_NAME_LOOKUP,
    ]);
  });

  it('each shell noun offers the shells, and no other noun does', () => {
    expect(nouns.filter((n) => n.shells.length > 0).map((n) => n.word)).toEqual([
      'init',
      'completions',
      'install-completions',
    ]);
    for (const n of nouns.filter((n) => n.shells.length > 0)) {
      expect(n.shells, n.word).toEqual(SUPPORTED_SHELLS);
    }
  });

  // #14: bare `macup init` has flags of its own. A noun's flags sit on the
  // noun's node, and every shell offers them at every position after it.
  it('each noun holds the flags it accepts (#14)', () => {
    for (const n of nouns) {
      const entry = COMPLETABLE_COMMANDS.find((c) => c.name === n.word);
      expect(n.flags, n.word).toEqual(entry ? nounFlags(entry).map((f) => f.flag) : []);
    }
    expect(nouns.find((n) => n.word === 'init')?.flags).toEqual([
      '--dry-run',
      '--force',
      '--prune',
    ]);
  });

  // #16, #17: a flag that takes a path completes a file after it, and is
  // offered past the head word as well as before it.
  it('--applist and --log take a path, --theme one of its words, and the three are offered anywhere (#16, #17)', () => {
    const taking = model.globalFlags
      .filter((f) => f.anywhere)
      .map((f) => [f.word, f.path ? 'path' : f.value ? 'words' : 'none']);
    expect(taking).toEqual([
      ['--applist', 'path'],
      ['--log', 'path'],
      ['--theme', 'words'],
    ]);
  });
});

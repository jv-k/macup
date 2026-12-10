// The command tree is a consumer of the operations (ADR 0054, #144): parse
// the flags, call the operation, render. What it owns is the flag-to-scope
// mapping, so one case per verb proves that each flag and positional reaches
// the operation, observed at the plugin's spies and the store thunk, and
// nothing more. The behaviour behind the flags (tracked scoping, the
// selection, continue past a failed ref, the health check, the dry run that
// runs nothing) is proven at the operations in
// test/integration/plugins/operations*.test.ts, and the rendering in
// install-report, update-report and list-json-error, one case per shape.

import { runCommand } from 'citty';
import type { CommandDef, SubCommandsDef } from 'citty';
import { type Mock, describe, expect, it } from 'vitest';
import { commandsFromManifest } from '../../../src/commands/from-manifest';
import type { Plugin } from '../../../src/plugins/types';
import { tempApplist } from '../../fixtures/applist';
import {
  captureConsole,
  commandFor,
  fakeDeps,
  fakeSubtypedPlugin,
} from '../../fixtures/fake-plugin';

const refsPerCall = (verb: Mock) => verb.mock.calls.map((c) => c[1]);
const optsPerCall = (verb: Mock) => verb.mock.calls.map((c) => c[2]);

describe('each flag reaches the operation (#144)', () => {
  const applist = tempApplist();
  captureConsole();

  // `--all` reads the applist since #5, to mark the tracked rows; that
  // read is proven in list-json-error.
  it('list: the subtype shortcut and --only-outdated scope the listing', async () => {
    const plugin = fakeSubtypedPlugin({ outdated: ['alpha'] });
    const tree = commandsFromManifest(
      plugin,
      fakeDeps(applist, { applist: 'brew:\n  casks:\n    - tracked\n' }),
    );
    const list = (tree.subCommands as SubCommandsDef).list as CommandDef;

    await runCommand(list, { rawArgs: ['--cask', '--only-outdated', '--all'] });

    expect(plugin.list).toHaveBeenCalledWith(expect.anything(), {
      subtype: 'casks',
      onlyOutdated: true,
    });
  });

  it('install: the positionals become refs of the subtype and --dry-run reaches each attempt; with no positional, the tracked applist does', async () => {
    const named = fakeSubtypedPlugin();
    await runCommand(commandFor(named, applist, { verb: 'install' }), {
      rawArgs: ['--cask', 'alpha', 'beta', '--dry-run'],
    });

    expect(refsPerCall(named.install as Mock)).toEqual([
      [{ kind: 'cask', name: 'alpha', subtype: 'casks' }],
      [{ kind: 'cask', name: 'beta', subtype: 'casks' }],
    ]);
    expect(optsPerCall(named.install as Mock)).toEqual([{ dryRun: true }, { dryRun: true }]);

    const tracked = fakeSubtypedPlugin();
    await runCommand(
      commandFor(tracked, applist, {
        verb: 'install',
        applist: 'brew:\n  casks:\n    - gamma\n',
      }),
      { rawArgs: ['--cask', '--dry-run'] },
    );

    expect(refsPerCall(tracked.install as Mock)).toEqual([
      [{ kind: 'cask', name: 'gamma', subtype: 'casks' }],
    ]);
  });

  it('update: --all lifts the tracked scoping and --dry-run reaches each attempt; a positional restricts to that name', async () => {
    // alpha is tracked, beta is not: without --all only alpha would update.
    const all = fakeSubtypedPlugin({ outdated: ['alpha', 'beta'] });
    await runCommand(
      commandFor(all, applist, { verb: 'update', applist: 'brew:\n  casks:\n    - alpha\n' }),
      { rawArgs: ['--cask', '--all', '--dry-run'] },
    );

    expect(all.list).toHaveBeenCalledWith(expect.anything(), {
      subtype: 'casks',
      onlyOutdated: true,
    });
    expect(refsPerCall(all.update as Mock)).toEqual([
      [{ kind: 'cask', name: 'alpha' }],
      [{ kind: 'cask', name: 'beta' }],
    ]);
    expect(optsPerCall(all.update as Mock)).toEqual([{ dryRun: true }, { dryRun: true }]);

    const named = fakeSubtypedPlugin({ outdated: ['alpha', 'beta'] });
    await runCommand(
      commandFor(named, applist, { verb: 'update', applist: 'brew:\n  casks:\n    - alpha\n' }),
      { rawArgs: ['--cask', 'beta'] },
    );

    expect(refsPerCall(named.update as Mock)).toEqual([[{ kind: 'cask', name: 'beta' }]]);
    expect(optsPerCall(named.update as Mock)).toEqual([{ dryRun: false }]);
  });
});

// #437: the subtype a verb acts on comes from the verb's Subtype default and
// the manifest's own flag names, never brew's. The shortcut flags here are
// `alpha` and `beta`; the applist keys stay brew's because the schema knows
// no others.
describe("a subtyped plugin whose flags are not brew's (#437)", () => {
  const applist = tempApplist();
  captureConsole();

  function alphaBetaPlugin(): Plugin {
    const base = fakeSubtypedPlugin();
    return {
      ...base,
      manifest: {
        ...base.manifest,
        subtypes: [
          {
            id: 'alpha',
            displayName: 'Alpha',
            kind: 'formula',
            configKey: 'brew.formulas',
            flag: 'alpha',
          },
          { id: 'beta', displayName: 'Beta', kind: 'cask', configKey: 'brew.casks', flag: 'beta' },
        ],
      },
    };
  }

  it('list --beta lists only beta, and pin --beta writes the beta pin, not the flat one', async () => {
    const plugin = alphaBetaPlugin();
    const deps = fakeDeps(applist);
    const tree = commandsFromManifest(plugin, deps).subCommands as SubCommandsDef;

    await runCommand(tree.list as CommandDef, { rawArgs: ['--beta'] });
    expect(plugin.list).toHaveBeenCalledWith(expect.anything(), {
      subtype: 'beta',
      onlyOutdated: false,
    });

    await runCommand(tree.pin as CommandDef, { rawArgs: ['--beta', 'foo', '1.0'] });
    const policy = (await deps.getStore()).selectionFor('fake');
    expect(policy.pinned.size).toBe(0);
    expect(policy.bySubtype?.get('beta')?.pinned.get('foo')).toBe('1.0');
  });
});

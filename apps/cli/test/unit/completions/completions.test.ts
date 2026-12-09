import { describe, expect, it } from 'vitest';
import { BUNDLE_NAME_LOOKUP } from '../../../src/cli/surface';
import { generateBashCompletions } from '../../../src/completions/bash';
import { fishQuoted, generateFishCompletions } from '../../../src/completions/fish';
import { boundedLookup } from '../../../src/completions/lookup';
import { generateZshCompletions } from '../../../src/completions/zsh';
import type { Plugin, PluginManifest } from '../../../src/plugins/types';

function mkPlugin(id: string, extra?: Partial<PluginManifest>): Plugin {
  return {
    manifest: {
      id,
      displayName: id,
      supportedOS: ['darwin'],
      requires: [],
      configKeys: [],
      capabilities: {
        list: true,
        install: true,
        update: true,
        track: true,
        untrack: true,
        outdated: true,
      },
      ...extra,
    },
    check: async () => {},
    list: async () => [],
  };
}

const plugins: Plugin[] = [
  mkPlugin('brew', {
    subtypes: [
      { id: 'formulas', kind: 'formula', configKey: 'brew.formulas', flag: 'formula' },
      { id: 'casks', kind: 'cask', configKey: 'brew.casks', flag: 'cask' },
    ],
  }),
  mkPlugin('npm'),
];

describe('generateZshCompletions', () => {
  const out = generateZshCompletions(plugins);

  it('starts with #compdef macup', () => {
    expect(out).toMatch(/^#compdef macup/);
  });

  it('omits the deprecated add/remove aliases (ADR 0031)', () => {
    // Commands are emitted as `'<verb>[<verb>]'`; the aliases dispatch via an
    // argv rewrite, not a subcommand, so they must never be offered.
    expect(out).not.toContain("'add[add]'");
    expect(out).not.toContain("'remove[remove]'");
  });

  it('offers the command nouns, and never their old flag spellings', () => {
    // `macup restore` is a command, not `--restore` (ADR 0029). Offering a
    // flag the CLI now rejects would be worse than offering nothing.
    expect(out).toContain("'restore:Restore the applist from a backup'");
    expect(out).toContain("'doctor:Run a self-diagnostic report'");
    expect(out).not.toContain('--restore');
    expect(out).not.toContain('--config[');
    expect(out).not.toContain('--plugins[');
  });

  it('contains a _macup function definition', () => {
    expect(out).toContain('_macup()');
  });

  it('groups plugins under a "plugin" heading, the glossary term (#192)', () => {
    // CONTEXT.md retires "backend" and avoids "package manager": not every
    // plugin drives one. The heading is the text zsh shows above the group.
    expect(out).toContain("_describe -t plugins 'plugin' plugins");
    expect(out).not.toContain("'package manager'");
    expect(out).not.toContain("'backend'");
  });

  it('offers the shells to the commands that take one', () => {
    // `--completions=<shell>` got this free from its value spec. As a
    // command (ADR 0029) the shells have to be offered explicitly, or the
    // move would quietly cost a completion that used to work.
    expect(out).toContain("completions) _values 'shell' 'zsh' 'bash' 'fish' ;;");
    expect(out).toContain("install-completions) _values 'shell' 'zsh' 'bash' 'fish' ;;");
    expect(out).toContain("init) _values 'shell' 'zsh' 'bash' 'fish' ;;");
  });

  it('attaches each plugin displayName as its completion description', () => {
    // Test mock sets displayName = id, so the entry round-trips as id:id.
    expect(out).toContain("'brew:brew'");
    expect(out).toContain("'npm:npm'");
  });
});

describe('generateBashCompletions', () => {
  const out = generateBashCompletions(plugins);

  it('defines a _macup completion function', () => {
    expect(out).toContain('_macup()');
  });

  it('registers via `complete -F _macup macup`', () => {
    expect(out).toContain('complete -F _macup macup');
  });
});

describe('generateFishCompletions', () => {
  const out = generateFishCompletions(plugins);

  it('uses `complete -c macup` directives', () => {
    expect(out).toContain('complete -c macup');
  });

  it('escapes a backslash, a quote and a dollar inside a double-quoted description', () => {
    expect(fishQuoted('a\\b "c" $d')).toBe('a\\\\b \\"c\\" \\$d');
  });
});

// #17: --applist takes a path, so every shell must both offer the flag and
// complete a filename after it — an unlisted global flag is invisible to tab
// completion even though the CLI accepts it.
describe('--applist completion (#17)', () => {
  it('zsh offers --applist with file completion', () => {
    const out = generateZshCompletions(plugins);
    expect(out).toContain('--applist');
    expect(out).toMatch(/--applist\[[^\]]*\]:[^:]*:_files/);
  });

  it('bash offers --applist among the global flags and completes a file after it', () => {
    const out = generateBashCompletions(plugins);
    expect(out).toContain('--applist');
    expect(out).toContain('compgen -f');
  });

  it('fish offers --applist and completes a path after it', () => {
    const out = generateFishCompletions(plugins);
    expect(out).toContain('-l applist');
    expect(out).toMatch(/-l applist[^\n]*-r -F/);
  });
});

// #17: the flag is usable alongside plugin/action args, so completion has to
// offer it past position 1 too — `macup brew list --app<TAB>` was dead.
describe('--applist completes past the first position (#17)', () => {
  it('bash offers it wherever a flag can go', () => {
    const out = generateBashCompletions(plugins);
    const afterFirstPosition = out.slice(out.indexOf('COMP_CWORD} -ge 3'));
    expect(afterFirstPosition).toContain('--applist');
  });
});

// #16: --log takes a path, so every shell must offer it and complete a file
// after it, in the same positions --applist works in.
describe('--log completion (#16)', () => {
  it('zsh offers --log with file completion', () => {
    expect(generateZshCompletions(plugins)).toMatch(/--log\[[^\]]*\]:[^:]*:_files/);
  });

  it('bash offers --log in the first position and past it', () => {
    const out = generateBashCompletions(plugins);
    expect(out).toContain('--log');
    expect(out.slice(out.indexOf('COMP_CWORD} -ge 3'))).toContain('--log');
  });

  it('fish offers --log and completes a path after it', () => {
    expect(generateFishCompletions(plugins)).toMatch(/-l log[^\n]*-r -F/);
  });
});

// #14: bare `macup init` grew flags of its own, and a flag the CLI accepts but
// no shell offers may as well not exist.
describe('init flag completion (#14)', () => {
  it('zsh offers --dry-run, --force and --prune after `init`', () => {
    const out = generateZshCompletions(plugins);
    expect(out).toContain('init:*)');
    expect(out).toMatch(/init:\*\)[^\n]*--dry-run/);
    expect(out).toMatch(/init:\*\)[^\n]*--force/);
    // #127
    expect(out).toMatch(/init:\*\)[^\n]*--prune/);
  });

  it('bash offers them in the position after `init`', () => {
    const out = generateBashCompletions(plugins);
    expect(out).toMatch(/init\) COMPREPLY[^\n]*--dry-run/);
    expect(out).toMatch(/init\) COMPREPLY[^\n]*--force/);
    expect(out).toMatch(/init\) COMPREPLY[^\n]*--prune/);
  });

  it('fish gates them on having seen `init`', () => {
    const out = generateFishCompletions(plugins);
    expect(out).toMatch(/__fish_seen_subcommand_from init[^\n]*-l dry-run/);
    expect(out).toMatch(/__fish_seen_subcommand_from init[^\n]*-l force/);
    expect(out).toMatch(/__fish_seen_subcommand_from init[^\n]*-l prune/);
  });

  it('still offers the shells to `init`, which keeps its positional', () => {
    expect(generateZshCompletions(plugins)).toContain(
      "init) _values 'shell' 'zsh' 'bash' 'fish' ;;",
    );
  });
});

// #146: the shells offer exactly the flags a verb accepts. `install`/`update`
// lost their dead per-command `--verbose` (the global flag stays offered in
// the first position), and `pin`/`unpin`/`skip`/`unskip` accept the subtype
// shortcuts (ADR 0035) so the shells offer them where they were missing.
describe('per-verb flags match the command tree (#146)', () => {
  // pin/unpin/skip/unskip exist only for plugins that track packages, so
  // these fixtures carry applist keys where the shared ones carry none.
  const tracking: Plugin[] = [
    mkPlugin('brew', {
      configKeys: ['brew.formulas', 'brew.casks'],
      subtypes: [
        { id: 'formulas', kind: 'formula', configKey: 'brew.formulas', flag: 'formula' },
        { id: 'casks', kind: 'cask', configKey: 'brew.casks', flag: 'cask' },
      ],
    }),
    mkPlugin('npm', { configKeys: ['npm'] }),
  ];
  const zsh = generateZshCompletions(tracking);
  const bash = generateBashCompletions(tracking);
  const fish = generateFishCompletions(tracking);

  it('zsh no longer offers --verbose on install or update', () => {
    expect(zsh).not.toMatch(/brew:install\)[^\n]*--verbose/);
    expect(zsh).not.toMatch(/brew:update\)[^\n]*--verbose/);
    expect(zsh).not.toMatch(/npm:install\)[^\n]*--verbose/);
  });

  it('bash no longer offers --verbose on install or update', () => {
    expect(bash).not.toMatch(/brew\/install\)[^\n]*--verbose/);
    expect(bash).not.toMatch(/brew\/update\)[^\n]*--verbose/);
  });

  it('fish no longer gates a verbose flag on install or update', () => {
    expect(fish).not.toMatch(/__fish_seen_subcommand_from install" -l verbose/);
    expect(fish).not.toMatch(/__fish_seen_subcommand_from update" -l verbose/);
  });

  // #162/#163: `update` and `install` end with a report that `--json` renders
  // as a document, so the shells offer it on both.
  it('zsh offers --json on update and install', () => {
    expect(zsh).toMatch(/brew:update\)[^\n]*--json/);
    expect(zsh).toMatch(/brew:install\)[^\n]*--json/);
  });

  it('bash offers --json on update and install', () => {
    expect(bash).toMatch(/brew\/update\)[^\n]*--json/);
    expect(bash).toMatch(/brew\/install\)[^\n]*--json/);
  });

  it('fish gates json on update and install', () => {
    expect(fish).toMatch(/__fish_seen_subcommand_from update" -l json/);
    expect(fish).toMatch(/__fish_seen_subcommand_from install" -l json/);
  });

  it('the global --verbose is still offered in the first position', () => {
    expect(zsh).toContain("'(-V --verbose)'{-V,--verbose}'");
    expect(bash).toMatch(/COMP_CWORD} -eq 1[\s\S]*?--verbose/);
    expect(fish).toContain('__fish_use_subcommand" -l verbose');
  });

  for (const verb of ['pin', 'unpin', 'skip', 'unskip']) {
    it(`zsh offers --formula and --cask on brew ${verb}`, () => {
      expect(zsh).toMatch(new RegExp(`brew:${verb}\\)[^\\n]*--formula`));
      expect(zsh).toMatch(new RegExp(`brew:${verb}\\)[^\\n]*--cask`));
    });

    it(`bash offers --formula and --cask on brew ${verb}`, () => {
      expect(bash).toMatch(new RegExp(`brew/${verb}\\)[^\\n]*--formula`));
      expect(bash).toMatch(new RegExp(`brew/${verb}\\)[^\\n]*--cask`));
    });

    it(`fish gates formula and cask on brew ${verb}`, () => {
      expect(fish).toMatch(
        new RegExp(
          `__fish_seen_subcommand_from brew; and __fish_seen_subcommand_from ${verb}" -l formula`,
        ),
      );
      expect(fish).toMatch(
        new RegExp(
          `__fish_seen_subcommand_from brew; and __fish_seen_subcommand_from ${verb}" -l cask`,
        ),
      );
    });

    it(`offers no subtype shortcut on npm ${verb}, which has one subtype`, () => {
      expect(zsh).not.toMatch(new RegExp(`npm:${verb}\\)`));
      expect(bash).not.toMatch(new RegExp(`npm/${verb}\\)`));
      expect(fish).not.toMatch(
        new RegExp(`__fish_seen_subcommand_from npm; and __fish_seen_subcommand_from ${verb}"`),
      );
    });
  }
});

// #347, ADR 0082 decision 9: each shell calls `macup bundle list --names` at
// TAB time, through the bounded lookup so a slow call cannot block TAB (#400),
// and offers what it prints after the verbs that take an existing bundle's
// name. `create` takes a new name and `fetch` a reference, so they offer none.
// The bound itself is proved once, at its own seam (lookup.test.ts).
describe('bundle name completion', () => {
  const zsh = generateZshCompletions(plugins);
  const bash = generateBashCompletions(plugins);
  const fish = generateFishCompletions(plugins);
  const lookup = boundedLookup(BUNDLE_NAME_LOOKUP);
  const named = ['show', 'install', 'uninstall', 'add', 'remove', 'export', 'update', 'diff'];

  it('each shell calls the bounded lookup after the verbs that take a name, and only those', () => {
    expect(zsh).toContain(`names=(\${(f)"$(${lookup})"})`);
    expect(bash).toContain(`_macup_bundle_names() {\n  ${lookup}\n}`);
    expect(fish).toContain(`function __macup_bundle_names\n    ${lookup}\nend`);
    for (const verb of [...named, 'create', 'fetch']) {
      const offers = named.includes(verb);
      expect(
        zsh.includes(`bundle:${verb}) (( CURRENT == 4 )) && _macup_bundle_names`),
        `zsh ${verb}`,
      ).toBe(offers);
      expect(
        bash.includes(`bundle/${verb}) COMPREPLY=( $(compgen -W "$(_macup_bundle_names)"`),
        `bash ${verb}`,
      ).toBe(offers);
      expect(
        fish.includes(
          `__fish_seen_subcommand_from ${verb}; and test (count (commandline -opc)) -eq 3" -a "(__macup_bundle_names)"`,
        ),
        `fish ${verb}`,
      ).toBe(offers);
    }
  });
});

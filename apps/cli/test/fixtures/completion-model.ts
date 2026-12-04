// #438: a hand-built completion model whose every description and display
// name holds each character some shell quoting context treats specially. The
// renderer tests assert the escaped form per context, and the syntax tests run
// the scripts through each shell's parser.

import type { CompletionModel } from '../../src/completions/model';

/** The characters a quoting context in zsh, bash or fish treats specially. */
export const HOSTILE = `' " \\ $ [ ] :`;

/** A model with {@link HOSTILE} in every text a shell can show. */
export const HOSTILE_MODEL: CompletionModel = {
  heads: [
    {
      kind: 'plugin',
      word: 'brew',
      description: `Brew ${HOSTILE}`,
      verbs: [{ word: 'install', flags: ['--json'] }],
    },
    {
      kind: 'verb-noun',
      word: 'bundle',
      description: `Bundles ${HOSTILE}`,
      verbs: [
        {
          word: 'show',
          description: `Show ${HOSTILE}`,
          flags: ['--resolved'],
          names: { id: 'bundle_names', argv: ['bundle', 'list', '--names'] },
        },
      ],
    },
    {
      kind: 'noun',
      word: 'init',
      description: `Init ${HOSTILE}`,
      shells: ['zsh', 'bash', 'fish'],
      flags: ['--force'],
    },
  ],
  globalFlags: [
    { word: '--help', alias: '-h', description: `Help ${HOSTILE}`, anywhere: false },
    {
      word: '--applist',
      description: `Applist ${HOSTILE}`,
      anywhere: true,
      path: { hint: 'applist', extensions: ['yaml', 'yml'] },
    },
    {
      word: '--theme',
      description: `Theme ${HOSTILE}`,
      anywhere: true,
      value: { hint: 'name', choices: ['dark', 'light'] },
    },
  ],
  lookups: [{ id: 'bundle_names', argv: ['bundle', 'list', '--names'] }],
};

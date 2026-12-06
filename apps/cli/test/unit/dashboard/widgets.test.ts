// The filter input OpenTUI lacks (ADR 0064, Consequences, #264): what one key
// does to the text it holds.

import { describe, expect, it } from 'vitest';
import { type FilterKey, editFilter } from '../../../src/dashboard/widgets';

const key = (name: string, sequence = '', mods: Partial<FilterKey> = {}): FilterKey => ({
  name,
  sequence,
  ctrl: false,
  meta: false,
  ...mods,
});

describe('editFilter', () => {
  it.each([
    ['a letter adds itself', 'rip', key('g', 'g'), { kind: 'edit', value: 'ripg' }],
    ['space adds a space', 'git', key('space', ' '), { kind: 'edit', value: 'git ' }],
    // #535: Alt with a key acts as that key, so it types the letter.
    [
      'Alt with a letter adds it',
      'rip',
      key('g', 'g', { meta: true }),
      { kind: 'edit', value: 'ripg' },
    ],
    [
      'backspace takes the last character',
      'rip',
      key('backspace', '\x7f'),
      { kind: 'edit', value: 'ri' },
    ],
    [
      'a control chord changes nothing',
      'rip',
      key('a', '\x01', { ctrl: true }),
      { kind: 'edit', value: 'rip' },
    ],
    ['an arrow changes nothing', 'rip', key('left', '\x1b[D'), { kind: 'edit', value: 'rip' }],
    ['return submits', 'rip', key('return', '\r'), { kind: 'submit', value: 'rip' }],
    ['escape cancels', 'rip', key('escape', '\x1b'), { kind: 'cancel' }],
  ] as const)('%s', (_case, value, pressed, expected) => {
    expect(editFilter(value, pressed)).toEqual(expected);
  });
});

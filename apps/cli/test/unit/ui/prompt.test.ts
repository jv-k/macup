// macup's own confirm and select (#250), driven over mock streams the way the
// pager tests drive the pager: the keys are the events readline emits, so a
// prompt that matches a key the terminal never sends fails here.

import { EventEmitter } from 'node:events';
import { Readable, Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CANCEL,
  type PromptIO,
  canPrompt,
  confirm,
  confirmed,
  multiselect,
  select,
} from '../../../src/ui/prompt';
import { stripAnsi } from '../../../src/ui/width';
import { underJson } from '../../fixtures/json-output';
import { fakeTerminal } from '../../fixtures/terminal';

class MockIn extends Readable {
  isTTY = true;
  raw: boolean[] = [];
  setRawMode(on: boolean): this {
    this.raw.push(on);
    return this;
  }
  override _read() {}
}

class MockOut extends Writable {
  isTTY = true;
  columns = 80;
  rows = 24;
  chunks: string[] = [];
  override _write(c: Buffer | string, _e: unknown, cb: () => void) {
    this.chunks.push(String(c));
    cb();
  }
  get text(): string {
    return stripAnsi(this.chunks.join(''));
  }
}

interface Key {
  name: string;
  ctrl?: boolean;
}

const KEYS: Record<string, Key> = {
  enter: { name: 'return' },
  esc: { name: 'escape' },
  'ctrl-c': { name: 'c', ctrl: true },
  y: { name: 'y' },
  n: { name: 'n' },
  right: { name: 'right' },
  down: { name: 'down' },
  space: { name: 'space' },
};

// The streams, a process stand-in for SIGINT and exit, and a press() that
// sends the keys once the prompt is listening.
function harness() {
  const input = new MockIn();
  const output = new MockOut();
  const signals = new EventEmitter();
  const io: PromptIO = { input, output, signals, color: false };
  const press = async (...keys: string[]) => {
    await new Promise((r) => setImmediate(r));
    for (const k of keys) input.emit('keypress', undefined, KEYS[k]);
  };
  return { input, output, signals, io, press };
}

describe('confirm', () => {
  it.each<{
    keys: string[];
    initialValue: boolean;
    answer: boolean | typeof CANCEL;
    shows: string;
  }>([
    { keys: ['enter'], initialValue: true, answer: true, shows: 'Yes' },
    { keys: ['enter'], initialValue: false, answer: false, shows: 'No' },
    { keys: ['y'], initialValue: false, answer: true, shows: 'Yes' },
    { keys: ['n'], initialValue: true, answer: false, shows: 'No' },
    { keys: ['right', 'enter'], initialValue: true, answer: false, shows: 'No' },
    { keys: ['esc'], initialValue: true, answer: CANCEL, shows: 'Cancelled' },
    { keys: ['ctrl-c'], initialValue: true, answer: CANCEL, shows: 'Cancelled' },
  ])('$keys from $initialValue answers $answer', async ({ keys, initialValue, answer, shows }) => {
    const { input, output, io, press } = harness();
    const asked = confirm({ message: 'Delete them?', initialValue, ...io });
    await press(...keys);

    expect(await asked).toBe(answer);
    expect(output.text).toContain('? Delete them?');
    // The pill shows the choice in capitals while it is open.
    expect(output.text).toContain(initialValue ? 'YES' : 'NO');
    expect(output.text).toContain(shows);
    // Raw mode on to read keys, off again once answered.
    expect(input.raw).toEqual([true, false]);
  });
});

describe('select', () => {
  const options = [
    { label: 'first', value: 'a' },
    { label: 'second', value: 'b' },
  ];

  it.each<{ keys: string[]; answer: string | typeof CANCEL; shows: string }>([
    { keys: ['enter'], answer: 'a', shows: 'first' },
    { keys: ['down', 'enter'], answer: 'b', shows: 'second' },
    { keys: ['esc'], answer: CANCEL, shows: 'Cancelled' },
    { keys: ['ctrl-c'], answer: CANCEL, shows: 'Cancelled' },
  ])('$keys answers $answer', async ({ keys, answer, shows }) => {
    const { input, output, io, press } = harness();
    const asked = select({ message: 'Pick one:', options, ...io });
    await press(...keys);

    expect(await asked).toBe(answer);
    expect(output.text).toContain('? Pick one:');
    expect(output.text.trimEnd().split('\n').at(-1)).toContain(shows);
    expect(input.raw).toEqual([true, false]);
  });
});

// #347: `bundle create`'s filter. Every row starts checked, so Enter alone
// keeps all of them, and Space unchecks the row under the cursor.
describe('multiselect', () => {
  it('draws each group header once, and Space then Enter keeps the rows left checked', async () => {
    const { input, output, io, press } = harness();
    const asked = multiselect({
      message: 'What goes in?',
      options: [
        { label: 'git', value: 'git', group: 'brew.formulas' },
        { label: 'jq', value: 'jq', group: 'brew.formulas' },
        { label: 'typescript', value: 'typescript', group: 'npm' },
      ],
      ...io,
    });
    await press('down', 'space', 'enter');

    expect(await asked).toEqual(['git', 'typescript']);
    const first = output.text.slice(0, output.text.indexOf('typescript') + 'typescript'.length);
    expect(first.match(/brew\.formulas/g)).toHaveLength(1);
    expect(first).toContain('npm');
    expect(output.text.trimEnd().split('\n').at(-1)).toContain('2 of 3 selected');
    expect(input.raw).toEqual([true, false]);
  });
});

// #436: under --json stdout holds the one JSON document, so a prompt given no
// output of its own draws on stderr. An output the caller gives still wins.
describe('where a prompt draws', () => {
  it.each([
    { json: false, given: false, on: 'stdout' },
    { json: true, given: false, on: 'stderr' },
    { json: true, given: true, on: 'given' },
  ] as const)('json $json, output given $given: draws on $on', async ({ json, given, on }) => {
    const { input, output, signals, press } = harness();
    const drawn = { stdout: '', stderr: '', given: '' };
    const spies = (['stdout', 'stderr'] as const).map((name) =>
      vi.spyOn(process[name], 'write').mockImplementation((chunk) => {
        drawn[name] += String(chunk);
        return true;
      }),
    );
    const restoreTerminal = fakeTerminal();
    const ask = async () => {
      const asked = confirm({
        message: 'Go?',
        initialValue: true,
        input,
        signals,
        color: false,
        ...(given ? { output } : {}),
      });
      await press('y');
      return asked;
    };
    try {
      expect(await (json ? underJson(ask) : ask())).toBe(true);
    } finally {
      for (const spy of spies) spy.mockRestore();
      restoreTerminal();
    }
    drawn.given = output.text;

    expect(stripAnsi(drawn[on])).toContain('? Go?');
    for (const other of ['stdout', 'stderr', 'given'] as const) {
      if (other !== on) expect(drawn[other], other).toBe('');
    }
  });
});

// With no one at a terminal to press a key, a prompt answers at once: confirm
// with its default, select with a cancel. clack waited for input that never came.
describe('a prompt with no terminal', () => {
  it.each([
    { stdin: false, stdout: true },
    { stdin: true, stdout: false },
  ])('stdin TTY $stdin, stdout TTY $stdout: answers without reading a key', async (tty) => {
    const { input, output, io } = harness();
    input.isTTY = tty.stdin;
    output.isTTY = tty.stdout;

    expect(await confirm({ message: 'Go?', initialValue: true, ...io })).toBe(true);
    expect(await confirm({ message: 'Go?', initialValue: false, ...io })).toBe(false);
    expect(await select({ message: 'Pick:', options: [{ label: 'x', value: 'x' }], ...io })).toBe(
      CANCEL,
    );
    expect(input.raw).toEqual([]);
    expect(output.chunks).toEqual([]);
  });
});

// #460: a gate asks canPrompt() whether to ask, and the prompt asks it too,
// so the two read the same streams: stdin, and stderr under --json or stdout
// otherwise. Every combination of the three streams, with the bit on and off.
describe('canPrompt', () => {
  const rows = [false, true].flatMap((json) =>
    [false, true].flatMap((stdin) =>
      [false, true].flatMap((stdout) =>
        [false, true].map((stderr) => ({
          json,
          stdin,
          stdout,
          stderr,
          can: stdin && (json ? stderr : stdout),
        })),
      ),
    ),
  );
  const names = ['stdin', 'stdout', 'stderr'] as const;
  let saved: (PropertyDescriptor | undefined)[] = [];
  beforeEach(() => {
    saved = names.map((n) => Object.getOwnPropertyDescriptor(process[n], 'isTTY'));
  });
  afterEach(() => {
    names.forEach((n, i) => {
      const was = saved[i];
      if (was) Object.defineProperty(process[n], 'isTTY', was);
      else Reflect.deleteProperty(process[n], 'isTTY');
    });
  });

  it.each(rows)(
    'json $json, stdin $stdin, stdout $stdout, stderr $stderr: $can',
    async ({ json, can, ...tty }) => {
      for (const n of names) {
        Object.defineProperty(process[n], 'isTTY', { value: tty[n], configurable: true });
      }
      expect(await (json ? underJson(async () => canPrompt()) : canPrompt())).toBe(can);
    },
  );
});

it('a SIGINT while a prompt is open restores the terminal and cancels', async () => {
  const { input, output, signals, io } = harness();
  const asked = confirm({ message: 'Go?', initialValue: true, ...io });
  await new Promise((r) => setImmediate(r));
  signals.emit('SIGINT');

  expect(await asked).toBe(CANCEL);
  expect(input.raw).toEqual([true, false]);
  // The cursor is hidden while the prompt reads keys, and shown again after.
  expect(output.chunks.join('').endsWith('\x1b[?25h')).toBe(true);
  expect(signals.listenerCount('SIGINT')).toBe(0);
  expect(signals.listenerCount('exit')).toBe(0);
});

// #399 part 3: every verb that asks before it acts reads its answer through
// this one helper, so the rule that a cancel is a no is proved here once.
describe('confirmed', () => {
  it.each([
    { answer: true, yes: true },
    { answer: false, yes: false },
    { answer: CANCEL, yes: false },
  ] as const)('reads $answer as $yes', ({ answer, yes }) => {
    expect(confirmed(answer)).toBe(yes);
  });
});

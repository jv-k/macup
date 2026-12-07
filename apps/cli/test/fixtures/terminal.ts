// A faked terminal, for a test that runs code which asks a process stream's
// `isTTY` itself.

import { afterEach, beforeEach } from 'vitest';

/** Which process streams read as a terminal, and which do not. A stream left out keeps its own. */
export type FakeTty = Partial<Record<'stdin' | 'stdout' | 'stderr', boolean>>;

/**
 * Make each named stream's `isTTY` read the value given: by default stdout
 * and stderr read true.
 * @returns the undo, which puts back what each stream had. The value is an own
 * property, so a stream that had none gets none back.
 */
export function fakeTerminal(tty: FakeTty = { stdout: true, stderr: true }): () => void {
  const streams = (Object.keys(tty) as (keyof FakeTty)[]).map((name) => process[name]);
  const saved = streams.map((s) => Object.getOwnPropertyDescriptor(s, 'isTTY'));
  for (const [name, value] of Object.entries(tty)) {
    Object.defineProperty(process[name as keyof FakeTty], 'isTTY', {
      value,
      configurable: true,
      writable: true,
    });
  }
  return () => {
    streams.forEach((s, i) => {
      const was = saved[i];
      if (was) Object.defineProperty(s, 'isTTY', was);
      else Reflect.deleteProperty(s, 'isTTY');
    });
  };
}

/**
 * {@link fakeTerminal} for every test in the enclosing `describe`, undone after
 * each. Call it once at the describe's top level, or at the file's for every
 * test in it; the hooks it registers belong to that suite.
 */
export function fakeTerminalEach(tty?: FakeTty): void {
  let restore = () => {};

  beforeEach(() => {
    restore = fakeTerminal(tty);
  });

  afterEach(() => restore());
}

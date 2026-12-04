// A faked terminal on both streams, for a test that runs code which asks
// `process.stdout.isTTY` or `process.stderr.isTTY` itself.

/**
 * Make `process.stdout.isTTY` and `process.stderr.isTTY` read true.
 * @returns the undo, which puts back what each stream had. The value is an own
 * property, so a stream that had none gets none back.
 */
export function fakeTerminal(): () => void {
  const streams = [process.stdout, process.stderr];
  const saved = streams.map((s) => Object.getOwnPropertyDescriptor(s, 'isTTY'));
  for (const s of streams) {
    Object.defineProperty(s, 'isTTY', { value: true, configurable: true, writable: true });
  }
  return () => {
    streams.forEach((s, i) => {
      const was = saved[i];
      if (was) Object.defineProperty(s, 'isTTY', was);
      else Reflect.deleteProperty(s, 'isTTY');
    });
  };
}

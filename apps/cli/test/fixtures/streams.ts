// Captured process stream writes, for a test that reads what code wrote to
// `process.stdout` or `process.stderr` itself. A test that injects its own
// stream object keeps it: that is not a stub of `process`.

import { type MockInstance, vi } from 'vitest';

/** What a body returned, and the text each stream received while it ran. */
export interface Captured<T> {
  readonly result: T;
  readonly stdout: string;
  readonly stderr: string;
}

export interface CaptureOptions {
  /**
   * Also take `console.log` and `console.info` as stdout lines, and
   * `console.error` and `console.warn` as stderr lines, in order with the raw
   * writes. vitest swaps in its own console, so these never reach the streams.
   */
  readonly console?: boolean;
}

/**
 * Run `body` with both stream writes spied on, and put them back when it ends,
 * once a returned promise settles.
 */
export function captureStreams<T>(
  body: () => Promise<T>,
  options?: CaptureOptions,
): Promise<Captured<T>>;
export function captureStreams<T>(body: () => T, options?: CaptureOptions): Captured<T>;
export function captureStreams<T>(
  body: () => T | Promise<T>,
  options: CaptureOptions = {},
): Captured<T> | Promise<Captured<T>> {
  const out: string[] = [];
  const err: string[] = [];
  const raw =
    (into: string[]) =>
    (chunk: unknown, encoding?: unknown, cb?: unknown): boolean => {
      into.push(String(chunk));
      const done = typeof encoding === 'function' ? encoding : cb;
      if (typeof done === 'function') done();
      return true;
    };
  const line =
    (into: string[]) =>
    (...parts: unknown[]) =>
      void into.push(`${parts.map(String).join(' ')}\n`);
  const spies: MockInstance[] = [
    vi.spyOn(process.stdout, 'write').mockImplementation(raw(out) as typeof process.stdout.write),
    vi.spyOn(process.stderr, 'write').mockImplementation(raw(err) as typeof process.stderr.write),
  ];
  if (options.console) {
    spies.push(
      vi.spyOn(console, 'log').mockImplementation(line(out)),
      vi.spyOn(console, 'info').mockImplementation(line(out)),
      vi.spyOn(console, 'error').mockImplementation(line(err)),
      vi.spyOn(console, 'warn').mockImplementation(line(err)),
    );
  }
  const restore = () => {
    for (const spy of spies) spy.mockRestore();
  };
  const captured = (result: T): Captured<T> => ({
    result,
    stdout: out.join(''),
    stderr: err.join(''),
  });

  let result: T | Promise<T>;
  try {
    result = body();
  } catch (error) {
    restore();
    throw error;
  }
  if (result instanceof Promise) return result.then(captured).finally(restore);
  restore();
  return captured(result);
}

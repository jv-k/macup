// The query spinner that replaced clack's (#250). It redraws one row in place
// while the work runs and settles to the line the caller hands stop(), so the
// transcript keeps the outcome and loses the animation.

import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { spinner } from '../../../src/ui/spinner';
import { stripAnsi } from '../../../src/ui/width';

class MockOut extends Writable {
  columns = 80;
  chunks: string[] = [];
  override _write(c: Buffer | string, _e: unknown, cb: () => void) {
    this.chunks.push(String(c));
    cb();
  }
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('animates one row, then settles to the stop line and gives the cursor back', () => {
  const output = new MockOut();
  const signals = new EventEmitter();
  const s = spinner({ output, signals, color: false });

  s.start('Checking brew…');
  vi.advanceTimersByTime(250);
  s.message('Checking npm…');
  vi.advanceTimersByTime(100);
  s.stop('  ✔ Checking done.');
  const drawn = output.chunks.length;
  vi.advanceTimersByTime(1000);

  const text = stripAnsi(output.chunks.join(''));
  expect(text).toContain('◐ Checking brew…');
  expect(text).toContain('◓ Checking brew…');
  expect(text).toContain('Checking npm…');
  expect(text.endsWith('\r  ✔ Checking done.\n')).toBe(true);
  expect(output.chunks.join('').startsWith('\x1b[?25l')).toBe(true);
  expect(output.chunks.join('').endsWith('\x1b[?25h')).toBe(true);
  // Stopped means stopped: no frame after the stop line, no exit hook left.
  expect(output.chunks.length).toBe(drawn);
  expect(signals.listenerCount('exit')).toBe(0);
});

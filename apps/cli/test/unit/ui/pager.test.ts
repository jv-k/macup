// The pager drives the real `page()` over mock streams — the same trick the
// picker tests use, and the reason the module takes streams at all. node-pty
// can't spawn in every sandbox (see the skip in
// test/integration/exec/streaming.pty.test.ts), so a
// real terminal isn't a dependency worth taking for logic this testable.

import type { EventEmitter } from 'node:events';
import { Readable, Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { page } from '../../../src/ui/pager';

class MockIn extends Readable {
  isTTY = true;
  setRawMode(): this {
    return this;
  }
  override _read() {}
}

class MockOut extends Writable {
  isTTY = true;
  rows = 10;
  columns = 40;
  chunks: string[] = [];
  override _write(c: Buffer | string, _e: unknown, cb: () => void) {
    this.chunks.push(String(c));
    cb();
  }
  get text(): string {
    return this.chunks.join('');
  }
  /** Each redraw of the viewport, in order. A frame starts at cursor home. */
  get frames(): string[] {
    return this.chunks.filter((c) => c.startsWith('\x1b[H'));
  }
  get lastFrame(): string {
    return this.frames.at(-1) ?? '';
  }
}

// Emit what readline actually emits, not what's convenient. readline reports
// `G` as { name: 'g', shift: true } — there is no 'G' name — so a mock that
// invents one lets the pager match on a key the terminal never sends. That
// exact gap shipped a `G` that jumped to the top instead of the bottom.
const press = (input: MockIn, key: string): void => {
  const named: Record<string, string> = { ' ': 'space', '\r': 'return' };
  const name = named[key] ?? key.toLowerCase();
  const shift = key.length === 1 && key !== key.toLowerCase();
  (input as unknown as EventEmitter).emit('keypress', key, { name, ctrl: false, shift });
};

const lines = (n: number): string =>
  Array.from({ length: n }, (_, i) => `line-${i + 1}`).join('\n');

describe('page: output that fits, or is not a terminal', () => {
  it('writes everything unpaged when stdout is not a TTY', async () => {
    const out = new MockOut();
    out.isTTY = false;

    await page(lines(100), { input: new MockIn(), output: out });

    // `macup --help | grep` must not learn this module exists: every line,
    // no status line, no cursor or screen control codes.
    expect(out.text).toBe(`${lines(100)}\n`);
    expect(out.text).not.toContain('\x1b[');
  });

  it('writes everything unpaged when stdin is not a TTY', async () => {
    // Output is a terminal but input is a pipe: there is no one to press a
    // key, so paging would hang forever.
    const input = new MockIn();
    input.isTTY = false;
    const out = new MockOut();

    await page(lines(100), { input, output: out });

    expect(out.text).toBe(`${lines(100)}\n`);
  });

  it('writes everything unpaged when it already fits', async () => {
    const out = new MockOut();

    await page(lines(3), { input: new MockIn(), output: out });

    expect(out.text).toBe(`${lines(3)}\n`);
    expect(out.text).not.toContain('quit');
  });
});

describe('page: output taller than the terminal', () => {
  it('opens at the top with a status line, not the whole text', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(100), { input, output: out, color: false });
    press(input, 'q');
    await done;

    const [first = ''] = out.frames;
    expect(first).toContain('line-1');
    // rows=10 → 9 rows of viewport, so line-10 is below the first frame.
    expect(first).toContain('line-9');
    expect(first).not.toContain('line-10');
    // The status line keeps the dashboard's key caps, bracketed with no
    // colour, and fits a cell short of the 40 columns, so it never wraps.
    const status = first.slice(first.lastIndexOf('line-9'), first.indexOf('\x1b[K\x1b[J'));
    const line = status.slice(status.indexOf('\n') + 1);
    expect(line).toMatch(/^── 9% ── .*⟨q⟩ quit$/);
    expect(line.length).toBeLessThan(40);
  });

  it('scrolls one row on down, j and the wheel, which arrives as an arrow', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(100), { input, output: out, color: false });
    press(input, 'down');
    // One row moved: the top row left and one new row came in below.
    expect(out.lastFrame).not.toContain('line-1\x1b');
    expect(out.lastFrame).toContain('line-2\x1b');
    expect(out.lastFrame).toContain('line-10');
    expect(out.lastFrame).not.toContain('line-11');

    press(input, 'j');
    expect(out.lastFrame).toContain('line-11');
    press(input, 'up');
    press(input, 'k');
    expect(out.lastFrame).toContain('line-1\x1b');
    press(input, 'q');
    await done;
  });

  it('moves a full screen on space and back on b', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(100), { input, output: out, color: false });
    press(input, ' ');
    expect(out.lastFrame).toContain('line-10\x1b');
    expect(out.lastFrame).toContain('line-18');
    expect(out.lastFrame).not.toContain('line-9\x1b');

    press(input, 'b');
    expect(out.lastFrame).toContain('line-1\x1b');
    press(input, 'q');
    await done;
  });

  it('jumps to the bottom on G and to the top on g', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(100), { input, output: out, color: false });
    press(input, 'G');
    expect(out.lastFrame).toContain('line-100');
    expect(out.lastFrame).toContain('line-92');
    expect(out.lastFrame).not.toContain('line-91');
    expect(out.lastFrame).toContain('END');

    press(input, 'g');
    expect(out.lastFrame).toContain('line-1\x1b');
    press(input, 'q');
    await done;
  });

  it('stops at the top and the bottom without a redraw', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(100), { input, output: out, color: false });
    press(input, 'up');
    expect(out.frames).toHaveLength(1);
    press(input, 'G');
    press(input, 'down');
    expect(out.frames).toHaveLength(2);
    press(input, 'q');
    await done;
  });

  it('resolves on q, so the caller can exit', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(100), { input, output: out, color: false });
    press(input, 'q');

    // The assertion is that this settles at all: an un-resolved pager hangs
    // the CLI after the reader has already left.
    await expect(done).resolves.toBeUndefined();
  });

  it('quits on a space at the bottom, the way every pager does', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(12), { input, output: out, color: false });
    press(input, ' '); // to the bottom
    press(input, ' '); // past the end → leave

    await expect(done).resolves.toBeUndefined();
  });

  it('follows a resize of the terminal', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(100), { input, output: out, color: false });
    out.rows = 5;
    out.emit('resize');
    expect(out.lastFrame).toContain('line-4');
    expect(out.lastFrame).not.toContain('line-5');
    press(input, 'q');
    await done;
  });
});

describe('page: the terminal it borrows', () => {
  it('scrolls on the alternate screen and leaves it on quit', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(100), { input, output: out, color: false });
    press(input, 'q');
    await done;

    expect(out.text.indexOf('\x1b[?1049h')).toBeGreaterThanOrEqual(0);
    expect(out.text.indexOf('\x1b[?1049l')).toBeGreaterThan(out.text.indexOf('\x1b[?1049h'));
    // The wheel-as-arrows mode is turned off again, or it leaks into the shell.
    expect(out.text).toContain('\x1b[?1007h');
    expect(out.text).toContain('\x1b[?1007l');
  });

  it('writes the whole text to the normal screen on quit, for scrollback', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(100), { input, output: out, color: false });
    press(input, 'q');
    await done;

    const afterAltScreen = out.text.slice(out.text.indexOf('\x1b[?1049l'));
    expect(afterAltScreen).toContain(`${lines(100)}\n`);
  });

  it('restores the cursor it hid', async () => {
    const input = new MockIn();
    const out = new MockOut();

    const done = page(lines(100), { input, output: out, color: false });
    press(input, 'q');
    await done;

    // Leaving a terminal with no cursor is worse than not paging at all.
    expect(out.text).toContain('\x1b[?25l');
    expect(out.text.endsWith('\x1b[?25h')).toBe(true);
  });
});

describe('page: wrapped lines', () => {
  it('counts a wrapped line as the rows it really occupies', async () => {
    const input = new MockIn();
    const out = new MockOut(); // columns = 40, rows = 10

    // Each line is 3 terminal rows wide, so only 3 fit in a 9-row viewport.
    const wide = Array.from({ length: 10 }, (_, i) => `${'x'.repeat(110)}-${i + 1}`).join('\n');
    const done = page(wide, { input, output: out, color: false });
    const [first = ''] = out.frames;
    press(input, 'q');
    await done;

    expect(first).toContain('-1');
    expect(first).toContain('-3');
    // Scrolling as if a long line were one row would have drawn 9 of them
    // and pushed the frame's own top off the screen.
    expect(first).not.toContain('-4');
  });
});

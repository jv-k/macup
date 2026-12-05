// #461: the capture fixture hands back what each process stream received,
// for a sync or an async body, and puts both writes back when the body ends.

import { describe, expect, it } from 'vitest';
import { captureStreams } from '../../fixtures/streams';

describe('captureStreams', () => {
  it.each([
    {
      body: 'sync',
      run: () =>
        captureStreams(() => {
          process.stdout.write('out');
          process.stderr.write('err');
          return 1;
        }),
    },
    {
      body: 'async',
      run: () =>
        captureStreams(async () => {
          process.stdout.write('out');
          await new Promise((r) => setImmediate(r));
          process.stderr.write('err');
          return 1;
        }),
    },
  ])('returns what a $body body wrote and restores both writes', async ({ run }) => {
    const { stdout, stderr } = process;
    const writes = { stdout: stdout.write, stderr: stderr.write };

    expect(await run()).toEqual({ result: 1, stdout: 'out', stderr: 'err' });
    expect(stdout.write).toBe(writes.stdout);
    expect(stderr.write).toBe(writes.stderr);
  });

  it('takes console lines in order with the raw writes when asked', () => {
    const { stdout, stderr } = captureStreams(
      () => {
        console.log('a');
        process.stdout.write('b');
        console.info('c');
        console.error('d');
        process.stderr.write('e');
        console.warn('f');
      },
      { console: true },
    );

    expect({ stdout, stderr }).toEqual({ stdout: 'a\nbc\n', stderr: 'd\nef\n' });
  });
});

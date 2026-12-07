// The Apple logo on the Dashboard's loading card (#446) colours each cell at
// the run's colour depth (#650), as the wordmark does (#582).

import { afterEach, describe, expect, it } from 'vitest';
import { APPLE_SCALES, apple } from '../../../src/dashboard/brand';
import { setTrueColor } from '../../../src/ui/theme';

afterEach(() => setTrueColor(true));

describe('the Apple logo', () => {
  // The 24-bit row catches an Apple that falls back whatever the depth.
  it.each([
    [false, /^38;5;\d+$/],
    [true, /^38;2;\d+;\d+;\d+$/],
  ])('colours each cell at the run’s depth (24-bit: %s)', (truecolor, shape) => {
    setTrueColor(truecolor);
    const params = apple(APPLE_SCALES[0] as number)
      .rows.flat()
      .flatMap((cell) => (cell.params === undefined ? [] : [cell.params]));
    expect(params.length).toBeGreaterThan(0);
    for (const p of params) expect(p).toMatch(shape);
  });
});

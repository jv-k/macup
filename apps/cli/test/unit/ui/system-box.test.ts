// #262: the system information box. Drawn from fixed data, so the layout is
// the only thing under test: the box takes its natural width when the
// terminal has room, wraps a value under its own column when it does not,
// and shows an unread fact as unknown.

import { describe, expect, it } from 'vitest';
import type { SystemInfo } from '../../../src/system-info';
import { renderSystemBox } from '../../../src/ui/system-box';
import { paint } from '../../../src/ui/theme';
import { stripAnsi, visualWidth } from '../../../src/ui/width';

const INFO: SystemInfo = {
  os: { name: 'macOS Tahoe', version: '26.7', build: '25G227' },
  model: 'Mac16,11',
  chip: 'Apple M4 Pro',
  arch: 'arm64',
  memoryBytes: 24 * 2 ** 30,
  disk: { freeBytes: 18_669_600 * 1024, totalBytes: 482_766_932 * 1024 },
  shell: null,
  macupVersion: '1.4.0',
  backends: [
    { bin: 'brew', version: '7.0.19' },
    { bin: 'npm', version: '10.9.0' },
    { bin: 'softwareupdate', version: null },
  ],
};

describe('renderSystemBox', () => {
  it.each([
    {
      width: 80,
      box: [
        '╭─ SYSTEM ──────────────────────────────────────────────────────────╮',
        '│ macOS     macOS Tahoe 26.7 (25G227)                               │',
        '│ Model     Mac16,11                                                │',
        '│ Chip      Apple M4 Pro (arm64)                                    │',
        '│ Memory    24 GB                                                   │',
        '│ Disk      19 GB free of 494 GB                                    │',
        '│ Shell     Unknown                                                 │',
        '│ macup     1.4.0                                                   │',
        '│ Backends  brew 7.0.19, npm 10.9.0, softwareupdate version unknown │',
        '╰───────────────────────────────────────────────────────────────────╯',
      ],
    },
    {
      width: 40,
      box: [
        '╭─ SYSTEM ─────────────────────────────╮',
        '│ macOS     macOS Tahoe 26.7 (25G227)  │',
        '│ Model     Mac16,11                   │',
        '│ Chip      Apple M4 Pro (arm64)       │',
        '│ Memory    24 GB                      │',
        '│ Disk      19 GB free of 494 GB       │',
        '│ Shell     Unknown                    │',
        '│ macup     1.4.0                      │',
        '│ Backends  brew 7.0.19, npm 10.9.0,   │',
        '│           softwareupdate version     │',
        '│           unknown                    │',
        '╰──────────────────────────────────────╯',
      ],
    },
  ])('draws the box from fixed data at width $width', ({ width, box }) => {
    const plain = renderSystemBox(INFO, { width, painter: paint(false) });
    expect(plain.split('\n')).toEqual(box);
    for (const line of box) expect(visualWidth(line)).toBeLessThanOrEqual(width);

    // Colour must not move a border: escapes cost no cells.
    const coloured = renderSystemBox(INFO, { width, painter: paint(true, 'monokai') });
    expect(coloured).not.toBe(plain);
    expect(stripAnsi(coloured)).toBe(plain);
  });
});

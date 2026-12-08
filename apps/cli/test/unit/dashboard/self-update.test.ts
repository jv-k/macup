// macup's own update in the Dashboard (ADR 0098) as plain data, below the
// render the Bun suite draws (ADR 0066): what the launch check gives the top
// bar's button, and what the dialog and the Update window say.

import { describe, expect, it } from 'vitest';
import type { SelfUpdateResult } from '../../../src/commands/self-update';
import { newerMacup, selfUpdateQuestion, selfUpdateSaid } from '../../../src/dashboard/self-update';
import { ErrSelfUpdate } from '../../../src/errors';

const answer = (result: SelfUpdateResult) => async () => result;

describe('newerMacup', () => {
  // Catches a button with the wrong versions, or one that names no installer.
  it.each([
    ['brew', { via: 'Homebrew', inPlace: false }],
    ['pnpm', { via: 'pnpm', inPlace: false }],
    ['binary', { via: 'release binary', inPlace: true }],
  ] as const)('gives the newer macup a %s copy can update to', async (channel, how) => {
    const update = await newerMacup(
      answer({ status: 'available', channel, current: '1.0.0', latest: '1.1.0' }),
    );

    expect(update).toEqual({ current: '1.0.0', latest: '1.1.0', ...how });
  });

  // Catches a button that shows when there is nothing to update to.
  it('gives nothing when macup is the latest version', async () => {
    const update = await newerMacup(
      answer({ status: 'current', channel: 'brew', current: '1.1.0', latest: '1.1.0' }),
    );

    expect(update).toBeUndefined();
  });

  // Catches a launch that fails, or says so, because the check could not
  // run: a source checkout, a machine with no network.
  it('gives nothing, and does not reject, when the check fails', async () => {
    const update = await newerMacup(async () => {
      throw new ErrSelfUpdate('macup cannot update this copy');
    });

    expect(update).toBeUndefined();
  });
});

describe('selfUpdateQuestion', () => {
  // Catches a dialog that does not say what installs the update, or that the
  // open Dashboard stays on the old version.
  it.each([
    [{ via: 'Homebrew', inPlace: false }, 'macup installs it with Homebrew.'],
    [{ via: 'release binary', inPlace: true }, 'macup installs it in place of this binary.'],
  ] as const)('names the versions and how the update is installed: %o', (how, line) => {
    expect(selfUpdateQuestion({ current: '1.0.0', latest: '1.1.0', ...how })).toEqual({
      question: 'Update macup 1.0.0 → 1.1.0?',
      lines: [line, 'This Dashboard stays on the old version until you quit and open macup again.'],
    });
  });
});

describe('selfUpdateSaid', () => {
  // Catches a result the Update window's Summary cannot count under `Updated`.
  it('says an in-place update as an Updated result', () => {
    expect(
      selfUpdateSaid({ status: 'updated', channel: 'binary', current: '1.0.0', latest: '1.1.0' }),
    ).toEqual({
      updated: true,
      text: 'Updated: macup 1.0.0 → 1.1.0 in place of this binary. Quit and open macup again to use it.',
    });
  });
});

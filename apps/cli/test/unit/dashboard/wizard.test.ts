// The first-run wizard's steps and keys (#673, ADR 0096): when it opens, and
// what each key does to it as plain data, below the render the Bun suite
// draws (ADR 0066).

import { describe, expect, it } from 'vitest';
import {
  type Wizard,
  type WizardKey,
  landAvailability,
  landScan,
  newWizard,
  opensWizard,
  scanEach,
  starterEntries,
  wizardKey,
  wizardLines,
} from '../../../src/dashboard/wizard';
import type { DetectedGroup } from '../../../src/plugins/detect';

const BACKENDS = ['brew', 'npm', 'appstore'];

const key = (name: string): WizardKey => ({ name });

/** `w` after each key in turn, and the last effect a key asked for. */
function press(w: Wizard, ...names: string[]) {
  let wizard = w;
  let effect: ReturnType<typeof wizardKey>['effect'];
  for (const name of names) ({ wizard, effect } = wizardKey(wizard, key(name), 5));
  return { wizard, effect };
}

const group = (pluginId: string, key: DetectedGroup['key'], names: string[]): DetectedGroup => ({
  pluginId,
  displayName: pluginId,
  key,
  names,
});

describe('opensWizard', () => {
  it.each([
    ['the default applist is missing', false, false, false, true],
    ['the default applist is there', false, true, false, false],
    // ADR 0044: a named applist that is missing stays an error, never a first run.
    ['a named applist is missing', true, false, false, false],
    // #674: `macup setup` opens it over an applist that is there, named or not.
    ['setup runs over the default applist', false, true, true, true],
    ['setup runs over a named applist', true, true, true, true],
  ])('when %s: %s', (_, explicit, exists, setup, opens) => {
    expect(opensWizard({ applistPath: '/a/applist.yaml', explicit }, () => exists, setup)).toBe(
      opens,
    );
  });
});

describe('wizardLines', () => {
  const text = (w: Wizard, existing: boolean): string =>
    wizardLines(w, {
      applistPath: '~/applist.yaml',
      existing,
      width: 80,
      spinner: '|',
      names: new Map(),
      glances: new Map(),
      leaves: new Set(),
    })
      .map((line) => line.map((run) => run.text).join(''))
      .join('\n');

  // #674: `macup setup` over an applist on disk never writes an empty one,
  // so its Review must not say it does when no list was taken.
  it.each([
    [false, 'Nothing tracked yet: an empty applist.'],
    [true, 'Nothing new to track.'],
  ])('reviews no taken lists, applist on disk %s', (existing, says) => {
    const review: Wizard = { ...newWizard(BACKENDS, []), step: 'review' };
    expect(text(review, existing)).toContain(says);
  });
});

describe('wizardKey', () => {
  it('scans only the ticked plugins, then finishes with the accepted lists and the ticked bundles', () => {
    let w = newWizard(BACKENDS, starterEntries());
    w = landAvailability(w, 'brew', { kind: 'available' });
    w = landAvailability(w, 'npm', { kind: 'available' });
    w = landAvailability(w, 'appstore', { kind: 'unavailable', reason: 'mas is missing' });
    // Down to appstore: space cannot tick an unavailable plugin.
    const scan = press(w, 'return', 'down', 'down', 'space', 'return');
    expect(scan.wizard.step).toBe('scan');
    expect(scan.effect).toEqual({ kind: 'scan', backends: ['brew', 'npm'] });

    w = landScan(scan.wizard, 'brew', {
      kind: 'found',
      groups: [group('brew', 'brew.formulas', ['git']), group('brew', 'brew.casks', ['iterm2'])],
    });
    w = landScan(w, 'npm', { kind: 'found', groups: [group('npm', 'npm', ['typescript'])] });
    // npm's whole list rejected, then the first bundle ticked.
    const done = press(w, 'down', 'space', 'return', 'space', 'return', 'return');

    expect(done.effect).toEqual({
      kind: 'finish',
      groups: [group('brew', 'brew.formulas', ['git']), group('brew', 'brew.casks', ['iterm2'])],
      bundles: ['cli-essentials'],
    });
  });

  // Catches a plugin scanned or ticked before its check says it is
  // available, a step that moves on while a scan still runs, so a list that
  // lands later is never offered, and a row whose outcome a second landing
  // overwrites.
  it('waits for every check before it scans, and for every scan before it moves on', () => {
    let w = press(newWizard(['brew', 'npm'], []), 'return').wizard;
    w = landAvailability(w, 'brew', { kind: 'available' });
    expect(press(w, 'return').wizard.step).toBe('backends');
    expect(press(w, 'down', 'space').wizard.unticked.size).toBe(0);

    w = press(landAvailability(w, 'npm', { kind: 'available' }), 'return').wizard;
    w = landScan(w, 'brew', { kind: 'failed', reason: 'brew broke' });
    expect(press(w, 'return').wizard.step).toBe('scan');
    w = landScan(w, 'npm', { kind: 'found', groups: [] });
    expect(press(w, 'return').wizard.step).toBe('bundles');
    expect(landScan(w, 'brew', { kind: 'found', groups: [] })).toBe(w);
  });

  // Catches esc skipping a step or leaving the wizard from its first.
  it.each([
    ['welcome', 0, 'welcome'],
    ['backends', 1, 'welcome'],
    ['scan', 2, 'backends'],
    ['bundles', 3, 'scan'],
    ['review', 4, 'bundles'],
  ])('esc on %s goes back to %s', (_, enters, back) => {
    const forward = Array<string>(enters).fill('return');
    expect(press(newWizard([], []), ...forward, 'escape').wizard.step).toBe(back);
  });

  // Catches a skip without the question, a no that leaves the wizard, and a
  // stray Enter that skips: the question opens on Stay.
  it.each([
    [['q', 'y'], { kind: 'skip' }, undefined],
    [['q', 'left', 'return'], { kind: 'skip' }, undefined],
    [['q', 'n'], undefined, 'backends'],
    [['q', 'escape'], undefined, 'backends'],
    [['q', 'return'], undefined, 'backends'],
  ])('%j asks to skip setup and answers %j', (keys, effect, stays) => {
    const result = press(press(newWizard([], []), 'return').wizard, ...keys);
    expect(result.effect).toEqual(effect);
    if (stays !== undefined) {
      expect(result.wizard.asking).toBeUndefined();
      expect(result.wizard.step).toBe(stays);
    }
  });
});

// Catches a count that misses a subtype or the App Store's labelled map.
describe('starterEntries', () => {
  it('lists each starter bundle with its description and package count', () => {
    expect(starterEntries().map((b) => [b.name, b.count, b.description !== undefined])).toEqual([
      ['cli-essentials', 10, true],
      ['design', 3, true],
      ['web-dev', 7, true],
    ]);
  });
});

// Catches a scan from a round the person left landing over the new round's
// rows: the wizard's Back then Scan again, or a rescan closed and reopened.
describe('scanEach', () => {
  it("lands each of the round's outcomes, and drops one from a round since replaced", async () => {
    const round = { current: 0 };
    const pending = new Map<string, (outcome: string) => void>();
    const scan = (id: string) => new Promise<string>((done) => pending.set(id, done));
    const landed: [string, string][] = [];
    const land = (id: string, outcome: string) => landed.push([id, outcome]);
    scanEach(round, ['brew'], scan, land);
    const stale = pending.get('brew');
    scanEach(round, ['brew', 'npm'], scan, land);
    stale?.('old');
    pending.get('npm')?.('npm found');
    pending.get('brew')?.('brew found');
    await new Promise((settle) => setTimeout(settle, 0));
    expect(landed).toEqual([
      ['npm', 'npm found'],
      ['brew', 'brew found'],
    ]);
  });
});

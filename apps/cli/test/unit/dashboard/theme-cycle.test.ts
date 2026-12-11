// Theme cycling (#535): the save behind c and C, over a real applist. The
// keys, the flash and the note are the render suite's
// (test-dashboard/themes.test.tsx).

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { themeSaver } from '../../../src/dashboard/theme-cycle';
import { writeApplistStore } from '../../fixtures/applist-store';

describe('themeSaver', () => {
  let dir = '';
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'macup-theme-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  // Catches saves that land out of order and leave an earlier pick on disk,
  // and a save that drops the comments the applist keeps (CODING_STANDARDS, YAML).
  it('saves the last of a run of picks as ui.theme, and keeps the comments', async () => {
    const store = await writeApplistStore(dir, '# my tools\nnpm: [typescript] # the compiler\n');
    const save = themeSaver(store);
    await Promise.all([save('nord'), save('dracula'), save('mono')]);
    const text = await readFile(join(dir, 'applist.yaml'), 'utf8');
    expect(text).toContain('# my tools');
    expect(text).toContain('# the compiler');
    expect(text).toMatch(/ui:\n {2}theme: mono\n/);
  });

  // Catches a failed save that leaves its theme staged, so the next write of
  // any key saves a theme the person was told did not save.
  it('drops the staged theme when its save fails', async () => {
    const store = await writeApplistStore(dir, 'npm: [typescript]\n');
    store.save = async () => {
      throw new Error('EACCES: permission denied');
    };
    await expect(themeSaver(store)('nord')).rejects.toThrow('EACCES');
    expect(store.uiTheme()).toBeUndefined();
  });
});

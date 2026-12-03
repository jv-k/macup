// The dashboard's tab list (ADR 0064, #260): an ALL tab, one tab for each
// backend in the registry, a bundles tab (#350) and a doctor tab. A backend's badge counts what the
// applist tracks for it, read through the operations module, so the tabs show
// at once without asking any backend.

import { describe, expect, it } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import npmPlugin from '../../../plugins/npm';
import xcodePlugin from '../../../plugins/xcode';
import { buildTabs } from '../../../src/dashboard/tabs';
import { tempApplist } from '../../fixtures/applist';

describe('buildTabs', () => {
  const applist = tempApplist();

  it('puts ALL first and doctor last, and badges each backend with its tracked count', async () => {
    const store = await applist.store(
      'brew:\n  formulas: [git, ripgrep]\n  casks: [iterm2]\nnpm: [typescript]\n',
    );

    expect(buildTabs([brewPlugin, npmPlugin, xcodePlugin], store)).toEqual([
      { id: 'all', label: 'all', badge: '4' },
      { id: 'brew', label: 'brew', badge: '3' },
      { id: 'npm', label: 'npm', badge: '1' },
      // xcode tracks nothing in the applist, so a count would always read 0.
      { id: 'xcode', label: 'xcode' },
      { id: 'bundles', label: 'bundles' },
      { id: 'doctor', label: 'doctor' },
    ]);
  });
});

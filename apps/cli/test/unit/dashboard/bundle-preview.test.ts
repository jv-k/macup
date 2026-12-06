// The install preview's lines (#351, ADR 0057): the bundle's name and where it
// is defined above the report before the fact, and the applist effect under
// it. A path reference is never adopted, so it carries the untracked warning
// instead.

import { describe, expect, it } from 'vitest';
import { planBundleInstall } from '../../../src/bundles/install';
import { previewLines } from '../../../src/dashboard/bundle-preview';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import { bundleSandbox } from '../../fixtures/bundle-sandbox';
import { MachineRunner } from '../../fixtures/machine-runner';

const box = bundleSandbox();

describe('previewLines', () => {
  it.each([
    { by: 'name', effect: 'Tracks a under bundles: in the applist.', warns: false },
    { by: 'path', effect: 'Leaves bundles: in the applist as it is.', warns: true },
  ])(
    'previews an install by $by with its rows and its applist effect',
    async ({ by, effect, warns }) => {
      const path = await box.bundle('a', {
        description: 'Tools',
        brew: { formulas: ['jq', 'wget'] },
      });
      const deps = box.deps(await box.applist({}), new MachineRunner({ formulas: ['jq'] }));
      const plan = await planBundleInstall(by === 'name' ? 'a' : path, deps);

      // Where it is defined starts the line with a capital, as the Selected card's does.
      const where = 'inline in ~/applist.yaml';
      const lines = previewLines({ verb: 'bundle-install', plan }, BUILTIN_PLUGINS, where).map(
        (l) => l.map((r) => r.text).join(''),
      );

      expect(lines[0]).toBe('  Install a  Tools');
      expect(lines[1]).toBe('  Inline in ~/applist.yaml');
      expect(lines.some((l) => /brew +jq \(formula\) +already installed/.test(l))).toBe(true);
      expect(lines.some((l) => /brew +wget \(formula\) +planned/.test(l))).toBe(true);
      expect(lines.some((l) => l.includes('is a local path'))).toBe(warns);
      expect(lines.at(-1)).toBe(`  ${effect}`);
    },
  );
});

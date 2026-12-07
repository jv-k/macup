// An applist pin on an App Store label used to cancel a bundle's pin on the
// same label (#525). The bundle pin is keyed by the id the bundle lists under
// that label (#485), but the applist keeps its key as written, so when `mas
// list` prints the app under another name the applist pin matched nothing and
// `update` held nothing. The applist pin on the label now cancels nothing, and
// the bundle's id pin holds the app. Driven through `main` over a sandboxed
// applist and bundle file and a fixture runner with a machine behind it, so no
// live subprocess runs.
import { describe, expect, it } from 'vitest';
import { bundleCli } from '../fixtures/bundle-cli';
import { MachineRunner } from '../fixtures/machine-runner';

const cli = bundleCli();

describe('an applist pin on an App Store label (#525)', () => {
  it('leaves the bundle pin on the id that mas lists under another name, so update holds the app', async () => {
    await cli.put(cli.applistPath, { bundles: ['apps'], pins: { appstore: { Slides: '12.0.0' } } });
    await cli.put(cli.bundleFile('apps'), {
      appstore: { '409183694': 'Slides' },
      pins: { appstore: { Slides: '13.0.0' } },
    });
    const machine = new MachineRunner({
      apps: { '409183694': 'Keynote' },
      outdated: { '409183694': '14.0.0' },
    });

    const r = await cli.run(['appstore', 'update'], machine);

    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Pinned (skipping): Keynote@13.0.0');
    expect(machine.outdated.has('409183694')).toBe(true);
  });
});

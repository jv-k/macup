// A brew record in `state.yaml` with no `kind` (#473, PR #505). Only an old
// or hand-edited state file holds one. It used to take `brew` as its kind,
// which names no brew subtype, so brew's formula listing never matched it and
// `bundle diff` called an installed formula missing. It now takes brew's first
// subtype and is a formula. Driven through `main` over a sandboxed state file
// and a fixture runner with a machine behind it, so no live subprocess runs.
import { describe, expect, it } from 'vitest';
import { bundleCli } from '../fixtures/bundle-cli';
import { MachineRunner } from '../fixtures/machine-runner';

const cli = bundleCli();

describe('a kind-less brew record in state.yaml (#473)', () => {
  it('bundle diff matches it against the formula brew lists, not as missing', async () => {
    await cli.put(cli.applistPath, { bundles: ['dev'] });
    await cli.put(cli.bundleFile('dev'), { brew: { formulas: ['jq'] } });
    // The last-known set still holds fd, written with no kind. dev has
    // dropped it, so diff prints it as a removed row from this record alone.
    await cli.state({
      bundles: {
        dev: {
          source: { kind: 'file', origin: 'dev' },
          resolvedAt: '2026-12-01T10:00:00Z',
          packages: [
            { target: 'brew', kind: 'formula', name: 'jq' },
            { target: 'brew', name: 'fd' },
          ],
          pins: [],
        },
      },
    });
    const machine = new MachineRunner({ formulas: ['jq', 'fd'] });

    const r = await cli.run(['bundle', 'diff', 'dev'], machine);

    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/✔ fd \(formula\)\s+1\.0\.0\s+removed\n/);
    expect(r.stdout).not.toMatch(/✖ fd/);
  });
});

// `macup check` feeds the shell notice from `macup init <shell>`, which prints
// check's stdout on exit 1 (#735). Since #731 check opens the tracked view, and
// two side effects of that open reached the notice. A damaged state file with
// a dangling bundle failed the run while the summary said `everything up to
// date`. A migrating applist printed its migration line on stdout beside the
// summary. Driven through `main` in the bundleCli sandbox, with no backend on
// PATH, so the summary holds only what the tracked view adds.
import { describe, expect, it } from 'vitest';
import { statePath } from '../../src/bundles/state';
import { FixtureExecRunner } from '../../src/exec/fixtures';
import { bundleCli } from '../fixtures/bundle-cli';

const cli = bundleCli();
const noBackends = () => new FixtureExecRunner({ fixtures: [], onPath: [] });

describe('macup check summary for the shell notice (#735)', () => {
  it('names the damaged state file when a dangling bundle fails the run', async () => {
    await cli.put(cli.applistPath, { bundles: ['dev', 'gone'] });
    await cli.put(cli.bundleFile('dev'), { brew: { formulas: ['jq'] } });
    await cli.put(statePath(cli.env, cli.home), 'version: 1\nbundles: [not, a, map]\n');

    const r = await cli.run(['check'], noBackends());

    expect(r.code).toBe(1);
    expect(r.stdout).toBe('state.yaml is damaged (run macup doctor)\n');
  });

  it('prints only its summary on stdout when it migrates the applist, and the migration line on stderr', async () => {
    await cli.put(cli.applistPath, 'brew_formulas:\n  - git\n');

    const r = await cli.run(['check'], noBackends());

    expect(r.stdout).toBe('everything up to date\n');
    expect(r.stderr).toContain('migrated applist.yaml to new layout');
  });
});

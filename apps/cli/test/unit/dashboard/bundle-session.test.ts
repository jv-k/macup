// The bundles tab's verbs through the dashboard's session (#351): each action
// key's verb calls its bundle operation (#346), and the run asks its one
// authorization before any command. Real plugins run over a fixture runner
// with a machine behind it, and every file lives in a mkdtemp sandbox.

import { describe, expect, it } from 'vitest';
import { BUNDLE_KEYS } from '../../../src/dashboard/bundles';
import { CHECKING } from '../../../src/dashboard/checks';
import { DashboardSession, type VerbRequest } from '../../../src/dashboard/session';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import type { Plugin } from '../../../src/plugins/types';
import { type BundleSandbox, bundleSandbox, provenance } from '../../fixtures/bundle-sandbox';
import { MachineRunner } from '../../fixtures/machine-runner';

const box = bundleSandbox();

const KEYNOTE = '409183694';

/** A session over the sandbox's applist, whose authorization grants and is logged in `machine.calls`. */
async function bundleSession(sandbox: BundleSandbox, machine: MachineRunner, applist: object) {
  const store = await sandbox.applist(applist);
  const { ctx: _ctx, ...bundles } = sandbox.deps(store, machine);
  const checked: string[] = [];
  const session = new DashboardSession({
    plugins: BUILTIN_PLUGINS,
    exec: machine,
    signal: new AbortController().signal,
    store,
    check: async (plugin: Plugin) => {
      checked.push(plugin.manifest.id);
      return CHECKING;
    },
    authorize: async (acting, verb) => {
      machine.calls.push(`authorize ${acting.map((p) => p.manifest.id).join(',')} ${verb}`);
      return { granted: true };
    },
    bundles,
  });
  const said: string[] = [];
  session.listen((line) => said.push(line.text));
  return { session, checked, said };
}

/** The request a key makes for bundle `ref`: its preview's, once planned, or update's at once. */
async function requestFor(
  session: DashboardSession,
  key: keyof typeof BUNDLE_KEYS,
  ref: string,
): Promise<VerbRequest> {
  const verb = BUNDLE_KEYS[key];
  if (verb === 'bundle-update') return { verb, ref };
  const outcome = await session.planBundle(verb, ref);
  if (outcome.kind === 'failed') throw new Error(outcome.reason);
  return outcome.preview;
}

describe('DashboardSession bundle verbs (#351)', () => {
  it.each([
    {
      key: 'i' as const,
      machine: { formulas: ['jq'] },
      applist: {},
      state: {},
      command: 'brew install wget',
      adopted: ['a'],
      said: 'Installed: wget',
      title: 'BUNDLE INSTALL A',
    },
    {
      key: 'u' as const,
      machine: { formulas: ['jq', 'wget'], outdated: { jq: '2.0.0' } },
      applist: { bundles: ['a'] },
      state: {},
      command: 'brew upgrade jq',
      adopted: ['a'],
      said: 'Updated: jq',
      title: 'BUNDLE UPDATE A',
    },
    {
      key: 'x' as const,
      machine: { formulas: ['jq', 'wget'] },
      applist: { bundles: ['a'] },
      state: { provenance: [provenance('wget')] },
      command: 'brew uninstall --formula wget',
      adopted: [],
      said: 'Removed: wget',
      title: 'BUNDLE UNINSTALL A',
    },
  ])(
    '$key runs its bundle operation, says the outcome in the drawer, and keeps it for the exit report',
    async ({ key, machine: setup, applist, state, command, adopted, said, title }) => {
      await box.bundle('a', { brew: { formulas: ['jq', 'wget'] } });
      await box.state(state);
      const machine = new MachineRunner(setup);
      const { session, checked, said: lines } = await bundleSession(box, machine, applist);

      const result = await session.run(await requestFor(session, key, 'a'), new Map(), () => {});

      expect(machine.calls).toContain(command);
      expect((await box.applistOnDisk()).bundles ?? []).toEqual(adopted);
      expect(lines).toContain(said);
      // brew changed, so the table checks it again.
      expect(checked).toEqual(['brew']);
      expect([...result.checks.keys()]).toEqual(['brew']);
      const printed: string[] = [];
      session.printReport(false, (text) => printed.push(text));
      expect(printed.join('\n')).toContain(title);
    },
  );

  it('asks for root at the confirmation before any mas command of an App Store back-out', async () => {
    await box.bundle('a', { appstore: { [KEYNOTE]: 'Keynote' } });
    await box.state({ provenance: [{ target: 'appstore', name: 'Keynote', at: 'x' }] });
    const machine = new MachineRunner({ apps: { [KEYNOTE]: 'Keynote' } });
    const { session } = await bundleSession(box, machine, { bundles: ['a'] });
    // The plan reads `mas list` for the preview. What Enter runs starts here.
    const request = await requestFor(session, 'x', 'a');
    machine.calls.length = 0;

    await session.run(request, new Map(), () => {});

    const firstMas = machine.calls.findIndex((c) => /(^| )mas /.test(c));
    expect(machine.calls[0]).toBe('authorize appstore uninstall');
    expect(firstMas).toBeGreaterThan(0);
    expect(machine.ran(`sudo -n mas uninstall ${KEYNOTE}`)).toBe(true);
  });
});

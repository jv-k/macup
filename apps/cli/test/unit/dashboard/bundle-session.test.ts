// The bundles tab's verbs through the dashboard's session (#351): each action
// key's verb calls its bundle operation (#346), and the run asks its one
// authorization before any command. Real plugins run over a fixture runner
// with a machine behind it, and every file lives in a mkdtemp sandbox.

import { describe, expect, it } from 'vitest';
import { type TrackedRound, createRoundOpener } from '../../../src/bundles/tracked-store';
import { checkBackend } from '../../../src/dashboard/checks';
import { DashboardSession, type VerbRequest } from '../../../src/dashboard/session';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import { type BundleSandbox, bundleSandbox, provenance } from '../../fixtures/bundle-sandbox';
import { MachineRunner } from '../../fixtures/machine-runner';

const box = bundleSandbox();

const KEYNOTE = '409183694';

/**
 * A session over the sandbox's applist, wired as `openDashboard` wires it:
 * its rounds come from the Dashboard's round opener, and each round is kept
 * in `rounds`. Its authorization grants and is logged in `machine.calls`.
 */
async function bundleSession(sandbox: BundleSandbox, machine: MachineRunner, applist: object) {
  const store = await sandbox.applist(applist);
  const { ctx: _ctx, ...bundles } = sandbox.deps(store, machine);
  const openRound = createRoundOpener({
    env: bundles.env,
    home: bundles.home,
    cwd: bundles.cwd,
    exec: machine,
    applistPath: () => bundles.applistPath,
    warn: () => {},
    fail: () => {},
  });
  const rounds: TrackedRound[] = [await openRound(store)];
  const signal = new AbortController().signal;
  const session = new DashboardSession({
    plugins: BUILTIN_PLUGINS,
    exec: machine,
    signal,
    store,
    // The listing reads the round open now, as `openDashboard`'s check does.
    check: (plugin) =>
      checkBackend(plugin, { exec: machine, signal }, rounds.at(-1)?.view ?? store),
    authorize: async (acting, verb) => {
      machine.calls.push(`authorize ${acting.map((p) => p.manifest.id).join(',')} ${verb}`);
      return { granted: true };
    },
    bundles,
    rounds: {
      first: rounds[0] as TrackedRound,
      next: async () => {
        const round = await openRound(store);
        rounds.push(round);
        return round;
      },
    },
  });
  const said: string[] = [];
  session.listen((line) => said.push(line.text));
  return { session, said, rounds };
}

/** The request a bundle verb makes for bundle `ref`: its preview's, once planned, or update's at once. */
async function requestFor(
  session: DashboardSession,
  verb: 'bundle-install' | 'bundle-update' | 'bundle-uninstall',
  ref: string,
): Promise<VerbRequest> {
  if (verb === 'bundle-update') return { verb, ref };
  const outcome = await session.planBundle(verb, ref);
  if (outcome.kind === 'failed') throw new Error(outcome.reason);
  return outcome.preview;
}

describe('DashboardSession bundle verbs (#351)', () => {
  it.each([
    {
      verb: 'bundle-install' as const,
      machine: { formulas: ['jq'] },
      applist: {},
      state: {},
      command: 'brew install wget',
      adopted: ['a'],
      said: 'Installed: wget',
      title: 'BUNDLE INSTALL A',
    },
    {
      verb: 'bundle-update' as const,
      machine: { formulas: ['jq', 'wget'], outdated: { jq: '2.0.0' } },
      applist: { bundles: ['a'] },
      state: {},
      command: 'brew upgrade jq',
      adopted: ['a'],
      said: 'Updated: jq',
      title: 'BUNDLE UPDATE A',
    },
    {
      verb: 'bundle-uninstall' as const,
      machine: { formulas: ['jq', 'wget'] },
      applist: { bundles: ['a'] },
      state: { provenance: [provenance('wget')] },
      command: 'brew uninstall --formula wget',
      adopted: [],
      said: 'Removed: wget',
      title: 'BUNDLE UNINSTALL A',
    },
  ])(
    '$verb runs its bundle operation, says the outcome in the run window, and keeps it for the exit report',
    async ({ verb, machine: setup, applist, state, command, adopted, said, title }) => {
      await box.bundle('a', { brew: { formulas: ['jq', 'wget'] } });
      await box.state(state);
      const machine = new MachineRunner(setup);
      const { session, said: lines } = await bundleSession(box, machine, applist);

      const result = await session.run(await requestFor(session, verb, 'a'), new Map(), () => {});

      expect(machine.calls).toContain(command);
      expect((await box.applistOnDisk()).bundles ?? []).toEqual(adopted);
      expect(lines).toContain(said);
      // brew changed, so the table checks it again.
      expect([...result.checks.keys()]).toEqual(['brew']);
      const printed: string[] = [];
      session.printReport(false, (text) => printed.push(text));
      expect(printed.join('\n')).toContain(title);
    },
  );

  it('asks for root at the confirmation before any mas command that changes the machine in an App Store back-out', async () => {
    await box.bundle('a', { appstore: { [KEYNOTE]: 'Keynote' } });
    await box.state({ provenance: [{ target: 'appstore', name: 'Keynote', at: 'x' }] });
    const machine = new MachineRunner({ apps: { [KEYNOTE]: 'Keynote' } });
    const { session } = await bundleSession(box, machine, { bundles: ['a'] });
    // The plan reads `mas list` for the preview. What Enter runs starts here.
    const request = await requestFor(session, 'bundle-uninstall', 'a');
    machine.calls.length = 0;

    await session.run(request, new Map(), () => {});

    const firstMas = machine.calls.findIndex((c) => /(^| )mas /.test(c));
    expect(machine.calls[0]).toBe('authorize appstore uninstall');
    expect(firstMas).toBeGreaterThan(0);
    expect(machine.ran(`sudo -n env MAS_NO_AUTO_INDEX=1 mas uninstall ${KEYNOTE}`)).toBe(true);
  });

  it('opens the next round after a bundle install, so the tabs, the tracked rows and a later update plan read the bundle', async () => {
    await box.bundle('a', { brew: { formulas: ['jq', 'wget'] }, pins: { brew: { jq: '1.0.0' } } });
    await box.state({});
    const machine = new MachineRunner({ formulas: ['jq'], outdated: { jq: '1.7.0' } });
    const { session, said, rounds } = await bundleSession(box, machine, {});
    const preview = await requestFor(session, 'bundle-install', 'a');

    const installed = await session.run(preview, new Map(), () => {});
    await session.run({ verb: 'update-all', backends: ['brew'] }, installed.checks, () => {});

    // The preview planned against the round that showed it, so Enter acts on that set.
    expect(preview.verb === 'bundle-install' && preview.plan.set).toBe(rounds[0]?.set);
    expect(installed.applist?.tabs.find((t) => t.id === 'brew')?.badge).toBe('2');
    expect(installed.applist?.tracked).toEqual([
      { backend: 'brew', subtype: 'formulas', name: 'jq', kind: 'formula', pin: '1.0.0' },
      { backend: 'brew', subtype: 'formulas', name: 'wget', kind: 'formula' },
    ]);
    // The update reads the bundle pin from the new round and holds jq back.
    expect(said).toContain('brew: Pinned (skipping): jq@1.0.0');
    expect(machine.ran('brew upgrade')).toBe(false);
  });

  it('says a pinned, outdated package as a warning in the run window after a bundle update (#466)', async () => {
    await box.bundle('a', { brew: { formulas: ['jq'] }, pins: { brew: { jq: '1.6.0' } } });
    await box.state({});
    const machine = new MachineRunner({ formulas: ['jq'], outdated: { jq: '1.7.0' } });
    const { session } = await bundleSession(box, machine, { bundles: ['a'] });
    const warnings: string[] = [];
    session.listen((line) => {
      if (line.tone === 'warning') warnings.push(line.text);
    });

    await session.run({ verb: 'bundle-update', ref: 'a' }, new Map(), () => {});

    expect(warnings).toContain('brew: Pinned (skipping): jq@1.6.0');
    expect(machine.ran('brew upgrade')).toBe(false);
  });

  it('opens the next round after a track, so a later back-out keeps the package the applist now lists', async () => {
    await box.bundle('a', { brew: { formulas: ['jq', 'wget'] } });
    await box.state({ provenance: [provenance('jq'), provenance('wget')] });
    const machine = new MachineRunner({ formulas: ['jq', 'wget'] });
    const { session } = await bundleSession(box, machine, { bundles: ['a'] });

    await session.run(
      { verb: 'track', picks: [{ backend: 'brew', names: ['wget'] }] },
      new Map(),
      () => {},
    );
    const preview = await requestFor(session, 'bundle-uninstall', 'a');

    const plan = preview.verb === 'bundle-uninstall' ? preview.plan : undefined;
    expect(plan?.kept.map((k) => [k.record.name, k.reason])).toEqual([
      ['wget', 'tracked in the applist'],
    ]);
    expect(plan?.removal.map((r) => r.name)).toEqual(['jq']);
  });
});

// The dashboard's package table as data (ADR 0064, #261): tracked packages
// from the applist at once, each backend's check merged into its rows as it
// answers, the rows a tab holds, the check mark on each tab, the activity
// line, and the cell fitting every column uses. Pure, so it is proved here
// and the render suite keeps to frames (ADR 0066).

import { describe, expect, it } from 'vitest';
import appstorePlugin from '../../../plugins/appstore';
import brewPlugin from '../../../plugins/brew';
import npmPlugin from '../../../plugins/npm';
import xcodePlugin from '../../../plugins/xcode';
import type { ApplistKey } from '../../../src/config/schema';
import { type BackendCheck, CHECKING } from '../../../src/dashboard/checks';
import {
  type Row,
  type TableStore,
  activity,
  fitCell,
  fitWords,
  ofSubtype,
  subtypeChoices,
  tabMark,
  tableRows,
  trackedPackages,
} from '../../../src/dashboard/rows';
import type { PackageStatus, Plugin } from '../../../src/plugins/types';
import { tempApplist } from '../../fixtures/applist';

const PLUGINS = [brewPlugin, npmPlugin, xcodePlugin];

const APPLIST = [
  'brew:',
  '  formulas: [git]',
  '  casks: [iterm2]',
  'npm: [typescript]',
  'pins:',
  '  brew:',
  '    git: 2.40.0',
  '',
].join('\n');

const status = (kind: string, name: string, extra: Partial<PackageStatus> = {}): PackageStatus => ({
  ref: { kind, name },
  installed: true,
  installedVersion: '1.0.0',
  updateStatus: 'current',
  ...extra,
});

const checks = (entries: Record<string, BackendCheck> = {}): Map<string, BackendCheck> =>
  new Map(PLUGINS.map((p) => [p.manifest.id, entries[p.manifest.id] ?? CHECKING]));

describe('tableRows', () => {
  const applist = tempApplist();
  const tracked = async () => trackedPackages(PLUGINS, await applist.store(APPLIST));

  it('shows every tracked package at once, checking, in registry and applist order', async () => {
    const rows = tableRows(PLUGINS, await tracked(), checks(), 'all');

    expect(rows.map((r) => [r.backend, r.name, r.subtype, r.pin, r.state])).toEqual([
      ['brew', 'git', 'formulas', '2.40.0', 'checking'],
      ['brew', 'iterm2', 'casks', undefined, 'checking'],
      ['npm', 'typescript', undefined, undefined, 'checking'],
    ]);
  });

  it.each<{
    check: BackendCheck;
    state: string;
    installed?: string;
    latest?: string;
    reason?: string;
  }>([
    {
      check: { state: 'loaded', statuses: [status('npm', 'typescript')] },
      state: 'current',
      installed: '1.0.0',
    },
    {
      check: {
        state: 'loaded',
        statuses: [
          status('npm', 'typescript', { updateStatus: 'outdated', latestVersion: '2.0.0' }),
        ],
      },
      state: 'outdated',
      installed: '1.0.0',
      latest: '2.0.0',
    },
    {
      check: {
        state: 'loaded',
        statuses: [status('npm', 'typescript', { updateStatus: 'unknown' })],
      },
      state: 'uncheckable',
      installed: '1.0.0',
    },
    // Tracked but absent from the backend's listing.
    { check: { state: 'loaded', statuses: [] }, state: 'not-installed' },
    { check: { state: 'failed', reason: 'npm exited 1' }, state: 'failed', reason: 'npm exited 1' },
    {
      check: { state: 'unavailable', reason: 'npm is not on PATH' },
      state: 'unavailable',
      reason: 'npm is not on PATH',
    },
  ])('reads a $check.state check as $state', async ({ check, ...want }) => {
    const [row] = tableRows(PLUGINS, await tracked(), checks({ npm: check }), 'npm');

    expect(row).toMatchObject({ name: 'typescript', ...want });
  });

  it('holds only its own rows on a backend tab, and none on the doctor tab', async () => {
    const packages = await tracked();

    expect(tableRows(PLUGINS, packages, checks(), 'brew').map((r) => r.name)).toEqual([
      'git',
      'iterm2',
    ]);
    expect(tableRows(PLUGINS, packages, checks(), 'doctor')).toEqual([]);
  });

  it('lists everything installed in the installed view, tracked rows with their pin, untracked ones under the subtype of their kind', async () => {
    const brew: BackendCheck = {
      state: 'loaded',
      statuses: [status('formula', 'git'), status('formula', 'jq'), status('cask', 'firefox')],
    };
    const installed = (check: BackendCheck) =>
      tableRows(PLUGINS, packages, checks({ brew: check }), 'brew', 'installed').map((r) => [
        r.name,
        r.tracked,
        r.subtype,
        r.pin,
        r.state,
      ]);
    const packages = await tracked();

    // iterm2 is tracked but not installed, so only the tracked view holds it.
    expect(installed(brew)).toEqual([
      ['git', true, 'formulas', '2.40.0', 'current'],
      ['jq', false, 'formulas', undefined, 'current'],
      ['firefox', false, 'casks', undefined, 'current'],
    ]);
    // Until the check answers, the view holds the tracked rows it can name.
    expect(installed(CHECKING).map(([name, , , , state]) => [name, state])).toEqual([
      ['git', 'checking'],
      ['iterm2', 'checking'],
    ]);
  });

  // #429: the tracked row finds its listed row as `list` scopes to it. #485:
  // a pin on the App Store id the tracked view gives a label holds its row.
  // #486: the installed view marks the listed row tracked by the same match.
  it.each<
    [string, Plugin, ApplistKey, string, string | undefined, PackageStatus, string | undefined]
  >([
    [
      'a tapped spelling of the name brew lists',
      brewPlugin,
      'brew.formulas',
      'user/tap/foo',
      undefined,
      status('formula', 'foo'),
      undefined,
    ],
    [
      'a bundle label of the App Store app mas lists, by id',
      appstorePlugin,
      'appstore',
      'Slides',
      '409183694',
      {
        ...status('appstore', 'Keynote'),
        ref: { kind: 'appstore', name: 'Keynote', id: '409183694' },
      },
      '13.0.0',
    ],
  ])('matches %s', (_case, plugin, key, name, id, listed, pin) => {
    const store: TableStore = {
      list: (k) => (k === key ? [name] : []),
      selectionFor: () => ({ pinned: new Map([['409183694', '13.0.0']]), skipped: new Set() }),
      id: (k, n) => (k === key && n === name ? id : undefined),
    };
    const loaded: BackendCheck = { state: 'loaded', statuses: [listed] };
    const tab = plugin.manifest.id;
    const view = (v: 'tracked' | 'installed') =>
      tableRows([plugin], trackedPackages([plugin], store), new Map([[tab, loaded]]), tab, v).map(
        (r) => [r.name, r.tracked, r.state, r.installed, r.pin],
      );

    expect(view('tracked')).toEqual([[name, true, 'current', '1.0.0', pin]]);
    expect(view('installed')).toEqual([[listed.ref.name, true, 'current', '1.0.0', pin]]);
  });

  it('leaves an installed app untracked when a tracked label of its name carries another id', () => {
    const store: TableStore = {
      list: (k) => (k === 'appstore' ? ['Pages'] : []),
      selectionFor: () => ({ pinned: new Map(), skipped: new Set() }),
      id: () => '409201541',
    };
    const listed = {
      ...status('appstore', 'Pages'),
      ref: { kind: 'appstore', name: 'Pages', id: '1' },
    };

    const rows = tableRows(
      [appstorePlugin],
      trackedPackages([appstorePlugin], store),
      new Map([['appstore', { state: 'loaded', statuses: [listed] } as BackendCheck]]),
      'appstore',
      'installed',
    );

    expect(rows.map((r) => [r.name, r.tracked])).toEqual([['Pages', false]]);
  });

  it('lists what a backend with no applist keys reports, once its check answers', async () => {
    const packages = await tracked();
    const xcode = (check: BackendCheck) =>
      tableRows(PLUGINS, packages, checks({ xcode: check }), 'xcode').map((r) => [r.name, r.state]);

    expect(xcode(CHECKING)).toEqual([]);
    expect(
      xcode({
        state: 'loaded',
        statuses: [
          status('xcode-clt', 'Command Line Tools'),
          // An update on offer is outdated, though nothing of it is installed yet.
          status('xcode-app', 'Xcode', { installed: false, updateStatus: 'outdated' }),
        ],
      }),
    ).toEqual([
      ['Command Line Tools', 'current'],
      ['Xcode', 'outdated'],
    ]);
  });
});

// Layout H: the subtype control reads each row's subtype field, never its
// key, and names each subtype as the manifest does.
describe('subtypeChoices', () => {
  const row = (name: string, subtype: string | undefined): Row =>
    ({
      // A key that names another kind, so a filter on the key would put the row elsewhere.
      key: `brew:other:${name}`,
      backend: 'brew',
      name,
      state: 'current',
      tracked: true,
      ...(subtype === undefined ? {} : { subtype }),
    }) as Row;
  const rows = [row('git', 'formulas'), row('iterm2', 'casks'), row('jq', 'formulas')];

  it('offers All with no count, then each subtype by its display name with its count, and keeps only its rows', () => {
    const choices = subtypeChoices(brewPlugin.manifest.subtypes, rows);

    expect(choices.map(({ id, label, count }) => [id, label, count])).toEqual([
      [undefined, 'All', undefined],
      ['formulas', 'Formulas', 2],
      ['casks', 'Casks', 1],
    ]);
    expect(ofSubtype(rows, 'casks').map((r) => r.name)).toEqual(['iterm2']);
    expect(ofSubtype(rows, undefined)).toEqual(rows);
    // A plugin without subtypes, as npm, gets no control.
    expect(subtypeChoices(npmPlugin.manifest.subtypes, rows)).toEqual([]);
  });
});

// #445, #447: a tab's marker counts the rows of its Tracked section with an
// update, which for a backend with no applist keys, as Xcode, is every row it
// lists, so ALL's marker agrees with Update all. It checks when every one is
// current, and shows nothing for a failed check or an empty section.
describe('tabMark', () => {
  const applist = tempApplist();
  const loaded = (...statuses: PackageStatus[]): BackendCheck => ({ state: 'loaded', statuses });
  const outdated = { updateStatus: 'outdated', latestVersion: '9.0.0' } as const;
  const brewOutdated = loaded(
    status('formula', 'git', outdated),
    status('cask', 'iterm2', outdated),
  );
  const npmCurrent = loaded(status('npm', 'typescript'));
  const failed: BackendCheck = { state: 'failed', reason: 'x' };

  it.each([
    { tab: 'npm', npm: CHECKING, brew: brewOutdated, mark: { kind: 'checking' } },
    { tab: 'brew', npm: npmCurrent, brew: brewOutdated, mark: { kind: 'outdated', count: 2 } },
    { tab: 'npm', npm: npmCurrent, brew: brewOutdated, mark: { kind: 'current' } },
    { tab: 'npm', npm: failed, brew: brewOutdated, mark: undefined },
    // Xcode tracks nothing in the applist, and its tab shows every row it lists.
    { tab: 'xcode', npm: npmCurrent, brew: brewOutdated, mark: { kind: 'outdated', count: 1 } },
    // ALL counts across every backend, and checks while any one does.
    { tab: 'all', npm: npmCurrent, brew: brewOutdated, mark: { kind: 'outdated', count: 3 } },
    { tab: 'all', npm: CHECKING, brew: brewOutdated, mark: { kind: 'checking' } },
    // A plugin set to Not in all sits out Update all on ALL, so its mark too (#748).
    {
      tab: 'all',
      npm: npmCurrent,
      brew: brewOutdated,
      notInAll: ['brew'],
      mark: { kind: 'outdated', count: 1 },
    },
    { tab: 'doctor', npm: npmCurrent, brew: brewOutdated, mark: undefined },
  ] as const)('marks $tab $mark.kind', async ({ tab, npm, brew, mark, ...rest }) => {
    const tracked = trackedPackages(PLUGINS, await applist.store(APPLIST));
    const xcode = loaded(status('xcode-clt', 'Command Line Tools', outdated));
    const all = checks({ npm, brew, xcode });
    const notInAll = new Set<string>('notInAll' in rest ? rest.notInAll : []);
    expect(tabMark(tab, PLUGINS, tracked, all, notInAll)).toEqual(mark);
  });
});

describe('activity', () => {
  const applist = tempApplist();

  it.each<{ case: string; entries: Record<string, BackendCheck>; tone: string; text: string }>([
    {
      case: 'checking',
      entries: { npm: { state: 'loaded', statuses: [] } },
      tone: 'checking',
      text: 'Checking 2 of 3 plugins…',
    },
    {
      case: 'all answered',
      entries: {
        brew: { state: 'loaded', statuses: [] },
        npm: {
          state: 'loaded',
          statuses: [status('npm', 'typescript', { updateStatus: 'outdated' })],
        },
        xcode: { state: 'unavailable', reason: 'x' },
      },
      tone: 'good',
      text: 'Checked 2 plugins, 1 unavailable.',
    },
    // Catches a line that counts the outdated rows the tabs already count,
    // and one that says nothing once none is outdated.
    {
      case: 'nothing is outdated',
      entries: {
        brew: { state: 'loaded', statuses: [] },
        npm: { state: 'loaded', statuses: [] },
        xcode: { state: 'unavailable', reason: 'x' },
      },
      tone: 'good',
      text: 'Checked 2 plugins, all up to date, 1 unavailable.',
    },
    {
      case: 'one failed and one timed out',
      entries: {
        brew: { state: 'failed', reason: 'x' },
        npm: { state: 'timed-out', reason: 'x' },
        xcode: { state: 'loaded', statuses: [] },
      },
      tone: 'warning',
      text: 'Checked 1 plugin. 1 failed: brew. 1 timed out: npm.',
    },
  ])('says what the checks did when $case', async ({ entries, tone, text }) => {
    const all = checks(entries);
    const rows = tableRows(
      PLUGINS,
      trackedPackages(PLUGINS, await applist.store(APPLIST)),
      all,
      'all',
    );

    expect(activity(all, rows)).toEqual({ tone, text });
  });
});

describe('fitWords', () => {
  it.each([
    { case: 'pads text that fits', text: 'git', width: 6, cell: 'git   ' },
    {
      case: 'cuts back to the last whole word',
      text: 'one two three',
      width: 9,
      cell: 'one two… ',
    },
    {
      case: 'drops the comma after the last word kept',
      text: 'failed: pnpm, pip',
      width: 14,
      cell: 'failed: pnpm… ',
    },
    { case: 'cuts a lone word where the cells end', text: 'typescript', width: 6, cell: 'types…' },
  ])('$case', ({ text, width, cell }) => {
    expect(fitWords(text, width)).toBe(cell);
  });
});

describe('fitCell', () => {
  it.each([
    { text: 'git', width: 6, cell: 'git   ' },
    { text: 'typescript', width: 6, cell: 'types…' },
    { text: 'git', width: 0, cell: '' },
    // Wide characters count two cells: padded to the column, and cut on a cell boundary.
    { text: '日本', width: 6, cell: '日本  ' },
    { text: '日本語ツール', width: 6, cell: '日本… ' },
    { text: 'a🎉', width: 4, cell: 'a🎉 ' },
  ])('fits "$text" into $width cells', ({ text, width, cell }) => {
    expect(fitCell(text, width)).toBe(cell);
  });
});

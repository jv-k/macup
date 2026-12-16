// The App Store, cargo and pnpm plugins search their registries (#778, ADR
// 0107), so the Dashboard's search can find a package in any of them. Each
// fixture keeps the shape of a real run, recorded on 2026-12-16 with mas 7.0.0,
// cargo and pnpm 10 (`docs/qa/search-install/`), cut to the fields a search
// reads.

import { describe, expect, it } from 'vitest';
import appstore from '../../../plugins/appstore';
import cargo from '../../../plugins/cargo';
import pnpm from '../../../plugins/pnpm';
import { ErrSearchFailed } from '../../../src/errors';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import type { ExecResult, PluginContext } from '../../../src/plugins/types';

function ctxFor(cmd: string, args: readonly string[], result: ExecResult): PluginContext {
  return {
    exec: new FixtureExecRunner({ fixtures: [{ cmd, args, result }], strictConsume: true }),
    log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    signal: new AbortController().signal,
  };
}

const ok = (stdout: string, stderr = ''): ExecResult => ({ stdout, stderr, exitCode: 0 });
const failed = (stderr: string): ExecResult => ({ stdout: '', stderr, exitCode: 1 });

describe('appstore search', () => {
  const search = (result: ExecResult) =>
    appstore.search?.(ctxFor('mas', ['search', '--json', 'slack'], result), 'slack');

  // mas 7 prints one JSON object a line, not one array.
  it('reads each app, with its id, from one JSON object a line', async () => {
    const stdout = [
      JSON.stringify({
        adamID: 803453959,
        name: 'Slack for Desktop',
        version: '4.53.304',
        developerName: 'Slack Technologies, Inc.',
        description:
          'Slack brings team communication and collaboration into one place.\n\nMore text.',
      }),
      JSON.stringify({
        adamID: 310633997,
        name: 'WhatsApp',
        version: '26.49.74',
        description: 'Simple. Reliable. Private. \nMore text.',
      }),
      '',
    ].join('\n');

    expect(await search(ok(stdout))).toEqual([
      {
        name: 'Slack for Desktop',
        id: '803453959',
        description: 'Slack brings team communication and collaboration into one place.',
      },
      { name: 'WhatsApp', id: '310633997', description: 'Simple. Reliable. Private.' },
    ]);
  });

  it('finds nothing when mas says no app matched', async () => {
    expect(
      await search(failed('Error: No apps found in the App Store for search term: slack\n')),
    ).toEqual([]);
  });

  it('fails with what mas said when the search itself fails', async () => {
    await expect(search(failed('Error: The network connection was lost.\n'))).rejects.toThrow(
      new ErrSearchFailed('Error: The network connection was lost.'),
    );
  });

  it('skips a line that is not an app', async () => {
    const stdout = `not json\n${JSON.stringify({ name: 'No id' })}\n${JSON.stringify({ adamID: 1, name: 'Kept' })}\n`;
    expect(await search(ok(stdout))).toEqual([{ name: 'Kept', id: '1' }]);
  });
});

describe('cargo search', () => {
  const search = (result: ExecResult) =>
    cargo.search?.(ctxFor('cargo', ['search', 'ripgrep', '--limit', '20'], result), 'ripgrep');

  it('reads each crate and its description, and drops the count line', async () => {
    const stdout = [
      'ripgrep = "16.0.0"       # ripgrep is a line-oriented search tool',
      'gist-search = "1.3.2"    # Indexed code search for Rust',
      'maxgrep = "0.0.0"',
      '... and 412 crates more (use --limit N to see more)',
      '',
    ].join('\n');

    expect(
      await search(ok(stdout, 'note: to learn more about a package, run `cargo info <name>`\n')),
    ).toEqual([
      { name: 'ripgrep', description: 'ripgrep is a line-oriented search tool' },
      { name: 'gist-search', description: 'Indexed code search for Rust' },
      { name: 'maxgrep' },
    ]);
  });

  it('finds nothing when cargo prints nothing', async () => {
    expect(await search(ok(''))).toEqual([]);
  });

  it('fails with what cargo said when the search itself fails', async () => {
    await expect(search(failed('error: failed to retrieve search results\n'))).rejects.toThrow(
      ErrSearchFailed,
    );
  });
});

describe('pnpm search', () => {
  const search = (result: ExecResult) =>
    pnpm.search?.(ctxFor('pnpm', ['search', '--json', 'ripgrep'], result), 'ripgrep');

  it('reads each package and its description', async () => {
    const stdout = JSON.stringify([
      { name: 'ripgrep', version: '0.3.1', description: 'ripgrep in a compact npm package.' },
      { name: '@vscode/ripgrep', version: '1.17.0' },
    ]);

    expect(await search(ok(stdout))).toEqual([
      { name: 'ripgrep', description: 'ripgrep in a compact npm package.' },
      { name: '@vscode/ripgrep' },
    ]);
  });

  it('finds nothing in an empty list', async () => {
    expect(await search(ok('[]\n'))).toEqual([]);
  });

  it('fails with what pnpm said when the search itself fails', async () => {
    await expect(
      search(failed('ERR_PNPM_FETCH_500  GET https://registry.npmjs.org\n')),
    ).rejects.toThrow(ErrSearchFailed);
  });
});

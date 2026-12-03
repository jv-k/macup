/**
 * Shared plumbing for the plugins' optional `changes` lookup, behind
 * `macup outdated --changes` (#12): turning whatever URL a backend reports into
 * the page to read, and the `npm view` lookup npm and pnpm share. The rule that
 * a GitHub source points at its releases page lives here once, not in each
 * plugin.
 *
 * @module
 */

import type { PackageChanges, PackageRef, PluginContext } from './types';

// `git+https://`, `git://`, `ssh://git@` and scp-style `git@host:` are the
// spellings npm and PyPI metadata use for one repository. A bare `owner/repo`
// or `github:owner/repo` is npm's shorthand for a GitHub one.
function normalise(raw: string): string | undefined {
  let url = raw.trim();
  if (url === '') return undefined;
  const shorthand = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(url);
  if (shorthand) url = `https://github.com/${shorthand[1]}`;
  url = url
    .replace(/^git\+/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^ssh:\/\/git@/, 'https://')
    .replace(/^git@([^:/]+):/, 'https://$1/')
    .replace(/#.*$/, '')
    .replace(/\.git$/, '');
  return /^https?:\/\/[^/\s]+/.test(url) ? url : undefined;
}

/**
 * The releases page for a URL on github.com, read from its first two path
 * segments, so a tarball under `/archive/` resolves too. `undefined` for any
 * other host, which is what lets brew prefer a GitHub source and fall back to
 * the homepage.
 */
function githubReleasesUrl(raw: string | undefined): string | undefined {
  const url = raw === undefined ? undefined : normalise(raw);
  const match = url && /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)/.exec(url);
  return match ? `https://github.com/${match[1]}/${match[2]}/releases` : undefined;
}

/**
 * The page to read for a repository or homepage URL: the releases page when it
 * is on GitHub, otherwise the URL itself in its `https://` form. `undefined`
 * for anything that is not a web URL after normalising.
 */
function changesUrl(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  return githubReleasesUrl(raw) ?? normalise(raw);
}

/**
 * The link for one package from what its backend reports: the releases page
 * of the first URL on GitHub, sources and pages alike, else the first page
 * that is a web URL. A source (a download URL, say a tarball) only ever
 * contributes its GitHub releases page, never itself. This is the one place
 * a GitHub source wins over a homepage, for every plugin that reads both.
 */
export function changesFrom(
  pages: readonly (string | undefined)[],
  sources: readonly (string | undefined)[] = [],
): PackageChanges | undefined {
  const url =
    [...sources, ...pages].map(githubReleasesUrl).find(Boolean) ??
    pages.map(changesUrl).find(Boolean);
  return url === undefined ? undefined : { url };
}

/**
 * The npm registry's answer for each ref, from `npm view <name> repository.url`,
 * one call per package. npm and pnpm both read it, because pnpm installs from
 * the same registry. A non-zero exit leaves that ref without a link.
 */
export async function npmViewChanges(
  ctx: PluginContext,
  refs: readonly PackageRef[],
): Promise<Array<PackageChanges | undefined>> {
  return Promise.all(
    refs.map(async (ref) => {
      const r = await ctx.exec.run('npm', ['view', ref.name, 'repository.url'], {
        signal: ctx.signal,
        kind: 'query',
      });
      return r.exitCode === 0 ? changesFrom([r.stdout]) : undefined;
    }),
  );
}

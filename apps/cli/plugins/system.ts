/**
 * The `system` backend: macOS software updates through `softwareupdate`.
 * A label that matches nothing exits 0, so the output is read to tell that no-op
 * apart from a real install (#120).
 *
 * @module
 */

import { ErrMutateFailed, type MutateFailure } from '../src/errors';
import { defaultCheck } from '../src/plugins/defaults';
import { boundedFailureMessage } from '../src/plugins/helpers';
import type {
  ListOptions,
  MutateOptions,
  PackageChanges,
  PackageRef,
  PackageStatus,
  Plugin,
  PluginContext,
} from '../src/plugins/types';

const LABEL_RE = /^\*\s*Label:\s*(.+?)\s*$/;
// The line under a label: `Title: Safari 17.5, Version: 17.5, Size: 100000K, ...`.
// The title runs to the first `, Field:` that follows it.
const TITLE_RE = /^\s*Title:\s*(.+?)(?:,\s*[A-Z][A-Za-z ]*:.*)?,?\s*$/;

// `softwareupdate --install <label>` exits 0 when the label matches nothing,
// announcing `<label>: No such update` on stdout and installing nothing (#120).
// The exit code cannot tell that apart from a real install, so the no-op has to
// be read out of the output.
//
// Deliberately narrow: only `No such update`, which is scoped to the label we
// asked for and cannot appear in a run that did work. softwareupdate also
// prints `No updates are available.`, but that is its sign-off, and keying on
// it would risk failing a successful run. Recognising the explicit no-op beats
// pattern-matching what success looks like, because success wording varies
// across macOS releases and a false failure is as bad as the false success
// this fixes. The two markers appear together in the observed output, so
// ignoring the sign-off costs nothing on the reported bug.
//
// The `$` anchor is deliberate, not an oversight: it is what rules out a
// genuine line that merely contains the phrase. It does mean a hypothetical
// `No such update: <label>` phrasing would slip through. No macOS release is
// known to word it that way, and loosening the anchor on speculation would
// trade a verified-safe matcher for a guess.
const NO_SUCH_UPDATE_RE = /(?:^|:\s*)No such update\.?$/i;

// stdout and stderr are searched together: softwareupdate announces this on
// stdout today, but which stream a diagnostic lands on is not a contract.
function reportsNoSuchUpdate(result: { stdout: string; stderr: string }): boolean {
  return `${result.stdout}\n${result.stderr}`
    .split('\n')
    .some((line) => NO_SUCH_UPDATE_RE.test(line.trim()));
}

interface PendingUpdate {
  readonly label: string;
  readonly title?: string;
}

function parseSoftwareUpdateList(stdout: string): PendingUpdate[] {
  const updates: { label: string; title?: string }[] = [];
  for (const line of stdout.split('\n')) {
    const label = LABEL_RE.exec(line);
    if (label) {
      updates.push({ label: label[1] as string });
      continue;
    }
    const title = TITLE_RE.exec(line);
    const last = updates[updates.length - 1];
    if (title && last && last.title === undefined) last.title = title[1] as string;
  }
  return updates;
}

async function listPending(ctx: PluginContext): Promise<PendingUpdate[]> {
  const out = await ctx.exec.run('softwareupdate', ['-l'], { signal: ctx.signal });
  return parseSoftwareUpdateList(out.stdout);
}

async function fetchUpdates(ctx: PluginContext): Promise<PackageStatus[]> {
  const updates = await listPending(ctx);
  return updates.map(({ label }) => ({
    ref: { kind: 'system', name: label },
    installed: false,
    updateStatus: 'outdated',
  }));
}

// The per-ref text for the exit-0 no-op. `ErrMutateFailed` prefixes each
// failure with its ref name, so this does not repeat the label.
const NO_SUCH_UPDATE_MESSAGE =
  'no such update, nothing was installed. Apple stamps labels with a version, so this one may be stale or already applied; run `macup system list` for the labels currently on offer.';

// Every ref is attempted; a failed one is recorded, not thrown, so one stale
// label cannot strand the rest of the batch (#160). Throws one ErrMutateFailed
// after the loop naming every failure, the same shape `mutateRefs` produces.
async function runInstall(
  ctx: PluginContext,
  refs: readonly PackageRef[],
  opts: MutateOptions,
): Promise<void> {
  const failures: MutateFailure[] = [];
  for (const ref of refs) {
    if (opts.dryRun) {
      ctx.log.info(`[dry-run] softwareupdate --install ${ref.name} --verbose`);
      continue;
    }
    const r = await ctx.exec.run('softwareupdate', ['--install', ref.name, '--verbose'], {
      signal: ctx.signal,
      kind: 'user-action',
    });
    if (r.exitCode !== 0) {
      failures.push({ ref, message: boundedFailureMessage(r) });
    } else if (reportsNoSuchUpdate(r)) {
      failures.push({ ref, message: NO_SUCH_UPDATE_MESSAGE });
    }
  }
  if (failures.length > 0) {
    throw new ErrMutateFailed(failures);
  }
}

const system: Plugin = {
  manifest: {
    id: 'system',
    displayName: 'macOS system updates',
    category: 'macOS',
    supportedOS: ['darwin'],
    requires: ['softwareupdate'],
    configKeys: [],
    capabilities: {
      list: true,
      install: true,
      update: true,
      track: false,
      untrack: false,
      outdated: true,
    },
    // `softwareupdate --install` needs root, and both verbs run it through
    // `runInstall`. The host pre-authorizes and adds `sudo -n`; this plugin
    // never calls sudo itself (ADR 0040). On Apple silicon an OS update may
    // also want a volume owner's credential (`--user`, `--stdinpass`), which
    // macup does not supply.
    elevates: ['install', 'update'],
  },

  check: defaultCheck('system', ['softwareupdate']),

  async list(ctx: PluginContext, _opts: ListOptions): Promise<PackageStatus[]> {
    return fetchUpdates(ctx);
  },

  // Apple gives an update no page to link, so the answer is its title, read
  // from a second `softwareupdate -l` (ADR 0083). Only `outdated --changes`
  // asks, so a plain `outdated` lists once.
  async changes(
    ctx: PluginContext,
    refs: readonly PackageRef[],
  ): Promise<Array<PackageChanges | undefined>> {
    const titles = new Map((await listPending(ctx)).map((u) => [u.label, u.title]));
    return refs.map((ref) => {
      const title = titles.get(ref.name);
      return title === undefined ? undefined : { title };
    });
  },

  async install(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    await runInstall(ctx, refs, opts);
  },

  async update(
    ctx: PluginContext,
    refs: readonly PackageRef[],
    opts: MutateOptions,
  ): Promise<void> {
    await runInstall(ctx, refs, opts);
  },
};

export default system;

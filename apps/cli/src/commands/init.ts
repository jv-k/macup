/**
 * `macup init <shell>` — shell integration (zsh | bash | fish).
 *
 * Prints a snippet the user evals from their rc file:
 *
 *   eval "$(macup init zsh)"          # ~/.zshrc
 *   eval "$(macup init bash)"         # ~/.bashrc
 *   macup init fish | source          # ~/.config/fish/config.fish
 *
 * The snippet runs `macup check` in a disowned background job at most
 * once per session (guarded by exporting MACUP_CHECKED) and prints
 * `macup: <summary>` only when something is outdated. Invariants every
 * snippet must hold:
 *   - never blocks the prompt (background + disown),
 *   - never errors the shell (stderr swallowed, `command -v` guard,
 *     empty-summary guard so a crashed check prints nothing),
 *   - silent when everything is up to date.
 *
 * Namespace note: bare `macup init` (no shell) scaffolds the applist from
 * what is already installed (#14, ADR 0047). The two branches share only
 * the verb: the scaffolder lives in ./init-scaffold, and the dispatch
 * between them is the first thing run() does.
 *
 * @module
 */

import { defineCommand } from 'citty';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps } from '../cli/types';
import type { PathResolution } from '../config/paths';
import { ApplistKeySchema } from '../config/schema';
import { ConfigStore, literalStore } from '../config/store';
import { ErrUsage } from '../errors';
import { detectInstalled } from '../plugins/detect';
import { print, printDirect, printErr } from '../ui/log';
import { canPrompt, confirm, confirmed } from '../ui/prompt';
import { printDisabledNotice } from './disabled-notice';
import { type ScaffoldStore, runInitScaffold } from './init-scaffold';
import { SUPPORTED_SHELLS, type Shell, isShell } from './shell';
import { keepExitCode, viewOver } from './tracked';

// `rc=$?` (not `status=$?`): $status is read-only in zsh and the
// POSIX-ish body is shared between the zsh and bash snippets.
const POSIX_NOTICE_FN = `_macup_check_notice() {
  local summary rc
  summary="$(command macup check 2>/dev/null)"
  rc=$?
  if [ "$rc" -eq 1 ] && [ -n "$summary" ]; then
    printf 'macup: %s\\n' "$summary"
  fi
}`;

function zshSnippet(): string {
  // `&!` = background + disown in one token, so the job never surfaces
  // in zsh's job table or prints a completion notice over the prompt.
  return `# macup shell integration (zsh). Add to ~/.zshrc:
#   eval "$(macup init zsh)"
${POSIX_NOTICE_FN}
if [ -z "\${MACUP_CHECKED:-}" ] && command -v macup >/dev/null 2>&1; then
  export MACUP_CHECKED=1
  _macup_check_notice &!
fi
`;
}

function bashSnippet(): string {
  // disown drops the job from bash's table so no "[1]+ Done" notice
  // lands over the prompt; `|| true` covers shells without job control.
  return `# macup shell integration (bash). Add to ~/.bashrc:
#   eval "$(macup init bash)"
${POSIX_NOTICE_FN}
if [ -z "\${MACUP_CHECKED:-}" ] && command -v macup >/dev/null 2>&1; then
  export MACUP_CHECKED=1
  _macup_check_notice &
  disown 2>/dev/null || true
fi
`;
}

function fishSnippet(): string {
  // `set -l summary (...)` passes the substitution's $status through on
  // fish >= 3.4; on older fish $status is 0 and the snippet fails safe
  // (silent). set -gx exports the guard to child sessions, matching the
  // zsh/bash `export`.
  return `# macup shell integration (fish). Add to ~/.config/fish/config.fish:
#   macup init fish | source
function _macup_check_notice
    set -l summary (command macup check 2>/dev/null)
    set -l rc $status
    if test "$rc" -eq 1; and test -n "$summary"
        echo "macup: $summary"
    end
end
if not set -q MACUP_CHECKED; and command -sq macup
    set -gx MACUP_CHECKED 1
    _macup_check_notice &
    disown 2>/dev/null
end
`;
}

/** The shell integration snippet to eval from an rc file. Invariants it must hold are listed at the top of this file. */
export function renderInitSnippet(shell: Shell): string {
  switch (shell) {
    case 'zsh':
      return zshSnippet();
    case 'bash':
      return bashSnippet();
    case 'fish':
      return fishSnippet();
  }
}

/** `macup init`: the applist scaffolder bare, or shell integration with a shell argument (ADR 0047). */
export function buildInitCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('init'),
    /** @throws ErrUsage when the shell argument names an unsupported shell. */
    async run({ args }) {
      const shellArg = args.shell as string | undefined;

      // Bare `macup init` is the config scaffolder (#14).
      if (!shellArg) {
        const code = await runInitScaffoldAction(deps, {
          dryRun: args['dry-run'] === true,
          force: args.force === true,
          prune: args.prune === true,
        });
        keepExitCode(code);
        return;
      }

      if (!isShell(shellArg)) {
        throw new ErrUsage(`unknown shell "${shellArg}" (expected ${SUPPORTED_SHELLS.join(', ')})`);
      }

      // The snippet is the run's payload, so it keeps stdout under --json. It ends
      // in one newline, which printDirect writes itself, so only that one comes off.
      printDirect(renderInitSnippet(shellArg).replace(/\n$/, ''));
    },
  });
}

/**
 * Wires the scaffolder to the live deps: the registry to scan, the store to
 * write, and macup's confirm for the prompt. Mirrors runCleanupAction — the decisions
 * live in a pure function and this only supplies the world.
 */
async function runInitScaffoldAction(
  deps: CliDeps,
  opts: { dryRun: boolean; force: boolean; prune: boolean },
): Promise<number> {
  const paths = deps.resolvePaths();
  printDisabledNotice(deps.disabled);
  // A prune asks whether a tracked name is installed at all, so its scan also
  // records the full listing where it files leaves (#178).
  const plan = await detectInstalled(deps.registry, deps.pluginContext, {
    fullListing: opts.prune,
  });

  const shared = {
    plan,
    applistPath: paths.applistPath,
    print,
    printErr,
    dryRun: opts.dryRun,
    interactive: canPrompt(),
    force: opts.force,
    prune: opts.prune,
  };

  // Under --dry-run the store is never loaded. ConfigStore.load() migrates a
  // pre-1.x applist in place unless the store was built for a dry run (#708),
  // and init does not depend on the deps that built it to say so. The coding
  // standards allow no exceptions to dry-run executing nothing. A prune still
  // has to name what it would untrack (#171), so it reads the tracked names
  // through the store's read, which never migrates or writes (ADR 0058).
  if (opts.dryRun) {
    return runInitScaffold({
      ...shared,
      store: opts.prune ? await readOnlyStore(paths) : emptyStore,
      trackedAlready: 0,
      confirm: async () => false,
      confirmPrune: async () => false,
    });
  }

  // Writes go through the literal store, and the comparison reads the view,
  // so a name an adopted bundle claims is tracked and never copied into the
  // applist (#433). It opens as a verb that acts, so a dangling bundle's line
  // prints once, with its fix. The prompt guard still counts literal names.
  const store = await deps.getStore();
  const tracked = await viewOver(deps, store, 'act');
  const trackedAlready = ApplistKeySchema.options.reduce((n, key) => n + store.list(key).length, 0);

  return runInitScaffold({
    ...shared,
    store,
    tracked,
    trackedAlready,
    confirm: async () => {
      const ans = await confirm({
        message: 'Add the packages found on this machine to it?',
        initialValue: false,
      });
      return confirmed(ans);
    },
    confirmPrune: async () => {
      const ans = await confirm({
        message: 'Untrack them?',
        initialValue: false,
      });
      return confirmed(ans);
    },
  });
}

// Stands in for the store on the dry-run path, which reports a plan and writes
// nothing. Every mutating method is unreachable there, so reaching one is a
// bug worth a loud failure rather than a silent no-op.
const emptyStore: ScaffoldStore = {
  list: () => [],
  /** @throws {Error} always, since the dry-run path stages nothing. */
  add: () => {
    throw new Error('init: --dry-run must not stage applist changes');
  },
  /** @throws {Error} always, since the dry-run path stages nothing. */
  remove: () => {
    throw new Error('init: --dry-run must not stage applist changes');
  },
  /** @throws {Error} always, since the dry-run path writes nothing. */
  save: async () => {
    throw new Error('init: --dry-run must not save the applist');
  },
};

/**
 * The dry-run store for a prune: the tracked names as the store's strict read
 * reports them, with the same throwing mutators as {@link emptyStore}. A file
 * that would fail to load fails here too, so the preview never reads a broken
 * or missing applist as an empty one.
 */
async function readOnlyStore(paths: PathResolution): Promise<ScaffoldStore> {
  const found = await new ConfigStore(paths).readStrict();
  return {
    ...emptyStore,
    ...literalStore(found),
  };
}

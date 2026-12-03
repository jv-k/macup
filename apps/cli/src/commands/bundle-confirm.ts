/**
 * How the bundle verbs ask, and the one confirmation a removal goes through:
 * `bundle uninstall` and `bundle update --prune` alike (ADR 0039, ADR 0063).
 *
 * The confirmation lists each package the back-out would remove and each it
 * keeps with the reason, and defaults to no, because a bare Enter must not
 * delete software. With no terminal, a back-out that would remove anything
 * aborts unless `--yes` was given. Under `--zap` it says that casks lose their
 * support files too, which are files macup did not put there, and `--yes`
 * prints that line before the run (ADR 0039 amendment).
 *
 * Once the answer is yes, and before any output pane exists, it asks for root
 * once when a plugin in the removal set declares `elevates: ['uninstall']`
 * (ADR 0040, ADR 0075).
 *
 * @module
 */

import type { BackoutPlan, BackoutRow } from '../bundles/backout';
import type { CliDeps } from '../cli/types';
import { MacupError } from '../errors';
import { type Elevation, authorizeRun } from '../plugins/elevation';
import type { ElevatableOperation, Plugin } from '../plugins/types';
import * as logui from '../ui/log';
import { confirm, multiselect } from '../ui/prompt';
import { packageLine } from './bundle-render';

/**
 * How a bundle verb asks: whether a person is at the terminal, and the
 * prompts. The live ones by default. A test passes its own to drive the
 * terminal path without one (TESTING_STRATEGY section 4).
 */
export interface BundlePrompts {
  /** True when stdin and stdout are both a terminal. */
  readonly tty: () => boolean;
  readonly multiselect: typeof multiselect;
  readonly confirm: typeof confirm;
}

/** The live terminal and prompts. */
export const LIVE_PROMPTS: BundlePrompts = {
  tty: () => Boolean(process.stdin.isTTY && process.stdout.isTTY),
  multiselect,
  confirm,
};

/** What {@link confirmRemoval} reads beyond the plan. */
export interface RemovalConsent {
  /** The command a person typed, for the abort message: `bundle uninstall base`. */
  readonly command: string;
  /** `--yes`: ask nothing. */
  readonly yes: boolean;
  readonly prompts: BundlePrompts;
  readonly deps: CliDeps;
  /** The plugins in the whole plan, for the kind suffix. */
  readonly plugins: readonly Plugin[];
  /** `--json`: the list and the `--zap` line go to stderr, so stdout holds the document alone. */
  readonly json?: boolean;
}

/** What a removal may go ahead with. */
export interface Consent {
  /** The run's one pre-authorization, when a plugin in the removal set needs root. */
  readonly elevation?: Elevation;
}

// The packages an `uninstall` call would take off: listed on the machine,
// under a target that can remove. A package already gone, or stranded under
// an unavailable target, deletes nothing.
function removing(plan: BackoutPlan): BackoutRow[] {
  return plan.targets.flatMap((t) =>
    t.probe.status === 'ok' && t.plugin !== undefined ? t.remove : [],
  );
}

function zapLine(plan: BackoutPlan): string | undefined {
  if (plan.casks.length === 0) return undefined;
  return `--zap: each cask is removed with \`brew uninstall --zap\`, which also deletes its settings and support files, files macup did not put there: ${plan.casks.map((c) => c.name).join(', ')}`;
}

/**
 * The run's one pre-authorization for `operation` over these plugins: `sudo
 * -v` at a terminal, `sudo -n -v` without one (ADR 0040).
 * @returns undefined when none of them needs root.
 */
export function authorizeBundle(
  plugins: readonly Plugin[],
  operation: ElevatableOperation,
  prompts: BundlePrompts,
  deps: CliDeps,
): Promise<Elevation | undefined> {
  return authorizeRun(plugins, operation, deps.pluginContext.exec, {
    dryRun: false,
    interactive: prompts.tty(),
    signal: deps.signal,
  });
}

/** A run's options with its pre-authorization, left off when nothing needed root. */
export function withElevation(elevation: Elevation | undefined): Consent {
  return elevation === undefined ? {} : { elevation };
}

/**
 * Confirm a back-out before it removes anything, then pre-authorize root for
 * it. A plan that removes nothing needs no confirmation. Never call it for a
 * dry run, which asks nothing.
 * @returns what the removal may go ahead with, or null when the person said no.
 * @throws MacupError when there is no terminal, the plan would remove
 * something, and `--yes` was not given. Nothing has run.
 */
export async function confirmRemoval(
  plan: BackoutPlan,
  consent: RemovalConsent,
): Promise<Consent | null> {
  const { prompts, deps, plugins } = consent;
  const rows = removing(plan);
  if (rows.length === 0) return {};
  const zap = zapLine(plan);
  const print = consent.json === true ? logui.printErr : logui.print;
  if (consent.yes) {
    if (zap !== undefined) print(logui.warning(zap));
  } else {
    if (!prompts.tty()) {
      throw new MacupError(
        `\`macup ${consent.command}\` would remove ${rows.length} ${rows.length === 1 ? 'package' : 'packages'}, and there is no terminal to confirm it. Pass --yes to remove them.`,
      );
    }
    const p = logui.paint(deps.color);
    print(
      [
        `  ${logui.subHeader('remove', rows.length, deps.color)}`,
        ...rows.map((r) => `    ${p.bad(logui.GLYPHS.bullet)} ${packageLine(plugins, r.record)}`),
        ...(plan.kept.length === 0
          ? []
          : [
              `  ${logui.subHeader('keep', plan.kept.length, deps.color)}`,
              ...plan.kept.map(
                (k) =>
                  `    ${p.muted(logui.GLYPHS.bullet)} ${packageLine(plugins, k.record)}  ${p.muted(k.reason)}`,
              ),
            ]),
        ...(zap === undefined ? [] : [logui.warning(zap)]),
        '',
      ].join('\n'),
    );
    const answer = await prompts.confirm({
      message: `Remove ${rows.length === 1 ? 'this package' : `these ${rows.length} packages`}?`,
      initialValue: false,
      color: deps.color,
    });
    if (answer !== true) return null;
  }
  return withElevation(await authorizeBundle(plan.elevating, 'uninstall', prompts, deps));
}

/**
 * Every command noun's citty subcommand, keyed by its name (ADR 0029, ADR
 * 0059). Each factory spreads its surface entry through `nounCommandDef` and
 * adds only `run`, so the entry in `cli/surface.ts` is the one declaration of
 * a noun's description and args.
 *
 * The map lives here, not in the surface, because the run bodies import the
 * renderers and the surface imports none. Its keys are every {@link NounName}
 * citty dispatches, so a noun added to the surface without a factory fails
 * the typecheck.
 *
 * @module
 */

import type { CommandDef } from 'citty';
import type { NounName } from '../cli/surface';
import type { CliDeps } from '../cli/types';
import { buildBundleCommand } from './bundle';
import { buildCheckCommand } from './check';
import { buildCleanupCommand } from './cleanup';
import { buildCompletionsCommand } from './completions';
import { buildConfigCommand } from './config';
import { buildDiffCommand } from './diff';
import { buildDoctorCommand } from './doctor';
import { buildInitCommand } from './init';
import { buildInstallCompletionsCommand } from './install-completions';
import { buildLogoCommand } from './logo';
import { buildOutdatedCommand } from './outdated';
import { buildPluginsCommand } from './plugins';
import { buildRestoreCommand } from './restore';
import { buildScheduleCommand } from './schedule';
import { buildSelfUpdateCommand } from './self-update';
import { buildSetupCommand } from './setup';
import { buildUndoCommand } from './undo';

/**
 * The nouns citty dispatches. `version` and `help` have surface entries but no
 * subcommand: argv maps `version` onto `--version`, and main answers `help`
 * before the tree is built.
 */
export type DispatchedNoun = Exclude<NounName, 'version' | 'help'>;

/** Every dispatched noun's subcommand, built over one deps bag. */
export function nounCommands(deps: CliDeps): Record<DispatchedNoun, CommandDef> {
  return {
    outdated: buildOutdatedCommand(deps),
    check: buildCheckCommand(deps),
    diff: buildDiffCommand(deps),
    init: buildInitCommand(deps),
    setup: buildSetupCommand(deps),
    doctor: buildDoctorCommand(deps),
    'self-update': buildSelfUpdateCommand(deps),
    config: buildConfigCommand(deps),
    plugins: buildPluginsCommand(deps),
    cleanup: buildCleanupCommand(deps),
    restore: buildRestoreCommand(deps),
    undo: buildUndoCommand(deps),
    schedule: buildScheduleCommand(deps),
    bundle: buildBundleCommand(deps),
    completions: buildCompletionsCommand(deps),
    'install-completions': buildInstallCompletionsCommand(deps),
    logo: buildLogoCommand(deps),
  };
}

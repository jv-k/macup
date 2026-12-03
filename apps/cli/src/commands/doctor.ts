/**
 * `macup --doctor` — sectioned self-diagnostic (issue #42).
 *
 * Orchestration only: assemble CheckDeps from the CLI's runtime bag,
 * run the six check modules in parallel, and render. The checks live
 * in doctor/checks/*.ts and the report shape + renderers in
 * doctor/report.ts. Exit semantics: 0 when clean or warnings-only, 1 on
 * any error — warnings never fail the exit.
 *
 * @module
 */

import { DOCTOR_ARGS } from '../cli/surface';
import type { ActionCommand, CliDeps, ParsedArgs } from '../cli/types';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import { collectSystemInfo } from '../system-info';
import { terminalColumns } from '../ui/log';
import { getVersion } from '../version';
import { check as checkBundles } from './doctor/checks/bundles';
import { check as checkConfig } from './doctor/checks/config';
import { check as checkDataIntegrity } from './doctor/checks/data-integrity';
import { check as checkEnvironment } from './doctor/checks/environment';
import { check as checkPlugins } from './doctor/checks/plugins';
import { check as checkShellIntegration } from './doctor/checks/shell-integration';
import {
  type CheckDeps,
  type DoctorReport,
  buildReport,
  exitCodeFor,
  renderJson,
  renderText,
} from './doctor/report';

export { exitCodeFor, renderJson, renderText };
export type { CheckDeps, DoctorReport };

/** Hard cap per plugin list() probe. */
export const DOCTOR_PROBE_TIMEOUT_MS = 15_000;

/** The width the system box fits when stdout is not a terminal. */
const PIPED_COLUMNS = 80;

const CHECKS = [
  checkEnvironment,
  checkConfig,
  checkPlugins,
  checkDataIntegrity,
  checkBundles,
  checkShellIntegration,
] as const;

/** Run every section, collect the system box's facts beside them, and assemble the report. Separated from {@link runDoctor} so tests need no console. */
export async function runDoctorChecks(deps: CheckDeps): Promise<DoctorReport> {
  const [sections, system] = await Promise.all([
    Promise.all(CHECKS.map((check) => check(deps))),
    collectSystemInfo(deps),
  ]);
  return buildReport(deps.macupVersion, sections, system);
}

/**
 * Assemble the deep-probe deps from the CLI bag, pulled out of {@link runDoctor}
 * so the wiring is assertable on its own without spinning up the real
 * BUILTIN_PLUGINS probe: exec/signal come from the shared plugin context
 * (#136), but `log` is always this silent stub, never `deps.pluginContext.log`,
 * because probe chatter (e.g. a plugin's list() warning) must become
 * CheckResults rather than loose console lines, or `--json` output is
 * corrupted.
 */
export function buildCheckDeps(deps: CliDeps): CheckDeps {
  return {
    env: deps.env,
    home: deps.home,
    ...deps.pluginContext,
    log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    // Every built-in gets deep-probed, not just the registry-filtered
    // set — a missing binary should show up as a warning, not vanish.
    // BUILTIN_PLUGINS is real backends only; the composite `all` is a host
    // surface, not a plugin (ADR 0033, ADR 0053), so there is nothing to
    // filter out here any more.
    plugins: BUILTIN_PLUGINS,
    paths: deps.resolvePaths(),
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    macupVersion: getVersion(),
    probeTimeoutMs: DOCTOR_PROBE_TIMEOUT_MS,
  };
}

/** `macup doctor`: the self-diagnostic. Exit code reflects the worst finding, and `--json` emits the same report machine-readably. */
export async function runDoctor(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const report = await runDoctorChecks(buildCheckDeps(deps));
  // A pipe has no width of its own (nor does a disabled wrap dial), so the
  // box fits a classic 80 columns there rather than run one row out across
  // every backend.
  const width = terminalColumns() || PIPED_COLUMNS;
  console.log(args.json === true ? renderJson(report) : renderText(report, { width }));
  process.exitCode = exitCodeFor(report);
}

/** `macup doctor`. */
export class DoctorAction implements ActionCommand {
  readonly name = 'doctor';
  readonly description =
    'Run a self-diagnostic report: environment, config, plugin probes, data integrity, bundles, shell integration.';
  readonly args = {
    doctor: {
      type: 'boolean' as const,
      description:
        'Run a self-diagnostic report: environment, config, plugin probes, data integrity, bundles, shell integration.',
    },
    // The surface declares `--json` (#148), so `macup doctor` registers it
    // and the shells and the reference list it. Before ADR 0029 `--doctor`
    // was a root flag, and a root `--json` would have shadowed the
    // subcommands' own, so the run read argv instead; as a subcommand arg
    // the parsed bag is the one source.
    ...DOCTOR_ARGS,
  };

  run = runDoctor;
}

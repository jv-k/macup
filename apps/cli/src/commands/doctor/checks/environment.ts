/**
 * Doctor section 1: Environment — the checks on the machine: macOS as the
 * platform, `$SHELL` set, and Node (error if < 20, matching the engines
 * field). The facts themselves (the macOS release, the shell, macup's own
 * version) are the system box's, drawn above the sections, so a row here
 * states only what its check found (#262).
 *
 * @module
 */

import type { CheckDeps, CheckResult, Section } from '../report';

const MIN_NODE_MAJOR = 20;

/** Doctor section: the machine's checks: the platform is macOS, `$SHELL` is set, and Node is new enough. */
export async function check(deps: CheckDeps): Promise<Section> {
  const results: CheckResult[] = [];

  if (deps.platform === 'darwin') {
    results.push({ level: 'ok', label: 'macOS', detail: 'supported platform' });
  } else {
    results.push({
      level: 'warn',
      label: 'macOS',
      detail: `running on ${deps.platform}`,
      hint: 'macup built-in plugins support macOS (darwin) only',
    });
  }

  if (deps.env.SHELL) {
    results.push({ level: 'ok', label: 'Shell', detail: '$SHELL is set' });
  } else {
    results.push({ level: 'warn', label: 'Shell', detail: '$SHELL is not set' });
  }

  const major = Number.parseInt(deps.nodeVersion.replace(/^v/, ''), 10);
  const nodeDetail = `${deps.nodeVersion} (>= ${MIN_NODE_MAJOR} required)`;
  if (Number.isFinite(major) && major >= MIN_NODE_MAJOR) {
    results.push({ level: 'ok', label: 'Node', detail: nodeDetail });
  } else {
    results.push({
      level: 'error',
      label: 'Node',
      detail: nodeDetail,
      hint: `upgrade Node to ${MIN_NODE_MAJOR} or later`,
    });
  }

  return { title: 'Environment', results };
}

// A fixture runner with a machine behind it, for the bundle verbs (#346).
//
// A bundle verb reconciles a before and an after `list()` snapshot, so the
// two must differ by exactly what the verb managed to do. A plain
// FixtureExecRunner replays one canned answer per command, so this one
// answers brew's and mas's listing commands from a small model of the
// machine, and changes the model when an install, uninstall or upgrade
// command succeeds. A command named in `fail` returns its canned result and
// leaves the model alone. Anything else falls through to the recorded
// fixtures, and a miss still throws. `sudo -n <cmd>` runs `<cmd>`, and so does
// `sudo -n env KEY=VALUE <cmd>`, the form a command with an env takes under
// elevation (ADR 0075). The pre-authorization `sudo -v` or `sudo -n -v`
// succeeds unless `fail` names it.

import { type FixtureEntry, FixtureExecRunner } from '../../src/exec/fixtures';
import type { ExecResult } from '../../src/plugins/types';

/** What is on the machine before the run. */
export interface MachineSetup {
  /** Installed formulas, by the name brew lists. */
  readonly formulas?: readonly string[];
  /** Installed casks. */
  readonly casks?: readonly string[];
  /** Installed formulas, casks and App Store apps (by Adam id) that are behind, each with the version on offer. */
  readonly outdated?: Readonly<Record<string, string>>;
  /** Installed App Store apps, by Adam id. */
  readonly apps?: Readonly<Record<string, string>>;
  /** Commands (`brew install wget`) that fail with this result and change nothing. */
  readonly fail?: Readonly<Record<string, ExecResult>>;
  /** Binaries on PATH. brew and mas by default. */
  readonly onPath?: readonly string[];
  /** Recorded answers for the commands the model does not answer, such as `curl`. */
  readonly fixtures?: readonly FixtureEntry[];
}

const ok = (stdout = ''): ExecResult => ({ stdout, stderr: '', exitCode: 0 });

/** A failed command's result, with this text on stderr. */
export const failed = (stderr: string): ExecResult => ({ stdout: '', stderr, exitCode: 1 });

/** The fixture runner with a machine behind it. `calls` holds every command line it ran. */
export class MachineRunner extends FixtureExecRunner {
  readonly calls: string[] = [];
  readonly formulas: Set<string>;
  readonly casks: Set<string>;
  readonly outdated: Map<string, string>;
  readonly apps: Map<string, string>;
  private readonly fail: Readonly<Record<string, ExecResult>>;

  constructor(setup: MachineSetup = {}) {
    super({ fixtures: setup.fixtures ?? [], onPath: setup.onPath ?? ['brew', 'mas'] });
    this.formulas = new Set(setup.formulas);
    this.casks = new Set(setup.casks);
    this.outdated = new Map(Object.entries(setup.outdated ?? {}));
    this.apps = new Map(Object.entries(setup.apps ?? {}));
    this.fail = setup.fail ?? {};
  }

  /** Whether any command line run so far starts with this text. */
  ran(prefix: string): boolean {
    return this.calls.some((c) => c.startsWith(prefix));
  }

  override async run(cmd: string, args: readonly string[]): Promise<ExecResult> {
    if (cmd === 'sudo' && args[args.length - 1] === '-v') {
      const line = ['sudo', ...args].join(' ');
      this.calls.push(line);
      return this.fail[line] ?? ok();
    }
    if (cmd === 'sudo' && args[0] === '-n') {
      this.calls.push(['sudo', ...args].join(' '));
      let command = args.slice(1);
      if (command[0] === 'env') {
        command = command.slice(1);
        while (command[0]?.includes('=')) command = command.slice(1);
      }
      return this.run(command[0] as string, command.slice(1));
    }
    const line = [cmd, ...args].join(' ');
    this.calls.push(line);
    const canned = this.fail[line];
    if (canned !== undefined) return canned;
    return this.answer(cmd, args) ?? super.run(cmd, args);
  }

  private answer(cmd: string, args: readonly string[]): ExecResult | undefined {
    const line = args.join(' ');
    const last = args[args.length - 1] as string;
    // `user/tap/foo` installs the `foo` brew lists.
    const listedName = last.split('/').pop() as string;
    if (cmd === 'brew') {
      if (line === 'list --versions') {
        return ok([...this.formulas].map((n) => `${n} 1.0.0\n`).join(''));
      }
      if (line === 'list --cask --versions') {
        return ok([...this.casks].map((n) => `${n} 1.0.0\n`).join(''));
      }
      if (line === 'outdated --json=v2 --formula') {
        const formulae = [...this.outdated]
          .filter(([n]) => this.formulas.has(n))
          .map(([name, current]) => ({
            name,
            installed_versions: ['1.0.0'],
            current_version: current,
          }));
        return ok(JSON.stringify({ formulae, casks: [] }));
      }
      if (line === 'outdated --json=v2 --cask') {
        const casks = [...this.outdated]
          .filter(([n]) => this.casks.has(n))
          .map(([name, current]) => ({
            name,
            installed_versions: '1.0.0',
            current_version: current,
          }));
        return ok(JSON.stringify({ formulae: [], casks }));
      }
      if (line === 'doctor') return ok();
      if (args[0] === 'install') {
        (args[1] === '--cask' ? this.casks : this.formulas).add(listedName);
        return ok();
      }
      if (args[0] === 'uninstall') {
        (args[1] === '--cask' ? this.casks : this.formulas).delete(listedName);
        return ok();
      }
      if (args[0] === 'upgrade') {
        this.outdated.delete(listedName);
        return ok();
      }
    }
    // mas falls back to App Store receipts when `mas list` is empty. The
    // model's apps are all in `mas list`, so there are no others to find.
    if (cmd === 'find' && args.includes('_MASReceipt')) return ok();
    if (cmd === 'mas') {
      if (line === 'list') {
        return ok([...this.apps].map(([id, name]) => `${id} ${name} (1.0)\n`).join(''));
      }
      if (line === 'outdated') {
        return ok(
          [...this.apps]
            .filter(([id]) => this.outdated.has(id))
            .map(([id, name]) => `${id} ${name} (1.0 -> ${this.outdated.get(id)})\n`)
            .join(''),
        );
      }
      if (args[0] === 'upgrade') {
        this.outdated.delete(last);
        return ok();
      }
      if (args[0] === 'uninstall') {
        this.apps.delete(last);
        return ok();
      }
    }
    return undefined;
  }
}

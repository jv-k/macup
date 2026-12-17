import { describe, expect, it } from 'vitest';
import {
  type CheckResult,
  type Section,
  buildReport,
  exitCodeFor,
  renderText,
} from '../../../src/commands/doctor/report';

function section(title: string, results: CheckResult[]): Section {
  return { title, results };
}

describe('doctor report — buildReport summary', () => {
  it('tallies ok / warn / error across every section', () => {
    const report = buildReport('1.2.3', [
      section('Environment', [
        { level: 'ok', label: 'macOS' },
        { level: 'ok', label: 'Node' },
      ]),
      section('Plugins', [
        { level: 'warn', label: 'pnpm' },
        { level: 'error', label: 'brew' },
      ]),
    ]);
    expect(report.summary).toEqual({ ok: 2, warnings: 1, errors: 1 });
    expect(report.version).toBe('1.2.3');
  });

  it('handles an empty section list', () => {
    const report = buildReport('1.0.0', []);
    expect(report.summary).toEqual({ ok: 0, warnings: 0, errors: 0 });
  });
});

describe('doctor report — exitCodeFor', () => {
  it('warnings never fail the exit (issue #42)', () => {
    const report = buildReport('1', [
      section('S', [
        { level: 'ok', label: 'a' },
        { level: 'warn', label: 'b' },
        { level: 'warn', label: 'c' },
      ]),
    ]);
    expect(exitCodeFor(report)).toBe(0);
  });

  it('any error fails the exit', () => {
    const report = buildReport('1', [section('S', [{ level: 'error', label: 'a' }])]);
    expect(exitCodeFor(report)).toBe(1);
  });
});

describe('doctor report — renderText', () => {
  it('renders section headers, detail, hints, and a summary line', () => {
    const report = buildReport('1.0.0', [
      section('Environment', [{ level: 'ok', label: 'macOS', detail: 'darwin 25.2.0 (arm64)' }]),
      section('Plugins', [
        { level: 'warn', label: 'pnpm', detail: 'not on PATH', hint: 'install pnpm' },
      ]),
    ]);
    const text = renderText(report);
    expect(text).toMatch(/^ENVIRONMENT$/m);
    expect(text).toMatch(/^PLUGINS$/m);
    expect(text).toContain('darwin 25.2.0 (arm64)');
    expect(text).toContain('install pnpm');
    expect(text).toMatch(/^ {2}1 passed, 1 warning$/m);
  });

  // Catches detail lines drawn after the hint, or on the check's own line.
  it("draws a check's detail lines between its line and its hint", () => {
    const report = buildReport('1.0.0', [
      section('Plugins', [
        {
          level: 'error',
          label: 'pnpm',
          detail: 'list probe failed',
          detailLines: ['pnpm ls -g exited 1', 'ERR_PNPM_NO_GLOBAL_BIN_DIR'],
          hint: 'run: pnpm setup',
        },
      ]),
    ]);
    const lines = renderText(report).split('\n');
    const at = (text: string) => lines.findIndex((line) => line.includes(text));
    expect(lines[at('list probe failed')]).not.toContain('pnpm ls');
    expect([at('list probe failed'), at('pnpm ls -g'), at('ERR_PNPM'), at('pnpm setup')]).toEqual([
      1, 2, 3, 4,
    ]);
    expect(lines[at('pnpm ls -g')]).toMatch(/^ {6}pnpm ls -g exited 1$/);
  });

  // Catches a piped report that breaks a long path across two lines, which a
  // script then cannot match.
  it('wraps a long detail to the terminal, and keeps it whole without one', () => {
    const path = '/var/folders/jn/h2s6tv791h76hrvb66f711gm0000gn/T/macup/bin/brew';
    const report = buildReport('1', [
      section('Plugins', [{ level: 'ok', label: 'brew', detail: `Homebrew 4.2.7 (${path})` }]),
    ]);
    expect(renderText(report, { width: 80 })).toContain(`Homebrew 4.2.7 (${path})`);
    const wrapped = renderText(report, { width: 60, wrap: 60 }).split('\n');
    expect(wrapped.every((line) => line.length <= 60)).toBe(true);
    expect(wrapped.filter((line) => line.startsWith(' '.repeat(18))).length).toBeGreaterThan(0);
  });

  it('pluralises the summary counts correctly', () => {
    const report = buildReport('1', [
      section('S', [
        { level: 'warn', label: 'a' },
        { level: 'warn', label: 'b' },
        { level: 'error', label: 'c' },
        { level: 'error', label: 'd' },
      ]),
    ]);
    expect(renderText(report)).toMatch(/^ {2}0 passed, 2 warnings, 2 errors$/m);
  });
});

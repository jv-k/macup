// The release writes `Formula/macup.rb` in jv-k/homebrew-tap from what
// `renderFormula` returns (ADR 0071). The formula must name this release's two
// binaries and their checksums, each under its own CPU, or brew installs the
// wrong file or refuses the right one.

import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { renderFormula } from '../../../scripts/homebrew-formula';

const ARM = 'a'.repeat(64);
const X64 = 'b'.repeat(64);

describe('renderFormula', () => {
  it('pins each CPU to its own release binary and checksum', () => {
    const formula = renderFormula({ version: '2.3.4', sha256Arm64: ARM, sha256X64: X64 });

    const [arm, intel] = formula
      .slice(formula.indexOf('\n  if Hardware::CPU.arm?\n'), formula.indexOf('\n  def install\n'))
      .split('\n  else\n');
    expect(arm).toContain(
      'url "https://github.com/jv-k/macup/releases/download/v2.3.4/macup-darwin-arm64"',
    );
    expect(arm).toContain(`sha256 "${ARM}"`);
    expect(intel).toContain(
      'url "https://github.com/jv-k/macup/releases/download/v2.3.4/macup-darwin-x64"',
    );
    expect(intel).toContain(`sha256 "${X64}"`);
    expect(formula).toMatch(/^class Macup < Formula$/m);
    expect(formula).toContain('generate_completions_from_executable(bin/"macup", "completions")');
  });

  // The binary is a `bun build --compile` output, and it declares macOS 13.0
  // (LC_BUILD_VERSION minos 13.0). On an older macOS, brew must refuse the
  // install, not install a binary that fails at its first run.
  it('requires macOS 13 (Ventura), the floor of the compiled binary', () => {
    const formula = renderFormula({ version: '2.3.4', sha256Arm64: ARM, sha256X64: X64 });

    expect(formula).toMatch(/^ {2}depends_on macos: :ventura$/m);
    expect(formula).not.toMatch(/^ {2}depends_on :macos$/m);
  });

  // An empty job output or a tag passed as the version must stop the release
  // before the tap, not write a formula that every install then rejects.
  it.each([
    ['an empty checksum', { version: '2.3.4', sha256Arm64: '', sha256X64: X64 }],
    ['a short checksum', { version: '2.3.4', sha256Arm64: ARM, sha256X64: 'b'.repeat(63) }],
    ['a tag for the version', { version: 'v2.3.4', sha256Arm64: ARM, sha256X64: X64 }],
  ])('refuses %s', (_name, options) => {
    expect(() => renderFormula(options)).toThrow(ZodError);
  });
});

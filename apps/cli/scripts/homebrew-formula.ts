#!/usr/bin/env tsx
// Renders the Homebrew formula for `brew install jv-k/tap/macup` (ADR 0071).
// The formula downloads the compiled binary for the Mac's CPU from the GitHub
// Release, checks its SHA-256, and installs the zsh, bash and fish completions
// the binary prints.
//
// The CPU choice is a top-level `if Hardware::CPU.arm?`, because `brew style`
// refuses `url` and `sha256` inside `on_arm` and `on_intel`. brew reads the
// version from the GitHub release URL, and `brew audit --strict` calls a
// `version` line redundant, so the formula has none.
//
// `depends_on macos: :ventura` is the binary's own floor: `bun build --compile`
// declares macOS 13.0 (LC_BUILD_VERSION minos 13.0), so brew refuses an older
// macOS rather than install a binary that fails at its first run. It moves when
// the Bun that CI builds with moves its floor.
//
// This file is the formula's source of truth. The release workflow renders it
// with the release's version and checksums and writes the result to
// `Formula/macup.rb` in jv-k/homebrew-tap, so a release needs no hand edit.
//
//   VERSION=1.2.3 SHA256_ARM64=<sha> SHA256_X64=<sha> \
//     pnpm --filter macup exec tsx scripts/homebrew-formula.ts > macup.rb
//
// BASE_URL replaces the release download URL up to the tag, so
// docs/qa/homebrew-tap/e2e-formula.sh can point the formula at local files.
// Its path must keep the `github.com/<owner>/<repo>/releases/download` shape,
// or brew reads the version from the file name instead.

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';

export const RELEASE_BASE_URL = 'https://github.com/jv-k/macup/releases/download';

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/, 'must be 64 lowercase hex characters');

const FormulaOptions = z.object({
  /** The release version without the `v`, as `apps/cli/package.json` has it. */
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'must be a SemVer version'),
  sha256Arm64: Sha256,
  sha256X64: Sha256,
  /** Everything before `/v<version>/macup-darwin-<arch>`. */
  baseUrl: z.string().min(1).default(RELEASE_BASE_URL),
});
export type FormulaOptions = z.input<typeof FormulaOptions>;

/**
 * The text of `Formula/macup.rb` for one release.
 * @throws ZodError when the version or a checksum is malformed, so a release
 * with an empty checksum never reaches the tap.
 */
export function renderFormula(options: FormulaOptions): string {
  const { version, sha256Arm64, sha256X64, baseUrl } = FormulaOptions.parse(options);
  const url = (arch: string) => `${baseUrl}/v${version}/macup-darwin-${arch}`;
  return `# Written by macup's release workflow from apps/cli/scripts/homebrew-formula.ts
# in jv-k/macup. Change the formula there, not here.
class Macup < Formula
  desc "Install workflow bundles and keep your Mac's packages and apps up to date"
  homepage "https://github.com/jv-k/macup"
  license "MIT"

  if Hardware::CPU.arm?
    url "${url('arm64')}"
    sha256 "${sha256Arm64}"
  else
    url "${url('x64')}"
    sha256 "${sha256X64}"
  end

  depends_on macos: :ventura

  def install
    bin.install Dir["macup-darwin-*"].first => "macup"
    # A release asset downloads without its executable bit.
    chmod 0755, bin/"macup"
    # macup completes only the plugins whose tools are on PATH, as
    # \`macup install-completions\` does. brew's build PATH holds none of them.
    with_env(PATH: ORIGINAL_PATHS.join(File::PATH_SEPARATOR)) do
      generate_completions_from_executable(bin/"macup", "completions")
    end
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/macup --version")
    assert_match "macup", shell_output("#{bin}/macup completions zsh")
  end
end
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.stdout.write(
    renderFormula({
      version: process.env.VERSION ?? '',
      sha256Arm64: process.env.SHA256_ARM64 ?? '',
      sha256X64: process.env.SHA256_X64 ?? '',
      baseUrl: process.env.BASE_URL || undefined,
    }),
  );
}

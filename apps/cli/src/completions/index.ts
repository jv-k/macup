/**
 * The completions module's one entry point: the script for a shell, built from
 * the registry with the composite `all` appended.
 *
 * `macup completions`, `macup install-completions` and the Homebrew formula
 * all reach the generators through {@link completionScript}, so the module
 * decides once that `all` completes and no caller can leave it out (#428,
 * ADR 0053).
 *
 * @module
 */

import { withComposite } from '../commands/composite';
import type { Shell } from '../commands/shell';
import type { Plugin } from '../plugins/types';
import { generateBashCompletions } from './bash';
import { generateFishCompletions } from './fish';
import { generateZshCompletions } from './zsh';

const GENERATORS: Record<Shell, (plugins: readonly Plugin[]) => string> = {
  zsh: generateZshCompletions,
  bash: generateBashCompletions,
  fish: generateFishCompletions,
};

/**
 * The completion script for `shell`, offering every backend in `registry` and
 * the composite `all`.
 * @param registry the real backends only; the composite is appended here.
 */
export function completionScript(shell: Shell, registry: readonly Plugin[]): string {
  return GENERATORS[shell](withComposite(registry));
}

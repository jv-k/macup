/**
 * The completions module's one entry point: the script for a shell, built from
 * the registry with the composite `all` appended.
 *
 * `macup completions`, `macup install-completions` and the Homebrew formula
 * all reach the renderers through {@link completionScript}, so the module
 * decides once that `all` completes and no caller can leave it out (#428,
 * ADR 0053). Every renderer reads one completion model, so the shells offer
 * the same words at each position (#438).
 *
 * @module
 */

import { withComposite } from '../commands/composite';
import type { Shell } from '../commands/shell';
import type { Plugin } from '../plugins/types';
import { renderBash } from './bash';
import { renderFish } from './fish';
import { type CompletionModel, completionModel } from './model';
import { renderZsh } from './zsh';

const RENDERERS: Record<Shell, (model: CompletionModel) => string> = {
  zsh: renderZsh,
  bash: renderBash,
  fish: renderFish,
};

/**
 * The completion script for `shell`, offering every backend in `registry` and
 * the composite `all`, then each disabled plugin, marked disabled (ADR 0099).
 * @param registry the real backends only; the composite is appended here.
 * @param disabled the plugins the applist disables, none by default.
 */
export function completionScript(
  shell: Shell,
  registry: readonly Plugin[],
  disabled: readonly Plugin[] = [],
): string {
  return RENDERERS[shell](completionModel(withComposite(registry), disabled));
}

import { describe, expect, it } from 'vitest';
import { needsLine } from '../../../src/plugins/install-hints';

describe('needsLine', () => {
  // The wizard's row is narrow, so it names the command to run and nothing else.
  it.each([
    [['go'], 'needs go: brew install go'],
    [['cargo'], 'needs cargo: https://rustup.rs'],
    [['mas', 'pkgutil'], 'needs mas: brew install mas'],
    [['pkgutil'], undefined],
  ])('reads %j as %s', (missing, line) => {
    expect(needsLine(missing)).toBe(line);
  });
});

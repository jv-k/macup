// The help screen calls each source a plugin, the glossary term (CONTEXT.md
// retires "backend", and avoids "package manager" because not every plugin
// drives one; #192 first settled the package-manager half). The PLUGINS header
// and the composite `all` row are the two places that copy is rendered, so
// both are pinned against the built screen rather than the source strings.

import { describe, expect, it } from 'vitest';
import { buildHelp } from '../../../src/cli/help';
import type { CliDeps } from '../../../src/cli/types';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';

describe('help screen says plugin, not backend or package manager (#192)', () => {
  // buildHelp reads only the registry and the color flag off deps.
  const deps = { registry: BUILTIN_PLUGINS, color: false } as unknown as CliDeps;
  const screen = buildHelp(deps);

  it('heads the PLUGINS block with plugins', () => {
    expect(screen).toMatch(/PLUGINS\s+Each plugin and the commands it offers/);
    expect(screen).not.toMatch(/backend/i);
  });

  it('lists the composite as All plugins', () => {
    expect(screen).toMatch(/\ball\s+All plugins\b/);
  });
});

describe('help screen with a disabled plugin (ADR 0099)', () => {
  it('still lists it, marked disabled', () => {
    const pip = BUILTIN_PLUGINS.find((p) => p.manifest.id === 'pip');
    const registry = BUILTIN_PLUGINS.filter((p) => p !== pip);
    const deps = { registry, disabled: [pip], color: false } as unknown as CliDeps;
    expect(buildHelp(deps)).toMatch(/\bpip\s+pip \(global\)\s+disabled\b/);
  });
});
